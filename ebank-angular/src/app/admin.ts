
import {Component, OnInit, OnDestroy, ChangeDetectionStrategy, inject, signal, computed, viewChild, ElementRef} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {BankApi, AdminCustomer, AdminAccount, NewCustomer, NewBankAccount, DigitalAccess, DigitalCredentials, apiError, dateTime} from './api';
import {Auth} from './auth';
import {AccountFilter, DirectorySort, getDirectory, totalBalance, formatCents, balanceCents, customerDraft, accountDraft} from './admin-model';
import {DIGITAL_STATUS_LABEL, canActivate, credentialDraft, generateTemporaryPassword, onboardingIntent, onboardingPayload, OnboardingIntent} from './onboarding-model';

type Review={kind:'customer';draft:NewCustomer}|{kind:'account';draft:NewBankAccount;customerName:string}|
  {kind:'onboarding';intent:OnboardingIntent}|{kind:'activate';customerId:number;customerName:string;username:string};

@Component({
  imports:[FormsModule],
  changeDetection:ChangeDetectionStrategy.Eager,
  templateUrl:'./admin.html', styleUrl:'./admin.css'
})
export class AdminPage implements OnInit,OnDestroy {
  private readonly api=inject(BankApi);
  private readonly auth=inject(Auth);
  private readonly epoch=this.auth.generation();
  private readonly dialog=viewChild.required<ElementRef<HTMLDialogElement>>('reviewDialog');
  private destroyed=false;
  private version=0;
  protected readonly customers=signal<AdminCustomer[]>([]);
  protected readonly accounts=signal<AdminAccount[]>([]);
  private readonly accessMap=signal<Map<number,DigitalAccess>>(new Map());
  protected readonly digitalReady=signal(false);
  protected readonly digitalError=signal('');
  protected readonly loading=signal(true);
  protected readonly ready=signal(false);
  protected readonly sending=signal(false);
  protected readonly error=signal('');
  protected readonly message=signal('');
  protected readonly validation=signal('');
  protected readonly query=signal('');
  protected readonly filter=signal<AccountFilter>('ALL');
  protected readonly sort=signal<DirectorySort>('name');
  protected readonly page=signal(0);
  protected readonly pageSize=8;
  protected readonly selectedId=signal<number|null>(null);
  protected readonly createCustomer=signal(false);
  protected readonly createAccount=signal(false);
  protected readonly createAccess=signal(false);
  protected readonly review=signal<Review|null>(null);
  // Pending nonsecret intent stays in component memory only; password is never persisted.
  protected readonly pendingOnboarding=signal<OnboardingIntent|null>(null);
  protected readonly pendingActivation=signal<{customerId:number;username:string}|null>(null);
  protected readonly retryLocked=computed(()=>!!this.pendingOnboarding()||!!this.pendingActivation());
  protected newName='';
  protected newEmail='';
  protected digitalMode=true;
  protected username='';
  protected temporaryPassword='';
  protected readonly revealSecret=signal(false);
  protected readonly revealedOnce=signal(false);
  private generatedSecret=false;
  protected openingBalance='0';
  protected accountType:'CURRENT'|'SAVINGS'='CURRENT';
  protected readonly dateTime=dateTime;
  protected readonly formatCents=formatCents;
  protected readonly currentCount=computed(()=>this.accounts().filter(a=>a.type==='CURRENT').length);
  protected readonly savingsCount=computed(()=>this.accounts().filter(a=>a.type==='SAVINGS').length);
  protected readonly total=computed(()=>formatCents(totalBalance(this.accounts())));
  protected readonly directory=computed(()=>getDirectory(this.customers(),this.accounts(),this.query(),this.filter(),this.sort()));
  protected readonly pageCount=computed(()=>Math.max(1,Math.ceil(this.directory().length/this.pageSize)));
  protected readonly pageRows=computed(()=>this.directory().slice(this.page()*this.pageSize,(this.page()+1)*this.pageSize));
  protected readonly selected=computed(()=>this.customers().find(c=>c.id===this.selectedId())??null);
  protected readonly selectedAccounts=computed(()=>this.accounts().filter(a=>a.customerId===this.selectedId()));
  protected readonly selectedTotal=computed(()=>formatCents(totalBalance(this.selectedAccounts())));
  protected readonly selectedAccess=computed(()=> {
    const id=this.selectedId();
    return id===null?undefined:this.accessMap().get(id);
  });
  protected readonly selectedCanActivate=computed(()=>this.digitalReady()&&canActivate(this.selectedAccess()));
  protected readonly reservedUsername=computed(()=>!!this.selectedAccess()?.username&&this.selectedAccess()?.status!=='NOT_PROVISIONED');
  private current():boolean { return !this.destroyed && this.auth.isCurrent(this.epoch) && this.auth.has('ADMIN'); }
  ngOnInit(){ void this.load(); }
  ngOnDestroy(){
    this.destroyed=true; this.version++; this.customers.set([]); this.accounts.set([]);
    this.accessMap.set(new Map());this.digitalReady.set(false);this.digitalError.set('');
    this.review.set(null); this.selectedId.set(null); this.newName=''; this.newEmail='';
    this.clearCredentials();this.pendingOnboarding.set(null);this.pendingActivation.set(null);
    this.openingBalance=''; this.message.set(''); this.error.set(''); this.validation.set('');
  }
  protected async load(){
    if (!this.current()) return;
    const revision=++this.version;
    this.loading.set(true); this.ready.set(false); this.digitalReady.set(false);this.error.set('');this.digitalError.set('');
    try {
      const [customers,accounts,access]=await Promise.all([
        this.api.adminCustomers(),this.api.adminAccounts(),
        this.api.adminDigitalAccess().then(rows=>({rows,error:''})).catch(()=>({rows:[] as DigitalAccess[],error:'Les statuts d’accès en ligne sont momentanément indisponibles. Actualisez avant toute activation.'}))
      ]);
      if (!this.current() || revision!==this.version) return;
      this.customers.set(customers);
      this.accounts.set(accounts);
      this.accessMap.set(new Map(access.rows.map(row=>[row.customerId,row])));
      this.digitalReady.set(!access.error);
      this.digitalError.set(access.error);
      this.ready.set(true);
      if (this.selectedId()!==null && !this.selected()) this.selectedId.set(null);
      this.page.set(Math.min(this.page(),this.pageCount()-1));
      const pending=this.pendingActivation();
      if (pending && this.accessMap().get(pending.customerId)?.status==='ACTIVE') {
        this.resetForms();
        this.message.set('La fiche indique désormais un accès en ligne activé. Aucun nouvel envoi n’est nécessaire.');
      }
    } catch(e) {
      if (!this.current() || revision!==this.version) return;
      this.customers.set([]);this.accounts.set([]);this.accessMap.set(new Map());
      if (!this.pendingActivation()) this.selectedId.set(null);
      this.error.set(apiError(e,'Impossible de charger les données de gestion.'));
    } finally {
      if (this.current() && revision===this.version) this.loading.set(false);
    }
  }
  protected statusFor(id:number){return this.accessMap().get(id);}
  protected statusLabel(access:DigitalAccess|undefined){return access?(DIGITAL_STATUS_LABEL[access.status]??'Indisponible'):'Indisponible';}
  protected statusClass(access:DigitalAccess|undefined){
    return access?.status==='ACTIVE'?'status accepted':access?.status==='FAILED'?'status rejected':access?.status==='PENDING'?'status pending':'chip';
  }
  protected money(value:number|string){ return formatCents(balanceCents(value)); }
  protected accountLabel(type:string){ return type==='CURRENT'?'Compte courant':type==='SAVINGS'?'Compte épargne':type; }
  protected countFor(id:number){ return this.accounts().filter(a=>a.customerId===id).length; }
  protected balanceFor(id:number){ return formatCents(totalBalance(this.accounts().filter(a=>a.customerId===id))); }
  protected chartShare(number:number){return this.accounts().length?100*number/this.accounts().length:0;}
  protected setQuery(value:string){this.query.set(value);this.page.set(0);}
  protected setFilter(value:AccountFilter){this.filter.set(value);this.page.set(0);}
  protected setSort(value:DirectorySort){this.sort.set(value);this.page.set(0);}
  protected goPage(page:number){this.page.set(Math.max(0,Math.min(page,this.pageCount()-1)));}
  protected choose(id:number){
    if (!this.current() || this.sending() || this.retryLocked()) return;
    this.resetForms();this.selectedId.set(id);
  }
  protected openCustomer(){
    if (this.retryLocked()) return;
    this.resetForms();this.createCustomer.set(true);this.digitalMode=true;this.message.set('');
  }
  protected changeDigitalMode(value:boolean){
    if (this.retryLocked()) return;
    this.digitalMode=value;this.clearCredentials();this.validation.set('');
  }
  protected openAccount(){
    if (!this.selected() || this.retryLocked()) return;
    this.resetForms();this.openingBalance='0';this.accountType='CURRENT';this.createAccount.set(true);this.message.set('');
  }
  protected openAccess(){
    if (!this.selectedCanActivate() || this.retryLocked()) return;
    this.resetForms();this.username=this.selectedAccess()?.username??'';
    this.createAccess.set(true);this.message.set('');
  }
  protected changePassword(value:string){
    if (this.retryLocked()) return;
    this.temporaryPassword=value;this.generatedSecret=false;this.revealSecret.set(false);this.revealedOnce.set(false);
  }
  protected generatePassword(){
    if (!this.retryLocked()){
      try {this.changePassword(generateTemporaryPassword());this.generatedSecret=true;this.validation.set('');}
      catch {this.validation.set('La génération sécurisée est indisponible dans ce navigateur. Saisissez un mot de passe temporaire fort.');}
    }
  }
  protected toggleSecret(){
    if (this.revealSecret()) this.revealSecret.set(false);
    else if(!this.revealedOnce() && this.temporaryPassword){
      this.revealedOnce.set(true);this.revealSecret.set(true);
    }
  }
  private clearCredentials(){
    this.username='';this.temporaryPassword='';this.generatedSecret=false;this.revealSecret.set(false);this.revealedOnce.set(false);
  }
  private resetForms(){
    this.createCustomer.set(false);this.createAccount.set(false);this.createAccess.set(false);this.validation.set('');
    this.newName='';this.newEmail='';this.clearCredentials();this.pendingOnboarding.set(null);this.pendingActivation.set(null);
  }
  protected closeForms(){
    if (this.sending()) return;
    if (this.retryLocked() && !window.confirm('Une demande a pu aboutir. Quitter cette opération effacera le mot de passe et la référence de reprise locale. Vérifiez le répertoire avant de créer une nouvelle fiche. Continuer ?')) return;
    this.resetForms();
  }
  private readCredentials():DigitalCredentials|null{
    if (this.generatedSecret && !this.revealedOnce()) {this.validation.set('Affichez une fois le mot de passe généré et préparez sa transmission sécurisée avant de poursuivre.');return null;}
    const credentials=credentialDraft(this.username,this.temporaryPassword);
    if(!credentials) this.validation.set('Identifiant : 3 à 64 caractères (minuscules, chiffres, points, tirets ou underscores ; commencer par une lettre ou un chiffre). Mot de passe temporaire : 16 à 128 caractères, au moins une majuscule, une minuscule, un chiffre et un symbole, sans espace.');
    return credentials;
  }
  protected reviewCustomer(){
    const draft=customerDraft(this.newName,this.newEmail);
    if (!draft) {this.validation.set('Indiquez un nom et une adresse e-mail valides.');return;}
    if (!this.digitalMode){this.openReview({kind:'customer',draft});return;}
    if (!this.digitalReady()) {this.validation.set('Actualisez les statuts des accès en ligne avant de continuer.');return;}
    const credentials=this.readCredentials();
    if(!credentials) return;
    let intent:OnboardingIntent|null;
    try {intent=onboardingIntent(this.pendingOnboarding(),draft,credentials.username);}
    catch {this.validation.set('Un contexte de navigation sécurisé est requis pour créer cette inscription.');return;}
    if(!intent){this.validation.set('Une demande de création est déjà en attente. Reprenez exactement la même opération.');return;}
    this.openReview({kind:'onboarding',intent});
  }
  protected reviewAccess(){
    const customer=this.selected();
    const credentials=this.readCredentials();
    if (!customer || !credentials || !this.selectedCanActivate()) return;
    const reserved=this.selectedAccess()?.username;
    if(reserved && this.reservedUsername() && reserved!==credentials.username){this.validation.set('L’identifiant réservé ne peut pas être modifié.');return;}
    const pending=this.pendingActivation();
    if(pending && (pending.customerId!==customer.id || pending.username!==credentials.username)) return;
    this.openReview({kind:'activate',customerId:customer.id,customerName:customer.name,username:credentials.username});
  }
  protected reviewAccount(){
    const customer=this.selected();
    const draft=customer && accountDraft(customer.id,this.openingBalance,this.accountType);
    if (!customer || !draft) {this.validation.set('Indiquez un type de compte et un solde positif ou nul, avec deux décimales au maximum.');return;}
    this.openReview({kind:'account',draft,customerName:customer.name});
  }
  private openReview(review:Review){
    if (!this.current() || !this.ready() || this.sending()) return;
    this.validation.set('');this.review.set(review);this.revealSecret.set(false);
    this.dialog().nativeElement.showModal();
  }
  protected closeReview(event?:Event){
    if (this.sending()) {event?.preventDefault();return;}
    this.dialog().nativeElement.close();this.review.set(null);
  }
  protected async confirm(){
    const pending=this.review();
    if (!this.current() || !pending || !this.ready() || this.sending()) return;
    const isDigital=pending.kind==='onboarding'||pending.kind==='activate';
    // Avoid storing the password inside the review or the pending nonsecret operation.
    const credentials=isDigital?this.readCredentials():null;
    if(isDigital && !credentials){this.closeReview();return;}
    this.sending.set(true);this.message.set('');this.error.set('');
    let failed=false;
    let feedback='';
    try{
      if (pending.kind==='customer'){
        const created=await this.api.adminCreateCustomer(pending.draft);
        if (!this.current()) return;
        this.selectedId.set(created.id);
        feedback='Fiche client créée. Aucun identifiant Keycloak n’a été créé ni associé.';
      } else if(pending.kind==='account') {
        await this.api.adminCreateAccount(pending.draft);
        if (!this.current()) return;
        feedback='Compte bancaire créé.';
      } else if(credentials) {
        this.revealSecret.set(false);
        if(pending.kind==='onboarding'){
          this.pendingOnboarding.set(pending.intent);
          const payload=onboardingPayload(pending.intent,credentials);
          if(!payload) throw new Error('Opération différente');
          const result=await this.api.adminOnboardCustomer(payload);
          if(!this.current()) return;
          this.selectedId.set(result.customerId);
          if(result.status!=='ACTIVE') throw new Error('Activation non confirmée');
          feedback='Fiche client créée et accès en ligne activé. Le mot de passe temporaire devra être changé lors de la première connexion.';
        } else {
          this.pendingActivation.set({customerId:pending.customerId,username:pending.username});
          if(credentials.username!==pending.username) throw new Error('Opération différente');
          const result=await this.api.adminActivateCustomer(pending.customerId,credentials);
          if(!this.current()) return;
          if(result.status!=='ACTIVE') throw new Error('Activation non confirmée');
          feedback='Accès en ligne activé. Le mot de passe temporaire devra être changé lors de la première connexion.';
        }
      }
      this.resetForms();
    } catch(e){
      if (!this.current()) return;
      failed=true;
      feedback=apiError(e,isDigital?'Activation non confirmée.':'Résultat de la création non confirmé.')+
        (isDigital?' Reprenez la même opération après actualisation, avec le même identifiant et le mot de passe initial.':' Vérifiez le répertoire actualisé avant tout nouvel envoi.');
    } finally {
      if (this.current()) {
        this.sending.set(false);this.closeReview();
        // No automatic POST retry; a digital retry retains the same intent/UUID until success or explicit abandonment.
        await this.load();
        if (this.current()) {
          if(failed && isDigital && !this.retryLocked()) {this.error.set(this.error());}
          else if(failed) this.error.set([feedback,this.error()].filter(Boolean).join(' '));
          else this.message.set(feedback);
        }
      }
    }
  }
}
