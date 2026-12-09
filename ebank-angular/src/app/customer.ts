import {Component, OnInit, inject, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {Account, BankApi, Customer, apiError, dateTime, money} from './api';
import {Auth} from './auth';

@Component({imports:[RouterLink],template:`
<header class="hero">
  <div>
    <p class="kicker">ESPACE CLIENT</p>
    <h1>Bonjour{{name() ? ', ' + name() : ''}}</h1>
    <p>Retrouvez vos comptes et suivez vos demandes de crédit depuis votre espace.</p>
  </div>
  <a routerLink="/client/credits" class="button">Nouvelle demande de crédit</a>
</header>
<section aria-labelledby="comptes">
  <div class="section-title"><div><p class="kicker">APERÇU</p><h2 id="comptes">Mes comptes</h2></div>
  <button type="button" class="button secondary" [disabled]="loading()" (click)="load()">Actualiser</button></div>
  @if (loading()) { <p class="message" role="status">Chargement des comptes…</p> }
  @if (error()) { <p class="message error" role="alert">{{error()}}</p> }
  @if (!loading() && !error() && accounts().length === 0) {
    <div class="panel">Aucun compte n’est rattaché à votre espace.</div>
  }
  <div class="account-grid">
    @for (item of accounts(); track item.id) {
      <article class="panel account">
        <p class="account-kind">{{item.type === 'SAVINGS' ? 'Compte épargne' : item.type === 'CURRENT' ? 'Compte courant' : item.type}}</p>
        <span class="muted">Compte {{item.id}}</span>
        <p class="balance">{{money(item.balance)}}</p>
        @if (item.createdAt) { <p class="muted">Ouvert le {{dateTime(item.createdAt)}}</p> }
      </article>
    }
  </div>
</section>
<section class="panel quick-links" aria-label="Raccourcis">
  <a routerLink="/client/credits"><strong>Mes crédits</strong><span>Déposer une demande et suivre son traitement →</span></a>
  <a routerLink="/client/telegram"><strong>Mon compte Telegram</strong><span>Gérer l’association sécurisée →</span></a>
</section>
`})
export class CustomerPage implements OnInit {
  private readonly api = inject(BankApi);
  private readonly auth = inject(Auth);
  protected readonly customer = signal<Customer | null>(null);
  protected readonly accounts = signal<Account[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly money = money;
  protected readonly dateTime = dateTime;
  protected name() {
    const c = this.customer();
    return c?.name || [c?.firstName,c?.lastName].filter(Boolean).join(' ') || this.auth.userName();
  }
  ngOnInit() { void this.load(); }
  protected async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [customer,accounts] = await Promise.all([this.api.customer(),this.api.accounts()]);
      this.customer.set(customer);
      this.accounts.set(accounts);
    } catch(e) {
      this.error.set(apiError(e,'Impossible de charger vos comptes.'));
    } finally { this.loading.set(false); }
  }
}
