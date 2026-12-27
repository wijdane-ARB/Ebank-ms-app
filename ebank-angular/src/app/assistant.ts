import {Component, ElementRef, ChangeDetectionStrategy, computed, effect, inject, input, output, signal, viewChild} from '@angular/core';
import {RouterLink} from '@angular/router';
import {Auth} from './auth';
import {AssistantSession} from './assistant-session';
import {MAX_CHAT_LENGTH,formatMoney,suggestionsFor,validMessage} from './assistant-model';
import {dateTime} from './date-time';

@Component({
  selector:'eb-assistant-panel',
  imports:[RouterLink],
  changeDetection:ChangeDetectionStrategy.Eager,
  templateUrl:'./assistant.html',
  styleUrl:'./assistant.css'
})
export class AssistantPanel {
  readonly compact=input(false);
  readonly close=output<void>();
  protected readonly session=inject(AssistantSession);
  private readonly auth=inject(Auth);
  protected readonly draft=signal('');
  protected readonly maxLength=MAX_CHAT_LENGTH;
  protected readonly formatMoney=formatMoney;
  protected readonly dateTime=dateTime;
  protected readonly suggestions=computed(()=>suggestionsFor(this.session.role()));
  protected readonly roleLabel=computed(()=>({CLIENT:'Espace client',CONSEILLER:'Espace conseiller',ADMIN:'Gestionnaire'}[this.session.role()??'CLIENT']));
  protected readonly intro=computed(()=>{
    switch(this.session.role()){
      case 'ADMIN':return 'Retrouvez les indicateurs de votre portefeuille et les services d’administration disponibles.';
      case 'CONSEILLER':return 'Consultez les indicateurs autorisés et les synthèses de votre suivi. Les décisions restent sous votre contrôle.';
      default:return 'Posez vos questions sur vos comptes, vos crédits et vos notifications. Préparez une demande sans l’envoyer automatiquement.';
    }
  });
  protected readonly canSend=computed(()=>!this.session.busy()&&!this.session.pending()&&!this.session.confirmationUncertain()&&validMessage(this.draft())!==null);
  private readonly conversation=viewChild<ElementRef<HTMLElement>>('conversation');
  constructor(){
    effect(()=>{
      const active=this.auth.authenticated();
      this.auth.owner();
      if(!active) this.draft.set('');
    });
    // Scroll only the conversation region whenever new content arrives.
    effect(()=>{
      this.session.messages(); this.session.error(); this.session.action(); this.session.pending();
      const el=this.conversation()?.nativeElement;
      if(el) queueMicrotask(()=>{el.scrollTop=el.scrollHeight;});
    });
  }
  protected home(){return this.auth.home();}
  protected onInput(event:Event){
    const el=event.target;
    if(el instanceof HTMLTextAreaElement) this.draft.set(el.value.slice(0,MAX_CHAT_LENGTH));
  }
  protected send(event:Event){
    event.preventDefault();
    if(!this.canSend()) return;
    this.ask(this.draft());
  }
  protected ask(text:string){
    if(!validMessage(text)||this.session.busy()||this.session.pending()||this.session.confirmationUncertain()) return;
    this.draft.set('');
    void this.session.send(text);
  }
  protected confirm(){void this.session.confirm();}
  protected cancel(){void this.session.cancel();}
  protected clear(){this.draft.set('');void this.session.clear();}
}

@Component({
  selector:'eb-assistant-launcher',
  imports:[AssistantPanel],
  changeDetection:ChangeDetectionStrategy.Eager,
  styles:["\n:host{display:contents}.assistant-float{position:fixed;z-index:35;right:clamp(1rem,2.4vw,2.1rem);bottom:clamp(.85rem,2vw,1.65rem);display:flex;flex-direction:column;gap:.8rem;align-items:flex-end;max-width:calc(100vw - 2rem)}\n.assistant-launcher{background:var(--primary);color:var(--on-primary);border:1px solid var(--primary);border-radius:100px;box-shadow:0 10px 28px rgb(15 58 35/.18);min-height:49px;padding:.55rem .86rem;display:flex;align-items:center;gap:.6rem;font-size:.8rem;font-weight:800;white-space:nowrap}\n.assistant-launcher:hover{background:var(--primary-hover)}.assistant-launcher svg{width:22px;height:22px;flex:none}.assistant-popover{width:min(430px,calc(100vw - 2rem))}\n@media(max-width:640px){.assistant-float{right:.65rem;bottom:.65rem;max-width:calc(100vw - 1.3rem)}.assistant-popover{width:calc(100vw - 1.3rem)}.assistant-launcher{min-height:44px;padding:.48rem .8rem}}\n"],
  template:"<div class=\"assistant-float\" (keydown.escape)=\"opened.set(false)\">\n  @if (opened()) { <div class=\"assistant-popover\" id=\"assistant-chat-panel\"><eb-assistant-panel [compact]=\"true\" (close)=\"opened.set(false)\"/></div> }\n  <button class=\"assistant-launcher\" type=\"button\" (click)=\"opened.set(!opened())\" [attr.aria-expanded]=\"opened()\" aria-controls=\"assistant-chat-panel\" [attr.aria-label]=\"opened()?'Réduire E-Bank Assistant':'Ouvrir E-Bank Assistant'\">\n    <svg viewBox=\"0 0 24 24\" fill=\"none\" aria-hidden=\"true\"><path d=\"M12 2.5c1.1 5.4 4.1 8.4 9.5 9.5-5.4 1.1-8.4 4.1-9.5 9.5C10.9 16.1 7.9 13.1 2.5 12 7.9 10.9 10.9 7.9 12 2.5Z\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linejoin=\"round\"/></svg>\n    {{opened()?'Réduire l’assistant':'E-Bank Assistant'}}\n  </button>\n</div>"
})
export class AssistantLauncher {
  protected readonly opened=signal(false);
}
@Component({
  imports:[AssistantPanel,RouterLink],
  changeDetection:ChangeDetectionStrategy.Eager,
  styles:[".assistant-workspace{width:min(100%,980px);margin:0 auto}.assistant-workspace .page-heading{align-items:center}.assistant-workspace .page-heading p{max-width:62ch}@media(max-width:640px){.assistant-workspace .page-heading{align-items:flex-start;flex-direction:column}}"],
  template:"<section class=\"assistant-workspace\">\n  <header class=\"page-heading\">\n    <div><p class=\"eyebrow\">Services bancaires · Assistance</p><h1>Votre assistant E-Bank</h1><p>Un accompagnement pour vos services autorisés, à partir des informations vérifiées par E-Bank.</p></div>\n    <a class=\"button secondary\" [routerLink]=\"auth.home()\">Retour à mon espace</a>\n  </header>\n  <eb-assistant-panel/>\n</section>"
})
export class AssistantWorkspace {
  protected readonly auth=inject(Auth);
}
