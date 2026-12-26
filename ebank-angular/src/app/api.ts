import {HttpClient, HttpErrorResponse, HttpInterceptorFn} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {catchError, firstValueFrom, from, switchMap, throwError} from 'rxjs';
import {Auth} from './auth';

export const bankAuth: HttpInterceptorFn = (req, next) => {
  // Ne pas ajouter le jeton aux URL absolues, même si un appelant se trompe.
  if (!req.url.startsWith('/api/')) return next(req);
  const auth = inject(Auth);
  const epoch = auth.generation();
  return from(auth.accessToken()).pipe(switchMap(token => {
    if (!auth.isCurrent(epoch)) return throwError(() => new Error('Session expirée. Veuillez vous reconnecter.'));
    return next(req.clone({setHeaders:{Authorization:`Bearer ${token}`}})).pipe(catchError(error => {
      if (error instanceof HttpErrorResponse && error.status === 401) auth.rejectSession(epoch);
      return throwError(() => error);
    }));
  }));
};

export type CreditStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';
export type FinalStatus = Exclude<CreditStatus,'PENDING'>;
export interface Credit {
  id:number; reference:string; customerId:number; amount:number | string;
  durationMonths:number; status:CreditStatus; channel:'ANGULAR' | 'TELEGRAM'; submittedAt:string;
  decidedAt:string | null; decisionReason:string | null; advisorId:string | number | null;
}
export interface StatusCounts {pending:number; accepted:number; rejected:number}
export interface Stats extends StatusCounts {averageProcessingSeconds:number | null}
export interface ChannelCounts {angular:number; telegram:number}
export interface CreditPage {items:Credit[]; totalElements:number; page:number; size:number; totalPages:number}
export interface CustomerOverview {counts:StatusCounts; recent:Credit[]}
export interface AdvisorDashboard {stats:Stats; channels:ChannelCounts; records:CreditPage}
export interface Account {
  id:string | number; balance:number | string; type:string; currency?:string | null;
  createdAt?:string | null;
}
export interface Customer {id:number; firstName?:string; lastName?:string; name?:string}
export interface LinkInfo {status:'LINKED'|'PENDING'|'UNLINKED'; telegramUserId?:number; expiresAt?:string}
export interface LinkChallenge {deepLink:string; expiresAt:string}
export interface CreditDraft {amount:string; durationMonths:number}


export interface AdminCustomer { id:number; name:string; email:string }
export interface AdminAccount extends Account { id:string; customerId:number; type:'CURRENT'|'SAVINGS' }
export interface NewCustomer {name:string; email:string}
export interface NewBankAccount {customerId:number; balance:string; type:AdminAccount['type']}

export type DigitalAccessStatus='NOT_PROVISIONED'|'PENDING'|'ACTIVE'|'FAILED';
export interface DigitalAccess { customerId:number; username:string|null; status:DigitalAccessStatus }
export interface DigitalCredentials {username:string; temporaryPassword:string}
export interface CustomerOnboarding extends NewCustomer,DigitalCredentials {requestId:string}
@Injectable({providedIn:'root'})
export class BankApi {
  private readonly http = inject(HttpClient);


