// This prefix versions the encrypted message body while preserving the node envelope.
const prefix = '\u001eNULLADIT/era-1:';
export async function observeEra(provider) {
  if (Number(await provider.request({method: 'eth_chainId'})) !== 324) throw Error('Switch to ZKsync Era before sending.');
  const height = await provider.request({method: 'eth_blockNumber'});
  if (!/^0x[0-9a-f]+$/i.test(height) || !Number.isSafeInteger(Number(height))) throw Error('Era block height unavailable. Retry sending.');
  return {height: Number(height), time: Date.now(), id: crypto.randomUUID()};
}
export function encodeBody(text, order) {
  return prefix + JSON.stringify({text, order});
}
export function decodeBody(body) {
  if (!body.startsWith(prefix)) return {text: body};
  const {text, order} = JSON.parse(body.slice(prefix.length));
  if (typeof text !== 'string' || !Number.isSafeInteger(order?.height) || order.height < 0 ||
      !Number.isSafeInteger(order.time) || typeof order.id !== 'string' || !/^[0-9a-f-]{36}$/.test(order.id)) throw Error('Invalid message reference');
  return {text, order};
}
export function compareMessages(a, b) {
  if (a.order && b.order) return a.order.height - b.order.height || a.order.time - b.order.time ||
    (a.order.id < b.order.id ? -1 : Number(a.order.id > b.order.id));
  if (a.order || b.order) return a.order ? 1 : -1;
  return (a.sequence ?? Infinity) - (b.sequence ?? Infinity) || 0;
}
