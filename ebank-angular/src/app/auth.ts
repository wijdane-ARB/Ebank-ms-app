import {DestroyRef, Injectable, Injector, inject, signal} from '@angular/core';
import {CanActivateFn, Router} from '@angular/router';
import Keycloak from 'keycloak-js';

declare global {
  interface Window { EBANK_CONFIG?: Readonly<{keycloakUrl: string}> }
}

export type BankRole = 'CLIENT' | 'CONSEILLER' | 'ADMIN';

// Home selection is deliberately deterministic, not an entitlement expansion.
// A multi-role account may navigate to each explicitly granted workspace.
const roleOrder: readonly BankRole[] = ['ADMIN','CONSEILLER','CLIENT'];
const roleHomes: Record<BankRole,string> = {ADMIN:'/gestionnaire',CONSEILLER:'/conseiller',CLIENT:'/client'};
const roleLabels: Record<BankRole,string> = {ADMIN:'Gestionnaire',CONSEILLER:'Conseiller',CLIENT:'Espace client'};

export function primaryRole(roles: readonly string[]): BankRole|null {
  return roleOrder.find(role => roles.includes(role)) ?? null;
}

export function homeForRoles(roles: readonly string[]): string {
  const role=primaryRole(roles);
  return role ? roleHomes[role] : '/acces-refuse';
}

