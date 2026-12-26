// Exercise the actual Auth class implementation with a mocked Keycloak adapter,
// Angular signal/injector and Router. No live authentication or bank data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

function harness(roles=['CLIENT'], {navigation = true} = {}) {
  let adapter, completeNavigation, auth;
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
  const router = {parseUrl:path=>path,navigateByUrl(path, options) {
    navigations.push({path,replace:options.replaceUrl});
    return new Promise(resolve => {completeNavigation = () => resolve(navigation);});
  }};
  const context = vm.createContext({
    Keycloak, signal, inject:token=> token.name==='Auth' ? auth : token.name==='Router' ? router :
      ({get:()=>router,onDestroy:()=>{}}),
    Injector:class Injector{}, Router:class Router{}, DestroyRef:class DestroyRef{},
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
  vm.runInContext(stripTypeScriptTypes(source)+'\nObject.assign(this,{Auth,guard,accueil,publicOnly,signedInOnly,workspaceLabel});',context);
  auth=new context.Auth();
  return {auth,adapter,navigations,callbacks,guards:context,finish:()=>completeNavigation?.()};
}

function checkCleared(auth) {
  assert.equal(auth.authenticated(),false);
  assert.equal(auth.owner(),null);
  assert.equal(auth.userName(),'');
  assert.equal(auth.roles().length,0);
}

test('client, advisor and admin role routes remain distinct; role and identity loaded on successful init', async () => {
  for (const [role,path] of [['CLIENT','/client'],['CONSEILLER','/conseiller'],['ADMIN','/gestionnaire']]) {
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


test('primary role has deterministic priority independent of JWT role order; explicit grants only', async () => {
  for (const roles of [['CLIENT','CONSEILLER','ADMIN'],['ADMIN','CLIENT','CONSEILLER']]) {
    const {auth,guards}=harness(roles);
    await auth.init();
    assert.equal(auth.home(),'/gestionnaire');
    assert.equal(guards.accueil(),'/gestionnaire');
    for(const role of ['CLIENT','CONSEILLER','ADMIN']) assert.equal(guards.guard(role)(),true);
    assert.equal(guards.workspaceLabel(auth.roles(),'/client/credits?view=1'),'Espace client');
    assert.equal(guards.workspaceLabel(auth.roles(),'/gestionnaire'),'Gestionnaire');
    assert.equal(guards.workspaceLabel(auth.roles(),'/conseiller'),'Conseiller');
  }
  const advisorClient=harness(['CLIENT','CONSEILLER']);
  await advisorClient.auth.init();
  assert.equal(advisorClient.auth.home(),'/conseiller');
  assert.equal(advisorClient.guards.guard('ADMIN')(),'/acces-refuse');
});

test('all authenticated roles are redirected away from public login; denial is accessible without a loop', async () => {
  for(const [role,path] of [['CLIENT','/client'],['CONSEILLER','/conseiller'],['ADMIN','/gestionnaire'],['fictional-unsupported','/acces-refuse']]) {
    const {auth,guards}=harness([role]);
    await auth.init();
    assert.equal(guards.publicOnly(),path);
    assert.equal(guards.signedInOnly(),true);
    assert.equal(guards.accueil(),path);
    assert.equal(auth.hasWorkspace(),role!=='fictional-unsupported');
    for(const other of ['CLIENT','CONSEILLER','ADMIN']) assert.equal(guards.guard(other)(),other===role?true:'/acces-refuse');
    assert.equal(guards.workspaceLabel(auth.roles(),'/acces-refuse'),'Accès restreint');
  }
});

test('anonymous root and denied routes lead to login, private routes fail closed', async () => {
  const {auth,adapter,guards}=harness();
  adapter.authenticated=false;
  await auth.init();
  assert.equal(auth.authenticated(),false);
  assert.equal(guards.accueil(),'/connexion');
  assert.equal(guards.publicOnly(),true);
  assert.equal(guards.signedInOnly(),'/connexion');
  for (const role of ['CLIENT','CONSEILLER','ADMIN']) assert.equal(guards.guard(role)(),'/connexion');
});

test('a persisted authenticated back-forward-cache snapshot is invalidated even before token expiry', async () => {
  const {auth,adapter,callbacks,finish}=harness(['ADMIN']);
  await auth.init();
  adapter.expired=false;
  callbacks.get('pageshow')({persisted:true});
  checkCleared(auth);
  assert.equal(auth.sessionBlocked(),true);
  finish();
});

test('logout from unsupported-role denial clears identity and reaches anonymous login', async () => {
  const {auth,guards,finish}=harness(['default-roles-ebank-realm']);
  await auth.init();
  assert.equal(auth.home(),'/acces-refuse');
  await auth.logout();
  checkCleared(auth);
  assert.equal(guards.publicOnly(),true);
  assert.equal(guards.signedInOnly(),'/connexion');
  finish();
});
