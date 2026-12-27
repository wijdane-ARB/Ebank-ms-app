/* Physical browser with the real local demo stack, not a mock.
   Creates two training credit requests and decides them. Use a disposable database. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {resolve, join} = require('node:path');
const {chromium} = require('playwright-core');

if (process.env.EBANK_QA_DEMO !== 'true') throw new Error('Use EBANK_QA_DEMO=true only with the disposable demonstration stack.');
const web = new URL(process.env.EBANK_QA_BASE || 'http://localhost:4200');
if (web.protocol !== 'http:' || web.hostname !== 'localhost' || web.pathname !== '/') throw new Error('Expected the local demonstration origin (http://localhost:<port>/).');
const keycloak = new URL(process.env.EBANK_QA_KEYCLOAK || 'http://localhost:28090');
if (keycloak.protocol !== 'http:' || keycloak.hostname !== 'localhost' || keycloak.pathname !== '/' || !keycloak.port || keycloak.username || keycloak.password || keycloak.search || keycloak.hash) throw new Error('Expected a local Keycloak origin.');
const passwords = [
  process.env.EBANK_AMAL_PASSWORD, process.env.EBANK_SAMIR_PASSWORD, process.env.EBANK_CONSEILLER_PASSWORD
];
if (passwords.some(p => !p)) throw new Error('Set the three EBANK_*_PASSWORD demonstration variables.');
const captureDir = resolve(process.env.EBANK_SCREENSHOTS || '.qa-screenshots');
const record=require('../../tests/qa-screen-record.cjs').makeRecorder(captureDir,web.href,keycloak.href);
const heading = (p,name) => p.getByRole('heading',{name});
const button = (p,name) => p.getByRole('button',{name,exact:true});
const link = (p,name) => p.getByRole('link',{name,exact:true});
const visible = l => l.waitFor({state:'visible',timeout:20000});
const check = (name) => console.log(`PASS ${name}`);
const safeScreenshot = (page,name) => page.screenshot({path:join(captureDir,name+'.png'),animations:'disabled',fullPage:true});
const pathname = url => new URL(url).pathname;

async function login(page, user, password, image) {
  await page.goto(web.href,{waitUntil:'domcontentloaded'});
  await visible(button(page,'Se connecter à E-Bank'));
  if (image) await safeScreenshot(page,'angular-01-accueil');
  const authRequest = page.waitForRequest(r => {
    const u = new URL(r.url());
    return u.origin === keycloak.origin && u.pathname.endsWith('/openid-connect/auth') &&
      u.searchParams.get('response_type') === 'code' && u.searchParams.get('code_challenge_method') === 'S256' &&
      (u.searchParams.get('code_challenge') ?? '').length > 25;
  });
  await button(page,'Se connecter à E-Bank').click();
  await authRequest;
  await visible(page.locator('#username'));
  if (image) await safeScreenshot(page,'angular-02-login-keycloak');
  await page.locator('#username').fill(user);
  await page.locator('#password').fill(password);
  const tokenResponse = page.waitForResponse(r => {
    const req = r.request();
    const u = new URL(req.url());
    const form = new URLSearchParams(req.postData() ?? '');
    return u.origin===keycloak.origin && u.pathname.endsWith('/openid-connect/token') && req.method()==='POST' &&
      form.get('grant_type') === 'authorization_code' &&
      (form.get('code_verifier') ?? '').length > 25;
  });
  await page.locator('#kc-login').click();
  assert.equal((await tokenResponse).status(),200);
}

async function create(page,amount,months,capture) {
  await page.getByLabel('Montant du crédit en MAD').fill(amount);
  await page.getByLabel('Durée en mois').fill(String(months));
  let posted = false;
  const track = req => {
    if (req.method() === 'POST' && pathname(req.url()) === '/api/credits') posted = true;
  };
  page.on('request',track);
  await button(page,'Afficher le récapitulatif').click();
  await visible(heading(page,'Récapitulatif'));
  if (capture) await safeScreenshot(page,'angular-05-recapitulatif');
  assert.equal(posted,false,'No submission is emitted at the summary step');
  const response = page.waitForResponse(r => r.request().method()==='POST' && pathname(r.url())==='/api/credits');
  await button(page,'Confirmer la demande').click();
  const request = await response;
  assert.equal(request.status(),201);
  assert.ok(request.request().headers()['idempotency-key']);
  await visible(page.getByText('Votre demande a bien été enregistrée.'));
  if (capture) await safeScreenshot(page,'angular-06-demande-confirmee');
  page.off('request',track);
  const created = await request.json();
  assert.equal(created.channel,'ANGULAR');
  assert.equal(created.status,'PENDING');
  assert.ok(created.reference);
  return created.reference;
}

async function decide(page,reference,action,reason) {
  const row = page.getByRole('row').filter({hasText:reference});
  await visible(row);
  await row.getByRole('button',{name:action,exact:true}).click();
  await visible(page.getByLabel('Motif de la décision (obligatoire)'));
  assert.ok(await button(page,'Confirmer la décision').isDisabled());
  await page.getByLabel('Motif de la décision (obligatoire)').fill(reason);
  const response = page.waitForResponse(r =>
    r.request().method()==='POST' && /\/api\/advisor\/credits\/[^/]+\/decision$/.test(pathname(r.url())));
  await button(page,'Confirmer la décision').click();
  assert.equal((await response).status(),200);
  await visible(row.getByText(reason,{exact:false}));
  assert.equal(await row.getByRole('button').count(),0);
}

async function run() {
  await fs.mkdir(captureDir,{recursive:true});
  const browser = await chromium.launch({
    executablePath: process.env.EBANK_CHROMIUM || undefined, headless:true,
    chromiumSandbox:false
  });
  try {
    const amal = await browser.newPage({ viewport:{width:1400,height:940} });
    amal.on('response', r => { const p=new URL(r.url()).pathname; if (p.startsWith('/api/')) console.log(`HTTP ${r.status()} ${p}`); });
    await login(amal,'amal',passwords[0],true);
    await visible(heading(amal,'Mes comptes'));
    await visible(amal.locator('.account').first());
    await safeScreenshot(amal,'angular-03-espace-client');
    await record(amal,'Consultation et ouverture du formulaire',async()=>{
      await link(amal,'Mes crédits').click();
      await visible(heading(amal,'Demander un crédit'));
      await safeScreenshot(amal,'angular-04-formulaire-credit');
    });
    const first = await record(amal,'Première demande : formulaire, récapitulatif et confirmation',()=>create(amal,'12750,50',24,true));
    const second = await record(amal,'Seconde demande Angular confirmée',()=>create(amal,'8400',12,false));
    assert.notEqual(first,second);
    await visible(amal.getByRole('row').filter({hasText:first}));
    await safeScreenshot(amal,'angular-07-historique');
    check('PKCE S256, comptes, récapitulatif avant envoi, deux demandes confirmées et historique Angular');

    await link(amal,'Telegram').click();
    await visible(heading(amal,'Mon compte Telegram'));
    await visible(button(amal,'Créer le lien Telegram'));
    await safeScreenshot(amal,'angular-08-association-telegram');
    await amal.goto(new URL('conseiller',web).href);
    await visible(heading(amal,'Accès refusé'));
    await safeScreenshot(amal,'angular-09-acces-refuse');
    const logoutResponse = amal.waitForRequest(r => pathname(r.url()).endsWith('/openid-connect/logout'));
    await button(amal,'Se déconnecter').click();
    await logoutResponse;
    await visible(button(amal,'Se connecter à E-Bank'));
    check('Écran d’association Telegram, rôle CLIENT refusé à conseiller et déconnexion Keycloak');

    const samir = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await login(samir,'samir',passwords[1],false);
    await visible(samir.locator('.account').first());
    assert.equal(await samir.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),false);
    const samirHistory = samir.waitForResponse(r => r.request().method()==='GET' && pathname(r.url())==='/api/credits/page');
    await link(samir,'Mes crédits').click();
    await visible(heading(samir,'Historique de mes demandes'));
    const list = await samirHistory;
    assert.equal(list.status(),200);
    assert.equal((await list.json()).items.some(row => row.reference===first),false);
    await samir.getByText('Chargement des demandes…',{exact:true}).waitFor({state:'hidden'});
    assert.equal(await samir.getByRole('row').filter({hasText:first}).count(),0);
    check('Isolation des crédits entre deux clients et affichage mobile');

    const advisor = await browser.newPage({viewport:{width:1536,height:980}});
    await login(advisor,'conseiller',passwords[2],false);
    await visible(heading(advisor,'Pilotage des demandes'));
    await visible(advisor.getByRole('row').filter({hasText:first}));
    await visible(heading(advisor,'Délai moyen de traitement'));
    await safeScreenshot(advisor,'angular-10-conseiller');
    await record(advisor,'Indicateurs conseiller et filtre de période',async()=>{
      await advisor.getByLabel('Date de début').fill('2000-01-01');
      await advisor.getByLabel('Date de fin').fill('2000-01-02');
      await button(advisor,'Filtrer').click();
      await visible(advisor.getByText('Aucun dossier pour cette période.'));
      await safeScreenshot(advisor,'angular-11-filtre-date');
      await button(advisor,'Réinitialiser').click();
      await visible(advisor.getByRole('row').filter({hasText:second}));
    });
    await record(advisor,'Décision conseiller : acceptation motivée',()=>decide(advisor,first,'Accepter','Dossier pédagogique validé.'));
    await record(advisor,'Décision conseiller : refus motivé',()=>decide(advisor,second,'Refuser','Durée non adaptée au dossier pédagogique.'));
    await safeScreenshot(advisor,'angular-12-decisions');
    check('Indicateurs, filtre de date, motifs obligatoires, acceptation et refus en lecture seule');
    // Additional infrastructure views when running the controlled native lab.
    if (process.env.EBANK_QA_INFRA === 'true') {
      const localInfra = name => {
        const value = new URL(process.env[name]);
        if (value.protocol !== 'http:' || value.hostname !== 'localhost' || !value.port || value.username || value.password) throw new Error('Explicit local infrastructure origin required: '+name);
        return value;
      };
      const infra = await browser.newPage({viewport:{width:1440,height:1000}});
      await infra.goto(localInfra('EBANK_QA_DISCOVERY').href,{waitUntil:'domcontentloaded'});
      await visible(infra.getByText('CREDIT-SERVICE',{exact:true}).first());
      await safeScreenshot(infra,'infra-01-eureka');
      await infra.goto(new URL('/swagger-ui/index.html',localInfra('EBANK_QA_CREDIT')).href,{waitUntil:'domcontentloaded'});
      await visible(infra.getByText('/api/credits',{exact:true}).first());
      await safeScreenshot(infra,'infra-02-swagger');
      check('Eureka et documentation Swagger affichés dans le navigateur');
      if (process.env.KC_BOOTSTRAP_ADMIN_USERNAME && process.env.KC_BOOTSTRAP_ADMIN_PASSWORD) {
        await infra.goto(new URL('/admin/master/console/#/ebank-realm/roles',keycloak).href,{waitUntil:'domcontentloaded'});
        await infra.locator('#username').fill(process.env.KC_BOOTSTRAP_ADMIN_USERNAME);
        await infra.locator('#password').fill(process.env.KC_BOOTSTRAP_ADMIN_PASSWORD);
        await infra.locator('#kc-login').click();
        await visible(infra.getByText('CONSEILLER',{exact:true}).first());
        await safeScreenshot(infra,'infra-03-keycloak-roles');
        check('Realm et rôles de démonstration visibles dans la console Keycloak');
      }

    }
  } finally { await browser.close(); }
}
run().catch(e => { console.error(e.message); process.exitCode=1; });
