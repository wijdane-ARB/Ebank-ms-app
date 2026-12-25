// Fictional storage and payloads, never connected to a running bank.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PendingCreditIntent} from '../src/app/pending-intent.ts';

class SessionStore {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
  removeItem(key) { this.values.delete(key); }
}
const alice = '["demo-issuer","fictional-A"]';
const bob = '["demo-issuer","fictional-B"]';
const draft = {amount:'54321.07',durationMonths:19};

test('first confirmed intent survives ambiguous response and page reload; no automatic submission', async () => {
  const storage = new SessionStore();
  const initial = await PendingCreditIntent.open(storage,alice);
  assert.equal(initial.read(),null);
  const first = await initial.prepare(draft);
  const reopened = await PendingCreditIntent.open(storage,alice);
  assert.equal(reopened.read().key,first.key);
  const retry = await reopened.prepare({...draft, amount:'054321.07'});
  assert.equal(retry.key,first.key);
  await assert.rejects(reopened.prepare({...draft,durationMonths:20}), /differs/);
  assert.equal(storage.values.size,1);
  const entry = [...storage.values][0];
  assert.ok(!JSON.stringify(entry).includes(draft.amount));
  assert.ok(!JSON.stringify(entry).includes('fictional-A'));
  assert.ok(!JSON.stringify(entry).includes('durationMonths'));
  reopened.resolve(retry.key);
  assert.equal(reopened.read(),null);
  assert.notEqual((await reopened.prepare(draft)).key,first.key);
});

test('account switching cannot read or clear another account intent', async () => {
  const storage = new SessionStore();
  const first = await PendingCreditIntent.open(storage,alice);
  const a = await first.prepare(draft);
  const second = await PendingCreditIntent.open(storage,bob);
  assert.equal(second.read(),null);
  const b = await second.prepare(draft);
  assert.notEqual(a.key,b.key);
  assert.throws(() => second.resolve(a.key), /changed/);
  second.resolve(b.key);
  assert.equal((await PendingCreditIntent.open(storage,alice)).read().key,a.key);
  await assert.rejects(PendingCreditIntent.open(storage,''), /authenticated/);
});

test('unavailable or corrupt persistence fails closed instead of issuing a replacement key', async () => {
  const storage = new SessionStore();
  const intent = await PendingCreditIntent.open(storage,alice);
  storage.setItem = () => { throw Error('storage unavailable'); };
  await assert.rejects(intent.prepare(draft), /unavailable/);
  assert.equal(intent.read(),null);
  storage.setItem = (key,value) => storage.values.set(key,value);
  const first = await intent.prepare(draft);
  const slot = [...storage.values.keys()][0];
  storage.values.set(slot,'{}');
  assert.throws(() => intent.read(),/invalid/);
  await assert.rejects(intent.prepare(draft),/invalid/);
  assert.throws(() => intent.resolve(first.key),/invalid/);
});
