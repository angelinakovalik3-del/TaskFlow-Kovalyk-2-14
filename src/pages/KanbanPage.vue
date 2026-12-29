<script setup>
import {
  ref,
  computed,
  onMounted,
  onUnmounted
} from 'vue';

import {
  readBoard,
  enqueue,
  discard
} from '../services/boardDb.js';

import { syncBoard } from '../services/syncBoard.js';
import { session } from '../services/secureApi.js';

const props = defineProps({
  owner: {
    type: String,
    required: true
  }
});

const cards = ref([]);
const pending = ref([]);
const online = ref(navigator.onLine);
const busy = ref(false);
const error = ref('');

const columns = [
  { status: 'todo', title: 'Нові' },
  { status: 'in_progress', title: 'У роботі' },
  { status: 'done', title: 'Виконано' }
];

const statusNames = {
  todo: 'Нові',
  in_progress: 'У роботі',
  done: 'Виконано'
};

const issues = computed(() =>
  pending.value.filter(edit => edit.issue)
);

const visibleCards = computed(() =>
  cards.value.map(card => {
    const edit = pending.value.find(
      item => item.taskId === card.id
    );

    return {
      ...card,
      status: edit && !edit.issue
        ? edit.status
        : card.status,
      pending: Boolean(edit),
      issue: edit?.issue
    };
  })
);

async function refresh() {
  const board = await readBoard(props.owner);

  cards.value = board.cards;
  pending.value = board.pending;
}

async function synchronize() {
  if (!navigator.onLine || busy.value) return;

  busy.value = true;
  error.value = '';

  const token = session.get();

  try {
    await syncBoard(props.owner, token);
  } catch (e) {
    error.value = e.message;
  } finally {
    try {
      await refresh();
    } finally {
      busy.value = false;
    }
  }
}

async function moveCard(card, status) {
  if (card.pending || card.status === status) return;

  error.value = '';

  try {
    await enqueue(props.owner, card, status);
    await refresh();

    if (navigator.onLine) {
      await synchronize();
    }
  } catch (e) {
    error.value = e.message;
  }
}

async function acceptServer(taskId) {
  try {
    await discard(props.owner, taskId);
    await refresh();

    if (navigator.onLine) {
      await synchronize();
    }
  } catch (e) {
    error.value = e.message;
  }
}

function networkChanged() {
  online.value = navigator.onLine;

  if (online.value) {
    synchronize();
  }
}

onMounted(async () => {
  window.addEventListener('online', networkChanged);
  window.addEventListener('offline', networkChanged);

  try {
    await refresh();
    await synchronize();
  } catch (e) {
    error.value = e.message;
  }
});

onUnmounted(() => {
  window.removeEventListener('online', networkChanged);
  window.removeEventListener('offline', networkChanged);
});
</script>

<template>
  <f7-block>

    <p>
      {{ online ? 'Онлайн' : 'Офлайн' }}
      · У черзі: {{ pending.length }}
    </p>

    <f7-button
      outline
      :disabled="!online || busy"
      @click="synchronize"
    >
      {{ busy ? 'Синхронізація…' : 'Синхронізувати' }}
    </f7-button>

    <p v-if="error" class="error-message">
      {{ error }}
    </p>

    <div
      v-for="edit in issues"
      :key="edit.operationId"
      class="conflict"
    >
      <strong>{{ edit.title }}</strong>

      <p>{{ edit.issue }}</p>

      <p>
        Ваш вибір: {{ statusNames[edit.status] }}
      </p>

      <button
        :disabled="busy"
        @click="acceptServer(edit.taskId)"
      >
        Прийняти стан сервера
      </button>
    </div>

    <div class="kanban">

      <section
        v-for="column in columns"
        :key="column.status"
        class="kanban-column"
      >
        <h3>{{ column.title }}</h3>

        <p
          v-if="!visibleCards.some(
            card => card.status === column.status
          )"
        >
          Немає карток
        </p>

        <article
          v-for="card in visibleCards.filter(
            item => item.status === column.status
          )"
          :key="card.id"
          class="kanban-card"
        >

          <strong>{{ card.title }}</strong>

          <p v-if="card.issue">
            Конфлікт
          </p>

          <p v-else-if="card.pending">
            Очікує
          </p>

          <p>Версія: {{ card.status_version }}</p>

          <label>
            Статус

            <select
              :value="card.status"
              :disabled="card.pending || busy"
              @change="moveCard(
                card,
                $event.target.value
              )"
            >
              <option
                v-for="option in columns"
                :key="option.status"
                :value="option.status"
              >
                {{ option.title }}
              </option>
            </select>
          </label>

        </article>

      </section>

    </div>

  </f7-block>
</template>

<style scoped>
.kanban {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 16px;
}

.kanban-column {
  background: #eaf0f5;
  padding: 12px;
  border-radius: 8px;
  min-height: 180px;
  color: #243746;
}

.kanban-column h3 {
  margin-top: 0;
}

.kanban-card {
  background: white;
  padding: 12px;
  margin-bottom: 10px;
  border-radius: 8px;
  overflow-wrap: anywhere;
}

.kanban-card select {
  display: block;
  width: 100%;
  padding: 7px;
  margin-top: 5px;
  border: 1px solid #999;
  border-radius: 5px;
}

.conflict {
  background: #fff3cd;
  color: #664d03;
  padding: 12px;
  border-radius: 8px;
  margin-top: 12px;
}

.conflict button {
  width: 100%;
  padding: 8px;
  border: 1px solid #999;
  border-radius: 5px;
}

.error-message {
  color: #b91c1c;
}

@media (max-width: 600px) {
  .kanban {
    grid-template-columns: 1fr;
  }
}
</style>