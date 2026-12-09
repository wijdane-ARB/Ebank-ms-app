import {Injectable, inject, signal} from '@angular/core';
import {CanActivateFn, Router} from '@angular/router';
import Keycloak from 'keycloak-js';

declare global {
  interface Window { EBANK_CONFIG?: Readonly<{keycloakUrl: string}> }
}

type BankRole = 'CLIENT' | 'CONSEILLER' | 'ADMIN';

@Injectable({providedIn:'root'})
export class Auth {
  readonly authenticated = signal(false);
  readonly error = signal('');
  readonly roles = signal<readonly string[]>([]);
  readonly userName = signal('');
  private readonly client = new Keycloak({
    url: window.EBANK_CONFIG?.keycloakUrl ?? 'http://localhost:18089',
    realm:'ebank-realm', clientId:'ebank-angular'
  });

  async init(): Promise<void> {
    this.client.onAuthLogout = () => this.reset();
    this.client.onAuthRefreshError = () => this.reset();
    try {
      await this.client.init({
        onLoad:'check-sso', flow:'standard', pkceMethod:'S256',
        silentCheckSsoRedirectUri: new URL('silent-check-sso.html', document.baseURI).href,
        checkLoginIframe:false, enableLogging:false
      });
      this.updateIdentity();
    } catch {
      this.error.set('La connexion au service d’identité a échoué. Réessayez dans un instant.');
    }
  }

  has(role: BankRole): boolean { return this.roles().includes(role); }

  home(): string {
    if (this.has('CONSEILLER')) return '/conseiller';
    if (this.has('CLIENT')) return '/client';
    return '/acces-refuse';
  }

  async login(): Promise<void> {
    try { await this.client.login({redirectUri: new URL('/',window.location.origin).href}); }
    catch { this.error.set('Connexion impossible pour le moment. Rechargez la page et réessayez.'); }
  }

  async logout(): Promise<void> {
    try { await this.client.logout({redirectUri: new URL('/connexion',window.location.origin).href}); }
    catch { this.error.set('Déconnexion impossible. Fermez les onglets puis réessayez.'); }
  }

  async accessToken(): Promise<string> {
    if (!this.client.authenticated) throw new Error('Session expirée. Veuillez vous reconnecter.');
    try {
      await this.client.updateToken(30);
      this.updateIdentity();
    } catch {
      this.reset();
      throw new Error('Session expirée. Veuillez vous reconnecter.');
    }
    const token = this.client.token;
    if (!token) throw new Error('Session expirée. Veuillez vous reconnecter.');
    return token;
  }

  private updateIdentity(): void {
    this.authenticated.set(this.client.authenticated === true);
    this.roles.set(this.client.realmAccess?.roles ?? []);
    const p = this.client.tokenParsed;
    const value: unknown = p?.['name'] ?? p?.['preferred_username'];
    this.userName.set(typeof value === 'string' ? value : '');
  }

  private reset(): void {
    this.authenticated.set(false);
    this.roles.set([]);
    this.userName.set('');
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
