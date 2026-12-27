'use strict';
// Disposable full-stack QA only. All banking records and credentials are fictional.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {execFileSync,spawnSync}=require('node:child_process');
const {randomUUID,randomBytes,createHash}=require('node:crypto');
const {resolve,join}=require('node:path');
const {chromium}=require('playwright-core');
const persistenceOnly=process.argv[2]==='--spring-ai-persistence';
const springAi=process.argv[2]==='--spring-ai'||persistenceOnly;
const project=springAi?'ebank-spring-ai-qa':'ebank-secure-onboarding-qa';
const web=springAi?'http://localhost:14500':'http://localhost:14400', kc=springAi?'http://localhost:28500':'http://localhost:28400';
const capture=resolve(process.env.EBANK_SCREENSHOTS||'.qa-screenshots/onboarding');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const password=()=> 'Qa9!'+randomBytes(24).toString('hex');
const docker=(args,input)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,input,stdio:['pipe','pipe','ignore']}).trim();
const pass=s=>console.log('PASS '+s);
let stage='preflight';
function idFor(service){
  const id=docker(['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service='+service,'--format','{{.ID}}']);
  assert.match(id,/^[0-9a-f]+$/); return id;
}
function preflight(){
  assert.equal(process.env.EBANK_QA_DEMO,'true');
  assert.equal(process.env.EBANK_QA_PROJECT,project);
  assert.equal(process.env.EBANK_QA_BASE,web);assert.equal(process.env.EBANK_QA_KEYCLOAK,kc);
  for(const [service,port,host] of [['angular','80/tcp',new URL(web).port],['keycloak','8080/tcp',new URL(kc).port]]){
    const bindings=JSON.parse(docker(['inspect','--format','{{json .NetworkSettings.Ports}}',idFor(service)]))[port];
    assert.equal(bindings.length,1);assert.equal(bindings[0].HostIp,'127.0.0.1');assert.equal(bindings[0].HostPort,host);
  }
  for(const [service,volume] of [['keycloak','keycloak-data'],['customer','customer-data'],['ebank-service','accounts-data'],['postgres','credit-db'],['notification-postgres','notification-db']]){
    const mounts=JSON.parse(docker(['inspect','--format','{{json .Mounts}}',idFor(service)]));
    assert.ok(mounts.some(m=>m.Type==='volume'&&m.Name===project+'_'+volume));
  }
  docker(['exec',idFor('telegram-bot'),'python','-c',"import os; assert not os.environ.get('TELEGRAM_BOT_TOKEN')"]);
  assert.equal(docker(['inspect','--format','{{.Config.Image}}',idFor('customer')]),'ebank-customer-onboarding-review:20261226-v2');
  assert.equal(docker(['inspect','--format','{{.Config.Image}}',idFor('angular')]),springAi?'ebank-angular-spring-ai-qa:20261227':'ebank-angular:secure-onboarding-review-20261226');
  assert.equal(docker(['inspect','--format','{{.Config.Image}}',idFor('gateway')]),springAi?'ebank-gateway-spring-ai-qa:20261227':'ebank-gateway-onboarding-review:20261226');
}
async function api(token,method,path,data,expected=200,extra={}){
  assert.ok(path.startsWith('/api/')||path.startsWith('/customers/'));
  const r=await fetch(web+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(data?{'Content-Type':'application/json'}:{}),...extra},body:data?JSON.stringify(data):undefined,redirect:'error'});
  const statuses=Array.isArray(expected)?expected:[expected];
  if(!statuses.includes(r.status))throw Error(method+' '+path.split('?')[0]+' HTTP '+r.status+'; expected '+statuses.join('/'));
  if(r.status===204||r.status>=400)return r.status;
  return r.json();
}
function tokenRoles(token){return JSON.parse(Buffer.from(token.split('.')[1],'base64url')).realm_access.roles;}
const shot=(page,name)=>page.screenshot({path:join(capture,name+'.png'),fullPage:true,animations:'disabled'});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
async function startLogin(browser,user,pw){
  const page=await browser.newPage({viewport:{width:1440,height:950}});page.setDefaultTimeout(60000);
  await page.goto(web);await page.getByRole('button',{name:/Se connecter/}).click();
  await page.locator('#username').fill(user);await page.locator('#password').fill(pw);
  const response=page.waitForResponse(r=>r.url().startsWith(kc+'/realms/ebank-realm/protocol/openid-connect/token')&&r.request().method()==='POST',{timeout:90000});
  // Prevent unhandled rejection while completing the mandatory password-change page.
  response.catch(()=>{});
  await page.locator('#kc-login').click();
  return {page,response};
}
async function login(browser,user,pw){
  const {page,response}=await startLogin(browser,user,pw);
  const r=await response;assert.equal(r.status(),200);
  const token=(await r.json()).access_token;assert.ok(token);
  await page.waitForURL(new RegExp('/(client|gestionnaire|conseiller)$'),{timeout:45000});
  return {page,token};
}
async function firstLogin(browser,user,temporary,next){
  const {page,response}=await startLogin(browser,user,temporary);
  await page.locator('input[name=password-new]').waitFor({timeout:45000});
  assert.equal(new URL(page.url()).origin,kc);
  assert.ok(!page.url().startsWith(web),'Customer must not reach Angular before password change');
  await shot(page,'03-mandatory-initial-password-change');
  await page.locator('input[name=password-new]').fill(next);
  await page.locator('input[name=password-confirm]').fill(next);
  await page.locator('form#kc-passwd-update-form input[type=submit], form#kc-passwd-update-form button[type=submit]').first().click();
  const r=await response;assert.equal(r.status(),200);
  const token=(await r.json()).access_token;assert.ok(token);
  await page.waitForURL(/\/client$/,{timeout:45000});
  assert.ok(tokenRoles(token).includes('CLIENT'));
  assert.ok(!tokenRoles(token).some(v=>v==='ADMIN'||v==='CONSEILLER'));
  return {page,token};
}
async function poll(fn,predicate,ms=85000){
  const end=Date.now()+ms;
  while(Date.now()<end){const value=await fn();if(predicate(value))return value;await sleep(1500);}
  throw Error('bounded poll timed out');
}
async function healthy(id){
  await poll(()=>docker(['inspect','--format','{{.State.Health.Status}}',id]),s=>s==='healthy',220000);
}
const statusList=t=>api(t,'GET','/api/customers/digital-access');
const customers=t=>api(t,'GET','/api/customers');
const onboarding=(n,uuid)=>({requestId:uuid||randomUUID(),name:'Client QA '+n,email:n+'@example.invalid',username:n,temporaryPassword:password()});
async function run(){
  preflight();await fs.mkdir(capture,{recursive:true});
  const config=await(await fetch(web+'/runtime.config.js')).text();assert.ok(config.includes(kc));
  pass('exact disposable project, ports, images, volumes, no Telegram egress credentials');
  const b=await chromium.launch({executablePath:process.env.EBANK_CHROMIUM||undefined,headless:true,chromiumSandbox:false});
  try {
    stage='initial verified logins';
    let admin=await login(b,'gestionnaire',process.env.EBANK_GESTIONNAIRE_PASSWORD);
    let advisor=await login(b,'conseiller',process.env.EBANK_CONSEILLER_PASSWORD);
    let amal=await login(b,'amal',process.env.EBANK_AMAL_PASSWORD);
    let samir=await login(b,'samir',process.env.EBANK_SAMIR_PASSWORD);
    const amalOriginal=await api(amal.token,'GET','/api/customers/me');
    const samirOriginal=await api(samir.token,'GET','/api/customers/me');
    assert.notEqual(amalOriginal.id,samirOriginal.id);
    const serviceLogin=await fetch(kc+'/realms/ebank-realm/protocol/openid-connect/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'client_credentials',client_id:process.env.EBANK_ONBOARDING_CLIENT_ID,client_secret:process.env.EBANK_ONBOARDING_CLIENT_SECRET}),redirect:'error'});
    assert.equal(serviceLogin.status,200);
    const serviceToken=(await serviceLogin.json()).access_token;
    await api(serviceToken,'GET','/api/customers/digital-access',undefined,401);
    pass('onboarding service token cannot access the business API (audience rejected)');
    const before=await customers(admin.token);
    const statuses=await statusList(admin.token);
    assert.ok(statuses.some(x=>x.customerId===amalOriginal.id&&x.status==='ACTIVE'));
    assert.ok(statuses.some(x=>x.customerId===samirOriginal.id&&x.status==='ACTIVE'));
    await shot(admin.page,'01-existing-identity-status');
    stage='dashboard registration';
    const username='qa-'+randomUUID().slice(0,8);
    const draft=onboarding(username);
    // UI selectors correspond to the real administration form, not a simulated one.
    await button(admin.page,'Nouveau client').click();
    await shot(admin.page,'02a-onboarding-form');
    await admin.page.getByLabel('Nom du client',{exact:true}).fill(draft.name);
    await admin.page.getByLabel('Adresse e-mail',{exact:true}).fill(draft.email);
    await admin.page.locator('#digital-username').fill(username);
    await admin.page.locator('#digital-password').fill(draft.temporaryPassword);
    await button(admin.page,'Vérifier la fiche').click();
    const creating=admin.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/customers/onboarding'&&r.request().method()==='POST',{timeout:60000});
    await button(admin.page,'Confirmer la création').click();
    let cr=await creating;console.log('Onboarding HTTP '+cr.status());
    const request=cr.request().postDataJSON();
    if([503,504].includes(cr.status())) {
      // A slow/uncertain first call is retried only through the UI's same-operation
      // recovery; never use a new request ID or a changed initial password.
      await admin.page.locator('dialog').waitFor({state:'hidden'});
      const retryButton=button(admin.page,"Reprendre l'inscription");
      try {await retryButton.waitFor({timeout:10000});} catch {await button(admin.page,'Actualiser').click();}
      await retryButton.click();
      const retry=admin.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/customers/onboarding'&&r.request().method()==='POST',{timeout:60000});
      await button(admin.page,'Confirmer la création').click();cr=await retry;
      assert.equal(cr.request().postDataJSON().requestId,request.requestId);
      console.log('Idempotent browser retry HTTP '+cr.status());
    }
    assert.equal(cr.status(),201);const customer=await cr.json();
    assert.equal(customer.status,'ACTIVE');assert.equal(customer.username,username);
    const cid=customer.customerId;assert.ok(cid);
    assert.equal((await customers(admin.token)).length,before.length+1);
    await admin.page.getByRole('heading',{name:'Fiche client'}).waitFor();
    await admin.page.locator('dialog').waitFor({state:'hidden'});
    await admin.page.getByTestId('selected-digital-status').filter({hasText:/^Activé$/}).waitFor();
    await shot(admin.page,'02-customer-activated');
    await admin.page.getByRole('button',{name:/mode sombre/i}).click();
    await admin.page.setViewportSize({width:390,height:844});
    assert.equal(await admin.page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
    await shot(admin.page,'02b-responsive-dark');
    await admin.page.setViewportSize({width:1440,height:950});
    await admin.page.getByRole('button',{name:/mode clair/i}).click();
    pass('gestionnaire dashboard creates real identity and banking record');
    stage='idempotency and authorization';
    const repeated=await api(admin.token,'POST','/api/customers/onboarding',{...request,temporaryPassword:password()},201);
    assert.equal(repeated.customerId,cid);assert.equal((await customers(admin.token)).length,before.length+1);
    await api(admin.token,'POST','/api/customers/onboarding',{...request,name:'Changed name'},409);
    await api(admin.token,'POST','/api/customers/onboarding',{...request,requestId:randomUUID()},409);
    await api(admin.token,'POST','/api/customers/onboarding',{...onboarding('qa-'+randomUUID().slice(0,8)),email:amalOriginal.email},409);
    await api(admin.token,'POST','/api/customers/onboarding',{...onboarding('qa-'+randomUUID().slice(0,8)),role:'ADMIN'},400);
    await api(admin.token,'POST','/api/customers/'+amalOriginal.id+'/digital-access',{username:'amal',temporaryPassword:password()},409);
    for(const t of [amal.token,samir.token,advisor.token]){
      await api(t,'GET','/api/customers/digital-access',undefined,403);
      await api(t,'POST','/api/customers/'+cid+'/digital-access',{username:'forbidden',temporaryPassword:password()},403);
      await api(t,'POST','/api/customers/onboarding',onboarding('blocked-'+randomUUID().slice(0,8)),403);
    }
    await api(null,'POST','/api/customers/onboarding',onboarding('blocked-'+randomUUID().slice(0,8)),401);
    pass('same request idempotent; duplicate username/conflicting request rejected; input injection and unauthorized access blocked; existing Amal preserved');
    stage='bank account through dashboard';
    await button(admin.page,'Nouveau compte').click();
    await admin.page.getByLabel('Type de compte',{exact:true}).selectOption('SAVINGS');
    await admin.page.getByLabel('Solde initial (MAD)',{exact:true}).fill('250.50');
    await button(admin.page,'Vérifier le compte').click();
    const acquiring=admin.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/accounts'&&r.request().method()==='POST');
    await button(admin.page,'Confirmer la création').click();
    const accountResponse=await acquiring;assert.equal(accountResponse.status(),201);
    const account=await accountResponse.json();assert.equal(account.customerId,cid);
    await admin.page.locator('dialog').waitFor({state:'hidden'});await shot(admin.page,'04-banking-account-created');
    pass('real bank account creation from management dashboard');
    stage='first login change password';
    const next=password();let client=await firstLogin(b,username,draft.temporaryPassword,next);
    assert.equal((await api(client.token,'GET','/api/customers/me')).id,cid);
    const ownAccounts=await api(client.token,'GET','/api/accounts');
    assert.equal(ownAccounts.length,1);assert.equal(ownAccounts[0].id,account.id);assert.equal(ownAccounts[0].customerId,cid);
    await api(client.token,'GET','/api/accounts/customer/'+amalOriginal.id,undefined,404);
    await api(amal.token,'GET','/api/accounts/customer/'+cid,undefined,404);
    await api(client.token,'GET','/api/customers/'+samirOriginal.id,undefined,404);
    await client.page.getByRole('heading',{name:'Mes comptes'}).waitFor();await shot(client.page,'05-new-customer-own-account');
    pass('mandatory Keycloak password change, CLIENT-only role, issuer/sub linked to correct account, isolation both directions');
    stage='new customer credit and advisor acceptance';
    await client.page.getByRole('link',{name:'Mes crédits',exact:true}).click();
    await client.page.getByLabel('Montant du crédit en MAD').fill('1830,50');
    await client.page.getByLabel('Durée en mois').fill('12');
    await button(client.page,'Afficher le récapitulatif').click();
    const creditRequest=client.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/credits'&&r.request().method()==='POST');
    await button(client.page,'Confirmer la demande').click();
    const qr=await creditRequest;assert.equal(qr.status(),201);
    const credit=await qr.json();assert.equal(credit.status,'PENDING');
    await api(amal.token,'GET','/api/credits/'+credit.reference,undefined,404);
    await shot(client.page,'06-credit-submitted');
    await advisor.page.reload();const row=advisor.page.getByRole('row').filter({hasText:credit.reference});
    await row.getByRole('button',{name:'Accepter',exact:true}).click();
    await advisor.page.getByLabel('Motif de la décision (obligatoire)').fill('Dossier QA fictif valide.');
    const decision=advisor.page.waitForResponse(r=>/\/api\/advisor\/credits\/[^/]+\/decision$/.test(new URL(r.url()).pathname)&&r.request().method()==='POST');
    await button(advisor.page,'Confirmer la décision').click();assert.equal((await decision).status(),200);
    await shot(advisor.page,'07-advisor-accepted');
    const notices=await poll(()=>api(client.token,'GET','/api/notifications'),n=>JSON.stringify(n).includes(credit.reference));
    assert.ok(!JSON.stringify(await api(amal.token,'GET','/api/notifications')).includes(credit.reference));
    assert.ok(JSON.stringify(notices).includes(credit.reference));
    await client.page.goto(web+'/client');
    await client.page.locator('.notification-row').filter({hasText:credit.reference}).waitFor({timeout:30000});
    await shot(client.page,'08-kafka-notification');
    pass('new customer Angular credit, advisor acceptance, actual Kafka notification and owner isolation');
    stage='two-step Telegram association (disposable protocol simulation)';
    const link=await api(client.token,'POST','/api/telegram/link',undefined,201);
    const code=new URL(link.deepLink).searchParams.get('start');assert.ok(code);
    const tg=1_000_000_000_000+randomBytes(4).readUInt32BE();
    // Actual internal redemption against QA Credit Service from QA Telegram container.
    // No external Telegram request and no real account or production bot token.
    const py="import json,os,sys,urllib.request; d=json.load(sys.stdin); r=urllib.request.Request('http://credit-service:8058/internal/telegram/link/redeem',data=json.dumps(d).encode(),headers={'Content-Type':'application/json','X-Ebank-Service-Key':os.environ['EBANK_BOT_KEY']},method='POST'); print(urllib.request.urlopen(r,timeout=10).read().decode())";
    const redeemed=JSON.parse(docker(['exec','-i',idFor('telegram-bot'),'python','-c',py],JSON.stringify({telegramUserId:tg,token:code})));
    const linked=await api(client.token,'POST','/api/telegram/link/confirm',{code:redeemed.code});
    assert.equal(linked.status,'LINKED');assert.equal(linked.telegramUserId,tg);
    assert.equal((await api(client.token,'GET','/api/telegram/link')).status,'LINKED');
    await client.page.reload();await client.page.getByRole('link',{name:'Telegram',exact:true}).click();
    await shot(client.page,'09-telegram-associated');
    pass('actual two-step backend Telegram link using fictional QA Telegram ID; external bot not exercised');
    const mcpPy="import asyncio,json,os,sys,httpx\nfrom mcp import ClientSession\nfrom mcp.client.streamable_http import streamable_http_client\nasync def main():\n    d=json.load(sys.stdin)\n    h={'X-Ebank-Service-Key':os.environ['EBANK_BOT_KEY']}\n    async with httpx.AsyncClient(timeout=15,trust_env=False) as c:\n        r=await c.post('http://credit-service:8058/internal/telegram/grants',headers=h,json=d)\n        r.raise_for_status()\n        grant=r.json()['grant']\n    async with httpx.AsyncClient(headers={'Authorization':'Bearer '+os.environ['MCP_BOT_SECRET']},timeout=15,trust_env=False) as c:\n        async with streamable_http_client('http://mcp-server:8062/mcp',http_client=c) as (rx,tx,_):\n            async with ClientSession(rx,tx) as s:\n                await s.initialize()\n                a=(await s.call_tool('submit_credit_request',{'grant':grant})).structuredContent\n                b=(await s.call_tool('submit_credit_request',{'grant':grant})).structuredContent\n                assert a['ok'] and b['ok'] and a['data']['reference']==b['data']['reference']\n                assert a['data']['channel']=='TELEGRAM'\n                print(json.dumps({'reference':a['data']['reference']}))\nasyncio.run(main())";
    const mcpCredit=JSON.parse(docker(['exec','-i',idFor('telegram-bot'),'python','-c',mcpPy],JSON.stringify({telegramUserId:tg,amount:'875.40',durationMonths:6,intentId:randomUUID().replace(/-/g,'')})));
    const tgCredit=await api(client.token,'GET','/api/credits/'+mcpCredit.reference);
    assert.equal(tgCredit.channel,'TELEGRAM');assert.equal(tgCredit.status,'PENDING');
    await api(amal.token,'GET','/api/credits/'+mcpCredit.reference,undefined,404);
    pass('new linked identity can submit through real internal MCP; repeated grant returns same reference');
    stage='existing banking-only customer activation';
    const existing=await api(admin.token,'POST','/api/customers',{name:'Client bancaire QA '+randomUUID().slice(0,8),email:'banking-'+randomUUID().slice(0,8)+'@example.invalid'},201);
    let entry=(await statusList(admin.token)).find(x=>x.customerId===existing.id);assert.equal(entry.status,'NOT_PROVISIONED');
    const existingDraft={username:'qa-existing-'+randomUUID().slice(0,8),temporaryPassword:password()};
    await admin.page.reload();
    await admin.page.locator('#customer-search').fill(existing.name);
    await admin.page.getByRole('button',{name:'Ouvrir la fiche de '+existing.name}).click();
    await admin.page.getByRole('button',{name:/Activer l[’']accès en ligne/}).click();
    await admin.page.locator('#digital-username').fill(existingDraft.username);
    await admin.page.locator('#digital-password').fill(existingDraft.temporaryPassword);
    await admin.page.getByRole('button',{name:/Vérifier l[’']activation/}).click();
    const activation=admin.page.waitForResponse(r=>new URL(r.url()).pathname===('/api/customers/'+existing.id+'/digital-access')&&r.request().method()==='POST',{timeout:60000});
    await button(admin.page,'Confirmer la création').click();
    const ar=await activation;console.log('Activation HTTP '+ar.status());assert.equal(ar.status(),201);
    assert.equal((await ar.json()).status,'ACTIVE');
    await admin.page.locator('dialog').waitFor({state:'hidden'});
    await admin.page.getByTestId('selected-digital-status').filter({hasText:/^Activé$/}).waitFor();
    await shot(admin.page,'10-existing-customer-activated');
    pass('existing unlinked customer receives actual CLIENT identity through dashboard without duplicate banking record');
    stage='service failure and retry';
    admin=await login(b,'gestionnaire',process.env.EBANK_GESTIONNAIRE_PASSWORD);
    await statusList(admin.token);
    const failed=onboarding('qa-recovery-'+randomUUID().slice(0,8));
    // Keep the JWT and JWKS cached, then stop only the previously validated disposable Keycloak.
    const kid=idFor('keycloak'); const customerId=idFor('customer');
    docker(['stop',kid]);
    try {
      await api(admin.token,'POST','/api/customers/onboarding',failed,[503,504]);
    }finally{docker(['start',kid]);}
    await healthy(kid);
    admin=await login(b,'gestionnaire',process.env.EBANK_GESTIONNAIRE_PASSWORD);
    const countBeforeRetry=(await customers(admin.token)).length;
    const recovered=await api(admin.token,'POST','/api/customers/onboarding',failed,201);
    assert.equal(recovered.status,'ACTIVE');
    assert.ok((await customers(admin.token)).length<=countBeforeRetry+1);
    const repeatedRecovery=await api(admin.token,'POST','/api/customers/onboarding',failed,201);
    assert.equal(recovered.customerId,repeatedRecovery.customerId);
    pass('actual QA IdP outage, bounded failure, restart and idempotent recovery');
    stage='persistence restart';
    const snap=await statusList(admin.token);const count=(await customers(admin.token)).length;
    docker(['restart',customerId,idFor('ebank-service'),kid]);
    await healthy(customerId);await healthy(idFor('ebank-service'));await healthy(kid);
    admin=await login(b,'gestionnaire',process.env.EBANK_GESTIONNAIRE_PASSWORD);
    const after=await poll(()=>statusList(admin.token).catch(()=>null),x=>Array.isArray(x)&&x.length===snap.length,120000);
    const stable=x=>JSON.stringify(x.map(v=>[String(v.customerId),v.username??null,v.status]).sort((a,b)=>a[0].localeCompare(b[0])));
    assert.equal(createHash('sha256').update(stable(after)).digest('hex'),createHash('sha256').update(stable(snap)).digest('hex'));
    assert.equal((await customers(admin.token)).length,count);
    client=await login(b,username,next);
    assert.equal((await api(client.token,'GET','/api/customers/me')).id,cid);
    assert.equal((await api(client.token,'GET','/api/accounts'))[0].id,account.id);
    assert.equal((await api(client.token,'GET','/api/credits/'+credit.reference)).status,'ACCEPTED');
    assert.equal((await api(client.token,'GET','/api/credits/'+mcpCredit.reference)).channel,'TELEGRAM');
    assert.ok(JSON.stringify(await api(client.token,'GET','/api/notifications')).includes(credit.reference));
    assert.equal((await api(client.token,'GET','/api/telegram/link')).status,'LINKED');
    pass('identity, banking record/account, status, credit, notification and Telegram link persist after scoped restart');
    stage='final original identity check';
    amal=await login(b,'amal',process.env.EBANK_AMAL_PASSWORD);samir=await login(b,'samir',process.env.EBANK_SAMIR_PASSWORD);
    assert.equal((await api(amal.token,'GET','/api/customers/me')).id,amalOriginal.id);
    assert.equal((await api(samir.token,'GET','/api/customers/me')).id,samirOriginal.id);
    pass('existing Amal and Samir identities remain intact');
    stage='credential log review';
    const secrets=[draft.temporaryPassword,next,existingDraft.temporaryPassword,failed.temporaryPassword,process.env.EBANK_ONBOARDING_CLIENT_SECRET].filter(Boolean);
    for(const svc of ['customer','gateway','keycloak','angular']) {
      const result=spawnSync('docker',['logs',idFor(svc)],{encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
      assert.equal(result.status,0);
      const logs=result.stdout+result.stderr;
      assert.ok(!secrets.some(s=>logs.includes(s)),'Sensitive QA credential in logs');
    }
    pass('no temporary passwords, changed password or onboarding service secret found in QA logs');
  } finally {await b.close();}
}
async function verifyExistingPersistence(){
  preflight();
  await fs.mkdir(capture,{recursive:true});
  const b=await chromium.launch({executablePath:process.env.EBANK_CHROMIUM||undefined,headless:true,chromiumSandbox:false});
  try {
    stage='existing data before restart';
    const admin=await login(b,'gestionnaire',process.env.EBANK_GESTIONNAIRE_PASSWORD);
    const amal=await login(b,'amal',process.env.EBANK_AMAL_PASSWORD);
    const samir=await login(b,'samir',process.env.EBANK_SAMIR_PASSWORD);
    const canonical=x=>Array.isArray(x)?x.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
    const digest=x=>createHash('sha256').update(JSON.stringify(canonical(x))).digest('hex');
    async function snapshot(){
      const bankCustomers=await customers(admin.token);
      const identities=await statusList(admin.token);
      const allAccounts=[];
      for(const c of bankCustomers) allAccounts.push(...await api(admin.token,'GET','/api/accounts/customer/'+c.id));
      const personal=[];
      for(const actor of [amal,samir]){
        personal.push({me:await api(actor.token,'GET','/api/customers/me'),accounts:await api(actor.token,'GET','/api/accounts'),credits:await api(actor.token,'GET','/api/credits/page?page=0&size=100'),notifications:await api(actor.token,'GET','/api/notifications')});
      }
      return {fingerprint:digest({bankCustomers,identities,allAccounts,personal}),customers:bankCustomers.length,accounts:allAccounts.length};
    }
    const before=await snapshot();
    stage='isolated H2 service restart';
    const customer=idFor('customer'),accounts=idFor('ebank-service');
    docker(['restart',customer,accounts]);
    await healthy(customer);await healthy(accounts);
    // Discovery may advertise a healthy service before the Gateway refreshes its registry.
    // Only harmless GET snapshots are retried, never a mutation.
    const after=await poll(()=>snapshot().catch(()=>null),x=>x&&x.fingerprint===before.fingerprint,180000);
    assert.deepEqual(after,before);
    pass('all banking customers, linked identities, accounts and two owner snapshots identical after scoped restart');
    console.log('PASS canonical SHA-256 unchanged; customers='+after.customers+' accounts='+after.accounts+'; no writes');
    await shot(admin.page,'persistence-admin');
    await shot(amal.page,'persistence-client');
  } finally { await b.close(); }
}
(persistenceOnly?verifyExistingPersistence():run()).catch(e=>{console.error('FAIL stage: '+stage+' ('+e.name+') '+(String(e.message).match(/^(GET|POST|DELETE) \/api\/[a-zA-Z0-9/-]+ HTTP \d+; expected [0-9/]+$/)?.[0]||'see stage; sensitive values omitted'));process.exitCode=1;});
