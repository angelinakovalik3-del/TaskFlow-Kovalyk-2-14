
import { reactive } from 'vue'
import { useTasksStore } from '../store/tasks'
import { useProjectsStore } from '../store/projects'
import { readSnapshot, writeSnapshot } from './database'

export const persistenceState = reactive({
  status: 'loading',
  error: '',
  canRetry: false,
  lastSavedAt: null,
  externalWarning: '',
})

let taskStore = null
let projectStore = null

let enabled = false
let writing = false
let importing = false
let scheduled = false

let revision = 0
let savedRevision = 0
let lastRequestedSnapshot = ''

let activeWrite = Promise.resolve()

const tabId = `${Date.now()}-${Math.random()}`
let channel = null

// Створення знімка поточного стану Pinia
function makeSnapshot() {
  return JSON.parse(JSON.stringify({
    tasks: taskStore.tasks,
    projects: projectStore.projects,
    nextProjectId: projectStore.nextProjectId,
  }))
}

// Повідомлення іншим вкладкам
function broadcastSave() {
  if (!channel) return

  channel.postMessage({
    type: 'saved',
    tabId,
    timestamp: Date.now(),
  })
}

// Додаткове завдання № 6
// Виявлення змін в іншій вкладці через BroadcastChannel
function initializeChannel() {
  if (
    typeof BroadcastChannel === 'undefined' ||
    channel
  ) {
    return
  }

  channel = new BroadcastChannel('taskflow-sync')

  channel.onmessage = event => {
    if (
      event.data?.type === 'saved' &&
      event.data.tabId !== tabId
    ) {
      persistenceState.externalWarning =
        'Дані змінено в іншій вкладці. ' +
        'Перезавантажте сторінку перед редагуванням.'
    }
  }
}

// Послідовне збереження змін
async function flushChanges() {
  if (!enabled || writing || importing) return

  writing = true

  const operation = (async () => {
    try {
      while (savedRevision < revision) {
        const targetRevision = revision
        const snapshot = makeSnapshot()

        try {
          const savedAt = await writeSnapshot(snapshot)

          savedRevision = targetRevision
          persistenceState.lastSavedAt = new Date(savedAt)

          broadcastSave()
        } catch (error) {
          console.error(
            'TaskFlow: помилка збереження:',
            error
          )

          persistenceState.status = 'error'
          persistenceState.error =
            'Зміни залишилися лише в пам’яті браузера.'
          persistenceState.canRetry = true
          return
        }
      }

      persistenceState.status = 'saved'
      persistenceState.error = ''
      persistenceState.canRetry = false
    } finally {
      writing = false
    }
  })()

  activeWrite = operation

  await operation
}

// Запит на збереження
function requestSave(force = false) {
  if (!enabled || importing) return

  const fingerprint = JSON.stringify(makeSnapshot())

  if (
    !force &&
    fingerprint === lastRequestedSnapshot
  ) {
    return
  }

  lastRequestedSnapshot = fingerprint
  revision += 1

  persistenceState.status = 'saving'
  persistenceState.error = ''
  persistenceState.canRetry = false

  void flushChanges()
}

// Підписка на зміни Pinia
function onStoreChanged() {
  if (importing || scheduled) return

  scheduled = true

  queueMicrotask(() => {
    scheduled = false
    requestSave()
  })
}

// Повторне збереження після помилки
export function retrySave() {
  if (
    !enabled ||
    persistenceState.status !== 'error'
  ) {
    return
  }

  requestSave(true)
}

// Відновлення даних перед запуском інтерфейсу
export async function initializePersistence(pinia) {
  taskStore = useTasksStore(pinia)
  projectStore = useProjectsStore(pinia)

  try {
    const snapshot = await readSnapshot()

    if (snapshot.initialized) {
      if (
        !Array.isArray(snapshot.tasks) ||
        !Array.isArray(snapshot.projects)
      ) {
        throw new Error(
          'Некоректна структура локальних даних.'
        )
      }

      const calculatedNextId = Math.max(
        0,
        ...snapshot.projects.map(project => {
          const match = /^project-(\d+)$/.exec(
            String(project.id)
          )

          return match ? Number(match[1]) : 0
        })
      ) + 1

      projectStore.$patch({
        projects: snapshot.projects,
        nextProjectId:
          Number.isSafeInteger(snapshot.nextProjectId) &&
          snapshot.nextProjectId >= calculatedNextId
            ? snapshot.nextProjectId
            : calculatedNextId,
      })

      taskStore.$patch({
        tasks: snapshot.tasks,
      })

      persistenceState.lastSavedAt =
        snapshot.lastSavedAt
          ? new Date(snapshot.lastSavedAt)
          : null
    } else {
      const savedAt = await writeSnapshot(
        makeSnapshot()
      )

      persistenceState.lastSavedAt = new Date(savedAt)
    }

    enabled = true

    lastRequestedSnapshot = JSON.stringify(
      makeSnapshot()
    )

    persistenceState.status = 'saved'
    persistenceState.error = ''
    persistenceState.canRetry = false

    taskStore.$subscribe(onStoreChanged, {
      detached: true,
      flush: 'sync',
    })

    projectStore.$subscribe(onStoreChanged, {
      detached: true,
      flush: 'sync',
    })

    initializeChannel()
  } catch (error) {
    console.error(
      'TaskFlow: IndexedDB недоступна:',
      error
    )

    enabled = false

    persistenceState.status = 'error'
    persistenceState.error =
      'Не вдалося відкрити або відновити локальні дані. ' +
      'Поточний стан тимчасовий.'
    persistenceState.canRetry = false
  }
}

// Додаткове завдання № 2
// Імпорт JSON із заміною завдань і проєктів
export async function replaceAllData(data) {
  if (!enabled) {
    throw new Error(
      'IndexedDB зараз недоступна.'
    )
  }

  if (importing) {
    throw new Error(
      'Імпорт уже виконується.'
    )
  }

  if (
    !data ||
    !Array.isArray(data.tasks) ||
    !Array.isArray(data.projects)
  ) {
    throw new Error(
      'Некоректний формат даних для імпорту.'
    )
  }

  importing = true

  try {
    // Завершуємо попередні операції запису
    await activeWrite

    if (persistenceState.status === 'error') {
      throw new Error(
        'Спочатку усуньте помилку збереження.'
      )
    }

    const nextProjectId = Math.max(
      1,
      ...data.projects.map(project => {
        const match = /^project-(\d+)$/.exec(
          String(project.id)
        )

        return match ? Number(match[1]) + 1 : 1
      })
    )

    const snapshot = {
      tasks: data.tasks,
      projects: data.projects,
      nextProjectId,
    }

    persistenceState.status = 'saving'

    // Спочатку записуємо до IndexedDB
    const savedAt = await writeSnapshot(snapshot)

    // Відновлюємо стан Pinia після успішного запису
    projectStore.$patch({
      projects: snapshot.projects,
      nextProjectId: snapshot.nextProjectId,
    })

    taskStore.$patch({
      tasks: snapshot.tasks,
    })

    revision += 1
    savedRevision = revision

    lastRequestedSnapshot = JSON.stringify(
      makeSnapshot()
    )

    persistenceState.lastSavedAt = new Date(savedAt)
    persistenceState.status = 'saved'
    persistenceState.error = ''
    persistenceState.canRetry = false
    persistenceState.externalWarning = ''

    broadcastSave()

    return true
  } catch (error) {
    console.error(
      'TaskFlow: помилка імпорту:',
      error
    )

    persistenceState.status = 'error'
    persistenceState.error = error.message
    persistenceState.canRetry = false

    throw error
  } finally {
    importing = false
  }
}
