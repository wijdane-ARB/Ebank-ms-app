'use strict';
// Read-only API fingerprint before/after re-starting ONLY the two dedicated QA H2 services.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const project=process.env.EBANK_QA_PROJECT;
assert.equal(process.env.EBANK_QA_DEMO,'true');
assert.equal(project,'ebank-academic-gestionnaire-test','Disposable QA project required');
function origin(name){
  const u=new URL(process.env[name]);
  assert.ok(u.protocol==='http:'&&u.hostname==='localhost'&&u.pathname==='/'&&u.port&&!u.username&&!u.password&&!u.search&&!u.hash,'Explicit loopback origin required');
  return u.origin;
}
const web=origin('EBANK_QA_BASE'),kc=origin('EBANK_QA_KEYCLOAK');
assert.ok(process.env.EBANK_GESTIONNAIRE_PASSWORD,'Missing demo login');
const docker=args=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}).trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function idFor(service){
  const id=docker(['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service='+service,'--format','{{.ID}}']);
  assert.match(id,/^[0-9a-f]+$/);return id;
}
for(const [service,port,url] of [['angular','80/tcp',web],['keycloak','8080/tcp',kc]]){
  const map=JSON.parse(docker(['inspect','--format','{{json .NetworkSettings.Ports}}',idFor(service)]));
  assert.equal(map[port].length,1);assert.equal(map[port][0].HostIp,'127.0.0.1');assert.equal(map[port][0].HostPort,new URL(url).port);
}
const ids=[['customer','customer-data'],['ebank-service','accounts-data']].map(([service,name])=>{
  const id=idFor(service);const mounts=JSON.parse(docker(['inspect','--format','{{json .Mounts}}',id]));
  assert.ok(mounts.some(m=>m.Type==='volume'&&m.Name===project+'_'+name),'Dedicated persistent volume missing');return id;
});
const stable=x=>Array.isArray(x)?x.map(stable):x!==null&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
async function read(browser){
  const ctx=await browser.newContext();
  try{
    const p=await ctx.newPage();await p.goto(web);
    await p.getByRole('button',{name:/Se connecter/}).click();
    await p.locator('#username').fill('gestionnaire');await p.locator('#password').fill(process.env.EBANK_GESTIONNAIRE_PASSWORD);
    const rp=p.waitForResponse(r=>r.url().startsWith(kc+'/realms/ebank-realm/protocol/openid-connect/token')&&r.request().method()==='POST');
    await p.locator('#kc-login').click();
    const response=await rp;assert.equal(response.status(),200);
    const token=(await response.json()).access_token;assert.ok(token);
    await p.waitForURL(/\/gestionnaire$/,{timeout:30000});
    // A healthy container can precede renewed Eureka registration; tolerate
    // transient 5xx/connect errors for a bounded interval, but not 401/403.
    const stop=Date.now()+120000;let transient=0;
    while(Date.now()<stop){
      try{
        const rows=[];
        for(const path of ['/api/customers','/api/accounts']){
          const r=await fetch(web+path,{headers:{Authorization:'Bearer '+token},redirect:'error'});
          if(r.status>=500)throw new Error('transient');
          assert.equal(r.status,200,'Authorized API must return 200');
          const values=await r.json();assert.ok(Array.isArray(values));
          rows.push(values.sort((a,b)=>String(a.id).localeCompare(String(b.id))));
        }
        const hash=createHash('sha256').update(JSON.stringify(stable(rows))).digest('hex');
        return {customers:rows[0].length,accounts:rows[1].length,hash,transient};
      }catch(e){
        if(e.message==='transient'||e.name==='TypeError'){transient++;await sleep(3000);continue;}throw e;
      }
    }
    throw new Error('Gateway registration did not recover within bound');
  }finally{await ctx.close();}
}
(async()=>{
 const cfg=await(await fetch(web+'/runtime.config.js')).text();assert.ok(cfg.includes(kc));
 const b=await chromium.launch({executablePath:process.env.EBANK_CHROMIUM||undefined,headless:true,chromiumSandbox:false});
 try{
  const before=await read(b);
  assert.equal(before.customers,3,'Expected the existing three QA clients');
  assert.equal(before.accounts,5,'Expected the existing five QA accounts');
  console.log('Before: customers=3 accounts=5 fingerprint='+before.hash);
  docker(['restart',...ids]);
  const deadline=Date.now()+240000;
  while(Date.now()<deadline&&!ids.every(id=>docker(['inspect','--format','{{.State.Health.Status}}',id])==='healthy'))await sleep(3000);
  assert(ids.every(id=>docker(['inspect','--format','{{.State.Health.Status}}',id])==='healthy'),'QA services not healthy');
  const after=await read(b);
  console.log('After: customers='+after.customers+' accounts='+after.accounts+' fingerprint='+after.hash+' transient='+after.transient);
  assert.equal(after.customers,before.customers);assert.equal(after.accounts,before.accounts);assert.equal(after.hash,before.hash,'Exact canonical API fingerprint changed after restart');
  console.log('PASS H2: both dedicated services restarted, all records and canonical API fingerprint identical');
 }finally{await b.close();}
})().catch(e=>{console.error('H2 QA failed:',e.name,e.message.startsWith('Exact canonical')?'fingerprint mismatch':'see stage above');process.exitCode=1});
