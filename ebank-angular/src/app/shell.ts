import {Component, inject} from '@angular/core';
import {Router, RouterLink, RouterLinkActive, RouterOutlet} from '@angular/router';
import {Auth} from './auth';

@Component({selector:'eb-root', imports:[RouterLink,RouterLinkActive,RouterOutlet], template:`
  <a class="skip" href="#contenu">Aller au contenu</a>
  <header class="header">
    <div class="header-inner">
      <a routerLink="/" class="brand" aria-label="E-Bank, accueil">
        <img src="brand.svg" width="38" height="38" alt="">
        <span>E-Bank<small>ESPACE BANCAIRE</small></span>
      </a>
      @if (auth.authenticated()) {
        <nav aria-label="Navigation principale">
          @if (auth.has('CLIENT')) {
            <a routerLink="/client" routerLinkActive="active" [routerLinkActiveOptions]="{exact:true}" ariaCurrentWhenActive="page">Mes comptes</a>
            <a routerLink="/client/credits" routerLinkActive="active" ariaCurrentWhenActive="page">Mes crédits</a>
            <a routerLink="/client/telegram" routerLinkActive="active" ariaCurrentWhenActive="page">Telegram</a>
          }
          @if (auth.has('CONSEILLER')) {
            <a routerLink="/conseiller" routerLinkActive="active" ariaCurrentWhenActive="page">Suivi conseiller</a>
          }
        </nav>
        <div class="session">
          <span>{{auth.userName()}}</span>
          <button class="button ghost" type="button" (click)="logout()">Se déconnecter</button>
        </div>
      }
    </div>
  </header>
  <main id="contenu" class="page">
    @if (auth.error()) { <p class="message error" role="alert">{{auth.error()}}</p> }
    <router-outlet/>
  </main>
  <footer>E-Bank <span class="separator">·</span> Environnement de démonstration universitaire</footer>
`})
export class App {
  protected readonly auth = inject(Auth);
  protected logout() { void this.auth.logout(); }
}

@Component({template:`
<section class="welcome">
  <div>
    <p class="kicker">ESPACE BANCAIRE SÉCURISÉ</p>
    <h1>Vos comptes et vos demandes de crédit, au même endroit.</h1>
    <p>Consultez vos comptes, déposez vos demandes de crédit et retrouvez leur suivi, même si vous les avez envoyées via Telegram.</p>
    <button class="button" type="button" (click)="open()">Se connecter à E-Bank</button>
  </div>
  <div class="welcome-mark" aria-hidden="true">
    <img src="brand.svg" width="100" height="100" alt="">
    <span>Un espace privé.<br>Deux canaux de demande.</span>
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

@Component({imports:[RouterLink],template:`
<section class="panel denied">
  <p class="kicker">AUTORISATION REQUISE</p>
  <h1>Accès refusé</h1>
  <p>Votre compte ne dispose pas du rôle nécessaire pour ouvrir cet espace.</p>
  <a class="button secondary" [routerLink]="auth.has('CLIENT') ? '/client' : auth.has('CONSEILLER') ? '/conseiller' : '/connexion'">Retour à mon espace</a>
</section>
`})
export class Denied { protected readonly auth = inject(Auth); }
