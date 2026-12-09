import {Component, OnInit, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {BankApi,Credit,FinalStatus,Stats,apiError,dateTime,money,stateText} from './api';

@Component({imports:[FormsModule],template:`
<header class="hero"><div><p class="kicker">ESPACE CONSEILLER</p><h1>Pilotage des demandes</h1>
<p>Consultez et traitez les demandes reçues depuis Angular et Telegram.</p></div></header>
<section class="panel" aria-labelledby="filtres">
  <div class="section-title"><div><p class="kicker">PÉRIMÈTRE</p><h2 id="filtres">Période de dépôt</h2></div></div>
  <form class="filters" (ngSubmit)="applyFilter()">
    <div class="field"><label for="start">Date de début</label><input id="start" name="start" type="date" [(ngModel)]="start"></div>
    <div class="field"><label for="end">Date de fin</label><input id="end" name="end" type="date" [(ngModel)]="end"></div>
    <button class="button" type="submit" [disabled]="loading() || saving()">Filtrer</button>
    <button class="button secondary" type="button" [disabled]="loading() || saving()" (click)="resetFilter()">Réinitialiser</button>
  </form>
  <p class="muted">Dates incluses. Le filtre utilise la date de dépôt en UTC.</p>
</section>
@if (error()) { <p class="message error" role="alert">{{error()}}</p> }
@if (message()) { <p class="message success" role="status">{{message()}}</p> }
@if (loading()) { <p class="message" role="status">Chargement des indicateurs et des dossiers…</p> }
@if (stats(); as kpis) {
  <section class="stats-grid" aria-label="Indicateurs conseiller">
    <article class="panel stat amber"><h2>Demandes en attente</h2><p>{{kpis.pending}}</p></article>
    <article class="panel stat teal"><h2>Demandes acceptées</h2><p>{{kpis.accepted}}</p></article>
    <article class="panel stat red"><h2>Demandes refusées</h2><p>{{kpis.rejected}}</p></article>
    <article class="panel stat navy"><h2>Délai moyen de traitement</h2><p>{{duration(kpis.averageProcessingSeconds)}}</p>
      <small>Dossiers avec décision uniquement</small></article>
  </section>
}
<section class="panel" aria-labelledby="suivi">
  <div class="section-title"><div><p class="kicker">DOSSIERS</p><h2 id="suivi">Demandes de crédit</h2></div></div>
  @if (decision(); as selected) {
    <form class="summary" (ngSubmit)="confirmDecision()" aria-labelledby="decision-title">
      <h3 id="decision-title">{{selected.status === 'ACCEPTED' ? 'Accepter' : 'Refuser'}} la demande {{selected.reference}}</h3>
      <div class="field"><label for="reason">Motif de la décision (obligatoire)</label>
        <textarea name="reason" id="reason" rows="3" maxlength="1000" [(ngModel)]="reason" required></textarea></div>
      <p class="muted">Une décision enregistrée est définitive.</p>
      <div class="actions">
        <button [class]="selected.status === 'REJECTED' ? 'button danger' : 'button'" type="submit"
          [disabled]="saving() || reason.trim().length === 0">Confirmer la décision</button>
        <button class="button secondary" type="button" (click)="decision.set(null)" [disabled]="saving()">Annuler</button>
      </div>
    </form>
  }
  @if (!loading() && !error() && records().length === 0) { <p class="muted">Aucun dossier pour cette période.</p> }
  @if (records().length > 0) {
    <div class="table-scroll" tabindex="0" role="region" aria-label="Liste des demandes de crédit">
    <table>
      <thead><tr><th>Référence</th><th>Client</th><th>Montant</th><th>Durée</th><th>Canal</th><th>Dépôt</th><th>Statut</th><th>Décision / action</th></tr></thead>
      <tbody>
        @for (row of records(); track row.id) {
          <tr>
            <th scope="row" class="reference">{{row.reference}}</th><td>Client {{row.customerId}}</td>
            <td>{{money(row.amount)}}</td><td>{{row.durationMonths}} mois</td><td>{{row.channel === 'TELEGRAM' ? 'Telegram' : 'Angular'}}</td>
            <td>{{dateTime(row.submittedAt)}}</td>
            <td><span [class]="statusClass(row.status)">{{stateText[row.status]}}</span></td>
            <td class="reason">
              @if (row.status === 'PENDING') {
                <div class="row-actions">
                  <button type="button" class="button small" [disabled]="saving()" (click)="choose(row,'ACCEPTED')">Accepter</button>
                  <button type="button" class="button small secondary" [disabled]="saving()" (click)="choose(row,'REJECTED')">Refuser</button>
                </div>
              } @else {
                {{dateTime(row.decidedAt)}}<br>{{row.decisionReason}}
              }
            </td>
          </tr>
        }
      </tbody>
    </table>
    </div>
  }
</section>
`})
export class AdvisorPage implements OnInit {
  private readonly api = inject(BankApi);
  protected readonly stats = signal<Stats|null>(null);
  protected readonly records = signal<Credit[]>([]);
  protected readonly decision = signal<{id:number;reference:string;status:FinalStatus}|null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly dateTime = dateTime;
  protected readonly money = money;
  protected readonly stateText = stateText;
  protected readonly statusClass = (s:string) => `status ${s.toLowerCase()}`;
  protected start = '';
  protected end = '';
  protected reason = '';
  private activeStart = '';
  private activeEnd = '';

  ngOnInit() { void this.load(); }

  protected duration(value:number|null): string {
    if (value === null || !Number.isFinite(value)) return '—';
    const seconds = Math.max(0,Math.round(value));
    if (seconds < 60) return `${seconds} s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} min ${seconds % 60} s`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} h ${minutes % 60} min`;
    return `${Math.floor(hours / 24)} j ${hours % 24} h`;
  }

  protected applyFilter() {
    if (this.start && this.end && this.end < this.start) {
      this.error.set('La date de fin doit être égale ou postérieure à la date de début.');
      return;
    }
    this.activeStart = this.start;
    this.activeEnd = this.end;
    this.decision.set(null);
    this.message.set('');
    void this.load();
  }

  protected resetFilter() {
    this.start = '';
    this.end = '';
    this.applyFilter();
  }

  protected choose(row:Credit,status:FinalStatus) {
    this.decision.set({id:row.id,reference:row.reference,status});
    this.reason = '';
    this.error.set('');
    this.message.set('');
    setTimeout(() => document.getElementById('reason')?.focus(),0);
  }

  protected async confirmDecision() {
    const selected = this.decision();
    const reason = this.reason.trim();
    if (!selected || !reason || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const updated = await this.api.decide(selected.id,selected.status,reason);
      this.decision.set(null);
      this.message.set(`Demande ${updated.reference} : ${stateText[updated.status]}.`);
      await this.load();
    } catch(e) {
      this.error.set(apiError(e,'Impossible d’enregistrer la décision.'));
    } finally { this.saving.set(false); }
  }

  private async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [stats,records] = await Promise.all([
        this.api.stats(this.activeStart,this.activeEnd),
        this.api.advisorCredits(this.activeStart,this.activeEnd)
      ]);
      this.stats.set(stats);
      this.records.set(records);
    } catch(e) {
      this.stats.set(null);
      this.records.set([]);
      this.error.set(apiError(e,'Impossible de charger le suivi des demandes.'));
    } finally { this.loading.set(false); }
  }
}
