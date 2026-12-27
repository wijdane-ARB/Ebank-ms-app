'use strict';
// Disposable fictional QA only. Never run against the original stack. Passwords supplied privately via process env.
const assert = require('node:assert/strict');
const {execFileSync,spawnSync} = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID,createHash} = require('node:crypto');
const {chromium} = require('../ebank-angular/node_modules/playwright-core');

const WEB = (process.env.EBANK_QA_BASE||'http://localhost:4200/').replace(/\/$/,'');
const KC = (process.env.EBANK_QA_KEYCLOAK||'http://localhost:28090').replace(/\/$/,'');
const ISSUER = KC + '/realms/ebank-realm';
const PROJECT = process.env.EBANK_QA_PROJECT;
const CHECKOUT = path.resolve(__dirname,'..');
const HEAD = process.env.EBANK_QA_HEAD;
const CAPTURE = path.resolve(process.env.EBANK_SCREENSHOTS||path.join(__dirname,'..','ebank-angular','.qa-screenshots','kafka-recovery'));
const command = process.argv[2] || '--kafka';
const resumeAiKafka=process.env.EBANK_QA_RESUME_AI_KAFKA==='true';
const resumeAfterReplay=process.env.EBANK_QA_RESUME_AFTER_REPLAY==='true';
const resumeReference=process.env.EBANK_QA_RESUME_REFERENCE;
const recordScreen=require('./qa-screen-record.cjs').makeRecorder(CAPTURE,WEB,KC);
const passwords = {
  amal:process.env.EBANK_AMAL_PASSWORD,
  samir:process.env.EBANK_SAMIR_PASSWORD,
  conseiller:process.env.EBANK_CONSEILLER_PASSWORD,
};
let stage = 'startup';
function ok(condition, message) { assert.ok(condition,message); }
function report(message) { console.log('PASS '+message); }
function run(exe,args) {return execFileSync(exe,args,{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}).trim();}
function exactProjectPort(service,containerPort,hostPort) {
  const ids = run('docker',['ps','--filter','label=com.docker.compose.project='+PROJECT,
    '--filter','label=com.docker.compose.service='+service,'--format','{{.ID}}']).split(/\s+/).filter(Boolean);
  ok(ids.length===1,'Expected one isolated '+service+' container');
  const actualProject = run('docker',['inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',ids[0]]);
  ok(actualProject===PROJECT,'Incorrect container project');
  const ports = JSON.parse(run('docker',['inspect','--format','{{json .NetworkSettings.Ports}}',ids[0]]));
  const bindings = ports[containerPort+'/tcp'];
  ok(Array.isArray(bindings) && bindings.length===1 && bindings[0].HostIp==='127.0.0.1' &&
    bindings[0].HostPort===String(hostPort),'Wrong loopback binding for '+service);
}
async function preflight() {
  ok(process.env.EBANK_QA_DEMO==='true','Enable only explicit fictional QA');
  if(resumeAfterReplay)ok(!resumeAiKafka&&command==='--ai-kafka'&&PROJECT==='ebank-spring-ai-qa'&&WEB==='http://localhost:14500'&&KC==='http://localhost:28500'&&/^[0-9a-f]{40}$/.test(HEAD||'')&&/^CR-[0-9A-F-]{36}$/.test(resumeReference||''),'Explicit exact Spring AI QA/HEAD/reference required after replay; resume modes mutually exclusive');
  if(resumeAiKafka)ok(command==='--ai-kafka'&&PROJECT==='ebank-spring-ai-qa'&&WEB==='http://localhost:14500'&&KC==='http://localhost:28500'&&/^[0-9a-f]{40}$/.test(HEAD||''),'Explicit exact Spring AI QA/HEAD required to resume');
  if(command==='--ai-kafka'||command==='--ai-telegram-events') {
    ok(PROJECT==='ebank-spring-ai-qa' && WEB==='http://localhost:14500' && KC==='http://localhost:28500','Exact isolated candidate required');
    if(command==='--ai-telegram-events')aiTelegramParameters();
  } else ok(/^ebank-academic(?:-[a-z0-9]+)*$/.test(PROJECT||''),'A dedicated academic project name is required');
  for(const url of [WEB,KC]) { const u=new URL(url);ok(u.protocol==='http:'&&u.hostname==='localhost'&&u.pathname==='/','Expected loopback origin'); }
  ok(process.env.EBANK_QA_BASE===WEB+'/' && process.env.EBANK_QA_PROJECT===PROJECT,'Incorrect explicit QA target');
  ok(run('git',['-C',CHECKOUT,'rev-parse','HEAD'])===HEAD,'Incorrect candidate revision');
  ok(Object.values(passwords).every(value=>typeof value==='string' && value.length>=8),'Missing QA credentials');
  exactProjectPort('angular',80,Number(new URL(WEB).port)); exactProjectPort('keycloak',8080,Number(new URL(KC).port));
  const config = await fetch(WEB+'/runtime.config.js',{redirect:'error'});
  ok(config.ok && (await config.text()).includes('keycloakUrl: "'+KC+'"'),'Web config does not target QA Keycloak');
  const discovery = await fetch(ISSUER+'/.well-known/openid-configuration',{redirect:'error'});
  ok(discovery.ok && (await discovery.json()).issuer===ISSUER,'Wrong QA issuer');
  await fs.mkdir(CAPTURE,{recursive:true});
  for(const svc of ['postgres','notification-postgres','kafka']) {
    const id=run('docker',['ps','--filter','label=com.docker.compose.project='+PROJECT,'--filter','label=com.docker.compose.service='+svc,'--format','{{.ID}}']);
    ok(id && !id.includes('\n'),'Expected one dedicated service '+svc);
    const mounts=JSON.parse(run('docker',['inspect','--format','{{json .Mounts}}',id]));
    const owned=mounts.filter(m=>m.Type==='volume'&&m.Name.startsWith(PROJECT+'_'));
    ok(owned.length===1,'Missing scoped durable volume for '+svc);
    if(svc!=='kafka') ok(mounts.length===1,'Unexpected database mount');
    else {
      ok(owned[0].Destination==='/var/lib/kafka/data'&&owned[0].Name===PROJECT+'_kafka-data','Wrong Kafka durable volume');
      const vendor=mounts.filter(m=>!m.Name.startsWith(PROJECT+'_'));
      ok(vendor.length===2&&vendor.every(m=>m.Type==='volume'&&/^[0-9a-f]{64}$/.test(m.Name)&&['/etc/kafka/secrets','/mnt/shared/config'].includes(m.Destination)),'Unexpected Kafka image mounts');
      const allIds=run('docker',['ps','-aq']).split(/\s+/).filter(Boolean);
      const all=run('docker',['inspect','--format','{{json .Mounts}}',...allIds]).split(/\r?\n/).map(line=>({Mounts:JSON.parse(line)}));
      for(const m of vendor)ok(all.filter(c=>c.Mounts?.some(v=>v.Name===m.Name)).length===1,'Kafka anonymous volume shared with another container');
    }
  }
  report('exact candidate, isolated Compose project, loopback ports and QA issuer verified');
}
const heading=(page,name)=>page.getByRole('heading',{name,exact:true});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const link=(page,name)=>page.getByRole('link',{name,exact:true});
const show=locator=>locator.waitFor({state:'visible',timeout:25000});
const screenshot=(page,name)=>page.screenshot({path:path.join(CAPTURE,name+'.png'),animations:'disabled',fullPage:true});
const urlPath=url=>new URL(url).pathname;
async function login(browser,user) {
  const context=await browser.newContext({viewport:{width:1460,height:980}});
  // Only the dedicated local origins are allowed. Do not follow Telegram links here.
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if (url.origin===WEB || url.origin===KC || ['about:','data:','blob:'].includes(url.protocol))
      return route.continue();
    return route.abort('blockedbyclient');
  });
  const page=await context.newPage();
  await page.goto(WEB+'/',{waitUntil:'domcontentloaded'});
  await show(button(page,'Se connecter à E-Bank'));
  const authRequest=page.waitForRequest(r=>r.url().startsWith(ISSUER+'/protocol/openid-connect/auth?'));
  await button(page,'Se connecter à E-Bank').click();
  const auth=new URL((await authRequest).url());
  ok(auth.origin===KC && auth.searchParams.get('response_type')==='code' &&
    auth.searchParams.get('code_challenge_method')==='S256','PKCE request not verified');
  await show(page.locator('#username'));
  await page.locator('#username').fill(user);
  await page.locator('#password').fill(passwords[user]);
  const tokenResponse=page.waitForResponse(r=>r.url()===ISSUER+'/protocol/openid-connect/token' &&
    r.request().method()==='POST' && new URLSearchParams(r.request().postData()||'').get('grant_type')==='authorization_code');
  await page.locator('#kc-login').click();
  const response=await tokenResponse;
  ok(response.status()===200,'QA token exchange failed');
  const {access_token:token}=await response.json();
  ok(typeof token==='string' && token.split('.').length===3,'QA access token absent');
  const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
  const role=user==='conseiller'?'CONSEILLER':'CLIENT';
  ok(claims.iss===ISSUER && claims.preferred_username===user && claims.realm_access?.roles?.includes(role),
    'Only the expected QA demo identity is allowed');
  await show(heading(page,user==='conseiller'?'Pilotage des demandes':'Mes comptes'));
  return {context,page,token};
}
async function api(session,method,endpoint,data,key) {
  ok(endpoint.startsWith('/api/') && new URL(endpoint,WEB).origin===WEB,'Unsafe request endpoint');
  const headers=session?{Authorization:'Bearer '+session.token}:{};
  if(key) headers['Idempotency-Key']=key;
  if(data) headers['Content-Type']='application/json';
  const res=await fetch(WEB+endpoint,{method,headers,body:data?JSON.stringify(data):undefined,redirect:'error'});
  let payload=null;
  try {payload=await res.json();} catch {}
  return {status:res.status,payload};
}
function status(response,expected,message){ok(response.status===expected,message+' (HTTP '+response.status+')');}
async function review(page,amount,months) {
  await page.getByLabel('Montant du crédit en MAD').fill(amount);
  await page.getByLabel('Durée en mois').fill(String(months));
  await button(page,'Afficher le récapitulatif').click();
  await show(heading(page,'Récapitulatif'));
}
async function finishDecision(advisor,reference,action,reason) {
  const row=advisor.page.getByRole('row').filter({hasText:reference});
  await show(row);
  await row.getByRole('button',{name:action,exact:true}).click();
  await show(advisor.page.getByLabel('Motif de la décision (obligatoire)'));
  ok(await button(advisor.page,'Confirmer la décision').isDisabled(),'Empty decision reason should be blocked');
  await advisor.page.getByLabel('Motif de la décision (obligatoire)').fill(reason);
  const response=advisor.page.waitForResponse(r=>r.request().method()==='POST' &&
    /\/api\/advisor\/credits\/[^/]+\/decision$/.test(urlPath(r.url())));
  await button(advisor.page,'Confirmer la décision').click();
  ok((await response).status()===200,'Advisor decision failed');
  await show(row.getByText(reason,{exact:false}));
  ok(await row.getByRole('button').count()===0,'Decided row must not retain decision controls');
}
const topic='ebank.credit.events.v1';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function dock(args,input){return execFileSync('docker',args,{input,encoding:'utf8',windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:120000}).trim();}
function scoped(svc){
 const c=PROJECT+'-'+svc+'-1';
 ok(dock(['inspect','--format','{{index .Config.Labels "com.docker.compose.project"}}',c])===PROJECT,'wrong Compose scope');
 return c;
}
async function until(fn,n,ms=120000){const end=Date.now()+ms;while(Date.now()<end){try{const r=await fn();if(r)return r;}catch{}await sleep(1500);}throw new assert.AssertionError({message:'Timeout: '+n});}
function events(){
 const r=spawnSync('docker',['exec','-e','KAFKA_HEAP_OPTS=-Xms32m -Xmx128m',scoped('kafka'),'/opt/kafka/bin/kafka-console-consumer.sh','--bootstrap-server','localhost:9092','--topic',topic,'--from-beginning','--timeout-ms','3500','--property','print.key=true','--property','key.separator=|'],{encoding:'utf8',windowsHide:true,timeout:30000});
 return (r.stdout||'').split(/\r?\n/).flatMap(l=>{const i=l.indexOf('|');if(i<0)return [];try{return [{key:l.slice(0,i),raw:l.slice(i+1),value:JSON.parse(l.slice(i+1))}];}catch{return [];}});
}
function inspectEvent(e,ref,type,status,channel){
 ok(e.key===ref&&e.value.reference===ref&&e.value.eventType===type&&e.value.status===status&&e.value.channel===channel,'Incorrect event contract');
 ok(/^[0-9a-f-]{36}$/.test(e.value.eventId)&&/^[a-f0-9]{64}$/.test(e.value.ownerKey)&&Number.isFinite(Date.parse(e.value.occurredAt)),'Invalid identity/time');
 ok(Object.keys(e.value).sort().join(',')==='channel,eventId,eventType,occurredAt,ownerKey,reference,status','Unexpected event field');
}
function sql(svc,db,query){return dock(['exec',scoped(svc),'psql','-U',db,'-d',db,'-At','-c',query]);}
function count(ref){ok(/^CR-[0-9A-F-]{36}$/.test(ref),'Bad demo ref');return Number(sql('notification-postgres','ebank_notification',"SELECT count(*) FROM credit_notifications WHERE reference='"+ref+"'"));}
async function notices(s){const r=await api(s,'GET','/api/notifications?limit=100');status(r,200,'Notification API');ok(Array.isArray(r.payload),'Not a list');return r.payload;}
async function showNotice(s,ref,name){
 await s.page.getByRole('button',{name:'Actualiser les notifications',exact:true}).click();
 const row=s.page.locator('.notification-row').filter({hasText:ref});await show(row);ok(await row.count()===1,'Duplicate row');await screenshot(s.page,name);
}
async function kafkaRecovery(browser){
 stage='notification role isolation';
 const amal=await login(browser,'amal'),samir=await login(browser,'samir'),advisor=await login(browser,'conseiller');
 status(await api(null,'GET','/api/notifications'),401,'Anonymous notifications forbidden');
 status(await api(advisor,'GET','/api/notifications'),403,'Advisor notifications forbidden');
 await notices(amal);await notices(samir);
 const consumer=scoped('notification-service'),broker=scoped('kafka');
 let prepared=null,record,created;
 if(resumeAiKafka){
   stage='resume exact existing pending AI credit';
   const owner=exactOwner(amal);
   const history=await api(amal,'GET','/api/credits/page?page=0&size=100');
   status(history,200,'Complete owner history');
   ok(Array.isArray(history.payload?.items)&&history.payload.totalElements===history.payload.items.length,'Full history required to prove uniqueness');
   const candidates=history.payload.items.filter(x=>x.channel==='ANGULAR'&&x.status==='PENDING'&&Number(x.amount)===6543.21&&x.durationMonths===18);
   ok(candidates.length===1,'Exactly one existing PENDING Angular 6543.21/18 credit required; historical final credits excluded');
   record=candidates[0];ok(/^CR-[0-9A-F-]{36}$/.test(record.reference),'Invalid resume reference');
   const where=" WHERE owner_key='"+owner+"' AND channel='ANGULAR' AND status='PENDING' AND amount=6543.21 AND duration_months=18";
   ok(sql('postgres','ebank_credit','SELECT count(*) FROM credit_requests'+where)==='1','Database pending candidate not unique');
   ok(sql('postgres','ebank_credit','SELECT count(*) FROM credit_requests'+where+" AND reference='"+record.reference+"'")==='1','Database owner/reference mismatch');
   const current=await api(amal,'GET','/api/credits/'+record.reference);status(current,200,'Current exact owner credit');
   ok(current.payload.status==='PENDING'&&current.payload.channel==='ANGULAR'&&Number(current.payload.amount)===6543.21&&current.payload.durationMonths===18,'Owner credit changed');
   status(await api(samir,'GET','/api/credits/'+record.reference),404,'Other owner cannot read exact reference');
   await until(()=>dock(['inspect','--format','{{.State.Health.Status}}',broker])==='healthy','broker already recovered',150000);
   const rows=await until(()=>{const a=events().filter(e=>e.value.reference===record.reference);return a.length&&a;},'existing keyed creation',120000);
   ok(rows.length===1,'Exactly one existing broker event required before decision');
   created=rows[0];inspectEvent(created,record.reference,'CREDIT_CREATED','PENDING','ANGULAR');
   ok(created.value.ownerKey===owner,'Creation event owner mismatch');
   ok(sql('postgres','ebank_credit',"SELECT count(*) FROM credit_outbox WHERE reference='"+record.reference+"'")==='1','Exactly one existing outbox event required');
   ok(sql('postgres','ebank_credit',"SELECT count(*) FROM credit_outbox WHERE reference='"+record.reference+"' AND owner_key='"+owner+"' AND event_id='"+created.value.eventId+"' AND event_type='CREDIT_CREATED' AND channel='ANGULAR' AND status='PENDING' AND published_at IS NOT NULL")==='1','Existing published creation mismatch');
   report('Resumed one exact existing owner PENDING Angular credit with single published creation outbox/event; no credit creation or broker phase repeated');
 }else{
  if(command==='--ai-kafka'){
    stage='genuine assistant preparation';
    const sessionId=randomUUID();
    const before=await api(amal,'GET','/api/credits/page?page=0&size=100');
    status(before,200,'Initial owner history');
    const r=await api(amal,'POST','/api/ai/chat',{sessionId,message:'Je souhaite demander un credit de 6543.21 MAD sur 18 mois.'});
    status(r,200,'AI preparation');
    ok(r.payload?.status==='NEEDS_CONFIRMATION'&&r.payload.pending?.operationId,'No genuine pending operation');
    ok(Number(r.payload.pending.amount)===6543.21&&r.payload.pending.durationMonths===18,'Wrong exact draft');
    const unchanged=await api(amal,'GET','/api/credits/page?page=0&size=100');
    status(unchanged,200,'Owner history after prepare');
    ok(unchanged.payload.totalElements===before.payload.totalElements,'Preparation wrote a credit');
    prepared={sessionId,operationId:r.payload.pending.operationId};
    report('Genuine Spring AI preparation: exact amount/duration, zero writes before confirmation');
  }
  stage='broker outage outbox durability';dock(['stop','--timeout','20',broker]);
  try{
   if(prepared){
    const r=await api(amal,'POST','/api/ai/confirm',prepared);status(r,200,'Explicit AI confirmation during broker outage');
    ok(r.payload?.status==='CONFIRMED'&&r.payload.data?.reference,'AI confirmation failed');
    record=r.payload.data;
    ok(/^CR-[0-9A-F-]{36}$/.test(record.reference),'Invalid generated reference');
    const again=await api(amal,'POST','/api/ai/confirm',prepared);status(again,200,'Exact AI confirmation replay');
    ok(again.payload?.status==='CONFIRMED'&&again.payload.data?.reference===record.reference,'Replay changed reference');
    ok(sql('postgres','ebank_credit',"SELECT count(*) FROM credit_requests WHERE reference='"+record.reference+"'")==='1','Credit duplicated');
    report('Explicit confirmation and replay produce exactly one credit');
   } else {
    const r=await api(amal,'POST','/api/credits',{amount:'6543.21',durationMonths:18},randomUUID());status(r,201,'Create during broker outage');record=r.payload;
   }
   status(await api(amal,'GET','/api/credits/'+record.reference),200,'Committed credit');
   ok(sql('postgres','ebank_credit',"SELECT count(*) FROM credit_outbox WHERE reference='"+record.reference+"' AND published_at IS NULL")==='1','Pending outbox missing');
   report('Broker stopped: credit committed and outbox event pending');
  }finally{dock(['start',broker]);}
  stage='outbox recovery';
  await until(()=>dock(['inspect','--format','{{.State.Health.Status}}',broker])==='healthy','broker healthy',150000);
  created=await until(()=>events().find(e=>e.value.reference===record.reference&&e.value.eventType==='CREDIT_CREATED'),'creation published',180000);
  inspectEvent(created,record.reference,'CREDIT_CREATED','PENDING','ANGULAR');
  report('Broker recovery: creation published with reference key');
 }
 ok(count(record.reference)===0,'Creation generated notification');
 stage='stop consumer before decision';dock(['stop','--timeout','20',consumer]);let decision;
 try{
  await advisor.page.reload({waitUntil:'domcontentloaded'});
  await show(advisor.page.locator('.bank-shell.signed-in'));
  await show(heading(advisor.page,'Pilotage des demandes'));
  await show(advisor.page.getByRole('row').filter({hasText:record.reference}));
  await recordScreen(advisor.page,'Décision réelle pendant arrêt du consommateur',()=>finishDecision(advisor,record.reference,'Accepter','Dossier fictif de récupération Kafka.'));
  await screenshot(advisor.page,'final-01-decision-consumer-stopped');
  decision=await until(()=>events().find(e=>e.value.reference===record.reference&&e.value.eventType==='CREDIT_DECIDED'),'decision durable',120000);
  inspectEvent(decision,record.reference,'CREDIT_DECIDED','ACCEPTED','ANGULAR');
  ok(created.value.eventId!==decision.value.eventId&&count(record.reference)===0,'Event identity or premature notification');
  report('Consumer stopped: decision persisted and Kafka event durable, zero notifications');
 }finally{dock(['start',consumer]);}
 stage='consumer recovery';
 await until(async()=>(await notices(amal)).some(n=>n.reference===record.reference&&n.status==='ACCEPTED'),'notification recovered',120000);
 ok(count(record.reference)===1,'Wrong notification count');
 await recordScreen(amal.page,'Notification propriétaire récupérée après reprise',()=>showNotice(amal,record.reference,'final-02-notification-recovered'));
 ok((await notices(samir)).every(n=>n.reference!==record.reference),'Cross-owner leak');
 await samir.page.getByRole('button',{name:'Actualiser les notifications',exact:true}).click();
 await until(async()=>!(await samir.page.getByText('Chargement des notifications.',{exact:true}).count()),'second client refreshed');
 ok(await samir.page.locator('.notification-row').filter({hasText:record.reference}).count()===0,'Cross-owner UI leak');
 await screenshot(samir.page,'final-03-other-customer-no-notification');
 report('Owner notification recovered; other customer cannot read it');
 stage='identical Kafka replay';
 const before=events().filter(e=>e.value.eventId===decision.value.eventId).length;
 dock(['exec','-i','-e','KAFKA_HEAP_OPTS=-Xms32m -Xmx128m',broker,'/opt/kafka/bin/kafka-console-producer.sh','--bootstrap-server','localhost:9092','--topic',topic,'--property','parse.key=true','--property','key.separator=|','--producer-property','acks=all'],decision.key+'|'+decision.raw+'\n');
 await until(()=>events().filter(e=>e.value.eventId===decision.value.eventId).length===before+1,'replay broker record',90000);
 await until(()=>{const rows=dock(['exec','-e','KAFKA_HEAP_OPTS=-Xms32m -Xmx128m',broker,'/opt/kafka/bin/kafka-consumer-groups.sh','--bootstrap-server','localhost:9092','--describe','--group','ebank-notification-v1']).split(/\r?\n/).filter(l=>l.includes(topic));return rows.length>0&&rows.every(l=>l.trim().split(/\s+/)[5]==='0');},'consumer lag zero',90000);
 ok(count(record.reference)===1&&(await notices(amal)).filter(n=>n.reference===record.reference).length===1,'Duplicate notification');
 await recordScreen(amal.page,'Rejeu Kafka : notification unique',()=>showNotice(amal,record.reference,'final-04-identical-replay-no-duplicate'));
 report('Exact replay on broker, group lag zero, one notification in DB/API/UI');
 stage='notification DB/service persistence';
 const fingerprint="SELECT md5(coalesce(string_agg(row_to_json(r)::text,'|' ORDER BY row_to_json(r)::text),'')) FROM credit_notifications r";
 const hash=sql('notification-postgres','ebank_notification',fingerprint);
 dock(['restart',scoped('notification-postgres'),consumer]);
 await until(async()=>(await notices(amal)).some(n=>n.reference===record.reference),'notification after restart');
 ok(sql('notification-postgres','ebank_notification',fingerprint)===hash,'Notification fingerprint changed');
 await amal.page.reload({waitUntil:'domcontentloaded'}); await show(amal.page.locator('.notification-row').filter({hasText:record.reference}));
 await recordScreen(amal.page,'Notification conservée après redémarrage',()=>showNotice(amal,record.reference,'final-06-notification-persisted'));
 report('Notification DB and service restarted, fingerprint unchanged');
 if(command==='--ai-kafka'){
   stage='credit PostgreSQL persistence';
   const query="SELECT md5(coalesce(string_agg(row_to_json(r)::text,'|' ORDER BY row_to_json(r)::text),'')) FROM credit_requests r";
   const hash=sql('postgres','ebank_credit',query);
   dock(['restart',scoped('postgres'),scoped('credit-service')]);
   await until(async()=>{const result=await api(amal,'GET','/api/credits/'+record.reference);return result.status===200&&result.payload?.status==='ACCEPTED';},'credit after restart',180000);
   ok(sql('postgres','ebank_credit',query)===hash,'Credit database fingerprint changed');
   report('Credit PostgreSQL and service restarted, same canonical fingerprint and accepted reference');
 }

}
// Resume only a previously replayed, exact accepted QA credit; never issue another
// financial write or replay. The operator supplies the private reference in the environment.
async function read503(session,endpoint,timeout=90000) {
 const end=Date.now()+timeout, transient={};
 while(Date.now()<end){
   const result=await api(session,'GET',endpoint);
   if(![500,502,503,504].includes(result.status)){
     status(result,200,'Read-only resume endpoint');
     if(Object.keys(transient).length) report('Bounded read-only readiness recovered after '+JSON.stringify(transient));
     return result.payload;
   }
   transient[result.status]=(transient[result.status]||0)+1;
   await sleep(1500);
 }
 throw new assert.AssertionError({message:'Read-only readiness timeout after transient gateway 5xx'});
}
async function verifyResumeNotificationUi(session,ref,name,timeout=90000){
 const page=session.page,end=Date.now()+timeout;
 await show(page.locator('.bank-shell.signed-in'));await show(heading(page,'Mes comptes'));
 while(Date.now()<end){
   const response=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).origin===WEB&&urlPath(r.url())==='/api/notifications',{timeout:25000});
   await button(page,'Actualiser les notifications').click();
   const statusCode=(await response).status();
   if([500,502,503,504].includes(statusCode)){await sleep(1500);continue;}
   ok(statusCode===200,'Owner notification UI read failed');
   const row=page.locator('.notification-row').filter({hasText:ref});
   await show(row);ok(await row.count()===1,'Owner notification UI not unique');
   await screenshot(page,name);return;
 }
 throw new assert.AssertionError({message:'Owner notification UI read-only readiness timeout'});
}
async function afterReplayRecovery(browser){
 stage='exact accepted owner credit after existing replay';
 ok(resumeAfterReplay&&!resumeAiKafka,'Explicit after-replay resume required');
 const ref=resumeReference;
 const amal=await login(browser,'amal'),samir=await login(browser,'samir');
 const owner=exactOwner(amal);
 const history=await read503(amal,'/api/credits/page?page=0&size=100');
 ok(Array.isArray(history.items)&&history.totalElements===history.items.length,'Complete owner history required');
 const matches=history.items.filter(x=>x.reference===ref);
 ok(matches.length===1&&matches[0].status==='ACCEPTED'&&matches[0].channel==='ANGULAR'&&Number(matches[0].amount)===6543.21&&matches[0].durationMonths===18,'Exact accepted QA credit not found or incompatible');
 const exact=await read503(amal,'/api/credits/'+ref);
 ok(exact.reference===ref&&exact.status==='ACCEPTED'&&exact.channel==='ANGULAR'&&Number(exact.amount)===6543.21&&exact.durationMonths===18,'Owner exact credit mismatch');
 status(await api(samir,'GET','/api/credits/'+ref),404,'Other owner denied');
 const creditWhere=" WHERE reference='"+ref+"' AND owner_key='"+owner+"' AND status='ACCEPTED' AND channel='ANGULAR' AND amount=6543.21 AND duration_months=18";
 ok(sql('postgres','ebank_credit','SELECT count(*) FROM credit_requests'+creditWhere)==='1','Exact unique database credit required');
 const broker=scoped('kafka'),consumer=scoped('notification-service');
 await until(()=>dock(['inspect','--format','{{.State.Health.Status}}',broker])==='healthy','broker healthy',150000);
 const rows=await until(()=>{
   const a=events().filter(e=>e.value.reference===ref);
   return a.some(e=>e.value.eventType==='CREDIT_CREATED')&&a.filter(e=>e.value.eventType==='CREDIT_DECIDED').length>=2?a:false;
 },'EXISTING_REPLAY_NOT_PROVEN: at least two existing decision records required; no event was replayed',120000);
 const creations=rows.filter(e=>e.value.eventType==='CREDIT_CREATED'),decisions=rows.filter(e=>e.value.eventType==='CREDIT_DECIDED');
 ok(creations.length>=1&&decisions.length>=2&&rows.length===creations.length+decisions.length,'Expected existing creation and duplicated decision only');
 const c=creations[0],d=decisions[0];
 for(const e of creations){inspectEvent(e,ref,'CREDIT_CREATED','PENDING','ANGULAR');ok(e.value.ownerKey===owner&&e.value.eventId===c.value.eventId&&e.key===c.key&&e.raw===c.raw,'Conflicting creation payload');}
 for(const e of decisions){inspectEvent(e,ref,'CREDIT_DECIDED','ACCEPTED','ANGULAR');ok(e.value.ownerKey===owner&&e.value.eventId===d.value.eventId&&e.key===d.key&&e.raw===d.raw,'Existing decision duplicate not byte-identical');}
 ok(c.value.eventId!==d.value.eventId,'Creation and decision event IDs must differ');
 const outboxWhere=" WHERE reference='"+ref+"' AND owner_key='"+owner+"' AND channel='ANGULAR' AND published_at IS NOT NULL";
 ok(sql('postgres','ebank_credit',"SELECT count(*) FROM credit_outbox WHERE reference='"+ref+"'")==='2','Exactly two unique outbox records required');
 ok(sql('postgres','ebank_credit','SELECT count(*) FROM credit_outbox'+outboxWhere+" AND event_type='CREDIT_CREATED' AND event_id='"+c.value.eventId+"' AND status='PENDING'")==='1','Creation outbox mismatch');
 ok(sql('postgres','ebank_credit','SELECT count(*) FROM credit_outbox'+outboxWhere+" AND event_type='CREDIT_DECIDED' AND event_id='"+d.value.eventId+"' AND status='ACCEPTED'")==='1','Decision outbox mismatch');
 report('Exact existing accepted owner credit and two published outbox events verified; existing byte-identical Kafka decision duplicate proven without new replay');
 stage='existing replay consumer lag and owner notification';
 await until(()=>{const rows=dock(['exec','-e','KAFKA_HEAP_OPTS=-Xms32m -Xmx128m',broker,'/opt/kafka/bin/kafka-consumer-groups.sh','--bootstrap-server','localhost:9092','--describe','--group','ebank-notification-v1']).split(/\r?\n/).filter(l=>l.includes(topic));return rows.length>0&&rows.every(l=>l.trim().split(/\s+/)[5]==='0');},'existing replay consumer lag zero',90000);
 const assertNotice=async()=>{
   const mine=await read503(amal,'/api/notifications?limit=100');
   const own=mine.filter(n=>n.reference===ref);
   ok(own.length===1&&own[0].status==='ACCEPTED'&&own[0].channel==='ANGULAR','Owner API notification not unique or mismatched');
   const other=await read503(samir,'/api/notifications?limit=100');
   ok(other.every(n=>n.reference!==ref),'Other owner notification leak');
   ok(count(ref)===1&&sql('notification-postgres','ebank_notification',"SELECT count(*) FROM credit_notifications WHERE reference='"+ref+"' AND owner_key='"+owner+"' AND event_id='"+d.value.eventId+"' AND channel='ANGULAR' AND status='ACCEPTED'")==='1','Exact persisted notification mismatch');
 };
 await assertNotice();
 await recordScreen(amal.page,'Rejeu déjà effectué : notification propriétaire unique',()=>verifyResumeNotificationUi(amal,ref,'resume-replay-unique'));
 report('Existing replay lag zero, exactly one PostgreSQL/API/UI notification and Samir isolation');
 stage='notification PostgreSQL and service persistence after prior replay';
 const notifyFingerprint="SELECT md5(coalesce(string_agg(row_to_json(r)::text,'|' ORDER BY row_to_json(r)::text),'')) FROM credit_notifications r";
 const notifyHash=sql('notification-postgres','ebank_notification',notifyFingerprint);
 dock(['restart',scoped('notification-postgres'),consumer]);
 await read503(amal,'/api/notifications?limit=100',120000);
 await assertNotice();
 ok(sql('notification-postgres','ebank_notification',notifyFingerprint)===notifyHash,'Notification fingerprint changed after restart');
 await amal.page.reload({waitUntil:'domcontentloaded'});
 await show(amal.page.locator('.bank-shell.signed-in'));await show(heading(amal.page,'Mes comptes'));
 await recordScreen(amal.page,'Notification unique conservée après redémarrage',()=>verifyResumeNotificationUi(amal,ref,'resume-notification-persisted'));
 report('Notification PostgreSQL and service restarted, identical fingerprint and owner notification');
 stage='credit PostgreSQL and service persistence after prior replay';
 const creditFingerprint="SELECT md5(coalesce(string_agg(row_to_json(r)::text,'|' ORDER BY row_to_json(r)::text),'')) FROM credit_requests r";
 const creditHash=sql('postgres','ebank_credit',creditFingerprint);
 dock(['restart',scoped('postgres'),scoped('credit-service')]);
 const after=await read503(amal,'/api/credits/'+ref,180000);
 ok(after.reference===ref&&after.status==='ACCEPTED'&&after.channel==='ANGULAR'&&Number(after.amount)===6543.21&&after.durationMonths===18,'Exact credit did not persist');
 ok(sql('postgres','ebank_credit',creditFingerprint)===creditHash,'Credit fingerprint changed after restart');
 await assertNotice();
 await recordScreen(amal.page,'Crédit accepté conservé après redémarrage',async()=>{
   await link(amal.page,'Mes crédits').click();await show(heading(amal.page,'Historique de mes demandes'));
   const row=amal.page.getByRole('row').filter({hasText:ref});await show(row.getByText('Acceptée',{exact:true}));ok(await row.count()===1,'Persisted owner UI credit not unique');
 });
 report('Credit PostgreSQL and service restarted, identical fingerprint and accepted owner credit; no credit submission or extra replay');
}
// Only after the owner has actually confirmed the matching request in the external QA bot.
// Never creates a credit, submits Telegram content, or assumes a message was delivered.
function aiTelegramParameters(){
  ok(process.env.EBANK_QA_TELEGRAM_CONFIRMED==='true','Require explicit operator confirmation of actual Telegram request');
  ok(process.argv.length===6,'Usage: --ai-telegram-events <amount> <months> <ACCEPTED|REJECTED>');
  const [amount,months,status]=process.argv.slice(3);
  ok((amount==='2678.53'&&months==='30'&&status==='ACCEPTED')||
     (amount==='3791.62'&&months==='6'&&status==='REJECTED'),'Only approved fictional Telegram test combinations');
  return {amount,months:Number(months),status};
}
function exactOwner(session){
  const claims=JSON.parse(Buffer.from(session.token.split('.')[1],'base64url').toString('utf8'));
  ok(claims.iss===ISSUER&&claims.preferred_username==='amal'&&typeof claims.sub==='string'&&claims.sub.length>0,'Expected verified Amal QA identity');
  return createHash('sha256').update(claims.iss+'\0'+claims.sub,'utf8').digest('hex');
}
async function aiTelegramEvents(browser){
  stage='existing externally confirmed Telegram request';
  const expected=aiTelegramParameters();
  const amal=await login(browser,'amal'),samir=await login(browser,'samir');
  const owner=exactOwner(amal);
  const history=await api(amal,'GET','/api/credits/page?page=0&size=100');
  status(history,200,'Owner history');
  ok(Array.isArray(history.payload?.items)&&history.payload.totalElements===history.payload.items.length,
     'Full owner history required for exact uniqueness check');
  const angular=history.payload.items.find(x=>x.channel==='ANGULAR'&&/^CR-[0-9A-F-]{36}$/.test(x.reference));
  ok(angular&&sql('postgres','ebank_credit',"SELECT count(*) FROM credit_requests WHERE reference='"+angular.reference+"' AND owner_key='"+owner+"' AND channel='ANGULAR'")==='1','Same fictional Amal must have an existing owner-scoped Angular credit');
  const found=history.payload.items.filter(x=>x.channel==='TELEGRAM'&&Number(x.amount)===Number(expected.amount)&&x.durationMonths===expected.months);
  ok(found.length===1,'Expected exactly one existing matching real Telegram request; do not create or repeat one here');
  const credit=found[0],ref=credit.reference;
  ok(/^CR-[0-9A-F-]{36}$/.test(ref),'Invalid reference');
  ok(credit.status==='PENDING','OUTAGE_NOT_EXECUTED: matching credit is already terminal; no decision or restart performed');
  const exactDb=" WHERE owner_key='"+owner+"' AND channel='TELEGRAM' AND amount="+expected.amount+" AND duration_months="+expected.months;
  ok(sql('postgres','ebank_credit','SELECT count(*) FROM credit_requests'+exactDb)==='1','Matching database request must be unique');
  ok(sql('postgres','ebank_credit','SELECT count(*) FROM credit_requests'+exactDb+" AND reference='"+ref+"'")==='1','Reference does not match owner-scoped database record');
  const other=await api(samir,'GET','/api/credits/page?page=0&size=100');status(other,200,'Other owner history');
  ok(other.payload.items.every(x=>x.reference!==ref),'Cross-owner history leak');
  status(await api(samir,'GET','/api/credits/'+ref),404,'Other owner cannot read exact reference');
  await recordScreen(amal.page,'Demande Telegram existante dans l’historique du client',async()=>{
     await link(amal.page,'Mes crédits').click();
     await show(heading(amal.page,'Historique de mes demandes'));
     const row=amal.page.getByRole('row').filter({hasText:ref});await show(row);ok(await row.count()===1,'Duplicate owner UI credit');
  });
  // A valid externally created credit must have a creation event before we decide it.
  const created=await until(()=>events().find(e=>e.value.reference===ref&&e.value.eventType==='CREDIT_CREATED'),'existing Telegram creation event',120000);
  inspectEvent(created,ref,'CREDIT_CREATED','PENDING','TELEGRAM');
  ok(created.value.ownerKey===owner,'Creation event owner mismatch');
  await until(()=>sql('postgres','ebank_credit',"SELECT count(*) FROM credit_outbox WHERE reference='"+ref+"' AND event_type='CREDIT_CREATED' AND event_id='"+created.value.eventId+"' AND owner_key='"+owner+"' AND channel='TELEGRAM' AND status='PENDING' AND published_at IS NOT NULL")==='1','creation outbox publication',90000);
  report('Existing external Telegram credit unique in owner API, PostgreSQL, UI and Kafka creation outbox');

  stage='initial consumer and notification checks';
  const consumer=scoped('notification-service'),broker=scoped('kafka');
  ok(dock(['inspect','--format','{{.State.Running}}',consumer])==='true','QA notification consumer must initially be running');
  ok(count(ref)===0&&(await notices(amal)).every(n=>n.reference!==ref),'Existing pending credit must have zero notifications');
  ok(sql('postgres','ebank_credit',"SELECT count(*) FROM credit_outbox WHERE reference='"+ref+"'")==='1','Only creation outbox event may exist before decision');
  const advisor=await login(browser,'conseiller');
  const beforeStats=await api(advisor,'GET','/api/advisor/stats');status(beforeStats,200,'Initial adviser statistics');
  ok(['pending','accepted','rejected'].every(k=>Number.isInteger(beforeStats.payload[k])&&beforeStats.payload[k]>=0)&&beforeStats.payload.pending>0,'Invalid initial stats');
  await show(advisor.page.getByRole('row').filter({hasText:ref}));
  const action=expected.status==='ACCEPTED'?'Accepter':'Refuser';
  const reason=expected.status==='ACCEPTED'?'Dossier fictif Telegram QA accepté.':'Dossier fictif Telegram QA refusé.';
  const wantedText=expected.status==='ACCEPTED'?'Acceptée':'Refusée';
  let d;
  stage='Telegram decision while QA notification consumer stopped';
  try{
    dock(['stop','--timeout','20',consumer]);
    ok(dock(['inspect','--format','{{.State.Running}}',consumer])==='false','QA notification consumer did not stop');
    await recordScreen(advisor.page,'Décision conseiller Telegram, consommateur de notifications arrêté',async()=>{
      await finishDecision(advisor,ref,action,reason);
      const wanted={pending:beforeStats.payload.pending-1,accepted:beforeStats.payload.accepted+(expected.status==='ACCEPTED'?1:0),rejected:beforeStats.payload.rejected+(expected.status==='REJECTED'?1:0)};
      await until(async()=>{
        const result=await api(advisor,'GET','/api/advisor/stats');
        return result.status===200&&Object.keys(wanted).every(k=>result.payload[k]===wanted[k]);
      },'adviser stats delta',45000);
      for(const [key,label] of Object.entries({pending:'Demandes en attente',accepted:'Demandes acceptées',rejected:'Demandes refusées'})){
        const card=advisor.page.locator('.stats-grid .stat').filter({has:heading(advisor.page,label)});
        await until(async()=>Number((await card.locator('p').innerText()).trim())===wanted[key],'updated adviser indicator',45000);
      }
    });
    const final=await api(amal,'GET','/api/credits/'+ref);status(final,200,'Owner final credit while consumer stopped');
    ok(final.payload.reference===ref&&final.payload.status===expected.status&&final.payload.channel==='TELEGRAM'&&
        Number(final.payload.amount)===Number(expected.amount)&&final.payload.durationMonths===expected.months,'Final credit changed identity or values');
    ok(typeof final.payload.decisionReason==='string'&&final.payload.decisionReason.trim().length>0,'Final reason missing');
    ok(sql('postgres','ebank_credit','SELECT count(*) FROM credit_requests'+exactDb+" AND reference='"+ref+"' AND status='"+expected.status+"'")==='1','Final database credit mismatch');
    await recordScreen(amal.page,'Statut client mis à jour avant reprise des notifications',async()=>{
      await button(amal.page,'Actualiser').click();
      const row=amal.page.getByRole('row').filter({hasText:ref});
      await show(row.getByText(wantedText,{exact:true}));
      ok(await row.count()===1,'Owner UI credit not unique');
    });
    stage='Telegram durable event while consumer stopped';
    const rows=await until(()=>{const a=events().filter(e=>e.value.reference===ref);return a.some(e=>e.value.eventType==='CREDIT_CREATED')&&a.some(e=>e.value.eventType==='CREDIT_DECIDED')&&a;},'Telegram creation and decision events',120000);
    const creations=rows.filter(e=>e.value.eventType==='CREDIT_CREATED'),decisions=rows.filter(e=>e.value.eventType==='CREDIT_DECIDED');
    ok(creations.length>0&&decisions.length>0&&rows.length===creations.length+decisions.length,'Unexpected event type for credit');
    const c=creations[0];d=decisions[0];
    for(const e of creations){inspectEvent(e,ref,'CREDIT_CREATED','PENDING','TELEGRAM');ok(e.value.eventId===c.value.eventId&&e.raw===c.raw&&e.value.ownerKey===owner,'Conflicting creation replay or owner');}
    for(const e of decisions){inspectEvent(e,ref,'CREDIT_DECIDED',expected.status,'TELEGRAM');ok(e.value.eventId===d.value.eventId&&e.raw===d.raw&&e.value.ownerKey===owner,'Conflicting decision replay or owner');}
    ok(c.value.eventId!==d.value.eventId&&c.value.eventId===created.value.eventId,'Creation and decision must have distinct stable event IDs');
    await until(()=>sql('postgres','ebank_credit',"SELECT count(*) FROM credit_outbox WHERE reference='"+ref+"' AND owner_key='"+owner+"' AND channel='TELEGRAM' AND published_at IS NOT NULL")==='2','two owner outbox publications',90000);
    ok(sql('postgres','ebank_credit',"SELECT count(*) FROM credit_outbox WHERE reference='"+ref+"' AND event_type='CREDIT_DECIDED' AND event_id='"+d.value.eventId+"' AND owner_key='"+owner+"' AND channel='TELEGRAM' AND status='"+expected.status+"' AND published_at IS NOT NULL")==='1','Decision outbox record mismatch');
    ok(dock(['inspect','--format','{{.State.Running}}',consumer])==='false'&&count(ref)===0,'Consumer not stopped or notification persisted prematurely');
    report('QA consumer stopped: actual Telegram adviser decision, updated KPI/client status, durable keyed decision event and zero notifications');
  }finally{
    dock(['start',consumer]);
  }

  stage='owner-only Telegram decision notification';
  await until(async()=>(await notices(amal)).some(n=>n.reference===ref&&n.status===expected.status&&n.channel==='TELEGRAM'),'Telegram owner notification',120000);
  const mine=(await notices(amal)).filter(n=>n.reference===ref);
  ok(mine.length===1&&mine[0].status===expected.status&&mine[0].channel==='TELEGRAM','Invalid/duplicate owner API notification');
  ok(count(ref)===1&&sql('notification-postgres','ebank_notification',"SELECT count(*) FROM credit_notifications WHERE reference='"+ref+"' AND owner_key='"+owner+"' AND event_id='"+d.value.eventId+"' AND channel='TELEGRAM' AND status='"+expected.status+"'")==='1','Notification database identity/count mismatch');
  ok((await notices(samir)).every(n=>n.reference!==ref),'Cross-owner notification API leak');
  await link(amal.page,'Mes comptes').click();await show(heading(amal.page,'Mes comptes'));
  await recordScreen(amal.page,'Notification Telegram réelle, propriétaire uniquement',()=>showNotice(amal,ref,'ai-telegram-owner-notification'));
  await samir.page.getByRole('button',{name:'Actualiser les notifications',exact:true}).click();
  await until(async()=>!(await samir.page.getByText('Chargement des notifications.',{exact:true}).count()),'Other customer notifications ready');
  ok(await samir.page.locator('.notification-row').filter({hasText:ref}).count()===0,'Cross-owner notification UI leak');
  report('Owner-only Telegram decision notification: exactly one PostgreSQL/API/UI record; Samir isolated');
  stage='exact Telegram decision event replay';
  const beforeReplay=events().filter(e=>e.value.eventId===d.value.eventId).length;
  ok(beforeReplay>=1,'Cannot replay missing durable event');
  dock(['exec','-i','-e','KAFKA_HEAP_OPTS=-Xms32m -Xmx128m',broker,'/opt/kafka/bin/kafka-console-producer.sh','--bootstrap-server','localhost:9092','--topic',topic,'--property','parse.key=true','--property','key.separator=|','--producer-property','acks=all'],d.key+'|'+d.raw+'\n');
  await until(()=>events().filter(e=>e.value.eventId===d.value.eventId).length===beforeReplay+1,'exact Telegram replay broker record',90000);
  await until(()=>{const rows=dock(['exec','-e','KAFKA_HEAP_OPTS=-Xms32m -Xmx128m',broker,'/opt/kafka/bin/kafka-consumer-groups.sh','--bootstrap-server','localhost:9092','--describe','--group','ebank-notification-v1']).split(/\r?\n/).filter(l=>l.includes(topic));return rows.length>0&&rows.every(l=>l.trim().split(/\s+/)[5]==='0');},'Telegram replay consumer lag zero',90000);
  ok(count(ref)===1&&(await notices(amal)).filter(n=>n.reference===ref&&n.status===expected.status&&n.channel==='TELEGRAM').length===1,'Replay must leave one owner DB/API notification');
  ok((await notices(samir)).every(n=>n.reference!==ref),'Cross-owner replay leak');
  await recordScreen(amal.page,'Rejeu exact Kafka Telegram : notification unique',()=>showNotice(amal,ref,'ai-telegram-replay-unique'));
  report('Exact Telegram decision event replay, consumer lag zero, one owner notification in PostgreSQL/API/UI');

}
async function telegramEvents(browser){
 stage='real Telegram event and notification';
 const amal=await login(browser,'amal'),samir=await login(browser,'samir');
 const r=await api(amal,'GET','/api/credits/page?page=0&size=100');status(r,200,'Owner history');
 const found=r.payload.items.filter(x=>x.channel==='TELEGRAM'&&x.status==='REJECTED'&&Number(x.amount)===5432&&x.durationMonths===10);
 ok(found.length===1,'Expected single real Telegram request');
 const ref=found[0].reference;
 const rows=await until(()=>{const a=events().filter(e=>e.value.reference===ref);return a.some(e=>e.value.eventType==='CREDIT_CREATED')&&a.some(e=>e.value.eventType==='CREDIT_DECIDED')&&a;},'Telegram events',90000);
 const c=rows.find(e=>e.value.eventType==='CREDIT_CREATED'),d=rows.find(e=>e.value.eventType==='CREDIT_DECIDED');
 inspectEvent(c,ref,'CREDIT_CREATED','PENDING','TELEGRAM');inspectEvent(d,ref,'CREDIT_DECIDED','REJECTED','TELEGRAM');
 ok(c.value.eventId!==d.value.eventId&&c.value.ownerKey===d.value.ownerKey,'Telegram event identity');
 await until(async()=>(await notices(amal)).some(n=>n.reference===ref&&n.status==='REJECTED'&&n.channel==='TELEGRAM'),'Telegram notification');
 ok(count(ref)===1&&(await notices(samir)).every(n=>n.reference!==ref),'Telegram notification count/isolation');
 await recordScreen(amal.page,'Notification Telegram propriétaire',()=>showNotice(amal,ref,'final-05-telegram-notification'));
 report('Real Telegram creation + decision events, owner-only refusal notification');
}



async function main(){
 await preflight();
 ok(['--kafka','--ai-kafka','--telegram-events','--ai-telegram-events'].includes(command),'Unsupported QA mode');
 const browser=await chromium.launch({executablePath:process.env.EBANK_CHROMIUM||undefined,headless:true,chromiumSandbox:false});
 try{
   if(resumeAfterReplay)await afterReplayRecovery(browser);
   else if(command==='--kafka'||command==='--ai-kafka')await kafkaRecovery(browser);
   else if(command==='--ai-telegram-events')await aiTelegramEvents(browser);
   else await telegramEvents(browser);
 }finally{await browser.close();}
}
main().catch(e=>{console.error('FAIL QA stage: '+stage+' ('+(e?.name||'Error')+')'+(e instanceof assert.AssertionError?': '+e.message:''));process.exitCode=1;});
