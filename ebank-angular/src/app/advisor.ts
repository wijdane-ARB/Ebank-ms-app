import {Component, OnInit, inject, signal, ChangeDetectionStrategy} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {BankApi,ChannelCounts,Credit,FinalStatus,Stats,apiError,dateTime,money,stateText} from './api';

@Component({imports:[FormsModule],changeDetection: ChangeDetectionStrategy.Eager,
template:`
<header class="page-heading"><div><p class="eyebrow">Espace conseiller</p><h1>Pilotage des demandes</h1>
<p>Consultez et traitez les demandes reçues depuis Angular et Telegram.</p></div></header>
<section class="panel period-filter" aria-labelledby="filtres">
  <div class="section-title"><div><h2 id="filtres">Période de dépôt</h2><p class="muted">Filtre des demandes en UTC</p></div></div>
  <form class="filters" (ngSubmit)="applyFilter()">
    <div class="field"><label for="start">Date de début</label><input id="start" name="start" type="date" [(ngModel)]="start"></div>
    <div class="field"><label for="end">Date de fin</label><input id="end" name="end" type="date" [(ngModel)]="end"></div>
    <button class="button" type="submit" [disabled]="loading() || saving()">Filtrer</button>
    <button class="button secondary" type="button" [disabled]="loading() || saving()" (click)="resetFilter()">Réinitialiser</button>
  </form>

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
  <div class="advisor-charts"><section class="panel distribution" aria-label="Répartition des dossiers">
    <div>
      <p class="eyebrow">Répartition des dossiers</p>
      <p class="metric-number">{{kpis.pending + kpis.accepted + kpis.rejected}}</p>
      <p class="muted">Dossiers sur la période sélectionnée</p>
    </div>
    <div class="distribution-detail">
      @if (kpis.pending + kpis.accepted + kpis.rejected > 0) {
        <div class="meter large" aria-hidden="true">
          <span class="segment pending" [style.width.%]="share(kpis.pending,kpis)"></span>
          <span class="segment accepted" [style.width.%]="share(kpis.accepted,kpis)"></span>
          <span class="segment rejected" [style.width.%]="share(kpis.rejected,kpis)"></span>
        </div>
        <div class="distribution-legend"><span><i class="dot pending"></i> En attente · {{kpis.pending}}</span><span><i class="dot accepted"></i> Acceptées · {{kpis.accepted}}</span><span><i class="dot rejected"></i> Refusées · {{kpis.rejected}}</span></div>
      } @else { <p class="muted">Aucune demande sur cette période.</p> }
    </div>
  </section>
  <section class="panel channel-panel" aria-label="Canaux de soumission">
    <div class="section-title"><h2>Canaux de soumission</h2></div>
    <div class="channel-row"><span>Portail web</span><strong>{{channelCount('ANGULAR')}}</strong></div>
    <div class="channel-meter"><i [style.width.%]="channelShare('ANGULAR')"></i></div>
    <div class="channel-row"><span>Telegram</span><strong>{{channelCount('TELEGRAM')}}</strong></div>
    <div class="channel-meter telegram-meter"><i [style.width.%]="channelShare('TELEGRAM')"></i></div>
    <p class="muted">Demandes de la période sélectionnée</p>
  </section>
  </div>
}
<section class="panel table-panel" aria-labelledby="suivi">
  <div class="section-title"><div><h2 id="suivi">Demandes de crédit</h2><p class="muted">{{totalElements()}} dossier(s) dans la période · {{records().length}} affiché(s)</p></div></div>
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
  @if (!loading() && !error() && records().length === 0) {
    <p class="muted">{{totalElements() === 0 ? 'Aucun dossier pour cette période.' : 'Aucun dossier sur cette page.'}}</p>
  }
  @if (records().length > 0) {
    <div class="table-scroll" tabindex="0" role="region" aria-label="Liste des demandes de crédit">
    <table class="responsive-table" role="table">
      <thead role="rowgroup"><tr role="row"><th>Référence</th><th>Client</th><th>Montant</th><th>Durée</th><th>Canal</th><th>Dépôt</th><th>Statut</th><th>Décision / action</th></tr></thead>
      <tbody role="rowgroup">
        @for (row of records(); track row.id) {
          <tr role="row">
            <th scope="row" role="rowheader" class="reference">{{row.reference}}</th><td role="cell" data-label="Client">Client {{row.customerId}}</td>
            <td role="cell" data-label="Montant">{{money(row.amount)}}</td><td role="cell" data-label="Durée">{{row.durationMonths}} mois</td><td role="cell" data-label="Canal">{{row.channel === 'TELEGRAM' ? 'Telegram' : 'Angular'}}</td>
            <td role="cell" data-label="Dépôt">{{dateTime(row.submittedAt)}}</td>
            <td role="cell" data-label="Statut"><span [class]="statusClass(row.status)">{{stateText[row.status]}}</span></td>
            <td role="cell" data-label="Décision / action" class="reason">
              @if (row.status === 'PENDING') {
                <div class="row-actions">
                  <button type="button" class="button small" [disabled]="saving() || loading()" (click)="choose(row,'ACCEPTED')">Accepter</button>
                  <button type="button" class="button small secondary" [disabled]="saving() || loading()" (click)="choose(row,'REJECTED')">Refuser</button>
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
  @if (totalPages() > 1 || page() > 0) {
    <nav class="actions" aria-label="Pagination des demandes">
      <button class="button secondary small" type="button" [disabled]="loading() || saving() || page() === 0" (click)="changePage(page()-1)">Précédent</button>
      <span class="muted" role="status">Page {{page()+1}} / {{totalPages() || 1}}</span>
      <button class="button secondary small" type="button" [disabled]="loading() || saving() || page()+1 >= totalPages()" (click)="changePage(page()+1)">Suivant</button>
    </nav>
  }
</section>
`})
export class AdvisorPage implements OnInit {
  private readonly api = inject(BankApi);
  protected readonly stats = signal<Stats|null>(null);
  protected readonly records = signal<Credit[]>([]);
  protected readonly channels = signal<ChannelCounts>({angular:0,telegram:0});
  protected readonly page = signal(0);
  protected readonly totalPages = signal(0);
  protected readonly totalElements = signal(0);
  private readonly pageSize = 20;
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

