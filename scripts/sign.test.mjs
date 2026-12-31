/**
 * What the launcher relies on when it reads a signed manifest. Every key here
 * is made for the test and thrown away.
 *
 *   node --test scripts/*.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canonicalize, hybridMessage } from './lib/canonical.mjs';
import { ALGORITHMS, newHybridKey, readHybridKey } from './lib/hybrid-key.mjs';

const SIGN = path.join(import.meta.dirname, 'sign.mjs');
const manifest = {
  serverName: 'Ravens',
  mods: [{ url: 'https://cdn/sodium.jar', id: 'sodium', sha512: 'aa' }],
  minecraftVersion: '1.21.4',
};

const oldPair = crypto.generateKeyPairSync('ed25519');
const tail = (key, type) => key.export({ type, format: 'der' }).subarray(-32);
const oldSecret = Buffer.concat([
  tail(oldPair.privateKey, 'pkcs8'),
  tail(oldPair.publicKey, 'spki'),
]).toString('base64');
const hybridSecret = newHybridKey();

/** Runs sign.mjs on `content` and gives back its exit code and the file after it. */
function sign(content, env) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sign-')), 'manifest.json');
  fs.writeFileSync(file, JSON.stringify(content));
  const { PACK_SIGNING_KEY: _a, PACK_HYBRID_SIGNING_KEY: _b, ...clean } = process.env;
  const run = spawnSync(process.execPath, [SIGN, file], { env: { ...clean, ...env }, encoding: 'utf8' });
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.rmSync(path.dirname(file), { recursive: true });
  return { status: run.status, output: run.stdout + run.stderr, after };
}

function oldHolds(signed) {
  const bytes = Buffer.from(canonicalize(signed));
  return crypto.verify(null, bytes, oldPair.publicKey, Buffer.from(signed.signature, 'base64'));
}

function hybridHolds(signed) {
  const bytes = Buffer.from(hybridMessage(signed));
  const keys = readHybridKey(hybridSecret);
  return ALGORITHMS.map((name) =>
    crypto.verify(null, bytes, crypto.createPublicKey(keys[name]), Buffer.from(signed.hybridSignature[name], 'base64')),
  );
}

const both = { PACK_SIGNING_KEY: oldSecret, PACK_HYBRID_SIGNING_KEY: hybridSecret };

test('both signatures hold, and the old one covers the new one', () => {
  const { status, after } = sign(manifest, both);
  assert.equal(status, 0);
  assert.equal(oldHolds(after), true);
  assert.deepEqual(hybridHolds(after), [true, true]);

  const { hybridSignature: _gone, ...stripped } = after;
  assert.equal(oldHolds(stripped), false);
});

test('signing a signed manifest again gives the same document', () => {
  const once = sign(manifest, both).after;
  const twice = sign({ ...once, serverName: 'Changed' }, both).after;
  assert.deepEqual(hybridHolds(twice), [true, true]);
  assert.equal(oldHolds(twice), true);
  assert.deepEqual(Object.keys(twice).sort(), Object.keys(once).sort());
});

test('a change to a mod breaks all three', () => {
  const { after } = sign(manifest, both);
  after.mods[0].url = 'https://evil/x.jar';
  assert.equal(oldHolds(after), false);
  assert.deepEqual(hybridHolds(after), [false, false]);
});

test('with one key only its own signature is there', () => {
  const signedBefore = sign(manifest, both).after;
  assert.equal('hybridSignature' in sign(signedBefore, { PACK_SIGNING_KEY: oldSecret }).after, false);
  assert.equal('signature' in sign(signedBefore, { PACK_HYBRID_SIGNING_KEY: hybridSecret }).after, false);
});

test('an Ed25519 key is refused in the place of the hybrid one', () => {
  // Both are 64 bytes, and the second half of this one is a public key.
  const { status, output, after } = sign(manifest, { ...both, PACK_HYBRID_SIGNING_KEY: oldSecret });
  assert.equal(status, 1);
  assert.match(output, /Not a hybrid key/);
  assert.deepEqual(after, manifest);
});

test('without a key nothing is written', () => {
  const { status, after } = sign(manifest, {});
  assert.equal(status, 1);
  assert.deepEqual(after, manifest);
});
