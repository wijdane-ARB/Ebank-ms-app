'use strict';
// Real browser, writes fictional records only to a distinct, explicitly scoped QA stack.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {resolve,join} = require('node:path');
const {chromium} = require('playwright-core');
const project=process.env.EBANK_QA_PROJECT;
const local = name => {
  const u = new URL(process.env[name]);
  assert.ok(u.protocol==='http:' && u.hostname==='localhost' && u.port && u.pathname==='/' && !u.username && !u.password && !u.search && !u.hash, 'Expected explicit loopback origin: '+name);
  return u;
};
const web=local('EBANK_QA_BASE'), kc=local('EBANK_QA_KEYCLOAK');
const capture=resolve(process.env.EBANK_SCREENSHOTS||'.qa-screenshots/gestionnaire');
const pass = message=>console.log('PASS '+message);
const run=(args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}).trim();
function preflight(){
  assert.equal(process.env.EBANK_QA_DEMO,'true');
  assert.match(project||'',/^ebank-academic-gestionnaire-test(?:-[a-z0-9]+)?$/,'Dedicated disposable project required');
  for(const [service,port,host] of [['angular','80/tcp',web.port],['keycloak','8080/tcp',kc.port]]){
    const id=run(['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service='+service,'--format','{{.ID}}']);
    assert.match(id,/^[a-f0-9]+$/);
    const bindings=JSON.parse(run(['inspect','--format','{{json .NetworkSettings.Ports}}',id]))[port];
    assert.ok(bindings.length===1&&bindings[0].HostIp==='127.0.0.1'&&bindings[0].HostPort===host,'Wrong QA port binding');
  }
  for(const [service,volume] of [['customer','customer-data'],['ebank-service','accounts-data'],['postgres','credit-db'],['notification-postgres','notification-db']]){
    const id=run(['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service='+service,'--format','{{.ID}}']);
    const mounts=JSON.parse(run(['inspect','--format','{{json .Mounts}}',id]));
    assert.ok(mounts.some(m=>m.Type==='volume'&&m.Name===project+'_'+volume),'Wrong volume: '+service);
  }
}
async function login(page,user){
  await page.goto(web.href);
  await page.getByRole('button',{name:/Se connecter à E-Bank/}).click();
  await page.locator('#username').fill(user);
  await page.locator('#password').fill(process.env['EBANK_'+user.toUpperCase()+'_PASSWORD']);
  const response=page.waitForResponse(r=>r.url().startsWith(kc.origin+'/realms/ebank-realm/protocol/openid-connect/token')&&r.request().method()==='POST');
  await page.locator('#kc-login').click();
  const result=await response;assert.equal(result.status(),200);
  const token=(await result.json()).access_token;
  return token;
}
async function api(token,method,path,data){
  assert.ok(path.startsWith('/api/'));
  return fetch(new URL(path,web),{method,headers:{Authorization:'Bearer '+token,...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined,redirect:'error'});
}
const screenshot=(p,name)=>p.screenshot({path:join(capture,name+'.png'),fullPage:true,animations:'disabled'});
async function test(){
  preflight();
  for(const name of ['AMAL','SAMIR','CONSEILLER','GESTIONNAIRE'])assert.ok(process.env['EBANK_'+name+'_PASSWORD'],'Missing QA demo password');
  const cfg=await (await fetch(new URL('/runtime.config.js',web))).text();
  assert.ok(cfg.includes(kc.origin),'Incorrect issuer config');
  await fs.mkdir(capture,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.EBANK_CHROMIUM||undefined,headless:true,chromiumSandbox:false});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:950}});
    const admin=await login(page,'gestionnaire');
    await page.getByRole('heading',{name:'Espace gestionnaire'}).waitFor();
    await page.getByRole('heading',{name:'Répertoire des clients'}).waitFor();
    const customers=await api(admin,'GET','/api/customers');assert.equal(customers.status,200);
    const count=(await customers.json()).length;
    assert.equal((await api(admin,'GET','/api/accounts')).status,200);
    assert.equal((await api(admin,'GET','/api/notifications')).status,403);
    assert.equal((await api(admin,'GET','/api/advisor/credits')).status,403);
    pass('ADMIN has directory/account access, not notifications or credit decisions');
    await screenshot(page,'gestionnaire-overview');
    const id=randomUUID().slice(0,8);
    const name='Client de test '+id,email='qa-'+id+'@example.invalid';
    await page.getByRole('button',{name:'Nouveau client',exact:true}).click();
    await page.getByRole('radio',{name:/Fiche bancaire uniquement/}).check();
    await page.getByLabel('Nom du client',{exact:true}).fill(name);
    await page.getByLabel('Adresse e-mail',{exact:true}).fill(email);
    await page.getByRole('button',{name:'Vérifier la fiche',exact:true}).click();
    const createCustomer=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/customers'&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Confirmer la création',exact:true}).click();
    const createdResponse=await createCustomer;assert.ok([200,201].includes(createdResponse.status()));
    const customer=await createdResponse.json();assert.ok(customer.id!=null);
    const updated=await (await api(admin,'GET','/api/customers')).json();
    assert.equal(updated.length,count+1);assert.equal(updated.filter(x=>x.id===customer.id&&x.name===name).length,1);
    pass('Validated customer creation; real API record, no automatic Keycloak identity provision');
    await page.getByRole('heading',{name:'Fiche client'}).waitFor();
    await page.getByRole('button',{name:'Nouveau compte',exact:true}).click();
    await page.getByLabel('Type de compte',{exact:true}).selectOption('SAVINGS');
    await page.getByLabel('Solde initial (MAD)',{exact:true}).fill('250.50');
    await page.getByRole('button',{name:'Vérifier le compte',exact:true}).click();
    const createAccount=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/accounts'&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Confirmer la création',exact:true}).click();
    const accountResponse=await createAccount;assert.ok([200,201].includes(accountResponse.status()));
    const account=await accountResponse.json();assert.equal(account.customerId,customer.id);
    const accounts=await (await api(admin,'GET','/api/accounts/customer/'+customer.id)).json();
    assert.ok(accounts.some(a=>a.id===account.id&&a.type==='SAVINGS'&&Number(a.balance)===250.5));
    pass('Validated savings-account creation and persisted customer association');
    await screenshot(page,'gestionnaire-client-compte');
    const client=await browser.newPage();
    const amal=await login(client,'amal');
    assert.equal((await api(amal,'GET','/api/customers/'+customer.id)).status,404);
    assert.equal((await api(amal,'GET','/api/accounts/customer/'+customer.id)).status,404);
    assert.equal((await api(amal,'POST','/api/customers',{name:'Must not exist',email:'blocked@example.invalid'})).status,403);
    const advisorPage=await browser.newPage();
    const advisor=await login(advisorPage,'conseiller');
    assert.equal((await api(advisor,'GET','/api/customers')).status,403);
    assert.equal((await api(advisor,'GET','/api/accounts')).status,403);
    pass('Client and advisor cannot use admin directory or creation permissions');
    await page.getByRole('button',{name:/mode sombre/i}).click();
    await screenshot(page,'gestionnaire-dark');
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
    await screenshot(page,'gestionnaire-mobile');
    pass('Dark theme and responsive mobile viewport');
  }finally{await browser.close();}
}
test().catch(e=>{console.error('QA stopped:',e.message);process.exitCode=1;});
