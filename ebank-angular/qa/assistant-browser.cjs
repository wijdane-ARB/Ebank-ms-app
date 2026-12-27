/* Actual E-Bank browser QA. No model/API mocks. Only an isolated fictional-data stack. */
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const fs=require('node:fs/promises');
const {resolve,join}=require('node:path');
if(process.env.EBANK_QA_DEMO!=='true') throw Error('Use only the disposable academic demonstration stack (EBANK_QA_DEMO=true).');
const web=new URL(process.env.EBANK_QA_BASE||'http://localhost:14400');
const kc=new URL(process.env.EBANK_QA_KEYCLOAK||'http://localhost:28400');
for(const u of [web,kc]) if(u.protocol!=='http:'||u.hostname!=='localhost'||u.pathname!=='/'||!u.port||u.username||u.password||u.search||u.hash) throw Error('Require isolated local loopback origins.');
if(web.port==='4200'||kc.port==='28090') throw Error('Refusing to exercise the official deployment.');
const password={
  amal:process.env.EBANK_AMAL_PASSWORD,
  samir:process.env.EBANK_SAMIR_PASSWORD,
  conseiller:process.env.EBANK_CONSEILLER_PASSWORD,
  gestionnaire:process.env.EBANK_GESTIONNAIRE_PASSWORD,
};
if(Object.values(password).some(x=>!x)) throw Error('Provide the four isolated fixture passwords privately in environment variables.');
const captureDir=resolve(process.env.EBANK_SCREENSHOTS||'.qa-screenshots/assistant');
const visible=l=>l.waitFor({state:'visible',timeout:120000});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const pathOf=url=>new URL(url).pathname;
const check=name=>console.log('PASS '+name);
const screenshot=(p,name)=>p.screenshot({path:join(captureDir,name+'.png'),animations:'disabled',fullPage:true});
async function login(page,user){
  await page.goto(web.href,{waitUntil:'domcontentloaded'});
  await visible(button(page,'Se connecter à E-Bank'));
  await button(page,'Se connecter à E-Bank').click();
  await visible(page.locator('#username'));
  await page.locator('#username').fill(user);
  await page.locator('#password').fill(password[user]);
  const token=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).origin===kc.origin&&pathOf(r.url()).endsWith('/openid-connect/token'));
  await page.locator('#kc-login').click();
  assert.equal((await token).status(),200);
  await visible(page.getByRole('link',{name:'Assistant E-Bank',exact:true}));
}
async function countCredits(page){
  const response=page.waitForResponse(r=>r.request().method()==='GET'&&pathOf(r.url())==='/api/credits/page');
  await page.getByRole('link',{name:'Mes crédits',exact:true}).click();
  const r=await response;
  assert.equal(r.status(),200);
  return (await r.json()).totalElements;
}
async function openWorkspace(page){
  await page.getByRole('link',{name:'Assistant E-Bank',exact:true}).click();
  await visible(page.getByRole('heading',{name:'Votre assistant E-Bank',exact:true}));
}
async function action(page, endpoint, trigger, expectedStatus=[200,201]){
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&pathOf(r.url())===endpoint,{timeout:120000});
  await trigger();
  const res=await response;
  assert.ok(expectedStatus.includes(res.status()),endpoint+' status '+res.status());
  const body=await res.json();
  assert.ok(typeof body.reply==='string'&&body.reply.trim(),'No actual assistant reply');
  await visible(page.locator('.assistant-message').last());
  return {body,request:res.request().postDataJSON()};
}
async function ask(page,text){
  await page.locator('#assistant-message-full').fill(text);
  return action(page,'/api/ai/chat',()=>button(page,'Envoyer le message').click());
}
async function run(){
  await fs.mkdir(captureDir,{recursive:true});
  const b=await chromium.launch({executablePath:process.env.EBANK_CHROMIUM||undefined,headless:true,chromiumSandbox:false});
  try{
    const client=await b.newPage();
    await login(client,'amal');
    const initial=await countCredits(client);
    await openWorkspace(client);
    const {body:first,request}=await ask(client,'Quel est mon solde total ?');
    assert.equal(first.sessionId,request.sessionId);
    assert.ok(!first.pending);
    check('authenticated client received actual balance response');
    await screenshot(client,'assistant-01-solde');
    const preparation=await ask(client,'Je souhaite demander un crédit de 30000 DH sur 24 mois.');
    assert.equal(preparation.body.sessionId,first.sessionId);
    assert.ok(preparation.body.pending&&preparation.body.pending.operationId,'Model must produce a structured preparation with no autonomous financial write');
    await visible(button(client,'Confirmer la demande'));
    await screenshot(client,'assistant-02-preparation');
    assert.equal(await countCredits(client),initial,'Preparation alone must not create any credit');
    await openWorkspace(client);
    const cancelled=await action(client,'/api/ai/cancel',()=>button(client,'Annuler').click());
    assert.equal(cancelled.request.operationId,preparation.body.pending.operationId);
    assert.ok(!cancelled.body.pending);
    assert.equal(await countCredits(client),initial,'Cancellation must not create any credit');
    check('explicit cancellation preserved credit count');
    if(process.env.EBANK_QA_AI_WRITE==='true'){
      await openWorkspace(client);
      const again=await ask(client,'Prépare une demande de crédit de 4000 DH sur 12 mois.');
      assert.ok(again.body.pending);
      await visible(button(client,'Confirmer la demande'));
      const confirmed=await action(client,'/api/ai/confirm',()=>button(client,'Confirmer la demande').click());
      assert.equal(confirmed.request.operationId,again.body.pending.operationId);
      assert.deepEqual(Object.keys(confirmed.request).sort(),['operationId','sessionId']);
      assert.ok(!confirmed.body.pending);
      assert.equal(await countCredits(client),initial+1,'Only the explicit confirmation may create one request');
      check('explicit confirmation inserted exactly one credit');
    }
    await openWorkspace(client);
    const previous=first.sessionId;
    const erased=client.waitForResponse(r=>r.request().method()==='DELETE'&&pathOf(r.url())==='/api/ai/session');
    await button(client,'Effacer la conversation').click();
    assert.ok([200,204].includes((await erased).status()));
    const renewed=await ask(client,'Quels sont mes comptes bancaires ?');
    assert.notEqual(previous,renewed.body.sessionId);
    check('explicit clear created a fresh session');
    await button(client,'Activer le mode sombre').click();
    await screenshot(client,'assistant-03-sombre');
    await client.setViewportSize({width:390,height:844});
    assert.ok(await client.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
    await screenshot(client,'assistant-04-mobile');
    check('mobile dark-mode layout does not overflow');

    const other=await b.newPage();
    await login(other,'samir');
    await openWorkspace(other);
    assert.equal(await other.locator('.assistant-message').count(),0);
    const otherReply=await ask(other,'Quel est mon solde total ?');
    assert.notEqual(otherReply.body.sessionId,renewed.body.sessionId);
    check('independent client browser has independent session and no prior messages');
    await other.close();

    for(const [user,question] of [['conseiller','Présente les statistiques des crédits.'],['gestionnaire','Résume les statistiques des clients et des comptes.']]){
      const page=await b.newPage();
      await login(page,user);
      await openWorkspace(page);
      const response=await ask(page,question);
      assert.ok(!response.body.pending);
      assert.equal(await button(page,'Confirmer la demande').count(),0);
      await screenshot(page,'assistant-'+user);
      check(user+' actual role-scoped response and no financial confirmation action');
      await page.close();
    }
    await client.close();
  }finally{await b.close();}
}
run().catch(e=>{console.error('FAIL actual assistant browser QA:',e.name,e.message);process.exitCode=1});
