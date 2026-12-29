
<script setup>
import { ref, computed } from 'vue'
import { storeToRefs } from 'pinia'

import AppTabbar from '../components/AppTabbar.vue'
import TaskCard from '../components/TaskCard.vue'
import TaskForm from '../components/TaskForm.vue'
import TaskListControls from '../components/TaskListControls.vue'

import { useTasksStore } from '../store/tasks'
import { useProjectsStore } from '../store/projects'

import {
  persistenceState,
  retrySave,
  replaceAllData,
} from '../services/persistence'

import {
  deleteTaskRecord,
} from '../services/database'

import '../css/task-components.css'
import '../css/task-form.css'
import '../css/task-list.css'
import '../css/persistence.css'

const taskStore = useTasksStore()
const projectStore = useProjectsStore()

const {
  tasks,
  visibleTasks,
  searchText,
  selectedStatus,
  selectedPriority,
  selectedProject,
  sortOrder,
  onlyUnfinished,
  onlyNoDueDate,
  completedPercent,
} = storeToRefs(taskStore)

const { projects, projectStats } = storeToRefs(projectStore)

const showForm = ref(false)
const editingId = ref(null)
const newProjectTitle = ref('')
const newProjectError = ref('')
const actionMessage = ref('')
const importInput = ref(null)
const importing = ref(false)

const editingTask = computed(() =>
  tasks.value.find(task => task.id === editingId.value) ?? null
)

const currentProject = computed(() =>
  projects.value.find(
    project => project.id === selectedProject.value
  ) ?? null
)

const saveMessage = computed(() => {
  switch (persistenceState.status) {
    case 'loading':
      return 'Завантаження локальних даних…'
    case 'saving':
      return 'Збереження змін у IndexedDB…'
    case 'saved':
      return 'Усі зміни збережено в цьому браузері.'
    default:
      return persistenceState.error ||
        'Помилка локального збереження.'
  }
})

const savedTime = computed(() => {
  const value = persistenceState.lastSavedAt
  if (!value) return 'Ще не збережено'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Невідомо'

  return date.toLocaleString('uk-UA')
})

function startCreate() {
  editingId.value = null
  showForm.value = true
}

function startEdit(id) {
  editingId.value = Number(id)
  showForm.value = true
}

function cancelForm() {
  editingId.value = null
  showForm.value = false
}

function saveTask(values) {
  const saved = values.id == null
    ? taskStore.addTask(values)
    : taskStore.updateTask(values)

  if (saved) {
    actionMessage.value = 'Завдання успішно змінено.'
    cancelForm()
  }
}

// Додаткове № 3: окреме видалення через IndexedDB.delete().
async function handleDelete(id) {
  const numericId = Number(id)
  const task = tasks.value.find(
    item => item.id === numericId
  )

  if (!task) return

  if (!window.confirm(`Видалити завдання «${task.title}»?`)) {
    return
  }

  if (persistenceState.status !== 'saved') {
    actionMessage.value =
      'Дочекайтеся завершення локального збереження.'
    return
  }

  try {
    await deleteTaskRecord(numericId)

    const removed = taskStore.deleteTask(numericId)

    if (!removed) {
      throw new Error('Завдання не видалено з Pinia.')
    }

    actionMessage.value =
      'Завдання видалено через IndexedDB.delete().'

    if (editingId.value === numericId) {
      cancelForm()
    }
  } catch (error) {
    console.error('Помилка видалення:', error)
    actionMessage.value =
      'Помилка видалення. Перевірте IndexedDB.'
  }
}

function createProject() {
  const project = projectStore.addProject(newProjectTitle.value)

  if (!project) {
    newProjectError.value =
      'Назва: 3–40 символів. Назва має бути унікальною.'
    return
  }

  newProjectTitle.value = ''
  newProjectError.value = ''
  selectedProject.value = project.id

  actionMessage.value =
    `Проєкт «${project.title}» успішно створено.`
}

