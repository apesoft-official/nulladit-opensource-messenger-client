import {discoverGateways} from './gateway-discovery.js';

const origin = 'https://node.nulladit.org';
const nodeId = value => typeof value === 'string' && /^(nd-)?[a-f0-9]{64}$/.test(value)
  ? value.replace(/^nd-/, '') : null;

function isPublic(report) {
  return report?.node_enabled === true && report.network_mode === 'public' &&
    report.decentralized_network_live !== false;
}

export function directorySnapshot(health, peers, now = Math.floor(Date.now()/1000)) {
  const nodes = new Map();
  const gatewayId = nodeId(health?.node);
  const gatewayLive = Boolean(gatewayId && isPublic(health));
  const gatewayName = health?.region === 'sfo3' ? 'Apesoft SFO3 · San Francisco' : 'Apesoft gateway';
  if (gatewayLive) nodes.set(gatewayId, {name:gatewayName, id:gatewayId});
  for (const {endpoint, nodeId:raw, directory:d, expiresAt} of peers) {
    const id = nodeId(raw);
    if (!id || nodes.has(id) || !isPublic(d) || !(expiresAt > now) ||
        !Number.isSafeInteger(d.last_seen) || d.last_seen > now || now-d.last_seen >= 90) continue;
    if (endpoint === origin || id === gatewayId) continue;
    let name;
    if (d.operator === 'apesoft') {
      name = d.region === 'sfo3' ? 'Apesoft SFO3 · San Francisco' : 'Apesoft node';
    }
    else if (d.operator === 'independent' && typeof d.permanent_network_name === 'string' &&
             /^[A-Za-z0-9 -]{3,32}$/.test(d.permanent_network_name)) name = d.permanent_network_name;
    if (name?.trim()) nodes.set(id, {id, name, until:Math.min(expiresAt, d.last_seen+90)});
  }
  return {gatewayName, gatewayLive, nodes:[...nodes.values()], directory:peers.some(p=>p.directory)};
}

async function readHealth() {
  const response = await fetch(origin+'/health', {
    cache:'no-store', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const data = await response.json();
  return data?.service === 'NULLADIT' ? data : null;
}

export async function checkActiveNodes() {
  const [health, peers] = await Promise.all([
    readHealth().catch(()=>null),
    discoverGateways({bootstrapOrigins:[origin]}, {directory:true}).catch(()=>[]),
  ]);
  return {...directorySnapshot(health, peers), checked:Date.now(),
    updateReport: health && {status:health.status, installed_updates:health.installed_updates}};
}
