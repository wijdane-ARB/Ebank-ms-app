// The actual Angular assistant service, isolated with a controlled HTTP transport.
// These are unit tests, not LLM or live banking inference.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import * as model from '../src/app/assistant-model.ts';

const operation='92eda417-7295-4389-b1d8-e740fc86b28b';
const draft=()=>({operationId:operation,amount:'30000',durationMonths:24,expiresAt:new Date(Date.now()+120000).toISOString()});
function harness(initialRole='CLIENT'){
  function signal(initial){
    let value=initial;
    const read=()=>value;
    read.set=v=>{value=v;};
    read.update=f=>{value=f(value);};
    return read;
  }
  let owner='fixture-owner-a',epoch=1,authenticated=true,role=initialRole;
  const auth={
    authenticated:()=>authenticated,roles:()=>[role],owner:()=>authenticated?owner:null,
    generation:()=>epoch,isCurrent:value=>authenticated&&epoch===value
  };
  const requests=[], effects=[];
  function request(path,body){
    let ok,bad;
    const promise=new Promise((resolve,reject)=>{ok=resolve;bad=reject;});
    const item={path,body,ok,bad,promise};
    requests.push(item);
    return {promise,pipe(op){assert.equal(typeof op,'number');return this;}};
  }
  const http={post:request,delete:(path,options)=>request(path,options.params.values)};
  class Auth{}
  class HttpClient{}
  class DestroyRef{}
  class HttpErrorResponse extends Error{constructor(status){super('fixture HTTP failure');this.status=status;}}
  class HttpParams{values={};set(k,v){this.values[k]=v;return this;}}
  const container={
    ...model,Date,crypto:{randomUUID},Object,Error,Map,Math,
    Auth,HttpClient,DestroyRef,HttpErrorResponse,HttpParams,
    signal,computed:f=>f,effect:f=>effects.push(f),inject:t=>t===Auth?auth:t===HttpClient?http:{onDestroy:()=>{}},
    timeout:value=>value,firstValueFrom:observable=>observable.promise,primaryRole:roles=>roles[0]||null,
    setTimeout:()=>1,clearTimeout:()=>{}
  };
  const context=vm.createContext(container);
  const source=readFileSync(new URL('../src/app/assistant-session.ts',import.meta.url),'utf8')
    .replace(/^import .+;$/gm,'')
    .replace(/^@Injectable\(.+\)$/m,'')
    .replace(/^export /gm,'');
  vm.runInContext(stripTypeScriptTypes(source)+'\nObject.assign(this,{AssistantSession});',context);
  const service=new context.AssistantSession();
  const flush=()=>effects.forEach(f=>f());
  flush();
  return {service,requests,flush,HttpErrorResponse,switchOwner(value){owner=value;epoch++;flush();},logout(){authenticated=false;epoch++;flush();},login(value,newRole=role){owner=value;authenticated=true;role=newRole;epoch++;flush();}};
}
const plain=x=>JSON.parse(JSON.stringify(x));
function answer(item,reply='Réponse réelle de test',extra={}){
  item.ok({sessionId:item.body.sessionId,reply,...extra});
}