function bulkStartProject() {
  const project = currentProject.value
  if (!project) return

  const count = tasks.value.filter(
    task =>
      task.projectId === project.id &&
      task.status !== 'progress'
  ).length

  if (count === 0) {
    actionMessage.value =
      'Немає завдань для зміни статусу.'
    return
  }

  if (!window.confirm(
    `Перевести ${count} завдань проєкту «${project.title}» у статус «У роботі»?`
  )) {
    return
  }

  const changed = taskStore.bulkSetProjectInProgress(
    project.id
  )

  actionMessage.value =
    `Переведено завдань: ${changed}.`
}

function resetAllFilters() {
  taskStore.resetFilters()
  actionMessage.value = ''
}

// Додаткове № 1: експорт JSON.
async function exportJSON() {
  try {
    const data = {
      exportedAt: new Date().toISOString(),
      tasks: JSON.parse(JSON.stringify(taskStore.tasks)),
      projects: JSON.parse(JSON.stringify(projectStore.projects)),
    }

    const json = JSON.stringify(data, null, 2)

    if (typeof window.showSaveFilePicker === 'function') {
      const handle = await window.showSaveFilePicker({
        suggestedName: 'taskflow-export.json',
        types: [{
          description: 'JSON файл',
          accept: { 'application/json': ['.json'] },
        }],
      })

      const writable = await handle.createWritable()
      await writable.write(json)
      await writable.close()

      actionMessage.value = 'JSON-файл успішно збережено.'
    } else {
      const blob = new Blob([json], {
        type: 'application/json;charset=utf-8',
      })

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')

      link.href = url
      link.download = 'taskflow-export.json'

      document.body.appendChild(link)
      link.click()
      link.remove()

      setTimeout(() => URL.revokeObjectURL(url), 1000)

      actionMessage.value =
        'Запит на завантаження JSON надіслано браузеру.'
    }
  } catch (error) {
    if (error.name === 'AbortError') {
      actionMessage.value = 'Експорт скасовано.'
      return
    }

    console.error('Помилка експорту:', error)
    actionMessage.value = 'Не вдалося експортувати JSON.'
  }
}

// Додаткове № 2: перевірка структури JSON.
function validateImport(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Файл не містить JSON-об’єкт.')
  }

  if (!Array.isArray(data.tasks) || !Array.isArray(data.projects)) {
    throw new Error('Потрібні масиви tasks і projects.')
  }

  if (
    data.exportedAt !== undefined &&
    (
      typeof data.exportedAt !== 'string' ||
      Number.isNaN(Date.parse(data.exportedAt))
    )
  ) {
    throw new Error('Некоректна дата експорту.')
  }

  const projectIds = new Set()
  const projectNames = new Set()

  for (const project of data.projects) {
    if (
      !project ||
      typeof project !== 'object' ||
      Array.isArray(project)
    ) {
      throw new Error('Некоректний об’єкт проєкту.')
    }

    if (
      typeof project.id !== 'string' ||
      !project.id.trim() ||
      !/^(general|study|personal|project-[1-9]\d*)$/.test(project.id)
    ) {
      throw new Error('Некоректний ID проєкту.')
    }

    if (
      typeof project.title !== 'string' ||
      project.title.trim().length < 1 ||
      project.title.trim().length > 40
    ) {
      throw new Error('Некоректна назва проєкту.')
    }

    if (projectIds.has(project.id)) {
      throw new Error(`Повторний ID проєкту: ${project.id}`)
    }

    const normalizedTitle = project.title.trim().toLowerCase()

    if (projectNames.has(normalizedTitle)) {
      throw new Error('Повторна назва проєкту.')
    }

    projectIds.add(project.id)
    projectNames.add(normalizedTitle)
  }

  if (projectIds.size === 0 && data.tasks.length > 0) {
    throw new Error('Для завдань потрібні проєкти.')
  }

  const taskIds = new Set()

  for (const task of data.tasks) {
    if (
      !task ||
      typeof task !== 'object' ||
      Array.isArray(task)
    ) {
      throw new Error('Некоректний об’єкт завдання.')
    }

    if (
      !Number.isSafeInteger(task.id) ||
      task.id <= 0
    ) {
      throw new Error('ID завдання має бути додатним числом.')
    }

    if (taskIds.has(task.id)) {
      throw new Error(`Повторний ID завдання: ${task.id}`)
    }

    taskIds.add(task.id)

    if (
      typeof task.title !== 'string' ||
      !task.title.trim()
    ) {
      throw new Error(`Некоректна назва завдання ${task.id}.`)
    }

    if (
      task.description !== undefined &&
      task.description !== null &&
      typeof task.description !== 'string'
    ) {
      throw new Error(`Некоректний опис завдання ${task.id}.`)
    }

    if (
      typeof task.status !== 'string' ||
      !task.status.trim()
    ) {
      throw new Error(`Некоректний статус завдання ${task.id}.`)
    }

    if (
      typeof task.priority !== 'string' ||
      !task.priority.trim()
    ) {
      throw new Error(`Некоректний пріоритет завдання ${task.id}.`)
    }

    if (
      task.dueDate !== undefined &&
      task.dueDate !== null &&
      typeof task.dueDate !== 'string'
    ) {
      throw new Error(`Некоректний термін завдання ${task.id}.`)
    }

    if (
      typeof task.projectId !== 'string' ||
      !projectIds.has(task.projectId)
    ) {
      throw new Error(
        `Завдання ${task.id} посилається на неіснуючий проєкт.`
      )
    }
  }

  return {
    tasks: data.tasks,
    projects: data.projects,
  }
}

