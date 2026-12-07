import { discoverGateways } from './gateway-discovery.js';
import { gatewayChoices, savedGateway, showGatewayChoice } from './gateway-choice.js';

async function start() {
  const config = window.NULLADIT_CONFIG;
  const discovered = await discoverGateways(config);
  const choices = gatewayChoices(config, discovered);
  const defaultGateway = new URL(config.nodeUrl).origin;
  const saved = savedGateway();
  const selected = saved || defaultGateway;
  const settings = Object.freeze({
    ...config, defaultGateway, gatewayOrigins: Object.freeze([...choices.keys()])
  });

  try {
    if (!choices.has(selected)) throw Error('Unavailable gateway');
    if (discovered.length || choices.size > 1 || saved) {
      const response = await fetch(new URL('/health', selected), {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
        cache: 'no-store', signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) throw Error('Gateway unavailable');
      const health = await response.json();
      const nodeId = choices.get(selected);
      if (health.service !== 'NULLADIT' || health.status !== 'experimental-local-preview' ||
          (nodeId && health.node !== nodeId)) throw Error('Unexpected gateway');
    }
  } catch {
    const app = document.querySelector('#app');
    app.textContent = 'The selected messaging gateway is unavailable. Reload to retry.';
    showGatewayChoice(app, settings);
    return;
  }

  window.NULLADIT_CONFIG = Object.freeze({ ...settings, nodeUrl: selected });
  const {renderConsole} = await import('./console.js');
  renderConsole();
}

start().catch(() => {
  const app = document.querySelector('#app');
  if (app) app.textContent = 'NULLADIT startup failed. Reload the application.';
});