  adminDigitalAccess() { return firstValueFrom(this.http.get<DigitalAccess[]>('/api/customers/digital-access')); }
  adminActivateCustomer(id:number,draft:DigitalCredentials) { return firstValueFrom(this.http.post<DigitalAccess>(`/api/customers/${id}/digital-access`,draft)); }
  adminOnboardCustomer(draft:CustomerOnboarding) { return firstValueFrom(this.http.post<DigitalAccess>('/api/customers/onboarding',draft)); }
  adminCustomers() { return firstValueFrom(this.http.get<AdminCustomer[]>('/api/customers')); }
  adminCustomer(id:number) { return firstValueFrom(this.http.get<AdminCustomer>(`/api/customers/${id}`)); }
  adminAccounts() { return firstValueFrom(this.http.get<AdminAccount[]>('/api/accounts')); }
  adminCustomerAccounts(id:number) { return firstValueFrom(this.http.get<AdminAccount[]>(`/api/accounts/customer/${id}`)); }
  adminCreateCustomer(draft:NewCustomer) { return firstValueFrom(this.http.post<AdminCustomer>('/api/customers',draft)); }
  adminCreateAccount(draft:NewBankAccount) { return firstValueFrom(this.http.post<AdminAccount>('/api/accounts',draft)); }
  customer() { return firstValueFrom(this.http.get<Customer>('/api/customers/me')); }
  accounts() { return firstValueFrom(this.http.get<Account[]>('/api/accounts')); }
  credits() { return firstValueFrom(this.http.get<Credit[]>('/api/credits')); }
  creditsPage(page=0,size=20) {
    return firstValueFrom(this.http.get<CreditPage>('/api/credits/page',{params:{page,size}}));
  }
  creditOverview() { return firstValueFrom(this.http.get<CustomerOverview>('/api/credits/overview')); }
  notifications() { return firstValueFrom(this.http.get<unknown>('/api/notifications')); }
  advisorDashboard(startDate:string,endDate:string,page=0,size=20) {
    return firstValueFrom(this.http.get<AdvisorDashboard>('/api/advisor/dashboard',{params:{...filters(startDate,endDate),page,size}}));
  }
  submit(draft:CreditDraft,key:string) {
    return firstValueFrom(this.http.post<Credit>('/api/credits',draft,{headers:{'Idempotency-Key':key}}));
  }
  advisorCredits(startDate:string, endDate:string) {
    return firstValueFrom(this.http.get<Credit[]>('/api/advisor/credits',{params:filters(startDate,endDate)}));
  }
  stats(startDate:string, endDate:string) {
    return firstValueFrom(this.http.get<Stats>('/api/advisor/stats',{params:filters(startDate,endDate)}));
  }
  decide(id:number,status:FinalStatus,reason:string) {
    return firstValueFrom(this.http.post<Credit>(`/api/advisor/credits/${id}/decision`,{status,reason}));
  }
  linkInfo() { return firstValueFrom(this.http.get<LinkInfo>('/api/telegram/link')); }
  createLink() { return firstValueFrom(this.http.post<LinkChallenge>('/api/telegram/link',{})); }
  confirmLink(code:string) { return firstValueFrom(this.http.post<LinkInfo>('/api/telegram/link/confirm',{code})); }
  revokeLink() { return firstValueFrom(this.http.delete<void>('/api/telegram/link')); }
}

function filters(startDate:string,endDate:string): Record<string,string> {
  return {...(startDate ? {startDate} : {}),...(endDate ? {endDate} : {})};
}

export const stateText: Record<CreditStatus,string> = {PENDING:'En attente',ACCEPTED:'Acceptée',REJECTED:'Refusée'};
export const money = (value:number|string) => new Intl.NumberFormat('fr-MA',{style:'currency',currency:'MAD'}).format(Number(value));
export {dateTime} from './date-time';
export function apiError(error:unknown,fallback='Action impossible. Veuillez réessayer.'): string {
  if (error instanceof HttpErrorResponse) {
    return ({
      0:'Le service est indisponible. Vérifiez la connexion puis réessayez.',
      400:'Les informations sont invalides ou le code est incorrect.',
      401:'Votre session a expiré. Veuillez vous reconnecter.',
      403:'Vous n’avez pas les droits pour effectuer cette action.',
      404:'La ressource est introuvable.',
      409:'Cette opération a déjà été traitée ou a changé. Actualisez la page avant de réessayer.',
      410:'Cette validation a expiré. Créez un nouveau lien.',
      429:'Trop de tentatives. Veuillez patienter.'
    } as Record<number,string>)[error.status] ?? fallback;
  }
  return fallback;
}
