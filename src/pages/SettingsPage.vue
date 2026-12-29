
<script setup>
import { ref, onMounted } from 'vue'
import AppTabbar from '../components/AppTabbar.vue'
import { getDatabaseStats } from '../services/database'

const taskCount = ref(0)
const projectCount = ref(0)
const lastSavedAt = ref(null)
const loading = ref(true)
const error = ref('')

async function loadStats() {
  loading.value = true
  error.value = ''

  try {
    const stats = await getDatabaseStats()

    taskCount.value = stats.taskCount
    projectCount.value = stats.projectCount
    lastSavedAt.value = stats.lastSavedAt
  } catch (err) {
    console.error('TaskFlow: помилка читання IndexedDB:', err)
    error.value = 'Не вдалося завантажити статистику IndexedDB.'
  } finally {
    loading.value = false
  }
}

function formatDate(value) {
  if (!value) {
    return 'Ще не збережено'
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return 'Невідома дата'
  }

  return date.toLocaleString('uk-UA')
}

onMounted(() => {
  loadStats()
})
</script>

<template>
  <f7-page name="settings" class="tf3-page">
    <f7-navbar title="Налаштування">
      <f7-nav-left>
        <f7-link href="/tasks/">
          Назад
        </f7-link>
      </f7-nav-left>
    </f7-navbar>

    <div class="tf3-container">
      <section class="tf3-hero">
        <div class="tf3-eyebrow">
          TASKFLOW / SETTINGS
        </div>

        <h1>Налаштування</h1>

        <p>
          Перегляд стану локальної бази даних IndexedDB.
        </p>
      </section>

      <section class="tf7-settings-panel">
        <h2>Статистика IndexedDB</h2>

        <p v-if="loading">
          Завантаження статистики...
        </p>

        <p
          v-else-if="error"
          class="tf7-settings-error"
          role="alert"
        >
          {{ error }}
        </p>

        <template v-else>
          <div class="tf7-stat">
            <span>Кількість завдань</span>
            <strong>{{ taskCount }}</strong>
          </div>

          <div class="tf7-stat">
            <span>Кількість проєктів</span>
            <strong>{{ projectCount }}</strong>
          </div>

          <div class="tf7-stat">
            <span>Останнє збереження</span>
            <strong>{{ formatDate(lastSavedAt) }}</strong>
          </div>

          <div class="tf7-stat">
            <span>Назва бази</span>
            <strong>taskflow-db</strong>
          </div>

          <div class="tf7-stat">
            <span>Версія бази</span>
            <strong>1</strong>
          </div>

          <div class="tf7-stat">
            <span>Сховища</span>
            <strong>tasks, projects, metadata</strong>
          </div>
        </template>

        <button
          type="button"
          class="tf5-btn tf5-btn--primary tf7-refresh"
          :disabled="loading"
          @click="loadStats"
        >
          Оновити статистику
        </button>
      </section>

      <section class="tf7-settings-panel">
        <h2>Робота у двох вкладках</h2>

        <p>
          Застосунок використовує BroadcastChannel для
          повідомлення про зміни, внесені в іншій вкладці.
        </p>

        <p>
          Якщо дані змінилися в іншій вкладці,
          потрібно оновити сторінку перед редагуванням.
        </p>

        <p>
          Одночасні зміни в різних вкладках можуть
          спричинити конфлікт даних. Автоматичне
          об'єднання таких змін не реалізоване.
        </p>
      </section>
    </div>

    <AppTabbar active="tasks" />
  </f7-page>
</template>

<style scoped>
.tf7-settings-panel {
  margin: 20px 0;
  padding: 24px;
  border: 1px solid #385a7a;
  border-radius: 14px;
  background: #14263e;
  color: #ffffff;
}

.tf7-settings-panel h2 {
  margin: 0 0 20px;
  font-size: 22px;
}

.tf7-settings-panel p {
  line-height: 1.6;
  margin-bottom: 14px;
}

.tf7-stat {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 14px 0;
  border-bottom: 1px solid #385a7a;
}

.tf7-stat span {
  color: #d7e4f5;
}

.tf7-stat strong {
  color: #72d8ff;
  overflow-wrap: anywhere;
}

.tf7-settings-error {
  color: #ffb5b5;
}

.tf7-refresh {
  margin-top: 20px;
}

@media (max-width: 600px) {
  .tf7-settings-panel {
    padding: 16px;
  }

  .tf7-stat {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
