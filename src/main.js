import { watchChatViewport } from './chat-viewport.js';
import { discoverGateways } from './gateway-discovery.js';

async function selectGateway() {
  const config = window.NULLADIT_CONFIG;
  const discovered = await discoverGateways(config);
  const fallbacks = Array.isArray(config?.fallbackGateways) ? config.fallbackGateways : [];
  if (!fallbacks.length && !discovered.length) return;

  // Only probe origins supplied by the distributed client configuration.
  // Keep the selected origin fixed for all challenges and tokens in this page.
  const nodeIds = new Map(discovered.map(peer => [peer.endpoint, peer.nodeId]));
  for (const candidate of new Set([
    config.nodeUrl, ...fallbacks, ...discovered.map(peer => peer.endpoint)
  ])) {
    try {
      const url = new URL(candidate);
      if (url.protocol !== 'https:' || candidate !== url.origin) continue;
      const response = await fetch(new URL('/health', url), {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
        cache: 'no-store', signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) continue;
      const health = await response.json();
      if (health.service !== 'NULLADIT' || health.status !== 'experimental-local-preview') continue;
      if (nodeIds.has(url.origin) && health.node !== nodeIds.get(url.origin)) continue;
      window.NULLADIT_CONFIG = Object.freeze({ ...config, nodeUrl: url.origin });
      return;
    } catch {
      // An unreachable candidate must not prevent trying the next origin.
    }
  }
  throw new Error('No configured messaging gateway is reachable. Reload to retry.');
}

async function start() {
  await selectGateway();
  const {renderConsole} = await import('./console.js');
  watchChatViewport();
  renderConsole();
}

start().catch(error => {
  const status = document.querySelector('#startup-status') || document.querySelector('#app');
  if (status) status.textContent = error.message === 'No configured messaging gateway is reachable. Reload to retry.'
    ? error.message : 'NULLADIT startup failed. Reload the application.';
});
