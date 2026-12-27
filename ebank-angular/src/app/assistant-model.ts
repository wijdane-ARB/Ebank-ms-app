// No credentials, HTML or arbitrary JSON renderer in this presentation model.
export type AssistantRole = 'CLIENT' | 'CONSEILLER' | 'ADMIN';
export const MAX_CHAT_LENGTH = 1000;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export interface PendingAiCredit {
  readonly operationId: string;
  readonly amount: string;
  readonly durationMonths: number;
  readonly expiresAt: string;
}
export interface InfoCard {
  readonly title: string;
  readonly fields: readonly {label:string; value:string}[];
}
export interface AssistantTurn {
  readonly reply: string;
  readonly pending: PendingAiCredit|null;
  readonly cards: readonly InfoCard[];
  readonly status: string|null;
  readonly verifiedReceipt: boolean;
}
export interface ChatMessage {
  readonly index:number;
  readonly kind:'user'|'assistant';
  readonly text:string;
  readonly cards:readonly InfoCard[];
}
const questions: Record<AssistantRole, readonly string[]> = {
  CLIENT:['Quel est mon solde total ?', 'Quels sont mes comptes bancaires ?', 'Quelles sont mes dernières notifications ?', 'Ma dernière demande de crédit a-t-elle été acceptée ?', 'Comment fonctionne une demande de crédit ?'],
  CONSEILLER:['Présente les statistiques des crédits.', 'Résume les demandes de crédit en attente.', 'Explique les indicateurs du tableau de bord.'],
  ADMIN:['Quels sont les indicateurs de mon portefeuille ?', 'Résume les statistiques des clients et des comptes.', 'Comment consulter le répertoire des clients ?']
};
export const suggestionsFor=(role:AssistantRole|null):readonly string[] => role ? questions[role] : [];
export function validMessage(value:string):string|null {
  const message=value.trim();
  return message && message.length <= MAX_CHAT_LENGTH ? message : null;
}
function record(value:unknown): Record<string,unknown>|null {
  return !!value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : null;
}
function bounded(value:unknown, length=160):string|null {
  return typeof value==='string' && value.trim() && value.length<=length ? value : null;
}
function amount(value:unknown):string|null {
  const s=typeof value==='number' ? String(value) : value;
  return typeof s==='string' && /^\d{1,12}(\.\d{1,2})?$/.test(s) && Number(s)>0 ? s : null;
}
function decimal(value:unknown):string|null {
  const s=typeof value==='number'?String(value):value;
  return typeof s==='string' && /^-?\d{1,15}(\.\d{1,2})?$/.test(s)?s:null;
}
export function formatMoney(value:string|number):string {
  return new Intl.NumberFormat('fr-MA',{style:'currency',currency:'MAD',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value));
}
function money(value:unknown):string|null {
  const s=decimal(value);
  return s===null?null:formatMoney(s);
}
function count(value:unknown):string|null {
  return typeof value==='number' && Number.isSafeInteger(value) && value>=0?String(value):null;
}
const statusText:Record<string,string>={PENDING:'En attente',ACCEPTED:'Acceptée',REJECTED:'Refusée',REGISTERED:'Enregistrée'};
function creditStatus(value:unknown):string|null {
  return typeof value==='string' && Object.hasOwn(statusText,value)?statusText[value]:null;
}
export function validatePending(value:unknown, role: AssistantRole|null, now=Date.now()):PendingAiCredit|null {
  if (role!=='CLIENT') return null;
  const p=record(value);
  if (!p || typeof p['operationId']!=='string' || !UUID.test(p['operationId'])) return null;
  const a=amount(p['amount']), d=p['durationMonths'], expiry=bounded(p['expiresAt'],64);
  if (!a || typeof d!=='number' || !Number.isInteger(d) || d<1 || d>600 || !expiry || !Number.isFinite(Date.parse(expiry)) || Date.parse(expiry)<=now) return null;
  return Object.freeze({operationId:p['operationId'],amount:a,durationMonths:d,expiresAt:expiry});
}
type Field=readonly [string,string|null];
function card(title:string,fields: readonly Field[]):InfoCard|null {
  const safe=fields.filter((field):field is readonly [string,string] => field[1]!==null)
    .map(([label,value])=>({label,value}));
  return safe.length ? {title,fields:safe} : null;
}
function clientCard(x:unknown):InfoCard|null {
  const v=record(x);
  if (!v) return null;
  const reference=bounded(v['reference']);
  if (reference && (typeof v['amount']!=='undefined' || typeof v['status']!=='undefined')) {
    const d=count(v['durationMonths']);
    return card('Demande de crédit',[
      ['Référence',reference],['Montant',money(v['amount'])],['Durée',d===null?null:d+' mois'],
      ['Statut',creditStatus(v['status'])],['Motif',bounded(v['decisionReason'],300)]
    ]);
  }
  if (v['balance']!==undefined) {
    const type=v['type']==='CURRENT'?'Compte courant':v['type']==='SAVINGS'?'Compte épargne':null;
    return card(type??'Compte bancaire',[['Type',type],['Solde',money(v['balance'])]]);
  }
  if (v['totalBalance']!==undefined || v['total']!==undefined && v['accountCount']!==undefined) {
    return card('Synthèse de mes comptes',[['Solde total',money(v['totalBalance']??v['total'])],['Comptes',count(v['accountCount'])]]);
  }
  if (reference && v['message']!==undefined) {
    return card('Notification de crédit',[['Référence',reference],['Statut',creditStatus(v['status'])],['Information',bounded(v['message'],300)]]);
  }
  return null;
}
function staffCard(x:unknown):InfoCard|null {
  const v=record(x);
  if (!v) return null;
  return card('Indicateurs agrégés',[
    ['Clients',count(v['customerCount']??v['customers']??v['totalCustomers'])],
    ['Comptes',count(v['accountCount']??v['accounts']??v['totalAccounts'])],
    ['Solde global',money(v['totalBalance'])],
    ['Demandes',count(v['creditCount']??v['totalCredits']??v['totalElements'])],
    ['En attente',count(v['pending'])],['Acceptées',count(v['accepted'])],['Refusées',count(v['rejected'])]
  ]);
}
export function cardsFor(data:unknown,role:AssistantRole|null):readonly InfoCard[] {
  if (!role) return [];
  const root=record(data);
  const values:unknown[]=[];
  if (role==='CLIENT') {
    if (Array.isArray(data)) values.push(...data.slice(0,12));
    else if (root) {
      values.push(root);
      for(const key of ['accounts','credits','notifications','items','recent','data','credit','summary']) {
        const item=root[key];
        if (Array.isArray(item)) values.push(...item.slice(0,12));
        else if(record(item)) values.push(item);
      }
    }
    return values.slice(0,12).map(clientCard).filter((x):x is InfoCard=>x!==null);
  }
  // Never render a staff result containing an individual customer or credit record.
  // Only display whitelisted numeric aggregates supplied by the trusted backend.
  if (!root) return [];
  return [root,root['stats'],root['summary'],root['data']].map(staffCard)
    .filter((x):x is InfoCard=>x!==null).slice(0,3);
}
export function parseTurn(value:unknown, sessionId:string, role:AssistantRole|null, now=Date.now()):AssistantTurn|null {
  const v=record(value);
  if (!v || v['sessionId']!==sessionId || !UUID.test(sessionId)) return null;
  // Render as plain text via interpolation (never as HTML).
  const reply=bounded(v['reply'],12000);
  if (reply===null) return null;
  const status=bounded(v['status'],40);
  const data=record(v['data']);
  const verifiedReceipt=status==='CONFIRMED' && role==='CLIENT' && !!data &&
    typeof data['reference']==='string' && /^[A-Za-z0-9_-]{1,64}$/.test(data['reference']) &&
    ['PENDING','ACCEPTED','REJECTED'].includes(String(data['status']));
  return {reply,pending:validatePending(v['pending'],role,now),cards:cardsFor(v['data'],role),status,verifiedReceipt};
}
export function operationPayload(sessionId:string,pending:PendingAiCredit,role:AssistantRole|null,now=Date.now()):Readonly<{sessionId:string;operationId:string}>|null {
  // Amount and duration never come from editable form input at confirmation time.
  return UUID.test(sessionId) && validatePending(pending,role,now)
    ? Object.freeze({sessionId,operationId:pending.operationId}) : null;
}
export function cleanFailure(status:number, mutation:boolean):string {
  if(status===401||status===403) return "Votre session ou votre autorisation ne permet pas cette action.";
  if(status===410) return "La préparation a expiré. Préparez une nouvelle demande.";
  if(status===429) return "Trop de demandes. Patientez avant de réessayer.";
  if(mutation && (status===0||status>=500)) return "Le résultat de la confirmation est incertain. Consultez votre historique avant de réessayer; ne créez pas une nouvelle demande.";
  if(status===0||status===404||status>=500) return "L’assistant est momentanément indisponible. Vos services bancaires habituels restent accessibles.";
  if(status===409) return "Cette opération a changé ou a déjà été traitée. Vérifiez votre historique.";
  return "L’assistant n’a pas pu traiter votre demande. Réessayez plus tard.";
}
