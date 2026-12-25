// Only a random intent identifier and a one-way draft fingerprint persist in the
// current browser tab. No token, raw financial data or customer name is stored.
export interface IntentDraft { amount: string; durationMonths: number }
export interface PendingCredit { readonly key: string; readonly fingerprint: string }
type IntentStorage = Pick<Storage,'getItem'|'setItem'|'removeItem'>;

async function sha(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,'0')).join('');
}

export async function draftFingerprint(draft: IntentDraft): Promise<string> {
  const [whole, fractional = ''] = draft.amount.split('.');
  // Canonical decimal cents, without rounding or loss of integer precision.
  return sha(JSON.stringify([whole.replace(/^0+(?=\d)/,'') + '.' + fractional.padEnd(2,'0'),draft.durationMonths]));
}

export class PendingCreditIntent {
  private readonly storage: IntentStorage;
  private readonly slot: string;
  private constructor(storage: IntentStorage, slot: string) {
    this.storage = storage;
    this.slot = slot;
  }

  static async open(storage: IntentStorage, verifiedOwner: string): Promise<PendingCreditIntent> {
    if (!verifiedOwner) throw new Error('No authenticated account');
    const slot = 'ebank-pending-credit-v1:' + await sha(verifiedOwner);
    return new PendingCreditIntent(storage, slot);
  }

  read(): PendingCredit | null {
    const raw = this.storage.getItem(this.slot);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' ||
      !('key' in value) || !('fingerprint' in value) ||
      typeof value.key !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.key) ||
      typeof value.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(value.fingerprint))
      throw new Error('Pending credit record is invalid');
    return {key:value.key,fingerprint:value.fingerprint};
  }

  async prepare(draft: IntentDraft): Promise<PendingCredit> {
    const fingerprint = await draftFingerprint(draft);
    const pending = this.read();
    if (pending) {
      if (pending.fingerprint !== fingerprint) throw new Error('Pending credit payload differs');
      return pending;
    }
    const created = {key:crypto.randomUUID(),fingerprint};
    // Fail closed if persistence is unavailable; never post an unrecorded intent.
    this.storage.setItem(this.slot, JSON.stringify(created));
    return created;
  }

  resolve(key: string): void {
    if (this.read()?.key !== key) throw new Error('Pending credit changed');
    this.storage.removeItem(this.slot);
  }
}
