
import test from 'node:test';
import assert from 'node:assert/strict';
import {balanceCents,totalBalance,formatCents,getDirectory,customerDraft,accountDraft} from '../src/app/admin-model.ts';

const customers=[
  {id:1,name:'Zoé Test',email:'zoe@example.invalid'},
  {id:2,name:'Alice Test',email:'alice@example.invalid'},
  {id:3,name:'Bob Test',email:'bob@example.invalid'}
];
const accounts=[
  {id:'a',customerId:1,balance:0.1,type:'CURRENT'},
  {id:'b',customerId:1,balance:'0.20',type:'SAVINGS'},
  {id:'c',customerId:2,balance:'12.34',type:'CURRENT'}
];
test('portfolio cents are aggregated exactly including decimal strings',()=>{
  assert.equal(balanceCents('0.01'),1n);
  assert.equal(totalBalance(accounts),1264n);
  assert.equal(balanceCents('-1.20'),-120n);
  assert.match(formatCents(1264n),/12,64 MAD$/);
  assert.equal(totalBalance([]),0n);
});
test('unsafe or malformed balances never generate a fictitious total',()=>{
  assert.equal(balanceCents(Number.MAX_SAFE_INTEGER),null);
  assert.equal(balanceCents('bad'),null);
  assert.equal(balanceCents(1.234),null);
  assert.equal(totalBalance([{...accounts[0],balance:'bad'}]),null);
  assert.equal(formatCents(null),'Indisponible');
});
test('directory search, type filters, sorting and no-account clients are deterministic',()=>{
  assert.deepEqual(getDirectory(customers,accounts,'','ALL','name').map(c=>c.id),[2,3,1]);
  assert.deepEqual(getDirectory(customers,accounts,'ZOÉ','ALL','id').map(c=>c.id),[1]);
  assert.deepEqual(getDirectory(customers,accounts,'@example.invalid','SAVINGS','accounts').map(c=>c.id),[1]);
  assert.deepEqual(getDirectory(customers,accounts,'','NONE','name').map(c=>c.id),[3]);
  assert.deepEqual(getDirectory(customers,accounts,'','CURRENT','accounts').map(c=>c.id),[1,2]);
  assert.deepEqual(getDirectory(customers,accounts,'','ALL','name-desc').map(c=>c.id),[1,3,2]);
});
test('customer creation payload is trimmed and contains no identity binding',()=>{
  assert.deepEqual(customerDraft(' Alice Test ',' a@example.invalid '),{name:'Alice Test',email:'a@example.invalid'});
  assert.equal(customerDraft(' ','a@example.invalid'),null);
  assert.equal(customerDraft('Test','not-an-email'),null);
  assert.equal(customerDraft('x'.repeat(121),'a@example.invalid'),null);
});
test('account creation validates owner, decimal precision and types, preserving exact amount',()=>{
  assert.deepEqual(accountDraft(2,' 10,25 ','SAVINGS'),{customerId:2,balance:'10.25',type:'SAVINGS'});
  assert.deepEqual(accountDraft(2,'0','CURRENT'),{customerId:2,balance:'0',type:'CURRENT'});
  for (const invalid of ['-1','1.001','1e3','Infinity','99999999999999.99','']) assert.equal(accountDraft(2,invalid,'CURRENT'),null);
  assert.equal(accountDraft(0,'1','CURRENT'),null);
  assert.equal(accountDraft(2,'1','CRYPTO'),null);
});
