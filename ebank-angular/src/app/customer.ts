import {Component, DestroyRef, OnInit, computed, inject, signal, ChangeDetectionStrategy} from '@angular/core';
import {RouterLink} from '@angular/router';
import {Account, BankApi, Customer, Credit, LinkInfo, StatusCounts, apiError, dateTime, money, stateText} from './api';
import {Auth} from './auth';
import {NotificationFeed, emptyNotificationState, visibleNotifications} from './notification-feed';

@Component({imports:[RouterLink],changeDetection: ChangeDetectionStrategy.Eager,
template:`
<header class="page-heading">
  <div>
    <p class="eyebrow">Vue d'ensemble</p>
    <h1>Bonjour{{name() ? ', ' + name() : ''}}.</h1>
    <p>Voici vos comptes et l'avancement de vos demandes.</p>
  </div>
  <button class="button secondary" type="button" [disabled]="loading() || overviewLoading()" (click)="load()">Actualiser <span class="refresh-icon" aria-hidden="true">↻</span></button>
</header>
<div class="customer-grid">
  <section class="main-column" aria-label="Vue d'ensemble des comptes">
    <article class="balance-hero">
      <div class="balance-pattern" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="balance-top"><span>Solde total des comptes</span><span class="currency-pill">MAD</span></div>
      @if (loading()) { <p class="balance-amount">—</p><p class="balance-caption" role="status">Chargement des comptes…</p> }
      @else if (error()) { <p class="balance-amount">—</p><p class="balance-caption">Solde indisponible</p> }
      @else {
        <p class="balance-amount">{{amount(totalBalance())}} <small class="balance-unit">MAD</small></p>
        <p class="balance-caption">{{accounts().length}} compte{{accounts().length === 1 ? '' : 's'}} rattaché{{accounts().length === 1 ? '' : 's'}}</p>
      }
      <div class="balance-foot"><a routerLink="/client/credits" class="button accent">Nouvelle demande de crédit <span class="action-arrow" aria-hidden="true"></span></a><span class="balance-mark" aria-hidden="true">e.</span></div>
    </article>
    <section aria-labelledby="comptes" class="account-section">
      <div class="section-title"><h2 id="comptes">Mes comptes</h2><span class="subtle-count">{{accounts().length}} compte{{accounts().length === 1 ? '' : 's'}}</span></div>
      @if (error()) { <p class="message error" role="alert">{{error()}}</p> }
      @if (!loading() && !error() && accounts().length === 0) { <div class="panel empty-state">Aucun compte n’est rattaché à votre espace.</div> }
      <div class="account-grid">
        @for (item of accounts(); track item.id) {
          <article class="account" [class.savings]="item.type === 'SAVINGS'">
            <div class="account-top"><span class="account-type-icon" aria-hidden="true"><i class="nav-icon icon-card"></i></span><span class="account-currency">MAD</span></div>
            <p class="account-kind">{{item.type === 'SAVINGS' ? 'Compte épargne' : item.type === 'CURRENT' ? 'Compte courant' : item.type}}</p>
            <p class="account-id">Compte {{item.id}}</p>
            <p class="account-amount">{{amount(item.balance)}} <small class="account-unit">MAD</small></p>
            @if (item.createdAt) { <p class="account-date">Ouvert le {{dateTime(item.createdAt)}}</p> }
          </article>
        }
      </div>
    </section>
    <section class="panel activity-panel" aria-labelledby="recent-credits">
      <div class="section-title"><div><h2 id="recent-credits">Activité crédit</h2><p class="muted">Vos dernières demandes</p></div><a class="text-action" routerLink="/client/credits">Voir l'historique <span class="action-arrow" aria-hidden="true"></span></a></div>
      @if (overviewLoading()) { <p class="muted" role="status">Chargement des demandes…</p> }
      @else if (creditError()) { <p class="muted">L'historique est temporairement indisponible.</p> }
      @else if (credits().length === 0) { <div class="empty-state"><strong>Aucune demande encore.</strong><p class="muted">Vos demandes apparaîtront ici dès leur enregistrement.</p></div> }
      @else {
        <div class="activity-list">
          @for (credit of recentCredits(); track credit.id) {
            <a class="activity-row" routerLink="/client/credits">
              <span class="activity-icon" aria-hidden="true"><i class="nav-icon icon-file"></i></span>
              <span class="activity-title"><strong>{{money(credit.amount)}}</strong><small>{{credit.channel === 'TELEGRAM' ? 'Telegram' : 'Portail web'}} · {{credit.reference}}</small></span>
              <span class="activity-date">{{dateTime(credit.submittedAt)}}</span>
              <span [class]="'status ' + credit.status.toLowerCase()">{{stateText[credit.status]}}</span>
            </a>
          }
        </div>
      }
    </section>
    <section class="panel activity-panel" aria-labelledby="credit-notifications">
      <div class="section-title">
        <div><h2 id="credit-notifications">Notifications</h2><p class="muted">Les changements de statut de vos demandes de crédit.</p></div>
        <button type="button" class="button secondary" [disabled]="notifications().loading" (click)="refreshNotifications()">Actualiser les notifications</button>
      </div>
      @if (notifications().loading) { <p class="muted" role="status">Chargement des notifications.</p> }
      @else if (notifications().error) { <p class="message error" role="alert">{{notifications().error}}</p> }
      @else if (notifications().rows.length === 0) { <p class="muted" role="status">Aucune notification de crédit.</p> }
      @else {
        <div class="activity-list" aria-label="Historique des notifications">
          @for (notice of notifications().rows; track $index) {
            <div class="activity-row notification-row">
              <span class="activity-icon" aria-hidden="true"><i class="nav-icon icon-file"></i></span>
              <span class="activity-title"><strong>{{notice.reference}}</strong><small>{{notice.channel === 'TELEGRAM' ? 'Telegram' : 'Portail web'}} · {{dateTime(notice.occurredAt)}}</small></span>
              <span [class]="'status ' + notice.status.toLowerCase()">{{stateText[notice.status]}}</span>
            </div>
          }
        </div>
      }
    </section>
  </section>
  <aside class="side-column" aria-label="Suivi crédit et Telegram">
    <section class="panel credit-overview">
      <div class="section-title"><h2>Mes crédits</h2><span class="square-icon" aria-hidden="true"><i class="nav-icon icon-file"></i></span></div>
      @if (overviewLoading() || creditError()) {
        <p class="metric-number">—</p>
        <p class="muted">{{overviewLoading() ? 'Chargement…' : 'Indicateurs indisponibles'}}</p>
      } @else {
        <p class="metric-number">{{creditTotal()}}<span> demandes</span></p>
        <div class="meter" aria-hidden="true">
          <i class="segment pending" [style.width.%]="creditShare('PENDING')"></i>
          <i class="segment accepted" [style.width.%]="creditShare('ACCEPTED')"></i>
          <i class="segment rejected" [style.width.%]="creditShare('REJECTED')"></i>
        </div>
        <div class="metric-list">
          <div><span><i class="dot pending"></i>En attente</span><strong>{{creditCount('PENDING')}}</strong></div>
          <div><span><i class="dot accepted"></i>Acceptées</span><strong>{{creditCount('ACCEPTED')}}</strong></div>
          <div><span><i class="dot rejected"></i>Refusées</span><strong>{{creditCount('REJECTED')}}</strong></div>
        </div>
      }
      <a class="button secondary full" routerLink="/client/credits">Gérer mes demandes <span class="action-arrow" aria-hidden="true"></span></a>
    </section>
    <section class="panel telegram-preview">
      <div class="section-title"><span class="square-icon telegram-icon" aria-hidden="true"><i class="nav-icon icon-chat"></i></span>
        @if (linkInfo(); as link) {<span [class]="link.status === 'LINKED' ? 'status accepted' : link.status === 'PENDING' ? 'status pending' : 'chip'">{{link.status === 'LINKED' ? 'Associé' : link.status === 'PENDING' ? 'En attente' : 'Non associé'}}</span>}
      </div>
      <h2>Votre banque<br>sur Telegram.</h2>
      <p>Déposez et suivez vos demandes de crédit dans votre conversation privée.</p>
      <a class="button secondary full" routerLink="/client/telegram">Gérer l'association <span class="action-arrow" aria-hidden="true"></span></a>
    </section>
    <p class="privacy-note"><i class="status-dot"></i> Vos données sont accessibles uniquement dans votre espace authentifié.</p>
  </aside>
</div>
`,styles:[`.notification-row{grid-template-columns:42px minmax(0,1fr) auto}.notification-row .activity-title{overflow-wrap:anywhere}@media(max-width:640px){.notification-row{grid-template-columns:31px minmax(0,1fr) auto}}`]})
export class CustomerPage implements OnInit {
  private readonly api = inject(BankApi);
  private readonly auth = inject(Auth);
  protected readonly customer = signal<Customer | null>(null);
  protected readonly accounts = signal<Account[]>([]);
  protected readonly credits = signal<Credit[]>([]);
  protected readonly creditCounts = signal<StatusCounts>({pending:0,accepted:0,rejected:0});
  protected readonly linkInfo = signal<LinkInfo|null>(null);
  protected readonly loading = signal(true);
  protected readonly overviewLoading = signal(true);
  protected readonly error = signal('');
  protected readonly creditError = signal(false);
  protected readonly money = money;
  protected readonly dateTime = dateTime;
  protected readonly stateText = stateText;
  private readonly notificationsState = signal(emptyNotificationState);
  private readonly scope = computed(() => {
    const owner=this.auth.owner();
    return owner && this.auth.authenticated() && this.auth.has('CLIENT')
      ? JSON.stringify([owner,this.auth.generation()]) : null;
  });
  protected readonly notifications = computed(() => visibleNotifications(this.notificationsState(),this.scope()));
  private readonly notificationFeed = new NotificationFeed(
    () => this.scope(), () => this.api.notifications(),
    state => this.notificationsState.set(state),
    error => apiError(error,'Impossible de charger vos notifications.'));
  constructor() { inject(DestroyRef).onDestroy(() => this.notificationFeed.dispose()); }
  protected refreshNotifications() { void this.notificationFeed.refresh(); }
  protected amount(value:number|string) { return new Intl.NumberFormat('fr-MA',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value)); }
  protected totalBalance() { return this.accounts().reduce((sum,item) => sum + Number(item.balance), 0); }
  protected recentCredits() { return this.credits(); }
  protected creditCount(status:Credit['status']) {
    const counts = this.creditCounts();
    return status === 'PENDING' ? counts.pending : status === 'ACCEPTED' ? counts.accepted : counts.rejected;
  }
  protected creditTotal() { const counts = this.creditCounts(); return counts.pending + counts.accepted + counts.rejected; }
  protected creditShare(status:Credit['status']) { return this.creditTotal() ? this.creditCount(status)/this.creditTotal()*100 : 0; }
  protected name() {
    const c = this.customer();
    return c?.name || [c?.firstName,c?.lastName].filter(Boolean).join(' ') || this.auth.userName();
  }
  ngOnInit() { void this.load(); }
  protected async load() {
    this.loading.set(true);
    this.overviewLoading.set(true);
    this.error.set('');
    this.creditError.set(false);
    const extras = this.loadOverview();
    const notifications = this.notificationFeed.refresh();
    try {
      const [customer,accounts] = await Promise.all([this.api.customer(),this.api.accounts()]);
      this.customer.set(customer);
      this.accounts.set(accounts);
    } catch(e) {
      this.error.set(apiError(e,'Impossible de charger vos comptes.'));
    } finally { this.loading.set(false); }
    await Promise.all([extras,notifications]);
  }
  private async loadOverview() {
    const [credits,link] = await Promise.allSettled([this.api.creditOverview(),this.api.linkInfo()]);
    if (credits.status === 'fulfilled') {
      this.credits.set(credits.value.recent);
      this.creditCounts.set(credits.value.counts);
    } else {
      this.credits.set([]);
      this.creditCounts.set({pending:0,accepted:0,rejected:0});
      this.creditError.set(true);
    }
    this.linkInfo.set(link.status === 'fulfilled' ? link.value : null);
    this.overviewLoading.set(false);
  }
}
