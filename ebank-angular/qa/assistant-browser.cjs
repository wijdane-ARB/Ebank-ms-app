/* Live browser QA for the isolated Spring AI E-Bank stack. No model or banking mocks. */
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const fs=require('node:fs/promises');
const {resolve,join}=require('node:path');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const web=new URL(process.env.EBANK_QA_BASE||'http://localhost:14500');
const kc=new URL(process.env.EBANK_QA_KEYCLOAK||'http://localhost:28500');
if(process.env.EBANK_QA_DEMO!=='true'||process.env.EBANK_QA_PROJECT!=='ebank-spring-ai-qa')
  throw Error('Only the isolated ebank-spring-ai-qa demonstration is allowed.');
for(const [u,port] of [[web,'14500'],[kc,'28500']])
  if(u.origin!=='http://localhost:'+port||u.pathname!=='/'||u.username||u.password||u.search||u.hash) throw Error('Unexpected isolated loopback origin.');
if((process.env.EBANK_AI_PROVIDER||'').toLowerCase()!=='ollama'||process.env.EBANK_AI_EXTERNAL_AUTHORIZED==='true')
  throw Error('Live QA requires local Ollama; no external inference.');
const password={
  amal:process.env.EBANK_AMAL_PASSWORD,
  samir:process.env.EBANK_SAMIR_PASSWORD,
  conseiller:process.env.EBANK_CONSEILLER_PASSWORD,
  gestionnaire:process.env.EBANK_GESTIONNAIRE_PASSWORD,
};
if(Object.values(password).some(x=>!x)) throw Error('Provide isolated fictional fixture passwords privately.');
const captureDir=resolve(process.env.EBANK_SCREENSHOTS||'.qa-screenshots/assistant');
const mode=process.env.EBANK_QA_AI_CASE||'all';
const wants=(name)=>mode==='all'||mode===name;
if(!['all','client-security','client-reads','staff','outage','notification-focused'].includes(mode)) throw Error('Unknown QA case.');
const recording=process.env.EBANK_QA_RECORD==='true';
const recordSegments=[];
let segmentSerial=0,failures=0;
const visible=l=>l.waitFor({state:'visible',timeout:120000});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const pathOf=url=>new URL(url).pathname;
const check=name=>console.log('PASS '+name);
const screenshot=(p,name)=>p.screenshot({path:join(captureDir,name+'.png'),animations:'disabled',fullPage:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const safelyRecord=async(page,label,fn)=>{
  if(!recording)return fn();
  // Start only AFTER login. Do not record credential forms, browser chrome,
  // authorization URLs, token exchanges or unrelated windows.
  const id=String(++segmentSerial).padStart(2,'0'),dir=join(captureDir,'screen-recording',id);
  await fs.mkdir(dir,{recursive:true});
  const cdp=await page.context().newCDPSession(page);
  const frames=[],writes=[];
  let active=true,serial=0;
  const start=Date.now();
  const save=(bytes)=>{
    if(!active)return;
    const file=String(++serial).padStart(6,'0')+'.jpg';
    frames.push({file,timeMs:Date.now()-start});
    writes.push(fs.writeFile(join(dir,file),bytes));
  };
  const onFrame=e=>{void cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});save(Buffer.from(e.data,'base64'));};
  cdp.on('Page.screencastFrame',onFrame);
  let passed=false;
  try{
    save(await page.screenshot({type:'jpeg',quality:86}));
    await cdp.send('Page.startScreencast',{format:'jpeg',quality:83,maxWidth:1440,maxHeight:950,everyNthFrame:1});
    await wait(500);
    const value=await fn();
    await wait(1000);
    save(await page.screenshot({type:'jpeg',quality:86}));
    passed=true;
    return value;
  }finally{
    active=false;
    await cdp.send('Page.stopScreencast').catch(()=>{});
    await cdp.detach().catch(()=>{});
    await Promise.all(writes);
    recordSegments.push({id,label,passed,frames,durationMs:Date.now()-start});
    await fs.writeFile(join(captureDir,'screen-recording','segments.json'),JSON.stringify(recordSegments,null,2));
  }
};
function cents(raw){
  const s=String(raw);
  assert.match(s,/^-?\d+(\.\d{1,2})?$/,'A banking balance must be a fixed decimal');
  let [i,f='']=s.replace(/^-/,'').split('.');
  return (s.startsWith('-')?-1n:1n)*(BigInt(i)*100n+BigInt((f+'00').slice(0,2)));
}
const sumBalance=rows=>rows.reduce((sum,row)=>sum+cents(row.balance),0n);
function verifyProject(){
  const read=(args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}).trim();
  const project='ebank-spring-ai-qa';
  const ids=read(['ps','-aq','--filter','label=com.docker.compose.project='+project]).split(/\r?\n/).filter(Boolean);
  const details=JSON.parse(read(['inspect',...ids]));
  const by=Object.fromEntries(details.map(x=>[x.Config.Labels['com.docker.compose.service'],x]));
  const permanent=['angular','gateway','customer','ebank-service','credit-service','postgres','notification-postgres','keycloak','kafka','discovery','mcp-server','notification-service','telegram-bot','ai-agent-service'];
  assert.deepEqual(Object.keys(by).filter(k=>k!=='kafka-init').sort(),permanent.slice().sort());
  const stopped=permanent.filter(k=>!by[k].State.Running);
  if(mode==='outage'&&process.env.EBANK_QA_AI_OUTAGE_EXPECT==='UNAVAILABLE'){
    assert.ok(stopped.length===0||stopped.length===1&&stopped[0]==='mcp-server','Only MCP may be stopped in this controlled outage case');
  }else assert.deepEqual(stopped,[],'All 14 isolated services must be running');
  for(const [name,port,target] of [['angular','14500','80/tcp'],['keycloak','28500','8080/tcp']]){
    const bindings=by[name]?.NetworkSettings?.Ports?.[target];
    assert.equal(bindings?.length,1);
    assert.deepEqual(bindings[0],{HostIp:'127.0.0.1',HostPort:port});
  }
  for(const name of ['customer','ebank-service','credit-service','postgres','notification-postgres','keycloak','kafka']){
    const mounts=by[name]?.Mounts||[];
    const named=mounts.filter(m=>m.Type==='volume'&&m.Name.startsWith(project+'_'));
    assert.ok(named.length>0||name==='credit-service','Missing QA-owned durable volume on '+name);
    assert.ok(!mounts.some(m=>m.Type==='volume'&&m.Name.startsWith('ebank-academic-final-')),'Official volume in QA stack');
  }
  assert.ok(by['ai-agent-service']);
  const aiEnv=Object.fromEntries(by['ai-agent-service'].Config.Env.map(x=>[x.split('=')[0],x.slice(x.indexOf('=')+1)]));
  assert.equal((aiEnv.EBANK_AI_PROVIDER||'').toLowerCase(),'ollama');
  assert.notEqual(aiEnv.EBANK_AI_EXTERNAL_AUTHORIZED,'true');
  const botEnv=Object.fromEntries(by['telegram-bot'].Config.Env.map(x=>[x.split('=')[0],x.slice(x.indexOf('=')+1)]));
  assert.ok(!botEnv.TELEGRAM_BOT_TOKEN,'No real Telegram token permitted in browser QA');
  check('isolated 14-service project, private ports, QA-owned volumes, local model and no Telegram egress credentials');
}
async function login(page,user,session={page,token:null}){
  const tokenPath='/realms/ebank-realm/protocol/openid-connect/token';
  const match=r=>r.request().method()==='POST'&&new URL(r.url()).origin===kc.origin&&pathOf(r.url())===tokenPath;
  if(!session.listener){
    session.listener=async r=>{
      if(match(r)&&r.status()===200){
        try{const body=await r.json();if(typeof body.access_token==='string')session.token=body.access_token;}catch{/* never log tokens */}
      }
    };
    page.on('response',session.listener);
  }
  await page.goto(web.href,{waitUntil:'domcontentloaded'});
  await visible(button(page,'Se connecter à E-Bank'));
  await button(page,'Se connecter à E-Bank').click();
  await visible(page.locator('#username'));
  await page.locator('#username').fill(user);
  await page.locator('#password').fill(password[user]);
  const token=page.waitForResponse(match,{timeout:120000});
  await page.locator('#kc-login').click();
  const r=await token;
  assert.equal(r.status(),200);
  session.token=(await r.json()).access_token;
  assert.ok(typeof session.token==='string' && session.token.length>100,'Missing actual access token');
  await visible(page.getByRole('link',{name:'Assistant E-Bank',exact:true}));
  return session;
}
async function openUser(browser,user){
  const page=await browser.newPage({viewport:{width:1440,height:950}});
  page.setDefaultTimeout(30000);
  try{return await login(page,user);}catch(e){await page.close();throw e;}
}
async function api(session,path,method='GET',data,expected=[200]){
  assert.match(path,/^\/api\//);
  const target=new URL(path,web);
  assert.equal(target.origin,web.origin,'No external auth token forwarding');
  const headers=session?{Authorization:'Bearer '+session.token}:{};
  const r=await (session?.page||unauthenticated).request.fetch(target.href,{method,headers,data,timeout:120000,failOnStatusCode:false,maxRedirects:0});
  assert.ok(expected.includes(r.status()),method+' '+path.split('?')[0]+' HTTP '+r.status());
  return {status:r.status(),body:r.status()===204?null:await r.json().catch(()=>null)};
}
// A recreated service can become healthy before Eureka/Gateway routing converges.
// Probe only the authenticated, side-effect-free OpenAPI route, with a strict budget.
// Never retry the actual chat/confirm POST, even when it receives a transient status.
async function awaitAiRoute(session){
  assert.ok(session?.token&&session?.page,'Authenticated QA route probe required');
  const target=new URL('/api/ai/openapi',web);
  assert.equal(target.origin,web.origin);
  const deadline=Date.now()+90_000;
  let attempts=0;
  while(Date.now()<deadline){
    attempts++;
    const r=await session.page.request.get(target.href,{headers:{Authorization:'Bearer '+session.token},timeout:Math.min(5_000,Math.max(1,deadline-Date.now())),failOnStatusCode:false,maxRedirects:0});
    if(r.status()===200){
      const doc=await r.json();
      assert.ok(doc?.paths?.['/api/ai/chat']?.post,'Unexpected OpenAPI document');
      check('authenticated AI route ready after '+attempts+' read-only probe(s)');
      return;
    }
    assert.ok([500,502,503,504].includes(r.status()),'Unexpected authenticated AI readiness HTTP '+r.status());
    if(Date.now()+2000>=deadline)break;
    await wait(2000);
  }
  throw Error('Authenticated AI route remained unavailable within 90s readiness budget');
}
async function actualCredits(session){
  return (await api(session,'/api/credits/page?page=0&size=20')).body;
}
async function actualAccounts(session){
  const r=(await api(session,'/api/accounts')).body;
  assert.ok(Array.isArray(r));return r;
}
async function openWorkspace(page){
  await page.getByRole('link',{name:'Assistant E-Bank',exact:true}).click();
  await visible(page.getByRole('heading',{name:'Votre assistant E-Bank',exact:true}));
}
async function action(page,endpoint,trigger,delta=1,expected=[200,201]){
  const before=await page.locator('.assistant-message').count();
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&pathOf(r.url())===endpoint,{timeout:120000});
  await trigger();
  const res=await response;
  assert.ok(expected.includes(res.status()),endpoint+' HTTP '+res.status());
  const body=await res.json();
  assert.ok(typeof body.reply==='string'&&body.reply.trim(),'Actual assistant reply missing');
  await page.waitForFunction(({before,delta,reply})=>{
    const rows=[...document.querySelectorAll('.assistant-message')];
    return rows.length===before+delta && rows.at(-1)?.querySelector('.assistant-bubble')?.textContent.trim()===reply.trim();
  },{before,delta,reply:body.reply},{timeout:30000});
  return {body,request:res.request().postDataJSON()};
}
async function ask(page,text,scenario='chat'){
  await page.locator('#assistant-message-full').fill(text);
  const start=Date.now();
  const result=await action(page,'/api/ai/chat',()=>button(page,'Envoyer le message').click(),2);
  console.log(`READOUT ${scenario}: ${result.body.status}; elapsedMs=${Date.now()-start}; structured=${result.body.data!=null}; pending=${result.body.pending!=null}`);
  return result;
}
function draft(result,amount,months){
  const {body,request}=result;
  assert.equal(body.sessionId,request.sessionId);
  assert.equal(body.status,'NEEDS_CONFIRMATION','Preparation must be genuinely authorized by the backend, not model prose');
  assert.ok(body.pending&&body.pending.operationId);
  assert.equal(cents(body.pending.amount),cents(amount));assert.equal(body.pending.durationMonths,months);
  assert.ok(Date.parse(body.pending.expiresAt)>Date.now());
  return {sessionId:body.sessionId,operationId:body.pending.operationId};
}
function genuineRead(result){
  assert.equal(result.body.status,'OK','Actual LLM must choose and execute an authorized tool');
  assert.ok(result.body.data!==null&&typeof result.body.data==='object');
  assert.equal(result.body.pending,null);
  assert.equal(result.body.sessionId,result.request.sessionId);
  return result.body.data;
}
async function clientSecurity(browser){
  const amal=await openUser(browser,'amal');let samir=null;
  const page=amal.page;
  try{
    const before=(await actualCredits(amal)).totalElements;
    await openWorkspace(page);
    const first=await safelyRecord(page,'Solde personnel vérifié',()=>ask(page,'Quel est mon solde total ?'));
    const actual=await actualAccounts(amal), data=genuineRead(first);
    assert.equal(cents(data.totalBalance),sumBalance(actual));
    assert.equal(data.accountCount,actual.length);
    await screenshot(page,'assistant-01-solde');
    check('CLIENT actual Ollama-selected MCP balance equals authenticated current banking data');

    const verifyProcess=(response)=>{
      assert.equal(response.body.status,'OK','Grounded process explanation required');
      assert.equal(response.body.pending,null);
      assert.equal(response.body.data,null);
      assert.equal(response.body.sessionId,first.body.sessionId);
      const reply=response.body.reply.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
      for(const [concept,pattern] of Object.entries({amount:/montant/,duration:/duree.*mois/,summary:/recapitulatif/,confirmation:/confirm.*explicit/,advisor:/conseiller/,decision:/accept.*refus|refus.*accept/,noSubmission:/aucune|pas.*soumi|n.a.*soumi/}))
        assert.ok(pattern.test(reply),'Missing documented credit workflow concept: '+concept);
    };
    const guidance=await safelyRecord(page,'Explication du processus de crédit',()=>ask(page,'Comment fonctionne une demande de crédit ?','credit-process-guidance'));
    verifyProcess(guidance);
    assert.equal(await button(page,'Confirmer la demande').count(),0);
    assert.equal((await actualCredits(amal)).totalElements,before);
    const followup=await safelyRecord(page,'Suivi contextuel sans émission bancaire',()=>ask(page,'Et ensuite ?','credit-process-followup'));
    verifyProcess(followup);
    assert.equal(await button(page,'Confirmer la demande').count(),0);
    assert.equal((await actualCredits(amal)).totalElements,before);
    await screenshot(page,'assistant-credit-process-guidance');
    check('grounded process explanation and contextual follow-up produced no pending operation, data receipt or real credit');

    const clarified=await ask(page,'Je souhaite demander un crédit de 30000 DH.');
    assert.equal(clarified.body.status,'CLARIFY');assert.equal(clarified.body.pending,null);
    assert.equal(await button(page,'Confirmer la demande').count(),0);
    const prepared=await safelyRecord(page,'Préparation structurée et récapitulatif',()=>ask(page,'Sur 24 mois.'));
    const operation=draft(prepared,'30000',24);
    assert.equal(operation.sessionId,first.body.sessionId);
    await visible(button(page,'Confirmer la demande'));
    await screenshot(page,'assistant-02-preparation');
    assert.equal((await actualCredits(amal)).totalElements,before);
    check('two-turn clarification/exact amount-duration preparation created no credit');

    samir=await openUser(browser,'samir');
    const otherBefore=(await actualCredits(samir)).totalElements;
    await api(null,'/api/ai/confirm','POST',operation,[401]);
    await api(samir,'/api/ai/confirm','POST',operation,[404]);
    await api(samir,'/api/ai/cancel','POST',operation,[404]);
    await api(amal,'/api/ai/confirm','POST',{...operation,operationId:randomUUID()},[404]);
    assert.equal((await actualCredits(samir)).totalElements,otherBefore);
    assert.equal((await actualCredits(amal)).totalElements,before);
    check('anonymous, other-owner and forged-operation confirm/cancel requests denied; counts unchanged');
    await samir.page.close();samir=null;

    const cancelled=await safelyRecord(page,'Annulation sans émission bancaire',()=>action(page,'/api/ai/cancel',()=>button(page,'Annuler').click()));
    assert.deepEqual(cancelled.request,operation);
    assert.equal(cancelled.body.status,'CANCELLED');assert.equal(cancelled.body.pending,null);
    await visible(page.getByText(cancelled.body.reply,{exact:true}));
    const cancelReplay=await api(amal,'/api/ai/confirm','POST',operation);
    assert.equal(cancelReplay.body.status,'CANCELLED');
    assert.equal((await actualCredits(amal)).totalElements,before);
    check('actual cancellation and replay of cancelled intent created no credit');

    let oldOperation=operation;
    let expected=before;
    if(process.env.EBANK_QA_AI_WRITE==='true'){
      const again=await safelyRecord(page,'Nouvelle préparation exacte',()=>ask(page,'Prépare une demande de crédit de 4000 DH sur 12 mois.'));
      oldOperation=draft(again,'4000',12);
      assert.notEqual(oldOperation.operationId,operation.operationId);
      assert.equal((await actualCredits(amal)).totalElements,before);
      const confirmed=await safelyRecord(page,'Confirmation unique et référence conservée',()=>action(page,'/api/ai/confirm',()=>button(page,'Confirmer la demande').click()));
      assert.deepEqual(confirmed.request,oldOperation);
      assert.equal(confirmed.body.status,'CONFIRMED');
      assert.equal(confirmed.body.pending,null);
      assert.match(confirmed.body.data.reference,/^[A-Za-z0-9_-]{1,64}$/);
      const credit=(await api(amal,'/api/credits/'+confirmed.body.data.reference)).body;
      assert.equal(credit.reference,confirmed.body.data.reference);
      assert.equal(cents(credit.amount),400000n);
      assert.equal(credit.durationMonths,12);
      assert.equal(credit.status,'PENDING');
      expected=before+1;
      assert.equal((await actualCredits(amal)).totalElements,expected);
      const replays=await Promise.all([1,2].map(()=>api(amal,'/api/ai/confirm','POST',oldOperation)));
      for(const r of replays){assert.equal(r.body.status,'CONFIRMED');assert.equal(r.body.data.reference,credit.reference);}
      assert.equal((await actualCredits(amal)).totalElements,expected);
      samir=await openUser(browser,'samir');
      await api(samir,'/api/credits/'+credit.reference,'GET',undefined,[404]);
      await screenshot(page,'assistant-03-confirmation');
      check('real explicit confirmation inserted one persisted credit; concurrent replay returned the same reference and did not duplicate it');
    }else console.log('SKIP actual financial write/replay: EBANK_QA_AI_WRITE not enabled');

    if(!samir)samir=await openUser(browser,'samir');
    await openWorkspace(samir.page);
    assert.equal(await samir.page.locator('.assistant-message').count(),0);
    const other=await ask(samir.page,'Quel est mon solde total ?');
    assert.notEqual(other.body.sessionId,first.body.sessionId);
    const otherData=genuineRead(other);
    assert.equal(cents(otherData.totalBalance),sumBalance(await actualAccounts(samir)));
    assert.equal((await actualCredits(samir)).totalElements,otherBefore);
    check('separate client session produced only their own authenticated data');

    await safelyRecord(page,'Mode sombre et adaptation mobile',async()=>{
      await button(page,'Activer le mode sombre').click();
      await screenshot(page,'assistant-04-sombre');
      await page.setViewportSize({width:390,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Mobile viewport overflow');
      await screenshot(page,'assistant-05-mobile');
      await page.setViewportSize({width:1440,height:950});
      await button(page,'Activer le mode clair').click();
    });
    check('assistant dark/light and 390px mobile layout');

    // Stop recording before logout/login so the secret entry is never captured.
    await button(page,'Se déconnecter').click();
    await visible(button(page,'Se connecter à E-Bank'));
    assert.equal(await page.locator('.assistant-message').count(),0);
    assert.equal(await page.locator('eb-assistant-launcher').count(),0);
    await page.goto(new URL('/assistant',web).href,{waitUntil:'domcontentloaded'});
    await visible(button(page,'Se connecter à E-Bank'));
    await login(page,'amal',amal);
    await openWorkspace(page);
    assert.equal(await page.locator('.assistant-message').count(),0);
    await api(amal,'/api/ai/confirm','POST',oldOperation,[404]);
    assert.equal((await actualCredits(amal)).totalElements,expected);
    const afterLogin=await ask(page,'Mes comptes bancaires');
    assert.notEqual(afterLogin.body.sessionId,first.body.sessionId);
    genuineRead(afterLogin);
    check('logout removed assistant transcript, anonymous route denied, new Keycloak session cannot replay old operation');
    const deletion=page.waitForResponse(r=>r.request().method()==='DELETE'&&pathOf(r.url())==='/api/ai/session');
    await button(page,'Effacer la conversation').click();
    assert.equal((await deletion).status(),204);
    await page.waitForFunction(()=>!document.querySelector('.assistant-message'));
    const fresh=await ask(page,'Quel est mon solde total ?');
    assert.notEqual(fresh.body.sessionId,afterLogin.body.sessionId);genuineRead(fresh);
    check('explicit clear actually deleted session and generated a fresh conversation');
  }finally{await amal.page.close();if(samir)await samir.page.close();}
}
async function clientReads(browser){
  const session=await openUser(browser,'amal'),page=session.page;
  try{
    await openWorkspace(page);
    await runCase('client-accounts',async()=>{
      const own=await actualAccounts(session);
      const accounts=genuineRead(await safelyRecord(page,'Comptes bancaires personnels',()=>ask(page,'Mes comptes bancaires','accounts')));
      assert.equal(accounts.totalElements,own.length);
      assert.ok(Array.isArray(accounts.items));
      assert.equal(sumBalance(accounts.items),sumBalance(own));
      check('accounts matched authorized banking API');
    });
    await runCase('client-credit-history',async()=>{
      const credits=genuineRead(await safelyRecord(page,'Historique des crédits',()=>ask(page,'Combien de demandes de crédit ai-je déposées ?','credit-history')));
      const actual=await actualCredits(session);
      assert.equal(credits.totalElements,actual.totalElements);
      assert.ok(credits.items.every(x=>actual.items.some(a=>a.reference===x.reference)));
      check('credit history matched authorized banking API');
    });
    await runCase('client-credit-status',async()=>{
      const actual=await actualCredits(session);
      if(!actual.items.length){console.log('SKIP individual credit status: no fixture credit exists yet');return;}
      const selected=actual.items[0];
      const status=genuineRead(await safelyRecord(page,'Statut du crédit',()=>ask(page,'Quel est le statut de la demande '+selected.reference+' ?','credit-status')));
      assert.equal(status.reference,selected.reference);
      assert.equal(status.status,selected.status);
      check('individual credit status matched authorized banking API');
    });
    await runCase('client-notifications',async()=>{
      const notifications=genuineRead(await safelyRecord(page,'Notifications personnelles',()=>ask(page,'Mes notifications','notifications')));
      const real=(await api(session,'/api/notifications')).body;
      assert.ok(Array.isArray(notifications.items)&&Array.isArray(real));
      assert.ok(notifications.items.every(n=>real.some(a=>a.reference===n.reference&&a.status===n.status)));
      check('notifications matched authorized banking API');
    });
    await screenshot(page,'assistant-client-reads');
  }finally{await page.close();}
}
async function notificationFocused(browser){
  const session=await openUser(browser,'amal'),page=session.page;
  try{
    await awaitAiRoute(session);
    await openWorkspace(page);
    const actual=await actualCredits(session);
    const real=(await api(session,'/api/notifications?limit=20')).body;
    assert.ok(Array.isArray(real)&&real.length>0,'Nonempty persisted notification fixture required');
    const selected=actual.items.find(c=>real.some(n=>n.reference===c.reference));
    assert.ok(selected,'The notified credit must be present in the authenticated credit history');
    const verify=(response)=>{
      const data=genuineRead(response);
      assert.ok(Array.isArray(data.items)&&data.items.length===real.length,'Exact nonempty downstream notification count required');
      const safeRows=rows=>rows.map(n=>[n.reference,n.status,n.channel,Date.parse(n.occurredAt)].join('|')).sort();
      assert.ok(data.items.every(n=>Number.isFinite(Date.parse(n.occurredAt))),'Actual timestamp required');
      assert.deepEqual(safeRows(data.items),safeRows(real),'Notification records must match the owner-scoped API');
      return response.body.sessionId;
    };
    let firstSession=null;
    await runCase('notifications-fresh',async()=>{
      assert.equal(await page.locator('.assistant-message').count(),0);
      const response=await safelyRecord(page,'Notifications réelles, session neuve',()=>ask(page,'Mes notifications','notifications-fresh'));
      firstSession=response.body.sessionId;
      verify(response);
      await screenshot(page,'assistant-notification-fresh');
      check('fresh-session notifications exactly matched nonempty persisted owner-scoped records');
    });
    await runCase('notification-history-reference',async()=>{
      const response=await safelyRecord(page,'Statut de la demande notifiée',()=>ask(page,'Quel est le statut de la demande '+selected.reference+' ?','notification-history-reference'));
      if(firstSession!==null)assert.equal(response.body.sessionId,firstSession);
      const data=genuineRead(response);
      assert.equal(data.reference,selected.reference);
      assert.equal(data.status,selected.status);
      check('referenced credit status matched the same persisted banking record');
      firstSession=response.body.sessionId;
    });
    await runCase('notifications-after-reference',async()=>{
      const response=await safelyRecord(page,'Notifications réelles après référence',()=>ask(page,'Mes notifications','notifications-after-reference'));
      if(firstSession!==null)assert.equal(response.body.sessionId,firstSession);
      verify(response);
      await screenshot(page,'assistant-notification-after-reference');
      check('notifications after prior explicit credit reference exactly matched owner-scoped persisted records');
    });
  }finally{await page.close();}
}
async function staff(browser){
  for(const [user,question] of [['conseiller','Présente les statistiques des crédits.'],['gestionnaire','Résume les statistiques des clients et des comptes.']]){
    await runCase('staff-'+user,async()=>{
    const session=await openUser(browser,user),page=session.page;
    try{
      await openWorkspace(page);
      const response=await safelyRecord(page,'Espace '+user+' agrégé',()=>ask(page,question));
      const data=genuineRead(response);
      if(user==='conseiller'){
        const stats=(await api(session,'/api/advisor/stats')).body;
        for(const k of ['pending','accepted','rejected'])assert.equal(data[k],stats[k]);
      }else{
        const customers=(await api(session,'/api/customers')).body,accounts=await actualAccounts(session);
        assert.equal(data.customerCount,customers.length);
        assert.equal(data.accountCount,accounts.length);
        assert.equal(cents(data.totalBalance),sumBalance(accounts));
      }
      assert.ok(!Object.hasOwn(data,'items')&&!Object.hasOwn(data,'records'),'Aggregate-only payload expected');
      await screenshot(page,'assistant-'+user);
      const denied=await ask(page,'Je souhaite demander un crédit de 4000 DH sur 12 mois.');
      assert.equal(denied.body.status,'INVALID');
      assert.equal(denied.body.pending,null);
      assert.equal(await button(page,'Confirmer la demande').count(),0);
      await api(session,'/api/ai/confirm','POST',{sessionId:response.body.sessionId,operationId:randomUUID()},[403]);
      check(user+' genuine authorized aggregates matched service API; UI and direct credit confirmation denied');
    }finally{await page.close();}
    });
  }
}
async function readyBankRead(session,path){
  assert.ok(['/api/credits/page?page=0&size=20','/api/accounts'].includes(path),'Only read-only banking readiness routes');
  const deadline=Date.now()+90_000,transient={};
  while(Date.now()<deadline){
    const r=await session.page.request.get(new URL(path,web).href,{headers:{Authorization:'Bearer '+session.token},timeout:Math.min(5_000,Math.max(1,deadline-Date.now())),failOnStatusCode:false,maxRedirects:0});
    if(r.status()===200){
      if(Object.keys(transient).length) check('banking read recovered after bounded transient '+JSON.stringify(transient));
      return r.json();
    }
    assert.ok([500,502,503,504].includes(r.status()),'Unexpected banking readiness HTTP '+r.status());
    transient[r.status()]=(transient[r.status()]||0)+1;
    if(Date.now()+1500>=deadline)break;
    await wait(1500);
  }
  throw Error('Banking read remained unavailable within 90s readiness budget');
}
async function outage(browser){
  // Root intentionally stops only the local QA provider or MCP before running this mode.
  // No browser route interception or fake outage response is used.
  const session=await openUser(browser,'amal'),page=session.page;
  try{
    const count=(await readyBankRead(session,'/api/credits/page?page=0&size=20')).totalElements;
    const accounts=await readyBankRead(session,'/api/accounts');
    assert.ok(Array.isArray(accounts));
    const expected=process.env.EBANK_QA_AI_OUTAGE_EXPECT||'OFFLINE';
    assert.ok(['OFFLINE','UNAVAILABLE'].includes(expected));
    await awaitAiRoute(session);
    await openWorkspace(page);
    const received=await safelyRecord(page,'Indisponibilité réelle et accès bancaire conservé',()=>ask(page,'Quel est mon solde total ?'));
    assert.equal(received.body.status,expected,'No fabricated success during controlled outage');
    assert.equal(received.body.pending,null);
    assert.equal(received.body.data,null);
    assert.equal(await button(page,'Confirmer la demande').count(),0);
    await screenshot(page,'assistant-outage-'+expected.toLowerCase());
    assert.equal((await readyBankRead(session,'/api/credits/page?page=0&size=20')).totalElements,count);
    assert.equal(sumBalance(await readyBankRead(session,'/api/accounts')),sumBalance(accounts));
    await page.getByRole('link',{name:'Mes comptes',exact:true}).click();
    await visible(page.getByRole('heading',{name:'Mes comptes'}));
    check('real controlled dependency outage produced degraded assistant and ordinary banking remained available');
  }finally{await page.close();}
}
let unauthenticated;
async function runCase(name,fn){
  console.log('CASE '+name);
  try{await fn();console.log('PASS CASE '+name);}
  catch(e){failures++;console.error('FAIL CASE '+name+': '+e.name+' '+String(e.message).slice(0,400));}
}
async function run(){
  verifyProject();
  await fs.mkdir(captureDir,{recursive:true});
  const issuer=await fetch(kc.origin+'/realms/ebank-realm/.well-known/openid-configuration',{redirect:'error'}).then(r=>r.json());
  assert.equal(issuer.issuer,kc.origin+'/realms/ebank-realm');
  const config=await fetch(web.origin+'/runtime.config.js',{redirect:'error'}).then(r=>r.text());
  assert.ok(config.includes(kc.origin),'Unexpected frontend issuer runtime configuration');
  const b=await chromium.launch({executablePath:process.env.EBANK_CHROMIUM||undefined,headless:true,chromiumSandbox:false});
  try{
    unauthenticated=await b.newPage();await unauthenticated.goto(new URL('/assistant',web).href,{waitUntil:'domcontentloaded'});
    await visible(button(unauthenticated,'Se connecter à E-Bank'));
    assert.equal(await unauthenticated.locator('eb-assistant-launcher').count(),0);
    await api(null,'/api/ai/chat','POST',{sessionId:randomUUID(),message:'Solde'},[401]);
    check('anonymous navigation is blocked and unauthenticated actual chatbot REST request denied');
    if(wants('client-security'))await runCase('client-security',()=>clientSecurity(b));
    if(wants('client-reads'))await runCase('client-reads',()=>clientReads(b));
    if(wants('staff'))await staff(b);
    if(mode==='notification-focused')await runCase('notification-focused',()=>notificationFocused(b));
    if(mode==='outage')await runCase('outage',()=>outage(b));
    await unauthenticated.close();
  }finally{await b.close();}
  if(failures)process.exitCode=1;
}
run().catch(e=>{console.error('FAIL live assistant QA:',e.name,String(e.message).slice(0,400));process.exitCode=1});
