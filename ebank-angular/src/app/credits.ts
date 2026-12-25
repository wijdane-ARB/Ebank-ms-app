import {Component, OnDestroy, OnInit, inject, signal, ChangeDetectionStrategy} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Auth} from './auth';
import {PendingCreditIntent, draftFingerprint} from './pending-intent';
import {BankApi, Credit, CreditDraft, apiError, dateTime, money, stateText} from './api';

@Component({imports:[FormsModule],changeDetection: ChangeDetectionStrategy.Eager,
template:`
<header class="page-heading"><div><p class="eyebrow">Financement</p><h1>Mes demandes de crédit</h1>
<p>Déposez une demande et suivez tous vos dossiers, quel que soit le canal utilisé.</p></div></header>
<div class="compose-layout"><section class="panel credit-compose" aria-labelledby="nouveau">
  <div class="section-title"><div><h2 id="nouveau">Demander un crédit</h2></div>
    <span class="chip">MAD</span></div>
  <div class="flow-progress" aria-label="Étapes de la demande"><span class="flow-step current"><i>1</i> Informations</span><span class="flow-connector"></span><span class="flow-step" [class.current]="!!draft()"><i>2</i> Confirmation</span></div>
  @if (error()) { <p class="message error" role="alert">{{error()}}</p> }
  @if (pending()) {
    <p class="message" role="status">Un envoi précédent reste à confirmer. Vérifiez votre historique.
      Pour le rapprocher sans nouvelle demande, ressaisissez le même montant et la même durée,
      puis confirmez explicitement. Une autre demande ne peut pas être envoyée avant résolution.</p>
  }
  @if (receipt(); as success) {
    <div class="message success" role="status">
      <strong>Votre demande a bien été enregistrée.</strong>
      <p>Référence de suivi : <b class="reference">{{success.reference}}</b></p>
    </div>
  }
  @if (draft(); as current) {
    <div class="summary">
      <h3>Récapitulatif</h3>
      <dl class="grid-two"><div><dt>Montant du crédit</dt><dd>{{money(current.amount)}}</dd></div>
        <div><dt>Durée</dt><dd>{{current.durationMonths}} mois</dd></div></dl>
      <p class="muted">La demande sera envoyée uniquement après votre confirmation.</p>
      <div class="actions">
        <button type="button" class="button" [disabled]="sending() || !storageReady()" (click)="confirm()">{{sending() ? 'Envoi…' : 'Confirmer la demande'}}</button>
        <button type="button" class="button secondary" [disabled]="sending()" (click)="cancel()">Annuler</button>
      </div>
    </div>
  } @else {
    <form (ngSubmit)="review()" class="credit-form" novalidate>
      <div class="grid-two">
        <div class="field"><label for="montant">Montant du crédit en MAD</label>
          <input id="montant" name="amount" inputmode="decimal" placeholder="Ex. 25 000,00" maxlength="19" [(ngModel)]="inputAmount" required aria-describedby="aide-montant">
          <small id="aide-montant">Un montant positif, avec deux décimales au maximum.</small></div>
        <div class="field"><label for="duree">Durée en mois</label>
          <input id="duree" name="duration" type="number" inputmode="numeric" min="1" max="600" step="1" placeholder="Ex. 24" [(ngModel)]="inputDuration" required aria-describedby="aide-duree">
          <small id="aide-duree">Entre 1 et 600 mois.</small></div>
      </div>
      <div class="actions"><button class="button" type="submit" [disabled]="!storageReady() || sending()">Afficher le récapitulatif</button>
        <button class="button secondary" type="button" [disabled]="sending()" (click)="clear()">Annuler</button></div>
    </form>
  }
</section>
<aside class="panel compose-aside">
  <div class="compose-glyph" aria-hidden="true"><i class="nav-icon icon-file"></i></div>
  <h2>Préparez votre demande.</h2>
  <p>Choisissez le montant et la durée de votre crédit. Vous pourrez vérifier votre demande avant tout envoi.</p>
  <div class="aside-rule"></div>
  <p class="muted">Une fois enregistrée, votre demande sera examinée par un conseiller. Vous pourrez retrouver la décision et son motif dans votre historique.</p>
</aside></div>
<section class="panel table-panel" aria-labelledby="historique">
  <div class="section-title"><div><h2 id="historique">Historique de mes demandes</h2></div>
    <button type="button" class="button secondary" [disabled]="loading()" (click)="load()">Actualiser</button></div>
  @if (loading()) { <p class="message" role="status">Chargement des demandes…</p> }
  @if (loadError()) { <p class="message error" role="alert">{{loadError()}}</p> }
  @if (!loading() && !loadError() && history().length === 0) { <p class="muted">Vous n’avez pas encore de demande de crédit.</p> }
  @if (history().length > 0) {
    <div class="table-scroll" tabindex="0" role="region" aria-label="Historique des crédits">
      <table class="responsive-table" role="table"><thead role="rowgroup"><tr role="row"><th>Référence</th><th>Montant</th><th>Durée</th><th>Canal</th><th>Dépôt</th><th>Statut</th><th>Décision et motif</th></tr></thead>
        <tbody role="rowgroup">
          @for (item of history(); track item.id) {
            <tr role="row"><th scope="row" role="rowheader" class="reference">{{item.reference}}</th><td role="cell" data-label="Montant">{{money(item.amount)}}</td>
              <td role="cell" data-label="Durée">{{item.durationMonths}} mois</td><td role="cell" data-label="Canal">{{item.channel === 'TELEGRAM' ? 'Telegram' : 'Angular'}}</td>
              <td role="cell" data-label="Dépôt">{{dateTime(item.submittedAt)}}</td><td role="cell" data-label="Statut"><span [class]="statusClass(item.status)">{{stateText[item.status]}}</span></td>
              <td role="cell" data-label="Décision et motif" class="reason">{{dateTime(item.decidedAt)}}@if (item.decisionReason) {<br>{{item.decisionReason}}}</td></tr>
          }
        </tbody>
      </table>
    </div>
  }
  @if (totalPages() > 1) {
    <nav class="actions" aria-label="Pagination de l'historique">
      <button class="button secondary" type="button" [disabled]="loading() || page() === 0" (click)="load(page()-1)">Précédent</button>
      <p class="muted">Page {{page()+1}} / {{totalPages()}} · {{total()}} demandes</p>
      <button class="button secondary" type="button" [disabled]="loading() || page()+1 >= totalPages()" (click)="load(page()+1)">Suivant</button>
    </nav>
  }
</section>
`})
export class CreditsPage implements OnInit, OnDestroy {
  private readonly api = inject(BankApi);
  private readonly auth = inject(Auth);
  private readonly epoch = this.auth.generation();
  private destroyed = false;
  private loadVersion = 0;
  private intent: PendingCreditIntent|null = null;
  protected readonly pending = signal(false);
  protected readonly storageReady = signal(false);
  protected readonly page = signal(0);
  protected readonly totalPages = signal(0);
  protected readonly total = signal(0);
  protected readonly draft = signal<CreditDraft|null>(null);
  protected readonly receipt = signal<Credit|null>(null);
  protected readonly history = signal<Credit[]>([]);
  protected readonly loading = signal(true);
  protected readonly sending = signal(false);
  protected readonly error = signal('');
  protected readonly loadError = signal('');
  protected readonly dateTime = dateTime;
  protected readonly money = money;
  protected readonly stateText = stateText;
  protected readonly statusClass = (s:string) => `status ${s.toLowerCase()}`;
  protected inputAmount = '';
  protected inputDuration: number | null = null;
  private alive(): boolean { return !this.destroyed && this.auth.isCurrent(this.epoch); }

