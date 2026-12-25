// Exercise the actual Auth class implementation with a mocked Keycloak adapter,
// Angular signal/injector and Router. No live authentication or bank data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

function harness(roles=['CLIENT'], {navigation = true} = {}) {
  let adapter, completeNavigation;
  const navigations=[];
  const callbacks=new Map();
  class Keycloak {
    constructor() {
      adapter=this;
      this.authenticated=true;
      this.token='fictional-access-token';
      this.tokenParsed={iss:'fake-issuer',sub:'fictional-account',preferred_username:'Fictional'};
      this.realmAccess={roles};
      this.clearCount=0;
    }
    async init() {}
    isTokenExpired() { return !!this.expired; }
    async updateToken() {}
    async logout() {}
    clearToken() {
      this.clearCount++;
      this.authenticated=false;
      this.token=undefined;
      this.onAuthLogout?.();
    }
  }
  function signal(initial) {
    let value=initial;
    const read=()=>value;
    read.set=v=>{value=v;};
    return read;
  }
  const router = {navigateByUrl(path, options) {
    navigations.push({path,replace:options.replaceUrl});
    return new Promise(resolve => {completeNavigation = () => resolve(navigation);});
  }};
  const context = vm.createContext({
    Keycloak, signal, inject:()=>({get:()=>router,onDestroy:()=>{}}), Injector:class{}, Router:class{}, DestroyRef:class{},
    window:{location:{origin:'http://localhost'},addEventListener:(name,callback)=>callbacks.set(name,callback)},
    document:{baseURI:'http://localhost/',addEventListener:(name,callback)=>callbacks.set(name,callback)},
    URL, JSON, Error, Object, console,
  });
  // The only production decorator is Angular DI metadata; constructor dependencies
  // are provided by the harness. Node strips real implementation types.
  const source=readFileSync(new URL('../src/app/auth.ts',import.meta.url),'utf8')
    .replace(/^import .+;$/gm,'')
    .replace(/^@Injectable\(.+\)$/m,'')
    .replace(/^export /gm,'');
  vm.runInContext(stripTypeScriptTypes(source)+'\nthis.Auth=Auth;',context);
  const auth=new context.Auth();
  return {auth,adapter,navigations,callbacks,finish:()=>completeNavigation?.()};
}

function checkCleared(auth) {
  assert.equal(auth.authenticated(),false);
  assert.equal(auth.owner(),null);
  assert.equal(auth.userName(),'');
  assert.equal(auth.roles().length,0);
}

test('client and advisor role routes remain distinct; role and identity loaded on successful init', async () => {
  for (const [role,path] of [['CLIENT','/client'],['CONSEILLER','/conseiller']]) {
    const {auth}=harness([role]);
    await auth.init();
    assert.equal(auth.home(),path);
    assert.equal(auth.authenticated(),true);
    assert.equal(auth.owner(),'["fake-issuer","fictional-account"]');
    assert.equal(await auth.accessToken(),'fictional-access-token');
  }
});

test('token expiry clears protected state immediately and replaces current route', async () => {
  const {auth,adapter,navigations,finish}=harness();
  await auth.init();
  const generation=auth.generation();
  adapter.onTokenExpired();
  checkCleared(auth);
  assert.equal(auth.sessionBlocked(),true);
  assert.equal(auth.isCurrent(generation),false);
  assert.equal(adapter.clearCount,1);
  assert.deepEqual(navigations,[{path:'/connexion',replace:true}]);
  finish();
  await Promise.resolve();
  assert.equal(auth.sessionBlocked(),false);
  auth.rejectSession(generation);
  assert.equal(adapter.clearCount,1,'late failure from prior epoch cannot affect the current state');
});

test('refresh error or failed route navigation leaves private content blocked', async () => {
  const {auth,adapter,finish}=harness(['CONSEILLER'],{navigation:false});
  await auth.init();
  adapter.updateToken=async()=>{throw Error('fictional refresh failure');};
  await assert.rejects(auth.accessToken(),/Session expirée/);
  checkCleared(auth);
  finish();
  await Promise.resolve();
  assert.equal(auth.sessionBlocked(),true);
});

test('logout during in-flight refresh cannot return a stale token or restore identity', async () => {
  const {auth,adapter,finish}=harness();
  await auth.init();
  let resolveRefresh;
  adapter.updateToken=()=>new Promise(resolve=>{resolveRefresh=resolve;});
  const refresh=auth.accessToken();
  const logout=auth.logout();
  checkCleared(auth);
  assert.equal(auth.sessionBlocked(),true);
  await logout;
  adapter.authenticated=true;
  adapter.token='late-fictional-token';
  resolveRefresh(true);
  await assert.rejects(refresh,/Session expirée/);
  assert.equal(adapter.token,undefined,'late-refresh token must be cleared');
  checkCleared(auth);
  finish();
});

test('refresh cannot silently switch the authenticated subject or role', async () => {
  for (const mutate of [kc=>kc.tokenParsed.sub='different-fictional-owner',
    kc=>kc.realmAccess.roles=['CONSEILLER']]) {
    const {auth,adapter}=harness();
    await auth.init();
    adapter.updateToken=async()=>{mutate(adapter);};
    await assert.rejects(auth.accessToken(),/Session expirée/);
    checkCleared(auth);
    assert.equal(auth.sessionBlocked(),true);
  }
});

test('returning to an inactive or restored tab checks expiry even when its timer was throttled', async () => {
  for (const event of ['pageshow','visibilitychange']) {
    const {auth,adapter,callbacks}=harness();
    await auth.init();
    adapter.expired=true;
    callbacks.get(event)();
    checkCleared(auth);
    assert.equal(auth.sessionBlocked(),true);
  }
});
