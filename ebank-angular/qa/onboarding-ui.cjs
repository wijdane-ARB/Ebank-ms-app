
'use strict';
// UI retry test: live disposable gestionnaire login and actual Angular UI; POST failure is deliberately
// intercepted in this browser only (fictional draft never reaches or mutates the server).
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const project='ebank-secure-onboarding-qa',web='http://localhost:14400',kc='http://localhost:28400';
assert.equal(process.env.EBANK_QA_DEMO,'true','Disposable QA only');
assert.equal(process.env.EBANK_QA_PROJECT,project);
assert.equal(process.env.EBANK_QA_BASE,web);
assert.equal(process.env.EBANK_QA_KEYCLOAK,kc);
assert.ok(process.env.EBANK_GESTIONNAIRE_PASSWORD,'Missing fictional QA login');
const docker=args=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}).trim();
for(const [service,port,host] of [['angular','80/tcp','14400'],['keycloak','8080/tcp','28400']]){
 const id=docker(['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service='+service,'--format','{{.ID}}']);
 assert.match(id,/^[a-f0-9]+$/);
 const bindings=JSON.parse(docker(['inspect','--format','{{json .NetworkSettings.Ports}}',id]))[port];
 assert.ok(bindings.length===1&&bindings[0].HostIp==='127.0.0.1'&&bindings[0].HostPort===host);
 if(service==='angular') assert.equal(docker(['inspect','--format','{{.Config.Image}}',id]),'ebank-angular:secure-onboarding-review-20261226');
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.EBANK_CHROMIUM||undefined,headless:true,chromiumSandbox:false});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  await page.goto(web);await page.getByRole('button',{name:/Se connecter/}).click();
  await page.locator('#username').fill('gestionnaire');
  await page.locator('#password').fill(process.env.EBANK_GESTIONNAIRE_PASSWORD);
  await page.locator('#kc-login').click();
  await page.getByRole('heading',{name:'Répertoire des clients'}).waitFor({timeout:45000});
  const recorded=[];
  await page.route(web+'/api/customers/onboarding',async route=>{
   assert.equal(route.request().method(),'POST');
   recorded.push(route.request().postDataJSON());
   await route.fulfill({status:503,contentType:'application/json',body:'{}'});
  });
  const suffix=randomUUID().slice(0,8);
  await button(page,'Nouveau client').click();
  await page.getByLabel('Nom du client',{exact:true}).fill('Retry UI QA '+suffix);
  await page.getByLabel('Adresse e-mail',{exact:true}).fill('retry-ui-'+suffix+'@example.invalid');
  await page.locator('#digital-username').fill('retry-ui-'+suffix);
  const passwordInput=page.locator('#digital-password');
  await button(page,'Générer un mot de passe sécurisé').click();
  const secret=await passwordInput.inputValue();
  assert.ok(secret.length===24,'Password generator did not create the expected length');
  assert.equal(await passwordInput.getAttribute('type'),'password');
  await button(page,'Vérifier la fiche').click();
  assert.ok(await page.getByText(/Affichez une fois le mot de passe généré/).isVisible());
  await button(page,'Afficher une fois').click();assert.equal(await passwordInput.getAttribute('type'),'text');
  await button(page,'Masquer').click();assert.equal(await passwordInput.getAttribute('type'),'password');
  assert.ok(await button(page,'Afficher une fois').isDisabled());
  await button(page,'Vérifier la fiche').click();
  assert.ok(!(await page.locator('dialog').innerText()).includes(secret),'Confirmation must not display the secret');
  await button(page,'Confirmer la création').click();
  await page.locator('dialog').waitFor({state:'hidden'});
  await button(page,'Abandonner la reprise').waitFor();
  await button(page,'Nouveau client').waitFor();
  assert.ok(await button(page,'Nouveau client').isDisabled());
  await page.locator('#digital-password').waitFor();
  assert.ok(await passwordInput.getAttribute('readonly')!==null,'Original password must not be editable during retry');
  assert.equal(await passwordInput.getAttribute('type'),'password');
  await button(page,'Reprendre l’inscription').click();
  await button(page,'Confirmer la création').click();
  await page.locator('dialog').waitFor({state:'hidden'});
  await button(page,'Abandonner la reprise').waitFor();
  assert.equal(recorded.length,2);
  assert.match(recorded[0].requestId,/^[a-f0-9-]{36}$/);
  assert.equal(recorded[0].requestId,recorded[1].requestId);
  assert.ok(recorded.every(x=>x.temporaryPassword===secret),'Retry must reuse the chosen password');
  assert.ok(recorded[0].name===recorded[1].name&&recorded[0].email===recorded[1].email&&recorded[0].username===recorded[1].username);
  assert.deepEqual(Object.keys(recorded[1]).sort(),['email','name','requestId','temporaryPassword','username']);
  assert.equal(await page.evaluate(s=>[localStorage,sessionStorage].some(store=>Object.keys(store).some(k=>(store.getItem(k)||'').includes(s))),secret),false,'Browser storage must not contain the password');
  page.once('dialog',dialog=>dialog.accept());
  await button(page,'Abandonner la reprise').click();
  await passwordInput.waitFor({state:'detached'});
  await button(page,'Nouveau client').click();
  assert.ok(await page.locator('#digital-password').inputValue()==='','New operation must not revive prior secret');
  console.log('PASS live Angular UI with intercepted POST 503: masked generation, one reveal, confirmation without secret, exact request ID/password retry, no browser storage and explicit abandon');
 }finally{await browser.close();}
})().catch(()=>{console.error('QA UI onboarding retry test failed (request values withheld)');process.exitCode=1;});
