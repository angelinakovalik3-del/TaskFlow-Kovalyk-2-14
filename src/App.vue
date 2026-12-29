<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import { useAuthStore } from './stores/auth.js';
import AuthPage from './pages/AuthPage.vue';
import SecureWorkspace from './pages/SecureWorkspace.vue';
import KanbanPage from './pages/KanbanPage.vue';

const auth = useAuthStore();
const error = ref('');
const sessionMessage = ref('');
const screen = ref('board');

function unauthorized(event) {
  auth.reset();
  sessionMessage.value = event.detail || '';
  screen.value = 'board';
}

async function restoreSession() {
  error.value = '';

  try {
    await auth.restore();
  } catch (e) {
    error.value = e.message;
  }
}

onMounted(async () => {
  window.addEventListener(
    'taskflow:unauthorized',
    unauthorized
  );

  await restoreSession();
});

onUnmounted(() => {
  window.removeEventListener(
    'taskflow:unauthorized',
    unauthorized
  );
});
</script>

<template>
  <f7-app name="TaskFlow" theme="auto">
    <f7-view main>
      <f7-page>

        <f7-navbar title="TaskFlow" />

        <f7-block v-if="error">
          <p>{{ error }}</p>

          <f7-button
            fill
            @click="restoreSession"
          >
            Повторити
          </f7-button>
        </f7-block>

        <f7-block v-else-if="!auth.ready">
          Перевірка сесії…
        </f7-block>

        <template v-else-if="auth.authenticated">

          <f7-block>
            <p>{{ auth.user.email }}</p>

            <f7-button
              outline
              @click="screen = 'board'"
            >
              Kanban-дошка
            </f7-button>

            <f7-button
              outline
              @click="screen = 'workspace'"
            >
              Завдання і проєкти
            </f7-button>
          </f7-block>

          <KanbanPage
            v-if="screen === 'board'"
            :key="auth.user.id"
            :owner="auth.user.id"
          />

          <SecureWorkspace
            v-else
            :key="auth.user.id"
          />

        </template>

        <template v-else>

          <f7-block
            v-if="sessionMessage"
            class="session-message"
          >
            {{ sessionMessage }}
          </f7-block>

          <AuthPage />

        </template>

      </f7-page>
    </f7-view>
  </f7-app>
</template>

<style scoped>
.session-message {
  background: #fff3cd;
  color: #664d03;
  border-radius: 8px;
  padding: 12px;
}
</style>