function openImportDialog() {
  if (importing.value) return
  importInput.value?.click()
}

async function importJSON(event) {
  const file = event.target.files?.[0]
  if (!file) return

  importing.value = true

  try {
    if (
      !file.name.toLowerCase().endsWith('.json') ||
      file.size > 5 * 1024 * 1024
    ) {
      throw new Error(
        'Оберіть JSON-файл розміром до 5 МБ.'
      )
    }

    const text = await file.text()

    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new Error('Неправильний синтаксис JSON.')
    }

    const validated = validateImport(parsed)

    const confirmed = window.confirm(
      `Імпортувати ${validated.tasks.length} завдань ` +
      `і ${validated.projects.length} проєктів?\n\n` +
      'УВАГА: усі поточні завдання і проєкти будуть замінені.'
    )

    if (!confirmed) {
      actionMessage.value = 'Імпорт скасовано.'
      return
    }

    await replaceAllData(validated)

    taskStore.resetFilters()
    cancelForm()

    actionMessage.value =
      'Імпорт завершено. Дані записані в IndexedDB.'
  } catch (error) {
    console.error('Помилка імпорту:', error)
    actionMessage.value =
      `Помилка імпорту: ${error.message}`
  } finally {
    importing.value = false
    event.target.value = ''
  }
}
</script>

