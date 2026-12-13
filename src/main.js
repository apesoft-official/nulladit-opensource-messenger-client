import { watchChatViewport } from './chat-viewport.js';
async function start() {
  const {renderConsole} = await import('./console.js');
  watchChatViewport();
  renderConsole();
}

start().catch(() => {
  const status = document.querySelector('#startup-status') || document.querySelector('#app');
  if (status) status.textContent = 'NULLADIT startup failed. Reload the application.';
});
