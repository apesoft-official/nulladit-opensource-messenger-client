const maxAgeSeconds = 90;

export function readReports(payload, now = Date.now()) {
  const result = {checked:now, nodes:[], sfo3:null, available:false};
  if (payload?.version !== 1 || !Array.isArray(payload.reports)) return result;
  result.available = true;
  const seen = new Set();
  for (const report of payload.reports) {
    if (!/^[a-f0-9]{64}$/.test(report?.id) || seen.has(report.id) ||
        !Number.isSafeInteger(report.observed_at) || report.observed_at <= 0 ||
        report.observed_at*1000 > now || !['public','preview','stopped'].includes(report.mode)) continue;
    const isSfo3 = report.site === 'sfo3';
    if (!isSfo3 && (report.site !== null || typeof report.name !== 'string' ||
        !/^[A-Za-z0-9 -]{3,32}$/.test(report.name) || !report.name.trim())) continue;
    seen.add(report.id);
    const until = report.observed_at + maxAgeSeconds;
    const node = {...report, name:isSfo3 ? 'Apesoft SFO3' : report.name, until};
    if (isSfo3 && !result.sfo3) result.sfo3 = node;
    if (until*1000 > now && report.mode === 'public') result.nodes.push(node);
  }
  return result;
}

export async function checkActiveNodes() {
  try {
    const response = await fetch('/api/node-reports', {mode:'same-origin', redirect:'error',
      cache:'no-store', credentials:'same-origin', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(5000)});
    if (response.ok) return readReports(await response.json());
  } catch { /* Show the last verified SFO3 installation when reporting is unavailable. */ }
  return readReports(null);
}
