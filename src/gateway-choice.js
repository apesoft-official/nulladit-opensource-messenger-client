const preference = 'nulladit:gateway-choice:v1';

export function gatewayLabel(origin) {
  const url = new URL(origin);
  return url.origin === 'https://sfo3.nulladit.org' ? 'San Francisco (SFO3) · ' + url.host : url.host;
}

export function gatewayChoices(config, discovered) {
  const choices = new Map();
  const primary = new URL(config.nodeUrl);
  if (primary.protocol !== 'https:' || primary.username || primary.password || primary.search || primary.hash)
    throw Error('Invalid configured gateway');
  choices.set(primary.origin, null);
  for (const origin of config.fallbackGateways || []) {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || origin !== url.origin) throw Error('Invalid configured gateway');
    choices.set(origin, null);
  }
  for (const peer of discovered) choices.set(peer.endpoint, peer.nodeId);
  return choices;
}

// A saved preference is only a selector. Recheck its membership on each visit.
export function savedGateway() {
  try { return localStorage.getItem(preference); } catch { return null; }
}

export function showGatewayChoice(container, config) {
  if (!container) return;
  const saved = savedGateway();
  if (config.gatewayOrigins.length < 2 && !saved) {
    container.textContent = 'Messaging gateway · ' + gatewayLabel(config.defaultGateway);
    return;
  }
  const label = document.createElement('label');
  label.textContent = 'Messaging gateway';
  const select = document.createElement('select');
  select.append(new Option('Default · ' + gatewayLabel(config.defaultGateway), ''));
  for (const origin of config.gatewayOrigins) {
    if (origin !== config.defaultGateway || origin === saved)
      select.append(new Option(gatewayLabel(origin), origin));
  }
  if (saved && !config.gatewayOrigins.includes(saved)) {
    const missing = new Option('Previous choice unavailable', saved);
    missing.disabled = true;
    select.append(missing);
  }
  select.value = saved || '';
  label.append(select);
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  container.append(label, status);
  select.addEventListener('change', () => {
    try {
      if (select.value === '') localStorage.removeItem(preference);
      else if (config.gatewayOrigins.includes(select.value)) localStorage.setItem(preference, select.value);
      else return;
    } catch {
      select.value = saved || '';
      status.textContent = 'Your browser could not save this gateway choice.';
      return;
    }
    window.location.reload();
  });
}
