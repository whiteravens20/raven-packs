#!/usr/bin/env node
/**
 * Sign a built manifest in place.
 *
 *   node scripts/sign.mjs dist/ravenclassic/manifest.json keys/ravenpacks.key
 *   PACK_SIGNING_KEY="<base64>" node scripts/sign.mjs dist/ravenclassic/manifest.json
 *
 * Adds a `signature` field over the canonical form of everything else: Ed25519,
 * checked by the launcher against the keys the player has trusted.
 *
 *   ... --hybrid keys/ravenpacks.hybrid.key     or PACK_HYBRID_SIGNING_KEY
 *
 * Adds `hybridSignature` as well, Ed25519 and ML-DSA-65 over the same bytes. It
 * is what launchers from 0.11 on hold a White Ravens pack to; older ones know
 * only `signature`, so both are written until those are gone.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { canonicalize, hybridMessage } from './lib/canonical.mjs';
import { ALGORITHMS, readHybridKey } from './lib/hybrid-key.mjs';

/** Rebuild a DER-wrapped private key from tweetnacl's raw 64-byte secret. */
function privateKeyFromRaw(secret) {
  if (secret.length !== 64 && secret.length !== 32) {
    throw new Error(`Expected a 32- or 64-byte Ed25519 secret, got ${secret.length} bytes`);
  }
  const seed = secret.subarray(0, 32);
  // PKCS#8 prefix for Ed25519 private keys, followed by the 32-byte seed.
  const der = Buffer.concat([
    Buffer.from('302e020100300506032b657004220420', 'hex'),
    seed,
  ]);
  return crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
}

/** Sign, and verify at once, so a broken signature can never leave this script. */
function signAndCheck(message, privateKey) {
  const bytes = Buffer.from(message, 'utf8');
  const signature = crypto.sign(null, bytes, privateKey);
  if (!crypto.verify(null, bytes, crypto.createPublicKey(privateKey), signature)) {
    throw new Error('Signature failed to verify immediately after signing');
  }
  return signature.toString('base64');
}

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf('--hybrid');
  const hybridPath = at === -1 ? undefined : args.splice(at, 2)[1];
  const [manifestPath, keyPath] = args;

  if (!manifestPath || (at !== -1 && !hybridPath)) {
    console.error('usage: node scripts/sign.mjs <manifest.json> [private.key] [--hybrid hybrid.key]');
    console.error('       (or set PACK_SIGNING_KEY and PACK_HYBRID_SIGNING_KEY to the keys)');
    process.exit(1);
  }

  const secret = keyPath ? await fs.readFile(keyPath, 'utf8') : process.env.PACK_SIGNING_KEY;
  const hybridSecret = hybridPath
    ? await fs.readFile(hybridPath, 'utf8')
    : process.env.PACK_HYBRID_SIGNING_KEY;
  if (!secret && !hybridSecret) {
    throw new Error('No signing key — pass a key file or set PACK_SIGNING_KEY');
  }

  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  delete manifest.signature;
  delete manifest.hybridSignature;

  // First, because `signature` covers it.
  if (hybridSecret) {
    const keys = readHybridKey(hybridSecret);
    const message = hybridMessage(manifest);
    manifest.hybridSignature = Object.fromEntries(
      ALGORITHMS.map((name) => [name, signAndCheck(message, keys[name])]),
    );
  }
  if (secret) {
    const privateKey = privateKeyFromRaw(Buffer.from(secret.trim(), 'base64'));
    manifest.signature = signAndCheck(canonicalize(manifest), privateKey);
  }

  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  const written = [secret && 'signature', hybridSecret && 'hybridSignature'].filter(Boolean);
  console.log(`✓ signed ${path.basename(manifestPath)}: ${written.join(' and ')}`);
}

main().catch((err) => {
  console.error(`✗ ${err.message}`);
  process.exit(1);
});
