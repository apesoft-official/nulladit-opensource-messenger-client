const HEALTH_CHECK_TTL = 30_000;
const VORTICAVIUM_EVIDENCE_URL = 'https://github.com/apesoft-official/nulladit-pelavium/blob/e0891e6f4faee04e1771676d555eb89615578ee6/research/CRYPTOTHERMAL-POOL-COST-HYPOTHESIS.md#prior-project-evidence-not-a-result-of-the-proposed-pool';
let lastCheck;

export const chatHistoryTransfer = `
  <details class="chat-history-transfer">
    <summary>Chat history</summary>
    <div class="chat-history-options">
      <button type="button" class="secondary" disabled aria-describedby="chat-history-description chat-history-status">Merge chat history to another device</button>
      <em id="chat-history-description">send message history through <a href="${VORTICAVIUM_EVIDENCE_URL}" data-url-check>vorticavium</a> wormhole to another device</em>
      <small id="chat-history-status" role="status">Checking the connected node for Aurora Passage…</small>
    </div>
  </details>`;

export async function checkHistoryTransferAvailability(node) {
  try {
    const response = await fetch(new URL('/health', node), {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Node health unavailable');
    const health = await response.json();
    if (health?.service !== 'NULLADIT') throw new Error('Unrecognized node');
    return health.node_enabled === true && health.capabilities?.aurora_passage?.version === 1 &&
      health.capabilities.aurora_passage.history_transfer === true ? 'advertised' : 'unavailable';
  } catch {
    return 'unknown';
  }
}

const messages = {
  advertised: 'The connected node reports Aurora Passage support. This client is awaiting the history-transfer update.',
  unavailable: 'The connected node does not report Aurora Passage history transfer.',
  unknown: 'Could not check the connected node for Aurora Passage.',
};

export async function showHistoryTransferAvailability(status, node) {
  const origin = node.origin;
  const now = Date.now();
  if (lastCheck?.origin !== origin || lastCheck.expiresAt <= now) {
    lastCheck = { origin, expiresAt: now + HEALTH_CHECK_TTL, result: checkHistoryTransferAvailability(node) };
  }
  const availability = await lastCheck.result;
  if (status.isConnected) status.textContent = messages[availability];
}
