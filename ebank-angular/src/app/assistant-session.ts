import {DestroyRef, Injectable, computed, effect, inject, signal} from '@angular/core';
import {HttpClient,HttpErrorResponse,HttpParams} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';
import {Auth,primaryRole} from './auth';
import {AssistantRole, ChatMessage, PendingAiCredit, cleanFailure, operationPayload, parseTurn, validMessage} from './assistant-model';

type Action='chat'|'confirm'|'cancel'|'clear';
interface RequestScope {epoch:number; owner:string; sessionId:string; version:number; role:AssistantRole}

@Injectable({providedIn:'root'})
export class AssistantSession {
  private readonly auth=inject(Auth);
  private readonly http=inject(HttpClient);
  private readonly destroyRef=inject(DestroyRef);
  private readonly history=signal<readonly ChatMessage[]>([]);
  private readonly draft=signal<PendingAiCredit|null>(null);
  private readonly outstanding=signal<Action|null>(null);
  private readonly failure=signal('');
  private readonly uncertain=signal(false);
  private readonly scopedOwner=signal<string|null>(null);
  private readonly scopedEpoch=signal(-1);
  private readonly scopedRole=signal<AssistantRole|null>(null);
  private sessionId:string|null=null;
  private version=0;
  private serial=0;
  private expiryTimer:ReturnType<typeof setTimeout>|null=null;
  readonly role=computed(()=>this.auth.authenticated()?primaryRole(this.auth.roles()):null);
  private readonly visible=computed(()=>this.auth.authenticated() &&
    this.auth.owner()!==null && this.auth.owner()===this.scopedOwner() &&
    this.auth.generation()===this.scopedEpoch() && this.role()!==null && this.role()===this.scopedRole());
  readonly messages=computed(()=>this.visible()?this.history():[]);
  readonly pending=computed(()=>this.visible()&&this.role()==='CLIENT'?this.draft():null);
  readonly action=computed(()=>this.visible()?this.outstanding():null);
  readonly busy=computed(()=>this.action()!==null);
  readonly error=computed(()=>this.visible()?this.failure():'');
  readonly confirmationUncertain=computed(()=>this.visible()&&this.uncertain());
  constructor() {
    // Auth.invalidate changes owner/authenticated signals synchronously. Every
    // request additionally compares the captured generation and session version
    // before accepting a late HTTP response.
    effect(()=>{
      this.auth.owner(); this.auth.authenticated(); this.auth.roles();
      this.syncIdentity();
    });
    this.destroyRef.onDestroy(()=>this.resetLocal());
  }
  private stopTimer(){
    if(this.expiryTimer!==null) clearTimeout(this.expiryTimer);
    this.expiryTimer=null;
  }
  private resetLocal(){
    this.version++;
    this.stopTimer();
    this.sessionId=null;
    this.serial=0;
    this.history.set([]);
    this.draft.set(null);
    this.outstanding.set(null);
    this.failure.set('');
    this.uncertain.set(false);
  }
  private syncIdentity():boolean{
    const owner=this.auth.authenticated()&&this.role()!==null?this.auth.owner():null;
    const epoch=this.auth.generation();
    const role=this.role();
    if(this.scopedOwner()!==owner || this.scopedEpoch()!==epoch || this.scopedRole()!==role) {
      this.resetLocal();
      this.scopedEpoch.set(epoch);
      this.scopedOwner.set(owner);
      this.scopedRole.set(role);
    }
    return owner!==null;
  }
  private begin():RequestScope|null {
    if(!this.syncIdentity()||this.outstanding()!==null) return null;
    // UUID is generated in memory; never persisted in browser storage.
    if(this.sessionId===null) this.sessionId=crypto.randomUUID();
    const owner=this.scopedOwner(),role=this.role();
    if(!owner||!role) return null;
    return {epoch:this.auth.generation(),owner,sessionId:this.sessionId,version:this.version,role};
  }
  private current(scope:RequestScope):boolean{
    return this.auth.isCurrent(scope.epoch) && this.auth.owner()===scope.owner &&
      this.role()===scope.role && this.sessionId===scope.sessionId && this.version===scope.version;
  }
  private push(kind:'user'|'assistant',text:string,cards:ChatMessage['cards']=[]){
    const item={index:++this.serial,kind,text,cards};
    this.history.update(history=>[...history,item].slice(-40));
  }
  private updateDraft(draft:PendingAiCredit|null) {
    this.stopTimer();
    this.draft.set(draft);
    if(draft){
      const version=this.version;
      // A long server expiry is not trusted to create a huge JS timeout.
      this.expiryTimer=setTimeout(()=>{
        if(this.version===version&&this.draft()?.operationId===draft.operationId){
          this.draft.set(null);
          this.failure.set(this.uncertain()?cleanFailure(0,true):'La préparation a expiré. Préparez une nouvelle demande.');
        }
      },Math.min(2_000_000_000,Math.max(0,Date.parse(draft.expiresAt)-Date.now())));
    }
  }
  private receive(scope:RequestScope,value:unknown,mutation=false){
    if(!this.current(scope)) return;
    const turn=parseTurn(value,scope.sessionId,scope.role);
    if(!turn) {
      if(mutation) this.uncertain.set(true);
      this.failure.set(mutation?"Réponse inattendue après confirmation. Consultez votre historique avant toute nouvelle demande.":"Réponse inattendue de l’assistant. Aucune nouvelle action automatique ne sera effectuée.");
      return;
    }
    this.push('assistant',turn.reply,turn.cards);
    this.updateDraft(turn.pending);
    // The backend deliberately uses a successful HTTP response with the
    // status UNCERTAIN after consuming an operation whose final result cannot
    // be established. A 2xx alone is not proof that a credit exists.
    if(turn.status==='UNCERTAIN' || (mutation && !turn.verifiedReceipt &&
        turn.status!=='CANCELLED' && turn.status!=='EXPIRED')) {
      this.uncertain.set(true);
      this.failure.set(cleanFailure(0,true));
    } else if(mutation && turn.verifiedReceipt && turn.pending===null) {
      this.uncertain.set(false);
    }
  }
  async send(input:string):Promise<void>{
    const message=validMessage(input);
    if(!message) return;
    const scope=this.begin();
    if(!scope || this.draft()!==null || this.uncertain()) return;
    this.failure.set('');
    this.outstanding.set('chat');
    this.push('user',message);
    try {
      const response=await firstValueFrom(this.http.post<unknown>('/api/ai/chat',{sessionId:scope.sessionId,message}).pipe(timeout(115_000)));
      this.receive(scope,response);
    } catch(e) {
      if(this.current(scope)) this.failure.set(cleanFailure(e instanceof HttpErrorResponse?e.status:0,false));
    } finally {
      if(this.current(scope)) this.outstanding.set(null);
    }
  }
  async confirm():Promise<void>{await this.operation('confirm');}
  async cancel():Promise<void>{await this.operation('cancel');}
  private async operation(action:'confirm'|'cancel'):Promise<void>{
    const scope=this.begin(), draft=this.draft();
    if(!scope||!draft||(action==='confirm'&&this.uncertain())) return;
    const payload=operationPayload(scope.sessionId,draft,scope.role);
    if(!payload) {if(this.current(scope)){this.updateDraft(null); this.failure.set("La préparation n’est plus valide.");}return;}
    this.failure.set('');
    this.outstanding.set(action);
    try {
      const response=await firstValueFrom(this.http.post<unknown>('/api/ai/'+action,payload).pipe(timeout(115_000)));
      this.receive(scope,response,action==='confirm');
    } catch(e) {
      if(this.current(scope)) {
        const status=e instanceof HttpErrorResponse?e.status:0;
        if(action==='confirm'&&(status===0||status>=500||status===409)) this.uncertain.set(true);
        this.failure.set(cleanFailure(status,action==='confirm'));
        // No retry or new preparation after an ambiguous confirmation. The
        // customer can see the existing history, then explicitly clear the session.
        if(status===410||status===409||status===401||status===403) this.updateDraft(null);
      }
    } finally {
      if(this.current(scope)) this.outstanding.set(null);
    }
  }
  async clear():Promise<void>{
    const scope=this.begin();
    if(!scope||this.draft()!==null) return;
    this.failure.set('');
    this.outstanding.set('clear');
    try {
      await firstValueFrom(this.http.delete<void>('/api/ai/session',{params:new HttpParams().set('sessionId',scope.sessionId)}).pipe(timeout(15_000)));
      if(this.current(scope)) this.resetLocal();
    } catch(e) {
      if(this.current(scope)) {
        // A new random session key isolates all later conversations even if
        // the remote assistant is not reachable. The old server session expires.
        this.resetLocal();
        this.failure.set('Conversation locale effacée. L’assistant distant est indisponible.');
      }
    } finally {
      if(this.current(scope)) this.outstanding.set(null);
    }
  }
}
