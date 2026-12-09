import {Component, OnInit, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {BankApi, Credit, CreditDraft, apiError, dateTime, money, stateText} from './api';

@Component({imports:[FormsModule],template:`
<header class="hero compact"><div><p class="kicker">ESPACE CLIENT</p><h1>Mes demandes de crédit</h1>
<p>Déposez une demande et suivez tous vos dossiers, quel que soit le canal utilisé.</p></div></header>
<section class="panel" aria-labelledby="nouveau">
  <div class="section-title"><div><p class="kicker">NOUVEAU DOSSIER</p><h2 id="nouveau">Demander un crédit</h2></div>
    <span class="chip">MAD</span></div>
  @if (error()) { <p class="message error" role="alert">{{error()}}</p> }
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
        <button type="button" class="button" [disabled]="sending()" (click)="confirm()">{{sending() ? 'Envoi…' : 'Confirmer la demande'}}</button>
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
      <div class="actions"><button class="button" type="submit">Afficher le récapitulatif</button>
        <button class="button secondary" type="button" (click)="clear()">Annuler</button></div>
    </form>
  }
</section>
<section class="panel" aria-labelledby="historique">
  <div class="section-title"><div><p class="kicker">SUIVI</p><h2 id="historique">Historique de mes demandes</h2></div>
    <button type="button" class="button secondary" [disabled]="loading()" (click)="load()">Actualiser</button></div>
  @if (loading()) { <p class="message" role="status">Chargement des demandes…</p> }
  @if (loadError()) { <p class="message error" role="alert">{{loadError()}}</p> }
  @if (!loading() && !loadError() && history().length === 0) { <p class="muted">Vous n’avez pas encore de demande de crédit.</p> }
  @if (history().length > 0) {
    <div class="table-scroll" tabindex="0" role="region" aria-label="Historique des crédits">
      <table><thead><tr><th>Référence</th><th>Montant</th><th>Durée</th><th>Canal</th><th>Dépôt</th><th>Statut</th><th>Décision et motif</th></tr></thead>
        <tbody>
          @for (item of history(); track item.id) {
            <tr><th scope="row" class="reference">{{item.reference}}</th><td>{{money(item.amount)}}</td>
              <td>{{item.durationMonths}} mois</td><td>{{item.channel === 'TELEGRAM' ? 'Telegram' : 'Angular'}}</td>
              <td>{{dateTime(item.submittedAt)}}</td><td><span [class]="statusClass(item.status)">{{stateText[item.status]}}</span></td>
              <td class="reason">{{dateTime(item.decidedAt)}}@if (item.decisionReason) {<br>{{item.decisionReason}}}</td></tr>
          }
        </tbody>
      </table>
    </div>
  }
</section>
`})
export class CreditsPage implements OnInit {
  private readonly api = inject(BankApi);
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
  private key = '';

  ngOnInit() { void this.load(); }

  protected async load() {
    this.loading.set(true);
    this.loadError.set('');
    try { this.history.set(await this.api.credits()); }
    catch(e){ this.loadError.set(apiError(e,'Impossible de charger votre historique.')); }
    finally { this.loading.set(false); }
  }

  protected review() {
    this.error.set('');
    this.receipt.set(null);
    const amount = this.inputAmount.trim().replace(/[ \u00a0\u202f]/g,'').replace(',','.');
    const months = this.inputDuration;
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      this.error.set('Saisissez un montant positif, avec au maximum deux décimales.');
    } else if (months === null || !Number.isInteger(months) || months <= 0 || months > 600) {
      this.error.set('Saisissez une durée entière entre 1 et 600 mois.');
    } else {
      this.draft.set({amount,durationMonths:months});
      this.key = crypto.randomUUID();
    }
  }

  protected cancel() {
    this.draft.set(null);
    this.key = '';
    this.error.set('');
  }

  protected clear() {
    this.cancel();
    this.inputAmount = '';
    this.inputDuration = null;
    this.receipt.set(null);
  }

  protected async confirm() {
    const draft = this.draft();
    if (!draft || this.sending()) return;
    this.sending.set(true);
    this.error.set('');
    try {
      const credit = await this.api.submit(draft,this.key);
      this.clear();
      this.receipt.set(credit);
      void this.load();
    } catch(e) {
      this.error.set(apiError(e,'La demande n’a pas pu être confirmée. Réessayez avec ce même récapitulatif.'));
    } finally { this.sending.set(false); }
  }
}