test('old response cannot display after logout/new login; new UUID is scoped to new login generation',async()=>{
  const h=harness(), svc=h.service;
  const first=svc.send('Premier message');
  assert.equal(svc.busy(),true);
  const old=h.requests[0];
  h.logout();
  assert.equal(svc.messages().length,0);
  h.login('fixture-owner-b');
  answer(old,'Message ancien et privé');
  await first;
  assert.equal(svc.messages().length,0);
  assert.equal(svc.busy(),false);
  const again=svc.send('Nouveau message');
  assert.notEqual(old.body.sessionId,h.requests[1].body.sessionId);
  answer(h.requests[1],'Réponse du nouveau compte');
  await again;
  assert.equal(svc.messages().at(-1).text,'Réponse du nouveau compte');
});
test('no confirmation request emitted until explicit action; concurrent click cannot repeat it',async()=>{
  const h=harness(),svc=h.service;
  const chat=svc.send('Prépare une demande');
  assert.equal(h.requests.length,1);
  answer(h.requests[0],'Préparation', {pending:draft()});
  await chat;
  assert.equal(svc.pending().operationId,operation);
  assert.equal(h.requests.length,1);
  await svc.send('Ne remplacez pas la préparation');
  assert.equal(h.requests.length,1);
  const confirm=svc.confirm();
  await svc.confirm();
  assert.equal(h.requests.length,2);
  assert.equal(h.requests[1].path,'/api/ai/confirm');
  assert.deepEqual(plain(h.requests[1].body),{sessionId:h.requests[0].body.sessionId,operationId:operation});
  answer(h.requests[1],'Demande enregistrée',{pending:null,status:'CONFIRMED',data:{reference:'REQ-TEST',status:'PENDING',amount:'30000',durationMonths:24}});
  await confirm;
  assert.equal(svc.pending(),null);
  assert.equal(svc.messages().at(-1).cards[0].fields[0].value,'REQ-TEST');
});
test('ambiguous confirmation blocks repeats and new preparations, allowing actual status review only',async()=>{
  const h=harness(),svc=h.service;
  const chat=svc.send('Prépare une demande');
  answer(h.requests[0],'Préparation',{pending:draft()});await chat;
  const confirm=svc.confirm();
  h.requests[1].bad(new h.HttpErrorResponse(503));await confirm;
  assert.equal(svc.confirmationUncertain(),true);
  assert.match(svc.error(),/incertain/);
  await svc.confirm();await svc.send('Encore une demande');
  assert.equal(h.requests.length,2,'not one additional request was made');
  const cancel=svc.cancel();
  assert.equal(h.requests[2].path,'/api/ai/cancel');
  answer(h.requests[2],'Consultez votre historique',{pending:null});
  await cancel;
  assert.equal(svc.pending(),null);
  assert.equal(svc.confirmationUncertain(),true);
  await svc.send('Encore');
  assert.equal(h.requests.length,3,'uncertainty continues until explicit clear');
  const clear=svc.clear();
  assert.equal(h.requests[3].path,'/api/ai/session');
  h.requests[3].ok(undefined);await clear;
  assert.equal(svc.confirmationUncertain(),false);
  assert.equal(svc.messages().length,0);
});
test('staff response with a malicious pending object cannot trigger confirmation',async()=>{
  const h=harness('CONSEILLER'),svc=h.service;
  const chat=svc.send('Statistiques');
  answer(h.requests[0],'Statistiques',{pending:draft()});await chat;
  assert.equal(svc.pending(),null);
  await svc.confirm();await svc.cancel();
  assert.equal(h.requests.length,1);
});
test('cancel is explicit and uses only the original operation and session identifiers',async()=>{
  const h=harness(),svc=h.service;
  const chat=svc.send('Prépare une demande');
  answer(h.requests[0],'Préparation',{pending:draft()});await chat;
  const cancel=svc.cancel();
  assert.equal(h.requests[1].path,'/api/ai/cancel');
  assert.deepEqual(plain(h.requests[1].body),{sessionId:h.requests[0].body.sessionId,operationId:operation});
  answer(h.requests[1],'Annulée',{pending:null});await cancel;
  assert.equal(svc.pending(),null);
  assert.ok(h.requests.every(x=>x.path!=='/api/ai/confirm'));
});
test('clear only uses current session and starts another random session even after backend clear unavailable',async()=>{
  const h=harness(),svc=h.service;
  const first=svc.send('Une question');
  answer(h.requests[0]);await first;
  const clear=svc.clear();
  assert.deepEqual(plain(h.requests[1].body),{sessionId:h.requests[0].body.sessionId});
  h.requests[1].bad(new h.HttpErrorResponse(503));await clear;
  assert.equal(svc.messages().length,0);
  const again=svc.send('Une autre question');
  assert.notEqual(h.requests[2].body.sessionId,h.requests[0].body.sessionId);
  answer(h.requests[2]);await again;
});

test('backend HTTP 200 UNCERTAIN consumption locks new drafts even without a pending card',async()=>{
  const h=harness(),svc=h.service;
  const chat=svc.send('Prépare une demande');
  answer(h.requests[0],'Préparation',{pending:draft(),status:'NEEDS_CONFIRMATION'});await chat;
  const confirm=svc.confirm();
  answer(h.requests[1],'Résultat incertain',{status:'UNCERTAIN',pending:null,data:null});await confirm;
  assert.equal(svc.pending(),null);
  assert.equal(svc.confirmationUncertain(),true);
  assert.match(svc.error(),/incertain/);
  await svc.confirm();await svc.send('Prépare une autre demande');
  assert.equal(h.requests.length,2,'No repeated or replacement financial action');
  const clear=svc.clear();h.requests[2].ok(undefined);await clear;
  assert.equal(svc.confirmationUncertain(),false);
});
test('a purported confirmation lacking a valid receipt requires an actual status check',async()=>{
  const h=harness(),svc=h.service;
  const chat=svc.send('Prépare');
  answer(h.requests[0],'Préparation',{pending:draft()});await chat;
  const confirm=svc.confirm();
  answer(h.requests[1],'Enregistrée',{status:'CONFIRMED',pending:null,data:{reference:null,status:'PENDING'}});await confirm;
  assert.equal(svc.confirmationUncertain(),true);
  await svc.send('Nouvelle demande');
  assert.equal(h.requests.length,2);
});
