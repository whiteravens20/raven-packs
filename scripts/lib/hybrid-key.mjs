/**
 * The key White Ravens signs its packs with: an Ed25519 key and an ML-DSA-65
 * key (FIPS 204), used together. A manifest has to carry both signatures, so it
 * stays genuine as long as either algorithm holds.
 *
 * The private file is one line, `raven-hybrid-1:` and the two 32-byte seeds in
 * base64. The label is not decoration: the old key file is 64 bytes as well, a
 * seed and the *public* key. Read as two seeds, its public half would become
 * the ML-DSA key, and anybody could sign with that.
 */

import crypto from 'node:crypto';

const LABEL = 'raven-hybrid-1:';
const SEED_BYTES = 32;

// PKCS#8 around a bare 32-byte seed. OpenSSL derives the rest of the key.
const PKCS8 = {
  ed25519: Buffer.from('302e020100300506032b657004220420', 'hex'),
  mlDsa65: Buffer.from('3034020100300b060960864801650304031204228020', 'hex'),
};

const PUBLIC_BYTES = { ed25519: 32, mlDsa65: 1952 };

/** The two algorithms, in the order they are stored and written. */
export const ALGORITHMS = Object.keys(PKCS8);

export function newHybridKey() {
  return LABEL + crypto.randomBytes(ALGORITHMS.length * SEED_BYTES).toString('base64');
}

/** The private keys as `{ ed25519, mlDsa65 }`, from what a key file holds. */
export function readHybridKey(text) {
  const line = text.trim();
  if (!line.startsWith(LABEL)) {
    throw new Error(`Not a hybrid key: it has to start with "${LABEL}"`);
  }
  const seeds = Buffer.from(line.slice(LABEL.length), 'base64');
  if (seeds.length !== ALGORITHMS.length * SEED_BYTES) {
    throw new Error(`A hybrid key holds two 32-byte seeds, this one has ${seeds.length} bytes`);
  }
  return Object.fromEntries(
    ALGORITHMS.map((name, i) => [
      name,
      crypto.createPrivateKey({
        key: Buffer.concat([
          PKCS8[name],
          seeds.subarray(i * SEED_BYTES, (i + 1) * SEED_BYTES),
        ]),
        format: 'der',
        type: 'pkcs8',
      }),
    ]),
  );
}

/** The public halves in base64, the way the launcher has them compiled in. */
export function publicHalves(privateKeys) {
  return Object.fromEntries(
    ALGORITHMS.map((name) => {
      const der = crypto
        .createPublicKey(privateKeys[name])
        .export({ type: 'spki', format: 'der' });
      return [name, der.subarray(der.length - PUBLIC_BYTES[name]).toString('base64')];
    }),
  );
}
