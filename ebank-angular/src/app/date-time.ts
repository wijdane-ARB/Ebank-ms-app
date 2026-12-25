// Credit and account timestamps are instants. Render the same UTC day as the advisor filter.
export function dateTime(value:string|null|undefined): string {
  if (!value) return '-';
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? '-' :
    new Intl.DateTimeFormat('fr-MA',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(dt) + ' UTC';
}