  protected channelCount(channel:Credit['channel']) { return channel === 'ANGULAR' ? this.channels().angular : this.channels().telegram; }
  protected channelShare(channel:Credit['channel']) { return this.totalElements() ? this.channelCount(channel)/this.totalElements()*100 : 0; }
  protected share(count:number, stats:Stats): number {
    const total = stats.pending + stats.accepted + stats.rejected;
    return total > 0 ? count / total * 100 : 0;
  }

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
    if (this.loading() || this.saving()) return;
    if (this.start && this.end && this.end < this.start) {
      this.error.set('La date de fin doit être égale ou postérieure à la date de début.');
      return;
    }
    this.activeStart = this.start;
    this.activeEnd = this.end;
    this.page.set(0);
    this.decision.set(null);
    this.message.set('');
    void this.load();
  }

  protected changePage(next:number) {
    if (this.loading() || this.saving() || next < 0 || next >= this.totalPages()) return;
    this.decision.set(null);
    this.page.set(next);
    void this.load();
  }

  protected resetFilter() {
    this.start = '';
    this.end = '';
    this.applyFilter();
  }

  protected choose(row:Credit,status:FinalStatus) {
    if (this.loading() || this.saving()) return;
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
      const result = await this.api.advisorDashboard(this.activeStart,this.activeEnd,this.page(),this.pageSize);
      this.stats.set(result.stats);
      this.records.set(result.records.items);
      this.channels.set(result.channels);
      this.page.set(result.records.page);
      this.totalPages.set(result.records.totalPages);
      this.totalElements.set(result.records.totalElements);
    } catch(e) {
      this.stats.set(null);
      this.records.set([]);
      this.channels.set({angular:0,telegram:0});
      this.totalElements.set(0);
      this.totalPages.set(0);
      this.page.set(0);
      this.error.set(apiError(e,'Impossible de charger le suivi des demandes.'));
    } finally { this.loading.set(false); }
  }
}
