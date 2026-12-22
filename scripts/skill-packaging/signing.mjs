import {
  createPrivateKey, createPublicKey, KeyObject, sign as cryptoSign, verify as cryptoVerify,
} from 'node:crypto';

export function signDetached(bytes, privateKeyPem) {
  if (!Buffer.isBuffer(bytes)) throw new Error('invalid_signing_input');
  let privateKey;
  try {
    privateKey = privateKeyPem instanceof KeyObject ? privateKeyPem : createPrivateKey(privateKeyPem);
  } catch {
    throw new Error('invalid_signing_key');
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('invalid_signing_key');
  return cryptoSign(null, bytes, privateKey);
}

export function verifyDetached(bytes, signature, publicKeyPem) {
  if (!Buffer.isBuffer(bytes) || !Buffer.isBuffer(signature) || signature.length !== 64) return false;
  try {
    const publicKey = createPublicKey(publicKeyPem);
    return publicKey.asymmetricKeyType === 'ed25519'
      && cryptoVerify(null, bytes, publicKey, signature);
  } catch {
    return false;
  }
}
