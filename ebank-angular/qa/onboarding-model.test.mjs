
import test from 'node:test';
import assert from 'node:assert/strict';
import {credentialDraft,generateTemporaryPassword,canActivate,onboardingIntent,onboardingPayload,DIGITAL_STATUS_LABEL} from '../src/app/onboarding-model.ts';

const person={name:'Test client',email:'onboarding@example.invalid'};
const id='8c36d1ed-e3bd-45a4-aca8-b2d76bcb6f90';

test('username and password match backend validation; no role or identity fields',()=>{
  const generated=generateTemporaryPassword();
  assert.deepEqual(credentialDraft(' demo-client.1 ',generated),{username:'demo-client.1',temporaryPassword:generated});
  for (const invalid of ['ab','admin space','Client.Demo','_client','a'.repeat(65),'client/1']) assert.equal(credentialDraft(invalid,generated),null);
  for (const invalid of ['A1@short','1234567890123456','OnlyLowerletters!1 '.trimEnd()+' ','UpperAndLowerOnly','A1_aaaaaaaaaaaaaaaa'.replace('A','a'),'É'+'A1@aaaaaaaaaaaaaaaa','A1@a'.repeat(33)]) assert.equal(credentialDraft('client-demo',invalid),null);
});
test('Web Crypto generator returns strong 24-character credentials',()=>{
  const samples=Array.from({length:32},()=>generateTemporaryPassword());
  assert.ok(samples.every(secret=>secret.length===24&&credentialDraft('client-demo',secret)!==null));
  assert.equal(new Set(samples).size,samples.length);
});
test('only explicitly eligible statuses expose an activation action',()=>{
  for(const status of ['NOT_PROVISIONED','PENDING','FAILED']) assert.equal(canActivate({customerId:1,username:null,status}),true);
  assert.equal(canActivate({customerId:1,username:null,status:'ACTIVE'}),false);
  assert.equal(canActivate(undefined),false);
  assert.equal(canActivate({customerId:1,username:null,status:'UNKNOWN'}),false);
  assert.equal(Object.keys(DIGITAL_STATUS_LABEL).length,4);
});
test('ambiguous onboarding retains one UUID and binds immutable nonsecret fields',()=>{
  let creates=0; const createId=()=>{creates++;return id;};
  const first=onboardingIntent(null,person,'client-demo',createId);
  const again=onboardingIntent(first,person,'client-demo',createId);
  assert.equal(creates,1);
  assert.equal(again,first);
  assert.deepEqual(Object.keys(first).sort(),['email','name','requestId','username']);
  assert.equal(onboardingIntent(first,{...person,name:'Another client'},'client-demo',createId),null);
  assert.equal(onboardingIntent(first,person,'different-client',createId),null);
});
test('payload only contains API-approved fields and never mutates retained intent',()=>{
  const credentials={username:'client-demo',temporaryPassword:generateTemporaryPassword()};
  const intent=onboardingIntent(null,person,credentials.username,()=>id);
  const payload=onboardingPayload(intent,credentials);
  assert.deepEqual(Object.keys(payload).sort(),['email','name','requestId','temporaryPassword','username']);
  assert.equal(payload.requestId,id);
  assert.equal(onboardingPayload(intent,{...credentials,username:'other'}),null);
  assert.equal('temporaryPassword' in intent,false);
});
