import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CHAT_LENGTH, suggestionsFor,validMessage,validatePending,operationPayload,
  parseTurn,cardsFor,cleanFailure
} from '../src/app/assistant-model.ts';

const session='8c36d1ed-e3bd-45a4-aca8-b2d76bcb6f90';
const operation='0354d020-6317-43a2-a959-a189b1e0dba3';
const now=Date.parse('2026-12-27T14:00:00Z');
const pending={operationId:operation,amount:'30000.00',durationMonths:24,expiresAt:'2026-12-27T14:05:00Z'};
test('role-specific examples do not offer unauthorized mutation controls',()=>{
  assert.ok(suggestionsFor('CLIENT').some(x=>x.toLowerCase().includes('solde')));
  assert.ok(suggestionsFor('CONSEILLER').some(x=>x.toLowerCase().includes('statistiques')));
  assert.ok(suggestionsFor('ADMIN').some(x=>x.toLowerCase().includes('portefeuille')));
  assert.ok(!suggestionsFor('ADMIN').some(x=>x.toLowerCase().includes('mes comptes')));
  assert.deepEqual(suggestionsFor(null),[]);
});
test('message text is bounded and whitespace-only messages are rejected',()=>{
  assert.equal(validMessage('  Quel est mon solde ? '),'Quel est mon solde ?');
  assert.equal(validMessage(' \n '),null);
  assert.equal(validMessage('x'.repeat(MAX_CHAT_LENGTH+1)),null);
  assert.equal(validMessage('x'.repeat(MAX_CHAT_LENGTH)).length,MAX_CHAT_LENGTH);
});
test('only a validated, server-returned, unexpired client preparation can be confirmed',()=>{
  assert.deepEqual(validatePending(pending,'CLIENT',now),pending);
  for(const role of ['ADMIN','CONSEILLER',null]) assert.equal(validatePending(pending,role,now),null);
  for(const invalid of [
    {...pending,operationId:'malformed'}, {...pending,amount:'0'},
    {...pending,amount:'-1'}, {...pending,amount:'1.123'}, {...pending,amount:'1000000000000'},
    {...pending,durationMonths:0}, {...pending,durationMonths:601}, {...pending,durationMonths:2.5},
    {...pending,expiresAt:'2026-12-27T13:59:59Z'}, {...pending,expiresAt:'unknown'}]) {
    assert.equal(validatePending(invalid,'CLIENT',now),null);
  }
});
test('confirmation payload contains exact operation/session and nothing editable or reusable by another role',()=>{
  const draft=validatePending({...pending,irrelevant:'attacker'},'CLIENT',now);
  assert.ok(draft);
  assert.ok(Object.isFrozen(draft));
  assert.deepEqual(operationPayload(session,draft,'CLIENT',now),{sessionId:session,operationId:operation});
  assert.equal(operationPayload('different-session',draft,'CLIENT',now),null);
  assert.equal(operationPayload(session,draft,'ADMIN',now),null);
  assert.equal(operationPayload(session,draft,'CLIENT',Date.parse('2026-12-27T14:05:00Z')),null);
});
test('cross-session or malformed responses are ignored and staff receive no actionable draft',()=>{
  assert.equal(parseTurn({sessionId:operation,reply:'stale',pending},session,'CLIENT',now),null);
  assert.equal(parseTurn({sessionId:session,pending},session,'CLIENT',now),null);
  assert.equal(parseTurn({sessionId:session,reply:'x'.repeat(12001)},session,'CLIENT',now),null);
  const valid=parseTurn({sessionId:session,reply:'Préparation',pending},session,'CLIENT',now);
  assert.deepEqual(valid.pending,pending);
  assert.equal(parseTurn({sessionId:session,reply:'Impossible',pending},session,'ADMIN',now).pending,null);
  assert.equal(parseTurn({sessionId:session,reply:'Annulée',pending:null},session,'CLIENT',now).pending,null);
});
test('information cards display recognized banking fields and omit unknown fields',()=>{
  const cards=cardsFor({accounts:[{type:'CURRENT',balance:'125.50',secret:'hidden',customerId:'unlisted'}],
    credits:[{reference:'REQ-1001',amount:'1250.00',durationMonths:24,status:'ACCEPTED',jwt:'no'}],
    metadata:{password:'never render'}},'CLIENT');
  assert.equal(cards.length,2);
  assert.equal(cards[0].title,'Compte courant');
  assert.ok(cards[0].fields.some(x=>x.label==='Solde'));
  assert.ok(cards[1].fields.some(x=>x.value==='REQ-1001'));
  assert.ok(cards[1].fields.some(x=>x.value==='Acceptée'));
  assert.ok(!JSON.stringify(cards).includes('hidden'));
  assert.ok(!JSON.stringify(cards).includes('unlisted'));
  assert.ok(!JSON.stringify(cards).includes('jwt'));
  assert.ok(!JSON.stringify(cards).includes('REQ-1002'));
});
test('staff cards display aggregate fields only and never individual identifiers',()=>{
  const data={stats:{pending:3,accepted:2,rejected:1},records:[{reference:'REQ-private',name:'Someone',balance:'20'}],customerCount:8,token:'ignored'};
  const cards=cardsFor(data,'CONSEILLER');
  assert.ok(cards.some(x=>x.fields.some(f=>f.value==='3')));
  assert.ok(!JSON.stringify(cards).includes('REQ-private'));
  assert.ok(!JSON.stringify(cards).includes('Someone'));
  assert.ok(!JSON.stringify(cards).includes('token'));
  assert.deepEqual(cardsFor([{reference:'REQ-private',amount:'20',status:'PENDING'}],'ADMIN'),[]);
});
test('graceful and conservative error messages do not claim a financial operation failed or retry it',()=>{
  assert.match(cleanFailure(503,false),/indisponible/);
  assert.match(cleanFailure(0,true),/incertain/);
  assert.match(cleanFailure(409,true),/historique/);
  assert.match(cleanFailure(410,true),/expiré/);
});
