import {Component, inject, signal, ChangeDetectionStrategy} from '@angular/core';
import {Router, RouterLink, RouterLinkActive, RouterOutlet} from '@angular/router';
import {Auth,workspaceLabel} from './auth';
import {AssistantLauncher} from './assistant';

@Component({selector:'eb-root', imports:[RouterLink,RouterLinkActive,RouterOutlet,AssistantLauncher], changeDetection: ChangeDetectionStrategy.Eager,
 template:`
  <a class="skip" href="#contenu">Aller au contenu</a>
  <div class="bank-shell" [class.signed-in]="auth.authenticated()">
    <aside class="sidebar">
      <a class="brand" routerLink="/" aria-label="E-Bank, accueil">
        <span class="brand-mark" aria-hidden="true"><i></i><i></i></span>
        <span class="brand-name">e<span>bank</span><small>ESPACE PRIVE</small></span>
      </a>
      @if (auth.authenticated()) {
        <nav class="bank-nav" aria-label="Navigation principale">
          @if (auth.has('ADMIN')) {
            <span class="nav-label">ADMINISTRATION</span>
            <a routerLink="/gestionnaire" routerLinkActive="active" ariaCurrentWhenActive="page"><i class="nav-icon icon-grid" aria-hidden="true"></i>Administration</a>
          }
          @if (auth.has('CLIENT')) {
            <span class="nav-label">ESPACE PERSONNEL</span>
            <a routerLink="/client" routerLinkActive="active" [routerLinkActiveOptions]="{exact:true}" ariaCurrentWhenActive="page"><i class="nav-icon icon-grid" aria-hidden="true"></i>Mes comptes</a>
            <a routerLink="/client/credits" routerLinkActive="active" ariaCurrentWhenActive="page"><i class="nav-icon icon-file" aria-hidden="true"></i>Mes crédits</a>
            <a routerLink="/client/telegram" routerLinkActive="active" ariaCurrentWhenActive="page"><i class="nav-icon icon-chat" aria-hidden="true"></i>Telegram</a>
          }
          @if (auth.has('CONSEILLER')) {
            <span class="nav-label">ESPACE CONSEILLER</span>
            <a routerLink="/conseiller" routerLinkActive="active" ariaCurrentWhenActive="page"><i class="nav-icon icon-grid" aria-hidden="true"></i>Suivi conseiller</a>
          }
          @if (auth.hasWorkspace()) {
            <span class="nav-label">ASSISTANCE</span>
            <a routerLink="/assistant" routerLinkActive="active" ariaCurrentWhenActive="page"><i class="nav-icon icon-chat" aria-hidden="true"></i>Assistant E-Bank</a>
          }
          @if (!auth.hasWorkspace()) {
            <span class="nav-label">AUCUN ESPACE AUTORISÉ</span>
          }
        </nav>
        <div class="sidebar-bottom">
          <div class="security-card"><span class="status-dot"></span><div><strong>Session sécurisée</strong><small>Authentification active</small></div></div>
          <div class="sidebar-foot">E-Bank · Démonstration</div>
        </div>
      }
    </aside>
    <div class="workspace">
      <div class="topbar">
        <div class="workspace-label">
          <span class="topbar-home">E-Bank</span><span class="topbar-slash">/</span>
          <strong>{{auth.authenticated() ? label() : 'Portail bancaire'}}</strong>
        </div>
        <div class="session">
          <button type="button" class="button theme-toggle" (click)="toggleTheme()" [attr.aria-label]="dark() ? 'Activer le mode clair' : 'Activer le mode sombre'" [attr.title]="dark() ? 'Mode clair' : 'Mode sombre'"><span class="theme-indicator" aria-hidden="true"></span>{{dark() ? 'Clair' : 'Sombre'}}</button>
          @if (auth.authenticated()) {
            <div class="user-chip"><span class="avatar" aria-hidden="true">{{auth.userName().slice(0,1).toUpperCase() || 'E'}}</span><span>{{auth.userName()}}</span></div>
            <button class="button logout" type="button" (click)="logout()">Se déconnecter</button>
          }
        </div>
      </div>
      <main id="contenu" class="page">
        @if (auth.error()) { <p class="message error" role="alert">{{auth.error()}}</p> }
        @if (auth.sessionBlocked()) {
          <section class="panel denied" role="status"><h1>Session terminée</h1>
            <p>Reconnectez-vous pour accéder à votre espace.</p>
            <button class="button" type="button" (click)="login()">Se connecter à E-Bank</button>
          </section>
        } @else {
          <router-outlet/>
        }
      </main>
      @if (auth.authenticated() && auth.hasWorkspace() && !auth.sessionBlocked() && !assistantRoute()) { <eb-assistant-launcher/> }
      <footer>E-Bank <span class="separator">·</span> Environnement de démonstration universitaire</footer>
    </div>
  </div>
`})
export class App {
  protected readonly auth = inject(Auth);
  private readonly router = inject(Router);
  protected assistantRoute() {return this.router.url.split(/[?#]/,1)[0]==='/assistant';}
  protected label() { return this.assistantRoute() && this.auth.hasWorkspace() ? 'E-Bank Assistant' : workspaceLabel(this.auth.roles(),this.router.url); }
  protected readonly dark = signal(this.savedTheme());
  constructor() { this.applyTheme(); }
  private savedTheme(): boolean {
    try { return localStorage.getItem('ebank-theme') === 'dark'; } catch { return false; }
  }
  private applyTheme() { document.documentElement.dataset['theme'] = this.dark() ? 'dark' : 'light'; }
  protected toggleTheme() {
    this.dark.update(value => !value);
    this.applyTheme();
    try { localStorage.setItem('ebank-theme', this.dark() ? 'dark' : 'light'); } catch { /* storage unavailable */ }
  }
  protected login() { void this.auth.login(); }
  protected logout() { void this.auth.logout(); }
}

@Component({changeDetection: ChangeDetectionStrategy.Eager,
template:`
<section class="landing">
  <div class="landing-copy">
    <p class="eyebrow"><span class="status-dot"></span> E-Bank · Espace sécurisé</p>
    <h1>Une banque.<br>Vos projets.<br><em>Votre espace.</em></h1>
    <p>Consultez vos comptes et gérez vos demandes de crédit, en ligne ou depuis Telegram.</p>
    <button class="button landing-cta" type="button" (click)="open()">Se connecter à E-Bank <span class="action-arrow" aria-hidden="true"></span></button>
    <div class="landing-note">Portail de démonstration · Accès par compte sécurisé</div>
  </div>
  <div class="landing-art" aria-hidden="true">
    <span class="art-orbit art-orbit-one"></span><span class="art-orbit art-orbit-two"></span>
    <span class="art-orbit art-orbit-three"></span>
    <div class="art-ledger">
      <div class="art-ledger-top"><span class="brand-mark"><i></i><i></i></span><span>e bank</span></div>
      <div class="art-ledger-title">Tout commence<br>par un projet.</div>
      <div class="art-ledger-line"></div>
      <div class="art-ledger-bottom"><span>Comptes</span><span>Crédits</span><span>Telegram</span></div>
    </div>
    <div class="art-tile"><span class="art-tile-dot"></span><span>Un seul espace<br><strong>Deux canaux de demande.</strong></span></div>
  </div>
</section>
`})
export class SignIn {
  protected readonly auth = inject(Auth);
  private readonly router = inject(Router);
  protected open() {
    if (this.auth.authenticated()) void this.router.navigateByUrl(this.auth.home());
    else void this.auth.login();
  }
}

@Component({imports:[RouterLink],changeDetection: ChangeDetectionStrategy.Eager,
template:`
<section class="panel denied">
  <p class="eyebrow">Autorisation requise</p>
  <h1>Accès refusé</h1>
  <p>Votre compte ne dispose pas du rôle nécessaire pour ouvrir cet espace.</p>
  @if (auth.hasWorkspace()) {
    <a class="button secondary" [routerLink]="auth.home()">Retour à mon espace</a>
  } @else {
    <p>Ce compte n'est associé à aucun espace bancaire. Déconnectez-vous pour changer de compte.</p>
    <button class="button secondary" type="button" (click)="logout()">Se déconnecter et changer de compte</button>
  }
</section>
`})
export class Denied {
  protected readonly auth = inject(Auth);
  protected logout() { void this.auth.logout(); }
}
