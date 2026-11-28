import { supabase } from './supabase';
import type { ReminderKind } from './retentionAgenda';

export async function latestConsent(userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('retention_consent_events').select('allowed').eq('user_id',userId).order('id',{ascending:false}).limit(1).maybeSingle();
  if (error) throw error;
  return data?.allowed === true;
}

async function allRows(table: string, columns: string) {
  const rows: any[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from(table).select(columns).order('id',{ascending:false}).range(from,from+499);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 500) return rows;
  }
}
export async function readRetentionState() {
  const [events, contacts] = await Promise.all([allRows('retention_consent_events','user_id,allowed'),allRows('retention_contact_events','profile_id,expiry_at,kind,recorded_at')]);
  const consents = new Map<string,boolean>();
  for (const row of events) if (!consents.has(row.user_id)) consents.set(row.user_id,row.allowed === true);
  return { consents, contacts: contacts as {profile_id:string; expiry_at:string; kind:ReminderKind; recorded_at:string}[] };
}
export async function recordManualContact(profileId:string, expiry:string, kind:ReminderKind) {
  const { error } = await supabase.from('retention_contact_events').insert({profile_id:profileId,expiry_at:expiry,kind});
  if (error) throw error;
}
