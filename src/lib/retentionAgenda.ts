import { isReactivationCampaignOpen } from './reactivation';

export type ReminderKind = 'before7' | 'before1' | 'expired' | 'offer' | 'survey';
export const reminderLabels: Record<ReminderKind,string> = { before7:'Vence en 7 días', before1:'Vence mañana', expired:'Vence hoy', offer:'Oferta de reactivación', survey:'Encuesta voluntaria' };
const day = 86400000;
const caracasDay = (timestamp: number) => Math.floor((timestamp - 4 * 3600000) / day);
export function reminderKind(expiry: unknown, active: boolean, now = Date.now()): ReminderKind | null {
  if (typeof expiry !== 'string') return null;
  const time = Date.parse(expiry);
  if (!Number.isFinite(time)) return null;
  const offset = caracasDay(time) - caracasDay(now);
  if (offset === 7 && active && time > now) return 'before7';
  if (offset === 1 && active && time > now) return 'before1';
  if (offset === 0 && time <= now) return 'expired';
  if (offset === -3 && isReactivationCampaignOpen(now)) return 'offer';
  if (offset === -15) return 'survey';
  return null;
}
export function isContactAllowed(kind: ReminderKind, consent: boolean, blocked: boolean): boolean {
  if (blocked) return false;
  return kind === 'offer' || kind === 'survey' ? consent : true;
}
export function contactKey(profileId: string, expiry: string, kind: ReminderKind): string {
  return JSON.stringify([profileId, new Date(expiry).toISOString(), kind]);
}
