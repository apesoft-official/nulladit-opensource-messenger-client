// The reader receives a database binding only. No visitor headers, addresses or
// credentials enter storage and no requests are forwarded to operators.
const lifetime = 90;
const bodyLimit = 8192;
const prefix = 'NULLADIT:node-report:v1:';
const textField = (value, max) => typeof value === 'string' && value.length <= max &&
  value.trim().length > 0 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);

function reply(body, status = 200) {
  return Response.json(body, {status, headers:{'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'}});
}

export async function onRequestGet({env}) {
  if (!env.NODE_REPORTS) return reply({error:'Reports unavailable'}, 503);
  const now = Math.floor(Date.now()/1000);
  const {results} = await env.NODE_REPORTS.prepare(
    'SELECT node_id, permanent_name, site, report FROM node_reporters WHERE report IS NOT NULL AND (site = ? OR observed_at > ?) ORDER BY site DESC, permanent_name, node_id'
  ).bind('sfo3', now-lifetime).all();
  const reports = results.map(row => ({...JSON.parse(row.report), id:row.node_id,
    name:row.site === 'sfo3' ? 'Apesoft SFO3' : row.permanent_name, site:row.site}));
  return reply({version:1, reports});
}

async function boundedBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error();
  const bytes = new Uint8Array(bodyLimit);
  let length = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    if (length + chunk.value.length > bodyLimit) { await reader.cancel(); throw Error(); }
    bytes.set(chunk.value, length);
    length += chunk.value.length;
  }
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,length));
}

function validUpdate(update) {
  if (!update || !textField(update.title,120) || !Object.keys(update).every(
    field => ['title','version','government_ordered','claimed_jurisdiction'].includes(field))) return false;
  return (update.version === undefined || textField(update.version,80)) &&
    (update.government_ordered === undefined || typeof update.government_ordered === 'boolean') &&
    (update.claimed_jurisdiction === undefined || (update.government_ordered && textField(update.claimed_jurisdiction,120)));
}

export async function onRequestPost({request, env}) {
  if (!env.NODE_REPORTS) return reply({error:'Reports unavailable'}, 503);
  let raw, report, signature;
  try {
    raw = await boundedBody(request);
    report = JSON.parse(raw);
    const {aurora_staging_release, aurora_staging_profile, aurora_receipt_key, registration, security_profile, ...required} = report;
    const profileId = 'nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768';
    if ((aurora_staging_profile !== undefined && (aurora_staging_profile !== profileId || !aurora_staging_release)) ||
        (security_profile !== undefined && security_profile !== profileId) ||
        (aurora_receipt_key !== undefined && (aurora_receipt_key !== true || !aurora_staging_release)) ||
        (registration !== undefined && registration !== 'era-permanent-v1')) throw Error();
    if (aurora_staging_release !== undefined && (typeof aurora_staging_release !== 'string' ||
        !/^[a-f0-9]{40}$/.test(aurora_staging_release))) throw Error();
    if (Object.keys(required).sort().join(',') !== 'id,installed_updates,mode,observed_at,release,version' ||
        report.version !== 1 || typeof report.id !== 'string' || !/^[a-f0-9]{64}$/.test(report.id) ||
        !['public','preview','stopped'].includes(report.mode) ||
        !Number.isSafeInteger(report.observed_at) ||
        !(report.release === null || textField(report.release,80)) ||
        !Array.isArray(report.installed_updates) || report.installed_updates.length > 20 ||
        !report.installed_updates.every(validUpdate)) throw Error();
    const now = Math.floor(Date.now()/1000);
    if (report.observed_at > now || report.observed_at <= now-lifetime) throw Error();
    signature = Uint8Array.from(atob(request.headers.get('X-Node-Signature') || ''), c=>c.charCodeAt(0));
    if (signature.length !== 64) throw Error();
  } catch { return reply({error:'Invalid report'},400); }

  const db = env.NODE_REPORTS;
  const row = await db.prepare('SELECT reporting_key, site FROM node_reporters WHERE node_id = ?').bind(report.id).first();
  if (!row || (report.aurora_staging_release !== undefined && row.site !== 'sfo3')) return reply({error:'Report refused'},403);
  const key = await crypto.subtle.importKey('raw',
    Uint8Array.from(atob(row.reporting_key),c=>c.charCodeAt(0)), 'Ed25519', false, ['verify']);
  if (!await crypto.subtle.verify('Ed25519', key, signature, new TextEncoder().encode(prefix+raw)))
    return reply({error:'Report refused'},403);
  // The conditional update also honours concurrent key rotation and revocation.
  const result = await db.prepare(
    'UPDATE node_reporters SET observed_at = ?, report = ? WHERE node_id = ? AND reporting_key = ? AND observed_at < ?'
  ).bind(report.observed_at,raw,report.id,row.reporting_key,report.observed_at).run();
  return result.meta.changes ? reply({accepted:true}) : reply({error:'Superseded report'},409);
}

// Advanced-mode Pages worker for Git builds and the downloadable website archive.
export default {
  fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/node-reports') return env.ASSETS.fetch(request);
    if (request.method === 'GET') return onRequestGet({env});
    if (request.method === 'POST') return onRequestPost({request,env});
    return new Response(null,{status:405,headers:{Allow:'GET, POST'}});
  }
};
