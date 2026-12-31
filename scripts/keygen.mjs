#!/usr/bin/env node
/**
 * Generate a keypair for signing pack manifests.
 *
 *   node scripts/keygen.mjs [name]            an Ed25519 key, for your own packs
 *   node scripts/keygen.mjs [name] --hybrid   the kind the launcher has built in
 *
 * Writes keys/<name>.key (private, keep secret) and keys/<name>.pub (public,
 * hand this to players). Uses node:crypto — the launcher verifies with
 * tweetnacl, and both speak raw 32-byte Ed25519 keys, so the two interoperate.
 *
 * `--hybrid` writes keys/<name>.hybrid.key and .hybrid.pub instead: Ed25519 and
 * ML-DSA-65 together. A player cannot add one of those. Its public half is
 * compiled into the launcher, so replacing it is a launcher release.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { newHybridKey, publicHalves, readHybridKey } from './lib/hybrid-key.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Strip DER wrapping to the raw key bytes tweetnacl expects.
 *
 * Ed25519 DER blobs have fixed-length prefixes, so the raw key is simply the
 * tail: 32 bytes for a public key, 32 for a private seed.
 */
function rawPublicKey(keyObject) {
  const der = keyObject.export({ type: 'spki', format: 'der' });
  return der.subarray(der.length - 32);
}

function rawPrivateSeed(keyObject) {
  const der = keyObject.export({ type: 'pkcs8', format: 'der' });
  return der.subarray(der.length - 32);
}

function newEd25519Key() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const rawPublic = rawPublicKey(publicKey);
  return {
    // tweetnacl's secret key is seed(32) || publicKey(32).
    secret: Buffer.concat([rawPrivateSeed(privateKey), rawPublic]).toString('base64'),
    shared: rawPublic.toString('base64'),
  };
}

function newHybridPair() {
  const secret = newHybridKey();
  return { secret, shared: JSON.stringify(publicHalves(readHybridKey(secret)), null, 2) };
}

async function main() {
  const args = process.argv.slice(2);
  const hybrid = args.includes('--hybrid');
  const name = args.find((arg) => !arg.startsWith('--')) ?? 'ravenpacks';
  const stem = hybrid ? `${name}.hybrid` : name;
  const keysDir = path.join(ROOT, 'keys');
  await fs.mkdir(keysDir, { recursive: true });

  const privatePath = path.join(keysDir, `${stem}.key`);
  const publicPath = path.join(keysDir, `${stem}.pub`);

  // Never silently clobber a signing key.
  for (const file of [privatePath, publicPath]) {
    try {
      await fs.access(file);
      console.error(`✗ ${path.relative(ROOT, file)} already exists — refusing to overwrite.`);
      console.error('  Delete it first if you really mean to rotate the key.');
      process.exit(1);
    } catch { /* does not exist — good */ }
  }

  const { secret, shared } = hybrid ? newHybridPair() : newEd25519Key();

  await fs.writeFile(privatePath, `${secret}\n`, { mode: 0o600 });
  await fs.writeFile(publicPath, `${shared}\n`);

  console.log(`✓ private key → ${path.relative(ROOT, privatePath)}  (chmod 600, never commit)`);
  console.log(`✓ public key  → ${path.relative(ROOT, publicPath)}`);
  if (hybrid) {
    console.log('\nBoth public keys go into the launcher: src/shared/branding.ts in raven-forge.\n');
  } else {
    console.log('\nPublic key (players add this under Settings → Trusted Keys):\n');
    console.log(`  ${shared}\n`);
  }
  console.log('For CI, store the private key as a repository secret:');
  const secretName = hybrid ? 'PACK_HYBRID_SIGNING_KEY' : 'PACK_SIGNING_KEY';
  console.log(`  gh secret set ${secretName} < ${path.relative(ROOT, privatePath)}`);
}

main().catch((err) => {
  console.error(`✗ ${err.message}`);
  process.exit(1);
});
