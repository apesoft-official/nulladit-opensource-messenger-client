import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { bytesToHex } from '@noble/hashes/utils';

export function verifyPersonalSignature(message, signature, wallet) {
  if (typeof signature !== 'string' || !/^0x[\da-f]{128}(?:1b|1c|00|01)$/i.test(signature)) {
    throw new Error('Wallet did not return a valid Ethereum signature.');
  }
  const encoder = new TextEncoder();
  const length = encoder.encode(message).length;
  const hash = keccak_256(encoder.encode(`\x19Ethereum Signed Message:\n${length}${message}`));
  const v = Number.parseInt(signature.slice(-2), 16);
  let signer;
  try {
    const publicKey = secp256k1.Signature.fromCompact(signature.slice(2, -2))
      .addRecoveryBit(v >= 27 ? v - 27 : v).recoverPublicKey(hash).toRawBytes(false);
    signer = '0x' + bytesToHex(keccak_256(publicKey.slice(1)).slice(-20));
  } catch {
    throw new Error('Wallet did not return a valid Ethereum signature.');
  }
  if (signer !== wallet.toLowerCase()) {
    throw new Error('Signature belongs to a different wallet. Select the wallet you connected and try again.');
  }
}