export function workspaceLabel(roles: readonly string[], url: string): string {
  const path=url.split(/[?#]/,1)[0];
  const role=roleOrder.find(role => roles.includes(role) &&
    (path===roleHomes[role] || path.startsWith(roleHomes[role]+'/')));
  return role ? roleLabels[role] : 'Accès restreint';
}


@Injectable({providedIn:'root'})
export class Auth {
  readonly authenticated = signal(false);
  readonly error = signal('');
  readonly roles = signal<readonly string[]>([]);
  readonly userName = signal('');
  readonly owner = signal<string|null>(null);
  readonly sessionBlocked = signal(false);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private epoch = 0;
  private invalidating = false;

  generation(): number { return this.epoch; }
  isCurrent(epoch: number): boolean { return this.epoch === epoch && this.authenticated(); }
  private readonly client = new Keycloak({
    url: window.EBANK_CONFIG?.keycloakUrl ?? 'http://localhost:18089',
    realm:'ebank-realm', clientId:'ebank-angular'
  });

  async init(): Promise<void> {
    this.client.onAuthLogout = () => { if (this.authenticated()) this.rejectSession(this.epoch); };
    this.client.onAuthRefreshError = () => { if (this.authenticated()) this.rejectSession(this.epoch); };
    this.client.onTokenExpired = () => { if (this.authenticated()) this.rejectSession(this.epoch); };
    // An inactive tab may have throttled the adapter's expiry timer. Check the
    // existing local token on return without exposing data or using remote services.
    const checkExpiry = () => {
      if (!this.authenticated()) return;
      try { if (this.client.isTokenExpired(0)) this.rejectSession(this.epoch); }
      catch { this.rejectSession(this.epoch); }
    };
    document.addEventListener('visibilitychange',checkExpiry);
    const checkRestore = (event: PageTransitionEvent) => {
      // Never show a private snapshot restored from the browser's back/forward
      // cache: its old token may still look valid after logout in another page.
      if (event?.persisted && this.authenticated()) this.rejectSession(this.epoch);
      else checkExpiry();
    };
    window.addEventListener('pageshow',checkRestore);
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange',checkExpiry);
      window.removeEventListener('pageshow',checkRestore);
    });
    try {
      await this.client.init({
        onLoad:'check-sso', flow:'standard', pkceMethod:'S256',
        silentCheckSsoRedirectUri: new URL('silent-check-sso.html', document.baseURI).href,
        checkLoginIframe:false, enableLogging:false
      });
      this.updateIdentity();
      checkExpiry();
    } catch {
      this.error.set('La connexion au service d’identité a échoué. Réessayez dans un instant.');
    }
  }

  has(role: BankRole): boolean { return this.roles().includes(role); }

  home(): string { return homeForRoles(this.roles()); }
  hasWorkspace(): boolean { return primaryRole(this.roles()) !== null; }

  async login(): Promise<void> {
    if (this.authenticated()) {
      await this.injector.get(Router).navigateByUrl(this.home(),{replaceUrl:true});
      return;
    }
    try { await this.client.login({redirectUri: new URL('/',window.location.origin).href}); }
    catch { this.error.set('Connexion impossible pour le moment. Rechargez la page et réessayez.'); }
  }

  async logout(): Promise<void> {
    this.invalidate(false);
    try { await this.client.logout({redirectUri: new URL('/',window.location.origin).href}); }
    catch {
      this.client.clearToken();
      this.error.set('Déconnexion distante impossible. La session locale est fermée.');
    }
    // A completed local logout cannot retain or reuse the old credentials.
    this.client.clearToken();
  }

  async accessToken(): Promise<string> {
    const epoch = this.epoch;
    if (!this.authenticated() || !this.client.authenticated) {
      this.rejectSession(epoch);
      throw new Error('Session expirée. Veuillez vous reconnecter.');
    }
    try {
      await this.client.updateToken(30);
      if (!this.isCurrent(epoch)) {
        // Keycloak may finish an older refresh after local logout. Erase any
        // token it put back, without reviving the previous session.
        if (!this.authenticated()) this.client.clearToken();
        throw new Error('Session changée');
      }
      const identity = this.sessionOwner();
      if (!identity || identity !== this.owner()) throw new Error('Identité changée');
      const roles = this.client.realmAccess?.roles ?? [];
      if (roles.length !== this.roles().length || roles.some(role => !this.roles().includes(role)))
        throw new Error('Autorisations changées');
      this.updateIdentity();
      const token = this.client.token;
      if (!token) throw new Error('Jeton absent');
      return token;
    } catch {
      this.rejectSession(epoch);
      throw new Error('Session expirée. Veuillez vous reconnecter.');
    }
  }

  rejectSession(epoch: number): void {
    if (epoch === this.epoch && !this.invalidating) this.invalidate(true);
  }

  private sessionOwner(): string|null {
    const p = this.client.tokenParsed;
    return this.client.authenticated === true && typeof p?.sub === 'string' && p.sub &&
      typeof p.iss === 'string' && p.iss ? JSON.stringify([p.iss,p.sub]) : null;
  }

  private updateIdentity(): void {
    const owner = this.sessionOwner();
    this.owner.set(owner);
    this.authenticated.set(owner !== null);
    this.roles.set(owner ? this.client.realmAccess?.roles ?? [] : []);
    const p = this.client.tokenParsed;
    const value: unknown = p?.['name'] ?? p?.['preferred_username'];
    this.userName.set(owner && typeof value === 'string' ? value : '');
  }

  private invalidate(clearToken: boolean): void {
    if (this.invalidating) return;
    this.invalidating = true;
    this.epoch++;
    const epoch = this.epoch;
    // Hide and destroy the active outlet immediately, including when routing fails.
    this.sessionBlocked.set(true);
    this.authenticated.set(false);
    this.roles.set([]);
    this.userName.set('');
    this.owner.set(null);
    if (clearToken) this.client.clearToken();
    void this.injector.get(Router).navigateByUrl('/connexion',{replaceUrl:true})
      .then(ok => {
        if (ok && this.epoch === epoch) this.sessionBlocked.set(false);
      }).catch(() => { /* keep protected outlet inaccessible if navigation fails */ });
  }
}

export const guard = (role: BankRole): CanActivateFn => () => {
  const auth = inject(Auth), router = inject(Router);
  if (!auth.authenticated()) return router.parseUrl('/connexion');
  return auth.has(role) || router.parseUrl('/acces-refuse');
};

export const accueil: CanActivateFn = () => {
  const auth = inject(Auth);
  return inject(Router).parseUrl(auth.authenticated() ? auth.home() : '/connexion');
};


// Public sign-in is never rendered within an authenticated shell.
export const publicOnly: CanActivateFn = () => {
  const auth=inject(Auth);
  return !auth.authenticated() || inject(Router).parseUrl(auth.home());
};

// An unauthenticated visitor has no meaningful denial context.
export const signedInOnly: CanActivateFn = () => {
  return inject(Auth).authenticated() || inject(Router).parseUrl('/connexion');
};

// Assistant access is restricted to an existing banking workspace entitlement.
export const assistantGuard: CanActivateFn = () => {
  const auth=inject(Auth), router=inject(Router);
  if(!auth.authenticated()) return router.parseUrl('/connexion');
  return auth.hasWorkspace() || router.parseUrl('/acces-refuse');
};
