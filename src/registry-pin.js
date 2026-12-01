export function requirePinnedRegistry(configuredAddress, nodeAddress) {
  const validAddress = value =>
    typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
  if (!validAddress(configuredAddress) || !validAddress(nodeAddress) ||
      configuredAddress.toLowerCase() !== nodeAddress.toLowerCase()) {
    throw new Error('Unpinned local registry address');
  }
  return configuredAddress;
}
