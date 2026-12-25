// In-memory only. Responses are accepted solely for the still-current customer session.
export type NotificationStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';
export interface CreditNotification {
  reference: string;
  status: NotificationStatus;
  channel: 'ANGULAR' | 'TELEGRAM';
  occurredAt: string;
}
export interface NotificationState {
  readonly scope: string | null;
  readonly rows: readonly CreditNotification[];
  readonly loading: boolean;
  readonly error: string;
}
export const emptyNotificationState: NotificationState = {scope:null,rows:[],loading:false,error:''};

// Keep only the agreed public DTO fields. Malformed responses fail closed.
export function readNotifications(value:unknown): CreditNotification[] {
  if (!Array.isArray(value)) throw new Error('Invalid notification response');
  return value.map((item:unknown) => {
    if (typeof item !== 'object' || item === null) throw new Error('Invalid notification entry');
    const {reference,status,channel,occurredAt} = item as Record<string,unknown>;
    if (typeof reference !== 'string' || !reference.trim() ||
        (status !== 'PENDING' && status !== 'ACCEPTED' && status !== 'REJECTED') ||
        (channel !== 'ANGULAR' && channel !== 'TELEGRAM') ||
        typeof occurredAt !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(occurredAt) ||
        !Number.isFinite(Date.parse(occurredAt))) throw new Error('Invalid notification entry');
    return {reference,status,channel,occurredAt};
  });
}

export function visibleNotifications(state:NotificationState, scope:string|null): NotificationState {
  return scope !== null && state.scope === scope ? state : emptyNotificationState;
}

export class NotificationFeed {
  private revision = 0;
  private destroyed = false;
  private readonly currentScope: () => string|null;
  private readonly request: () => Promise<unknown>;
  private readonly publish: (state:NotificationState) => void;
  private readonly errorText: (error:unknown) => string;

  constructor(currentScope:()=>string|null, request:()=>Promise<unknown>,
      publish:(state:NotificationState)=>void, errorText:(error:unknown)=>string) {
    this.currentScope=currentScope;
    this.request=request;
    this.publish=publish;
    this.errorText=errorText;
  }

  async refresh(): Promise<void> {
    if (this.destroyed) return;
    const scope=this.currentScope(), revision=++this.revision;
    if (scope === null) { this.publish(emptyNotificationState); return; }
    this.publish({scope,rows:[],loading:true,error:''});
    const current=()=>!this.destroyed && this.revision===revision && this.currentScope()===scope;
    try {
      const response=await this.request();
      if (!current()) return;
      const rows=readNotifications(response);
      this.publish({scope,rows,loading:false,error:''});
    } catch (error) {
      if (current()) this.publish({scope,rows:[],loading:false,error:this.errorText(error)});
    }
  }

  dispose(): void {
    this.destroyed=true;
    this.revision++;
    this.publish(emptyNotificationState);
  }
}
