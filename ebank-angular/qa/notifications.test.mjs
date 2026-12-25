// Fictional customer identities and DTOs. No live API calls or bank records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {NotificationFeed, emptyNotificationState, readNotifications, visibleNotifications} from '../src/app/notification-feed.ts';

const alice='fictional-owner-A:1', bob='fictional-owner-B:2';
const accepted={reference:'DEMO-001',status:'ACCEPTED',channel:'ANGULAR',occurredAt:'2026-12-25T12:00:00Z'};
const rejected={reference:'DEMO-002',status:'REJECTED',channel:'TELEGRAM',occurredAt:'2026-12-25T13:00:00+00:00'};

function harness(initial=alice) {
  let scope=initial,state=emptyNotificationState;
  const requests=[];
  const feed=new NotificationFeed(()=>scope,()=>new Promise((resolve,reject)=>requests.push({resolve,reject})),
    next=>{state=next;},()=> 'Fictional service error');
  return {feed,requests,state:()=>state,visible:()=>visibleNotifications(state,scope),switchScope:next=>{scope=next;}};
}

test('authenticated refresh maps only documented notification fields and keeps order', async ()=>{
  const h=harness();
  const initial=h.feed.refresh();
  assert.equal(h.visible().loading,true);
  assert.deepEqual(h.visible().rows,[]);
  h.requests[0].resolve([{...accepted,customerId:'do-not-keep',privateNote:'ignore'},rejected]);
  await initial;
  assert.deepEqual(h.visible().rows,[accepted,rejected]);
  assert.equal(h.visible().loading,false);
  const refresh=h.feed.refresh();
  assert.deepEqual(h.visible().rows,[]);
  h.requests[1].resolve([]);
  await refresh;
  assert.deepEqual(h.visible().rows,[]);
  assert.equal(h.visible().error,'');
});

test('unauthorized role or missing session does not request private notifications', async ()=>{
  const h=harness(null);
  await h.feed.refresh();
  assert.equal(h.requests.length,0);
  assert.deepEqual(h.visible(),emptyNotificationState);
});

test('older response cannot overwrite a later refresh', async ()=>{
  const h=harness();
  const early=h.feed.refresh(), latest=h.feed.refresh();
  h.requests[1].resolve([rejected]);
  await latest;
  h.requests[0].resolve([accepted]);
  await early;
  assert.deepEqual(h.visible().rows,[rejected]);
});

test('failed refresh clears old data, exposes a safe error, and allows a retry', async ()=>{
  const h=harness();
  const initial=h.feed.refresh(); h.requests[0].resolve([accepted]); await initial;
  const failing=h.feed.refresh(); h.requests[1].reject(Error('private server exception')); await failing;
  assert.equal(h.visible().error,'Fictional service error');
  assert.deepEqual(h.visible().rows,[]);
  assert.equal(h.visible().loading,false);
  const retry=h.feed.refresh(); h.requests[2].resolve([rejected]); await retry;
  assert.equal(h.visible().error,'');
  assert.deepEqual(h.visible().rows,[rejected]);
});

test('logout or identity/epoch change synchronously hides previous notifications and discards late replies', async ()=>{
  const h=harness();
  const initial=h.feed.refresh(); h.requests[0].resolve([accepted]); await initial;
  h.switchScope(null);
  assert.deepEqual(h.visible(),emptyNotificationState);
  h.switchScope('fictional-owner-A:2');
  assert.deepEqual(h.visible(),emptyNotificationState);
  const old=h.feed.refresh();
  h.switchScope(bob);
  const current=h.feed.refresh(); h.requests[2].resolve([rejected]); await current;
  h.requests[1].resolve([accepted]); await old;
  assert.deepEqual(h.visible().rows,[rejected]);
});

test('component destruction clears data and prevents late request publication or new requests', async ()=>{
  const h=harness();
  const request=h.feed.refresh(); h.feed.dispose();
  assert.deepEqual(h.state(),emptyNotificationState);
  h.requests[0].resolve([accepted]); await request;
  await h.feed.refresh();
  assert.equal(h.requests.length,1);
  assert.deepEqual(h.state(),emptyNotificationState);
});

test('malformed notification responses fail closed', async ()=>{
  for(const invalid of [null,{},[null],[{...accepted,status:'UNKNOWN'}],[{...accepted,channel:'UNKNOWN'}],
    [{...accepted,reference:''}],[{...accepted,occurredAt:'2026-12-25T12:00:00'}]]) {
    assert.throws(()=>readNotifications(invalid),/Invalid notification/);
  }
  const h=harness(); const request=h.feed.refresh();
  h.requests[0].resolve([accepted,{...rejected,occurredAt:'invalid'}]); await request;
  assert.deepEqual(h.visible().rows,[]);
  assert.equal(h.visible().error,'Fictional service error');
});