<template>
  <f7-page name="tasks" class="tf3-page">
    <f7-navbar title="Мої завдання" />

    <div class="tf3-container">

      <section class="tf3-hero">
        <div class="tf3-eyebrow">
          TASKFLOW / TASK MANAGER
        </div>

        <h1>Керування завданнями і проєктами</h1>

        <p>
          Pinia керує станом,
          IndexedDB зберігає дані локально.
        </p>

        <button
          type="button"
          class="tf5-btn tf5-btn--primary tf5-new"
          @click="startCreate"
        >
          + Додати завдання
        </button>
      </section>

      <section
        class="tf7-persistence"
        :class="`tf7-persistence--${persistenceState.status}`"
        role="status"
        aria-live="polite"
      >
        <strong>Локальне збереження</strong>
        <span>{{ saveMessage }}</span>

        <button
          v-if="persistenceState.canRetry"
          type="button"
          class="tf5-btn"
          @click="retrySave"
        >
          Повторити збереження
        </button>
      </section>

      <section
        class="tf5-panel tf7-backup-panel"
        aria-label="Резервне копіювання"
      >
        <h2>Резервне копіювання даних</h2>

        <p>
          Експорт та імпорт завдань і проєктів у JSON.
        </p>

        <div class="tf7-button-row">
          <button
            type="button"
            class="tf5-btn tf5-btn--primary"
            @click="exportJSON"
          >
            Експорт JSON
          </button>

          <button
            type="button"
            class="tf5-btn"
            :disabled="importing"
            @click="openImportDialog"
          >
            {{ importing ? 'Імпортування…' : 'Імпорт JSON' }}
          </button>
        </div>

        <input
          ref="importInput"
          type="file"
          accept=".json,application/json"
          class="tf7-hidden-input"
          @change="importJSON"
        />

        <p class="tf7-caption">
          Імпорт замінює поточні дані лише після підтвердження.
          Перед імпортом збережіть резервну копію.
        </p>

        <p class="tf7-caption">
          Останнє збереження: {{ savedTime }}
        </p>

        <f7-link href="/settings/" class="tf7-settings-link">
          Перейти до налаштувань
        </f7-link>
      </section>

      <section
        v-if="persistenceState.externalWarning"
        class="tf7-warning"
        role="alert"
      >
        {{ persistenceState.externalWarning }}
      </section>

      <section
        class="tf5-panel tf6-project-panel"
        aria-label="Мої проєкти"
      >
        <h2>Мої проєкти</h2>

        <div class="tf6-dashboard-projects">
          <div
            v-for="project in projectStats"
            :key="project.id"
            class="tf6-dashboard-project"
          >
            <h3>{{ project.title }}</h3>

            <div class="tf6-project-detail">
              <span>Усього завдань</span>
              <strong>{{ project.taskCount }}</strong>
            </div>

            <div class="tf6-project-detail">
              <span>Невиконаних</span>
              <strong>{{ project.unfinishedCount }}</strong>
            </div>

            <div class="tf6-project-detail">
              <span>Виконано</span>
              <strong>{{ project.completedCount }}</strong>
            </div>

            <div class="tf6-project-detail">
              <span>Прогрес</span>
              <strong>{{ project.completionPercent }}%</strong>
            </div>

            <div
              class="tf6-progress-track"
              role="progressbar"
              :aria-valuenow="project.completionPercent"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-label="`Прогрес проєкту ${project.title}`"
            >
              <div
                class="tf6-progress-fill"
                :style="{
                  width: `${project.completionPercent}%`
                }"
              ></div>
            </div>
          </div>
        </div>

        <form
          class="tf6-project-form tf6-create-form"
          @submit.prevent="createProject"
        >
          <label>
            Назва нового проєкту
            <input
              v-model="newProjectTitle"
              type="text"
              maxlength="40"
              placeholder="Наприклад: Лабораторні"
              @input="newProjectError = ''"
            />
          </label>

          <button
            type="submit"
            class="tf5-btn tf5-btn--primary"
          >
            Створити проєкт
          </button>
        </form>

        <p
          v-if="newProjectError"
          class="tf5-error"
          role="alert"
        >
          {{ newProjectError }}
        </p>

        <div
          v-if="currentProject"
          class="tf6-bulk-actions"
        >
          <p>
            Вибраний проєкт:
            <strong>{{ currentProject.title }}</strong>
          </p>

          <button
            type="button"
            class="tf5-btn"
            @click="bulkStartProject"
          >
            Перевести всі завдання проєкту
            у статус «У роботі»
          </button>
        </div>
      </section>

      <div
        v-if="actionMessage"
        class="tf6-action-message"
        role="status"
      >
        {{ actionMessage }}
      </div>

      <TaskForm
        v-if="showForm"
        :key="editingId ?? 'new'"
        :task="editingTask"
        :projects="projects"
        @save="saveTask"
        @cancel="cancelForm"
      />

      <TaskListControls
        v-model:search="searchText"
        v-model:status="selectedStatus"
        v-model:priority="selectedPriority"
        v-model:project="selectedProject"
        v-model:sort="sortOrder"
        v-model:onlyUnfinished="onlyUnfinished"
        v-model:onlyNoDueDate="onlyNoDueDate"
        :projects="projects"
        @reset="resetAllFilters"
      />

      <section class="tf3-section">
        <div class="tf3-section-heading">
          <div>
            <div class="tf3-eyebrow">
              TASK LIST
            </div>

            <h2>Список завдань</h2>
          </div>

          <div class="tf3-counter">
            Показано:
            {{ visibleTasks.length }}
            із {{ tasks.length }}

            <span class="tf5-percent">
              | Виконано: {{ completedPercent }}%
            </span>
          </div>
        </div>

        <div
          v-if="visibleTasks.length"
          class="tf3-task-grid"
        >
          <TaskCard
            v-for="task in visibleTasks"
            :key="task.id"
            :task="task"
            :project-title="
              projectStore.projectTitle(task.projectId)
            "
            @status-change="taskStore.setTaskStatus"
            @priority-change="taskStore.setTaskPriority"
            @edit="startEdit"
            @delete="handleDelete"
          />
        </div>

        <div
          v-else-if="tasks.length === 0"
          class="tf5-empty"
        >
          <p>
            Список завдань порожній.
          </p>

          <button
            type="button"
            class="tf5-btn"
            @click="startCreate"
          >
            Створити перше завдання
          </button>
        </div>

        <div v-else class="tf5-empty">
          <p>
            За поточними умовами завдань не знайдено.
          </p>

          <button
            type="button"
            class="tf5-btn"
            @click="resetAllFilters"
          >
            Показати всі завдання
          </button>
        </div>
      </section>
    </div>

    <AppTabbar active="tasks" />
  </f7-page>
