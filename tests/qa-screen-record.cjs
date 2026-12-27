'use strict';
// Opt-in post-login viewport recording for the disposable Spring AI QA only.
// Actual CDP frames, no desktop/windows/browser chrome or login/token exchange.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {join}=require('node:path');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function makeRecorder(captureDir,web,keycloak){
 const enabled=process.env.EBANK_QA_RECORD==='true';
 const origin=new URL(web).origin, issuerOrigin=new URL(keycloak).origin;
 if(enabled){
   assert.equal(process.env.EBANK_QA_DEMO,'true');
   assert.equal(process.env.EBANK_QA_PROJECT,'ebank-spring-ai-qa');
   assert.equal(origin,'http://localhost:14500');
   assert.equal(issuerOrigin,'http://localhost:28500');
 }
 const segments=[];let serial=0;
 const safeUrl=raw=>{try{const u=new URL(raw);return u.origin===origin&&!u.search&&!u.hash&&/^(?:\/client(?:\/credits)?|\/conseiller)\/?$/.test(u.pathname);}catch{return false;}};
 const assertSafe=async page=>{
   assert.ok(safeUrl(page.url()),'Recording restricted to authenticated banking UI');
   await page.locator('.bank-shell.signed-in').waitFor({state:'visible',timeout:25000});
   assert.ok(safeUrl(page.url()),'Recording origin changed while waiting for authenticated workspace');
   assert.ok(await page.locator('.bank-shell.signed-in').count()===1,'Authenticated workspace required');
   assert.equal(await page.locator('input[type=password],#username,#kc-login').count(),0,'Credential form never recorded');
 };
 return async function record(page,label,fn){
   if(!enabled)return fn();
   await assertSafe(page);
   // Visual-only masking; locators, DOM data and requests remain unchanged.
   const mask=await page.addStyleTag({content:`
     .user-chip,.account-id,.reference,[data-label="Client"],
     .notification-row .activity-title strong,.activity-row .activity-title small,
     #decision-title,.page-heading:has(+ .customer-grid) h1,
     .reason:not(:has(.row-actions)) {color:transparent!important;text-shadow:none!important;background:#7c8795!important;}
     .user-chip * {color:transparent!important;text-shadow:none!important;}
     .user-chip {visibility:hidden!important;}
   `});
   const id=String(++serial).padStart(2,'0'),base=join(captureDir,'screen-recording'),dir=join(base,id);
   const cdp=await page.context().newCDPSession(page),start=Date.now();
   const frames=[];let active=true,unsafe=false,total=0,passed=false;
   const onNav=frame=>{if(frame===page.mainFrame()&&!safeUrl(frame.url()))unsafe=true;};
   const onFrame=e=>{
      void cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});
      if(!active||unsafe)return;
      if(!safeUrl(page.url())){unsafe=true;return;}
      save(Buffer.from(e.data,'base64'));
   };
   const save=(bytes,force=false)=>{
      if(!active||unsafe)return;
      // Bounded memory and no raw frame files until the entire safe segment passed.
      if(!force&&(frames.length>=400||total+bytes.length>64*1024*1024))return;
      total+=bytes.length;frames.push({bytes,timeMs:Date.now()-start});
   };
   page.on('framenavigated',onNav);cdp.on('Page.screencastFrame',onFrame);
   try {
     save(await page.screenshot({type:'jpeg',quality:86}),true);
     await cdp.send('Page.startScreencast',{format:'jpeg',quality:83,maxWidth:1440,maxHeight:950,everyNthFrame:1});
     await wait(500);
     const value=await fn();
     await wait(750);
     await assertSafe(page);assert.ok(!unsafe,'Unsafe navigation; discard segment');
     save(await page.screenshot({type:'jpeg',quality:86}),true);
     passed=true;return value;
   }finally{
     active=false;const durationMs=Date.now()-start;page.off('framenavigated',onNav);
     await cdp.send('Page.stopScreencast').catch(()=>{});
     await cdp.detach().catch(()=>{});
     await mask.evaluate(el=>el.remove()).catch(()=>{});
     if(passed&&!unsafe){
       await fs.mkdir(dir,{recursive:true});
       const metadata=[];
       for(let i=0;i<frames.length;i++){
         const file=String(i+1).padStart(6,'0')+'.jpg';
         await fs.writeFile(join(dir,file),frames[i].bytes);
         metadata.push({file,timeMs:frames[i].timeMs});
       }
       segments.push({id,label,passed:true,privacyMasked:true,frames:metadata,durationMs});
       await fs.writeFile(join(base,'segments.json'),JSON.stringify(segments,null,2));
     }
   }
 };
}
module.exports={makeRecorder};
