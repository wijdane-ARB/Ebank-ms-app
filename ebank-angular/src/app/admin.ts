
import {Component, OnInit, OnDestroy, ChangeDetectionStrategy, inject, signal, computed, viewChild, ElementRef} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {BankApi, AdminCustomer, AdminAccount, NewCustomer, NewBankAccount, apiError, dateTime} from './api';
import {Auth} from './auth';
import {AccountFilter, DirectorySort, getDirectory, totalBalance, formatCents, balanceCents, customerDraft, accountDraft} from './admin-model';

type Review={kind:'customer';draft:NewCustomer}|{kind:'account';draft:NewBankAccount;customerName:string};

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
  protected readonly review=signal<Review|null>(null);
  protected newName='';
  protected newEmail='';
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
  private current():boolean { return !this.destroyed && this.auth.isCurrent(this.epoch) && this.auth.has('ADMIN'); }
  ngOnInit(){ void this.load(); }
  ngOnDestroy(){
    this.destroyed=true; this.version++; this.customers.set([]); this.accounts.set([]);
    this.review.set(null); this.selectedId.set(null); this.newName=''; this.newEmail='';
    this.openingBalance=''; this.message.set(''); this.error.set(''); this.validation.set('');
  }
  protected async load(){
    if (!this.current()) return;
    const revision=++this.version;
    this.loading.set(true); this.ready.set(false); this.error.set('');
    try {
      const [customers,accounts]=await Promise.all([this.api.adminCustomers(),this.api.adminAccounts()]);
      if (!this.current() || revision!==this.version) return;
      this.customers.set(customers);
      this.accounts.set(accounts);
      this.ready.set(true);
      if (this.selectedId()!==null && !this.selected()) this.selectedId.set(null);
      this.page.set(Math.min(this.page(),this.pageCount()-1));
    } catch(e) {
      if (!this.current() || revision!==this.version) return;
      this.customers.set([]);this.accounts.set([]);this.selectedId.set(null);
      this.error.set(apiError(e,'Impossible de charger les données de gestion.'));
    } finally {
      if (this.current() && revision===this.version) this.loading.set(false);
    }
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
    if (!this.current() || this.sending()) return;
    this.selectedId.set(id);this.createAccount.set(false);this.createCustomer.set(false);this.validation.set('');
  }
  protected openCustomer(){
    this.createCustomer.set(true);this.createAccount.set(false);this.validation.set('');this.message.set('');
  }
  protected openAccount(){
    if (!this.selected()) return;
    this.openingBalance='0';this.accountType='CURRENT';this.createAccount.set(true);this.createCustomer.set(false);this.validation.set('');this.message.set('');
  }
  protected closeForms(){this.createCustomer.set(false);this.createAccount.set(false);this.validation.set('');}
  protected reviewCustomer(){
    const draft=customerDraft(this.newName,this.newEmail);
    if (!draft) {this.validation.set('Indiquez un nom et une adresse e-mail valides.');return;}
    this.openReview({kind:'customer',draft});
  }
  protected reviewAccount(){
    const customer=this.selected();
    const draft=customer && accountDraft(customer.id,this.openingBalance,this.accountType);
    if (!customer || !draft) {this.validation.set('Indiquez un type de compte et un solde positif ou nul, avec deux décimales au maximum.');return;}
    this.openReview({kind:'account',draft,customerName:customer.name});
  }
  private openReview(review:Review){
    if (!this.current() || !this.ready() || this.sending()) return;
    this.validation.set('');this.review.set(review);
    this.dialog().nativeElement.showModal();
  }
  protected closeReview(event?:Event){
    if (this.sending()) {event?.preventDefault();return;}
    this.dialog().nativeElement.close();this.review.set(null);
  }
  protected async confirm(){
    const pending=this.review();
    if (!this.current() || !pending || !this.ready() || this.sending()) return;
    this.sending.set(true);this.message.set('');this.error.set('');
    let failed=false;
    let feedback='';
    try{
      if (pending.kind==='customer'){
        const created=await this.api.adminCreateCustomer(pending.draft);
        if (!this.current()) return;
        this.selectedId.set(created.id);
        feedback='Fiche client créée. Aucun identifiant Keycloak n’a été créé ni associé.';
        this.newName='';this.newEmail='';
      } else {
        await this.api.adminCreateAccount(pending.draft);
        if (!this.current()) return;
        feedback='Compte bancaire créé.';
      }
      this.closeForms();
    } catch(e){
      if (!this.current()) return;
      failed=true;
      feedback=apiError(e,'Résultat de la création non confirmé.')+' Vérifiez le répertoire actualisé avant tout nouvel envoi.';
    } finally {
      if (this.current()) {
        this.sending.set(false);this.closeReview();
        // A POST is never retried automatically, including after transport errors.
        await this.load();
        if (this.current()) {
          if(failed) this.error.set([feedback,this.error()].filter(Boolean).join(' '));
          else this.message.set(feedback);
        }
      }
    }
  }
}
