'use strict';
// Real Keycloak/browser workflow, no mutations of customer, account or credit records.
// Use only a separate fictional demonstration deployment and its credentials.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const fs = require('node:fs/promises');
const path = require('node:path');
if (process.env.EBANK_QA_DEMO !== 'true') throw new Error('Explicit disposable QA authorization required.');
const web = new URL(process.env.EBANK_QA_BASE || 'invalid:');
const kc = new URL(process.env.EBANK_QA_KEYCLOAK || 'invalid:');
for(const origin of [web,kc]){
  assert.equal(origin.protocol,'http:');
  assert.equal(origin.hostname,'localhost');
  assert.equal(origin.pathname,'/');
  assert.ok(origin.port);
}
const roles = [
  {user:'amal',role:'CLIENT',home:'/client',label:'Espace client',menu:['Mes comptes','Mes crédits','Telegram'],denied:['/gestionnaire','/conseiller']},
  {user:'samir',role:'CLIENT',home:'/client',label:'Espace client',menu:['Mes comptes','Mes crédits','Telegram'],denied:['/gestionnaire','/conseiller']},
  {user:'conseiller',role:'CONSEILLER',home:'/conseiller',label:'Conseiller',menu:['Suivi conseiller'],denied:['/gestionnaire','/client']},
  {user:'gestionnaire',role:'ADMIN',home:'/gestionnaire',label:'Gestionnaire',menu:['Administration'],denied:['/conseiller','/client']}
];
const passwords=Object.fromEntries(roles.map(({user})=>[user,process.env['EBANK_'+user.toUpperCase()+'_PASSWORD']]));
assert.ok(Object.values(passwords).every(value=>typeof value==='string'&&value.length>=8),'Missing demo credentials');
const report=message=>console.log('PASS '+message);
const pathname=p=>new URL(p.url()).pathname;
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const visible=l=>l.waitFor({state:'visible',timeout:30000});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const loginLabel='Se connecter à E-Bank';
const configuration=web.origin+'/runtime.config.js';
async function preflight(){
  const config=await fetch(configuration,{redirect:'error'});
  assert.ok(config.ok);
  assert.ok((await config.text()).includes(kc.origin),'Frontend not connected to the explicit QA identity provider');
  const url=kc.origin+'/realms/ebank-realm/.well-known/openid-configuration';
  const metadata=await fetch(url,{redirect:'error'});
  assert.ok(metadata.ok);
  assert.equal((await metadata.json()).issuer,kc.origin+'/realms/ebank-realm');
}
async function expectHome(page,fixture){
  await page.waitForURL(url=>url.origin===web.origin && url.pathname===fixture.home,{timeout:30000});
  await visible(page.getByText(fixture.label,{exact:true}).first());
  const nav=page.getByRole('navigation',{name:'Navigation principale'});
  await visible(nav);
  assert.deepEqual((await nav.getByRole('link').allTextContents()).map(s=>s.trim()),fixture.menu);
  assert.equal(await button(page,loginLabel).count(),0);
}
async function verifyRole(browser,fixture){
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await ctx.newPage();
  try{
    await page.goto(web.origin+'/connexion',{waitUntil:'domcontentloaded'});
    await visible(button(page,loginLabel));
    const requestPromise=page.waitForRequest(r=>{
      const url=new URL(r.url());
      return url.origin===kc.origin&&url.pathname.endsWith('/openid-connect/auth')&&
        url.searchParams.get('code_challenge_method')==='S256';
    });
    await button(page,loginLabel).click();
    await requestPromise;
    await page.locator('#username').fill(fixture.user);
    await page.locator('#password').fill(passwords[fixture.user]);
    const responsePromise=page.waitForResponse(r=>new URL(r.url()).origin===kc.origin&&
       new URL(r.url()).pathname.endsWith('/openid-connect/token')&&
       r.request().method()==='POST'&&new URLSearchParams(r.request().postData()||'').get('grant_type')==='authorization_code');
    await page.locator('#kc-login').click();
    const tokenResponse=await responsePromise;
    assert.equal(tokenResponse.status(),200);
    const {access_token}=await tokenResponse.json();
    const claims=JSON.parse(Buffer.from(access_token.split('.')[1],'base64url').toString('utf8'));
    assert.equal(claims.iss,kc.origin+'/realms/ebank-realm');
    assert.equal(claims.preferred_username,fixture.user);
    // No implicit promotion of a demo account into other banking roles.
    assert.deepEqual(claims.realm_access.roles.filter(x=>['CLIENT','CONSEILLER','ADMIN'].includes(x)),[fixture.role]);
    await expectHome(page,fixture);
    report(fixture.user+' login and exact role workspace/navigation');
    await page.goto(web.origin+'/connexion',{waitUntil:'domcontentloaded'});
    await expectHome(page,fixture);
    report(fixture.user+' direct authenticated login route redirected');
    await page.reload({waitUntil:'domcontentloaded'});
    await expectHome(page,fixture);
    report(fixture.user+' refresh restores role-specific workspace');
    for(const target of fixture.denied){
      await page.goto(web.origin+target,{waitUntil:'domcontentloaded'});
      await visible(heading(page,'Accès refusé'));
      assert.equal(pathname(page),'/acces-refuse');
      assert.equal(await button(page,loginLabel).count(),0);
      await page.getByRole('link',{name:'Retour à mon espace',exact:true}).click();
      await expectHome(page,fixture);
    }
    report(fixture.user+' unauthorized route denial and safe return');
    if(fixture.user==='gestionnaire'){
      await button(page,'Activer le mode sombre').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
      await page.setViewportSize({width:390,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Mobile layout horizontally overflows');
      await button(page,'Activer le mode clair').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
      if(process.env.EBANK_SCREENSHOTS){
        await fs.mkdir(process.env.EBANK_SCREENSHOTS,{recursive:true});
        await page.screenshot({path:path.join(process.env.EBANK_SCREENSHOTS,'gestionnaire-mobile-light.png'),fullPage:true,animations:'disabled'});
      }
      report('gestionnaire theme toggle and mobile shell');
    }
    await button(page,'Se déconnecter').click();
    await page.waitForURL(url=>url.origin===web.origin && url.pathname==='/connexion',{timeout:30000});
    await visible(button(page,loginLabel));
    assert.equal(await page.getByRole('navigation',{name:'Navigation principale'}).count(),0);
    await page.goBack({waitUntil:'domcontentloaded'}).catch(()=>{});
    // Back can land on a prior Keycloak screen; direct private route is the decisive
    // check that neither a cached dashboard nor a new SSO session is revived.
    if(new URL(page.url()).origin===web.origin){
      assert.equal(await page.getByRole('navigation',{name:'Navigation principale'}).count(),0);
    }
    await page.goto(web.origin+fixture.home,{waitUntil:'domcontentloaded'});
    await visible(button(page,loginLabel));
    assert.equal(pathname(page),'/connexion');
    report(fixture.user+' Keycloak logout, back and protected route closure');
  }finally{await ctx.close();}
}
(async()=>{
 await preflight();
 const browser=await chromium.launch({executablePath:process.env.EBANK_CHROMIUM||undefined,headless:true,chromiumSandbox:false});
 try{for(const fixture of roles) await verifyRole(browser,fixture);}
 finally{await browser.close();}
})().catch(error=>{console.error(error.name+': role browser verification failed (credentials and tokens omitted)');process.exitCode=1;});
