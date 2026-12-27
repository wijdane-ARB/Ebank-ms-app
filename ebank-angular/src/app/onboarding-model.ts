
import type {DigitalAccessStatus, DigitalAccess, DigitalCredentials, NewCustomer, CustomerOnboarding} from './api';

export const DIGITAL_STATUS_LABEL:Readonly<Record<DigitalAccessStatus,string>>={
  NOT_PROVISIONED:'Non activé',
  PENDING:'Activation en attente',
  ACTIVE:'Activé',
  FAILED:'Activation à reprendre'
};

export function canActivate(access:DigitalAccess|undefined):boolean {
  return !!access && ['NOT_PROVISIONED','PENDING','FAILED'].includes(access.status);
}

export function credentialDraft(username:string,temporaryPassword:string):DigitalCredentials|null {
  const name=username.trim();
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(name)) return null;
  if (temporaryPassword.length<16 || temporaryPassword.length>128 || !/[A-Z]/.test(temporaryPassword) ||
      !/[a-z]/.test(temporaryPassword) || !/\d/.test(temporaryPassword) || !/[^a-zA-Z0-9]/.test(temporaryPassword) ||
      !/^[\x21-\x7e]+$/.test(temporaryPassword)) return null;
  return {username:name,temporaryPassword};
}

const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*_-+=?';
function secureIndex(size:number):number {
  const byte=new Uint8Array(1), ceiling=Math.floor(256/size)*size;
  do {globalThis.crypto.getRandomValues(byte);} while(byte[0]>=ceiling);
  return byte[0]%size;
}
export function generateTemporaryPassword():string {
  let password:string;
  do {password=Array.from({length:24},()=>alphabet[secureIndex(alphabet.length)]).join('');}
  while(!credentialDraft('client-demo',password));
  return password;
}

// Only nonsensitive identifying data and UUID are retained to bind an ambiguous or failed
// operation to the exact same intent. The password never becomes part of this object.
export interface OnboardingIntent extends NewCustomer { requestId:string; username:string }
export function onboardingIntent(previous:OnboardingIntent|null, customer:NewCustomer,username:string,
    createId:()=>string=()=>globalThis.crypto.randomUUID()):OnboardingIntent|null {
  if (previous) {
    return previous.name===customer.name && previous.email===customer.email && previous.username===username ? previous:null;
  }
  return {requestId:createId(),name:customer.name,email:customer.email,username};
}

export function onboardingPayload(intent:OnboardingIntent,credentials:DigitalCredentials):CustomerOnboarding|null {
  return credentials.username===intent.username ? {...intent,temporaryPassword:credentials.temporaryPassword}:null;
}
