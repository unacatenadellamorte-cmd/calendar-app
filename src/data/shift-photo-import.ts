import { selectActive } from './soft-delete';
import { supabase } from './supabase';
import { appError, err, ok, type Result } from './result';
import { addDays } from '@/lib/calendar-view';
import { isValidLocalDate, localDateOf, localInputToUtcIso } from '@/lib/datetime';

export async function occupiedShiftDates(calendarId: string, dates: string[]): Promise<Result<Set<string>>> {
  const first = dates[0];
  const last = dates.at(-1);
  if (!supabase) return err(appError('data/unavailable', 'data/unavailable'));
  if (!first || !last || !dates.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && isValidLocalDate(date)))
    return err(appError('data/query', 'data/query'));
  const start = localInputToUtcIso(first + 'T00:00');
  const until = localInputToUtcIso(addDays(last, 1) + 'T00:00');
  const { data, error, count } = await selectActive('events', 'starts_at,event_date', { count: 'exact' })
    .eq('calendar_id', calendarId)
    .eq('source', 'local')
    .or(`and(starts_at.gte.${start},starts_at.lt.${until}),and(event_date.gte.${first},event_date.lte.${last})`)
    .limit(1000);
  if (error || !data || count !== data.length) return err(appError('data/query', 'data/query'));
  return ok(new Set((data as unknown as { starts_at: string | null; event_date: string | null }[]).flatMap((row) =>
    row.event_date ? [row.event_date] : row.starts_at ? [localDateOf(row.starts_at)] : [])));
}