</template>

<style scoped>
.tf7-backup-panel {
  margin: 18px 0;
  padding: 20px;
}

.tf7-backup-panel h2 {
  margin: 0 0 12px;
}

.tf7-backup-panel p {
  margin: 0 0 16px;
}

.tf7-button-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 12px;
}

.tf7-button-row .tf5-btn {
  flex: 1 1 180px;
}

.tf7-hidden-input {
  display: none;
}

.tf7-caption {
  font-size: 13px;
  opacity: 0.85;
  margin-top: 12px !important;
}

.tf7-settings-link {
  display: inline-block;
  margin-top: 10px;
}

.tf7-warning {
  padding: 14px;
  margin: 16px 0;
  border: 1px solid #d79c43;
  border-radius: 10px;
  background: #fff0c7;
  color: #65420b;
}

.tf6-dashboard-projects {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 24px;
}

.tf6-dashboard-project {
  min-width: 0;
  padding: 20px;
  border: 1px solid #385a7a;
  border-radius: 14px;
  background: #1a344f;
  color: #edf4ff;
}

.tf6-dashboard-project h3 {
  margin: 0 0 18px;
  font-size: 18px;
  color: #ffffff;
}

.tf6-project-detail {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  font-size: 14px;
  color: #d7e4f5;
}

.tf6-project-detail strong {
  color: #71d7ff;
}

.tf6-progress-track {
  height: 10px;
  margin-top: 16px;
  overflow: hidden;
  background: #0c1728;
  border-radius: 10px;
}

.tf6-progress-fill {
  height: 100%;
  background: #39afe0;
  border-radius: 10px;
  transition: width 0.3s ease;
}

.tf6-create-form {
  margin-top: 12px;
}

.tf6-bulk-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 22px;
}

.tf6-bulk-actions p {
  margin: 0;
  color: #d7e4f5;
}

.tf6-action-message {
  padding: 13px 16px;
  margin: 16px 0;
  border: 1px solid #91cdb2;
  border-radius: 10px;
  background: #e5f6ec;
  color: #185b3a;
  font-weight: 600;
}

@media (max-width: 850px) {
  .tf6-dashboard-projects {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 600px) {
  .tf6-dashboard-projects {
    grid-template-columns: 1fr;
  }

  .tf7-backup-panel {
    padding: 16px;
  }
}
</style>
