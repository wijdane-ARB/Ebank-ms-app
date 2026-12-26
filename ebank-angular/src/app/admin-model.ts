
import type {AdminCustomer, AdminAccount, NewCustomer, NewBankAccount} from './api';

export type DirectorySort='name'|'name-desc'|'id'|'accounts';
export type AccountFilter='ALL'|'CURRENT'|'SAVINGS'|'NONE';

export function balanceCents(input:number|string):bigint|null {
  if (typeof input === 'number' && (!Number.isFinite(input) || !Number.isSafeInteger(Math.round(input*100)))) return null;
  const match=String(input).trim().match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  return (BigInt(match[2])*100n + BigInt((match[3]??'').padEnd(2,'0'))) * (match[1]==='-'?-1n:1n);
}
export function totalBalance(accounts:readonly AdminAccount[]):bigint|null {
  let total=0n;
  for (const a of accounts) {
    const value=balanceCents(a.balance);
    if (value===null) return null;
    total+=value;
  }
  return total;
}
export function formatCents(cents:bigint|null):string {
  if (cents===null) return 'Indisponible';
  const abs=cents<0n?-cents:cents;
  const integer=new Intl.NumberFormat('fr-MA',{maximumFractionDigits:0,useGrouping:true}).format(abs/100n);
  return (cents<0n?'-':'')+integer+','+(abs%100n).toString().padStart(2,'0')+' MAD';
}
export function getDirectory(customers:readonly AdminCustomer[], accounts:readonly AdminAccount[],
    query:string,filter:AccountFilter,sort:DirectorySort):AdminCustomer[] {
  const normalized=query.trim().toLocaleLowerCase('fr');
  const counts=new Map<number,AdminAccount[]>();
  for (const account of accounts) {
    const own=counts.get(account.customerId)??[];
    own.push(account); counts.set(account.customerId,own);
  }
  return customers.filter(customer=>{
    const own=counts.get(customer.id)??[];
    return (!normalized || [customer.name,customer.email,String(customer.id)].some(v=>v.toLocaleLowerCase('fr').includes(normalized)))
      && (filter==='ALL' || (filter==='NONE'?own.length===0:own.some(a=>a.type===filter)));
  }).sort((a,b)=>{
    if (sort==='id') return a.id-b.id;
    if (sort==='accounts') return (counts.get(b.id)?.length??0)-(counts.get(a.id)?.length??0) || a.id-b.id;
    return (sort==='name-desc'?-1:1)*a.name.localeCompare(b.name,'fr',{sensitivity:'base'}) || a.id-b.id;
  });
}
export function customerDraft(name:string,email:string):NewCustomer|null {
  const n=name.trim(),e=email.trim();
  return n.length>0 && n.length<=120 && e.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)
    ? {name:n,email:e} : null;
}
export function accountDraft(customerId:number,balance:string,type:string):NewBankAccount|null {
  const decimal=balance.trim().replace(',','.');
  // Keep submitted decimal strings exact, with a conservative browser precision cap.
  if (!Number.isSafeInteger(customerId) || customerId<=0 || !/^\d{1,13}(?:\.\d{1,2})?$/.test(decimal) || (type!=='CURRENT' && type!=='SAVINGS')) return null;
  return {customerId,balance:decimal,type};
}