  ngOnInit() { void this.restoreIntent(); void this.load(); }

  ngOnDestroy() {
    this.destroyed = true;
    this.history.set([]);
    this.receipt.set(null);
    this.draft.set(null);
    this.inputAmount = '';
    this.inputDuration = null;
    this.intent = null;
  }

  private async restoreIntent() {
    const owner = this.auth.owner();
    if (!owner) return;
    try {
      const intent = await PendingCreditIntent.open(sessionStorage, owner);
      if (!this.alive()) return;
      this.pending.set(intent.read() !== null);
      this.intent = intent;
      this.storageReady.set(true);
    } catch {
      if (this.alive()) this.error.set('Impossible de vérifier les envois en attente de cet onglet. Aucun nouveau crédit ne sera envoyé.');
    }
  }

  protected async load(page = this.page()) {
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.loadError.set('');
    try {
      const result = await this.api.creditsPage(page,20);
      if (this.alive() && version === this.loadVersion) {
        this.history.set(result.items);
        this.page.set(result.page);
        this.totalPages.set(result.totalPages);
        this.total.set(result.totalElements);
      }
    }
    catch(e){ if (this.alive() && version === this.loadVersion) this.loadError.set(apiError(e,'Impossible de charger votre historique.')); }
    finally { if (this.alive() && version === this.loadVersion) this.loading.set(false); }
  }

  protected async review() {
    if (!this.storageReady() || !this.alive() || this.sending()) return;
    this.error.set('');
    this.receipt.set(null);
    const amount = this.inputAmount.trim().replace(/[ \u00a0\u202f]/g,'').replace(',','.');
    const months = this.inputDuration;
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      this.error.set('Saisissez un montant positif, avec au maximum deux décimales.');
    } else if (months === null || !Number.isInteger(months) || months <= 0 || months > 600) {
      this.error.set('Saisissez une durée entière entre 1 et 600 mois.');
    } else {
      const draft = {amount,durationMonths:months};
      this.sending.set(true);
      try {
        const stored = this.intent?.read();
        this.pending.set(stored != null);
        if (stored && stored.fingerprint !== await draftFingerprint(draft)) {
          if (this.alive()) this.error.set('Ce récapitulatif diffère de l’envoi en attente. Ressaisissez les informations d’origine.');
          return;
        }
        if (this.alive()) this.draft.set(draft);
      } catch {
        if (this.alive()) {
          this.storageReady.set(false);
          this.error.set('Impossible de vérifier le crédit en attente. Rechargez cet onglet.');
        }
      } finally { if (this.alive()) this.sending.set(false); }
    }
  }

  protected cancel() {
    this.draft.set(null);
    this.error.set('');
  }

  protected clear() {
    this.cancel();
    this.inputAmount = '';
    this.inputDuration = null;
    this.receipt.set(null);
  }

  protected async confirm() {
    const draft = this.draft(), intent = this.intent;
    if (!draft || !intent || !this.storageReady() || this.sending() || !this.alive()) return;
    this.sending.set(true);
    this.error.set('');
    try {
      const pending = await intent.prepare(draft);
      if (!this.alive()) return;
      this.pending.set(true);
      const credit = await this.api.submit(draft,pending.key);
      // If the route/session has changed, retain the pending record and require
      // an explicit same-key reconciliation. Never show a response to a new session.
      if (!this.alive()) return;
      intent.resolve(pending.key);
      this.pending.set(false);
      this.clear();
      this.receipt.set(credit);
      void this.load(0);
    } catch(e) {
      if (this.alive()) {
        try { this.pending.set(intent.read() !== null); }
        catch { this.storageReady.set(false); }
        this.error.set(apiError(e,'La demande n’a pas pu être confirmée. Vérifiez votre historique puis réessayez avec le même récapitulatif.'));
      }
    } finally { if (this.alive()) this.sending.set(false); }
  }
}
