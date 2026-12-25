import {Component, OnInit, inject, signal, ChangeDetectionStrategy} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {BankApi,LinkChallenge,LinkInfo,apiError,dateTime} from './api';

@Component({imports:[FormsModule],changeDetection: ChangeDetectionStrategy.Eager,
template:`
<header class="page-heading"><div><p class="eyebrow">Canal de demande</p><h1>Association Telegram</h1>
<p>Associez votre compte pour déposer ou suivre vos demandes depuis le chatbot E-Bank.</p></div></header>
<div class="compose-layout"><section class="panel telegram-main" aria-labelledby="association">
  <div class="section-title"><div><h2 id="association">Mon compte Telegram</h2></div>
    <button class="button secondary" type="button" (click)="refresh()" [disabled]="busy()">Actualiser</button></div>
  @if (message()) { <p class="message success" role="status">{{message()}}</p> }
  @if (error()) { <p class="message error" role="alert">{{error()}}</p> }
  @if (busy() && !info()) { <p role="status" class="message">Vérification du statut…</p> }
  @if (info(); as state) {
    @switch (state.status) {
      @case ('LINKED') {
        <p><span class="status accepted">Compte associé</span></p>
        <p>Vous pouvez utiliser <code>/credit</code> et <code>/status</code> dans le chat privé E-Bank.</p>
        @if (revoking()) {
          <div class="summary">
            <p>Révoquer l’association ? Cela ne supprime pas vos demandes de crédit.</p>
            <div class="actions">
              <button type="button" class="button danger" [disabled]="busy()" (click)="revoke()">Confirmer la révocation</button>
              <button type="button" class="button secondary" [disabled]="busy()" (click)="revoking.set(false)">Annuler</button>
            </div>
          </div>
        } @else {
          <button class="button secondary" type="button" [disabled]="busy()" (click)="revoking.set(true)">Révoquer l’association</button>
        }
      }
      @default {
        <p><span [class]="state.status === 'PENDING' ? 'status pending' : 'chip'">{{state.status === 'PENDING' ? 'Confirmation en attente' : 'Non associé'}}</span></p>
        <ol class="steps">
          <li>Créer un lien d’association temporaire.</li>
          <li>Ouvrir le lien dans Telegram et appuyer sur <strong>Démarrer</strong> dans le chat privé E-Bank.</li>
          <li>Saisir ici le code à usage unique envoyé par le bot. Ne le partagez pas.</li>
        </ol>
        <div class="actions">
          <button type="button" class="button secondary" [disabled]="busy()" (click)="create()">{{state.status === 'PENDING' ? 'Créer un nouveau lien' : 'Créer le lien Telegram'}}</button>
          @if (challenge(); as pending) {
            @if (pending.deepLink) { <a [href]="pending.deepLink" class="button" rel="noopener noreferrer" target="_blank">Ouvrir dans Telegram</a> }
          }
        </div>
        @if (state.status === 'PENDING') {
          <p class="muted">Lien valide jusqu’au {{dateTime(state.expiresAt)}}.</p>
          <form (ngSubmit)="confirm()" class="link-form">
            <div class="field"><label for="code">Code reçu dans Telegram</label>
              <input name="code" id="code" inputmode="numeric" autocomplete="off" placeholder="8 chiffres" maxlength="8" pattern="[0-9]{8}" [(ngModel)]="code" required></div>
            <button class="button" type="submit" [disabled]="busy() || !validCode()">Valider le code</button>
          </form>
        }
      }
    }
  }
</section>
<aside class="panel compose-aside telegram-aside">
  <div class="compose-glyph" aria-hidden="true"><i class="nav-icon icon-chat"></i></div>
  <h2>Votre espace reste privé.</h2>
  <p>L'association requiert une confirmation dans Telegram et dans votre portail E-Bank.</p>
  <div class="aside-rule"></div>
  <div class="command-item"><code>/credit</code><span>Faire une demande</span></div>
  <div class="command-item"><code>/status</code><span>Suivre vos crédits</span></div>
  <p class="muted">Ne partagez jamais votre code de confirmation.</p>
</aside></div>
`})
export class TelegramPage implements OnInit {
  private readonly api = inject(BankApi);
  protected readonly info = signal<LinkInfo|null>(null);
  protected readonly challenge = signal<LinkChallenge|null>(null);
  protected readonly busy = signal(false);
  protected readonly revoking = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly dateTime = dateTime;
  protected code = '';
  ngOnInit() { void this.refresh(); }

  protected validCode() { return /^[0-9]{8}$/.test(this.code.trim()); }

  private async run(work: () => Promise<void>, fallback:string) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try { await work(); }
    catch(e){ this.error.set(apiError(e,fallback)); }
    finally { this.busy.set(false); }
  }

  protected refresh() {
    return this.run(async () => {
      const state = await this.api.linkInfo();
      this.info.set(state);
      if (state.status !== 'PENDING') this.challenge.set(null);
    },'Impossible de vérifier l’association Telegram.');
  }

  protected create() {
    return this.run(async () => {
      const pending = await this.api.createLink();
      const url = new URL(pending.deepLink);
      if (url.origin !== 'https://t.me' || !/^[a-zA-Z0-9_]+$/.test(url.pathname.slice(1))) {
        throw new Error('Lien Telegram invalide.');
      }
      this.challenge.set({deepLink:url.href,expiresAt:pending.expiresAt});
      this.info.set({status:'PENDING',expiresAt:pending.expiresAt});
      this.code = '';
    },'Impossible de créer un lien Telegram. Vérifiez la configuration du bot de démonstration.');
  }

  protected confirm() {
    if (!this.validCode()) return;
    return this.run(async () => {
      this.info.set(await this.api.confirmLink(this.code.trim()));
      this.challenge.set(null);
      this.code = '';
      this.message.set('Votre compte Telegram est associé.');
    },'Impossible de confirmer l’association Telegram.');
  }

  protected revoke() {
    return this.run(async () => {
      await this.api.revokeLink();
      this.info.set({status:'UNLINKED'});
      this.challenge.set(null);
      this.revoking.set(false);
      this.message.set('L’association Telegram a été révoquée.');
    },'Impossible de révoquer l’association.');
  }
}
