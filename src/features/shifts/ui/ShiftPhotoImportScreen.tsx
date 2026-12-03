import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { t, useLanguage } from '@/i18n';
import { Screen } from '@/ui/Screen';
import { useAuth } from '@/app/auth-context';
import { useCalendars } from '@/features/calendars/model/useCalendars';
import { createShifts } from '@/data/shifts';
import { occupiedShiftDates } from '@/data/shift-photo-import';
import { accountScopeBlocked, accountScopeGeneration } from '@/data/account-scope';
import { refreshFeaturedWidget } from '@/platform/widget';
import { recognizeShiftPhoto } from '@/platform/shiftPhotoOcr';
import { useShiftTemplates } from '../model/useShiftTemplates';
import { ShiftPhotoCrop } from './ShiftPhotoCrop';
import {
  makeOcrImage, MAX_SHIFT_PHOTO_BYTES, MAX_SHIFT_PHOTO_PIXELS, monthGridStart, monthPhotoDates, photoDates, photoRows,
  restCode, shiftCode, type Crop, type OcrToken, type PhotoDay, type PhotoGrid, type PhotoPreset, type Rotation,
} from '../model/shiftPhoto';

const field = 'min-h-11 min-w-0 rounded-md border border-border-hairline bg-surface-base px-2 text-body';
const presets = [
  ['horizontal', '日付が横に並ぶ月間表'],
  ['vertical', '日付が縦に並ぶ一覧表'],
  ['time-columns', '開始・終了時刻が別の列にある表'],
  ['weekly', '週間・半月ごとの表'],
  ['calendar', 'カレンダー型（7列）'],
  ['single', '自由形式（1日ずつ）'],
] as const;

export default function ShiftPhotoImportScreen() {
  useLanguage();
  const { state, session } = useAuth();
  const enabled = state === 'guest' || state === 'authenticated';
  const calendars = useCalendars(enabled);
  const shifts = useShiftTemplates(enabled);
  const calendar = calendars.calendars.find((value) => value.isShift && value.source === 'local');
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [year, setYear] = useState('');
  const [monthNumber, setMonthNumber] = useState('');
  const [preset, setPreset] = useState<PhotoPreset>('horizontal');
  const [weekStart, setWeekStart] = useState<0 | 1>(0);
  const [gridWeeks, setGridWeeks] = useState<number | null>(null);
  const [firstOverride, setFirstOverride] = useState<string | null>(null);
  const [countOverride, setCountOverride] = useState<string | null>(null);
  const [rows, setRows] = useState<PhotoDay[] | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [occupied, setOccupied] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const image = useRef<HTMLImageElement>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  const retryIds = useRef(new Map<string, string>());
  const month = year && monthNumber ? `${year}-${monthNumber}` : '';
  const monthDates = monthPhotoDates(month);
  const currentYear = new Date().getFullYear();
  const isCalendar = preset === 'calendar';
  const isVertical = preset === 'vertical' || preset === 'time-columns';
  const first = isCalendar ? monthGridStart(month, weekStart) : (firstOverride ?? monthDates[0] ?? '');
  const monthOffset = first && monthDates.length ? photoDates(first, 7).indexOf(monthDates[0]!) : -1;
  const minWeeks = Math.ceil((Math.max(0, monthOffset) + monthDates.length) / 7);
  const count = preset === 'single' ? 1
    : countOverride === null ? (preset === 'weekly' ? 7 : monthDates.length) : Number(countOverride);
  const grid: PhotoGrid = isCalendar ? { columns: 7, rows: gridWeeks ?? minWeeks }
    : isVertical ? { columns: 1, rows: count } : { columns: count, rows: 1 };
  const dates = first && month ? photoDates(first, grid.columns * grid.rows, isCalendar) : [];
  const inScope = dates.some((date) => date.startsWith(month + '-'));
  const dateBounds = month ? {
    min: new Date(Date.UTC(Number(year), Number(monthNumber) - 2, 1)).toISOString().slice(0, 10),
    max: new Date(Date.UTC(Number(year), Number(monthNumber) + 1, 0)).toISOString().slice(0, 10),
  } : undefined;
  const lookupLoading = shifts.loading || calendars.loading;
  const canRead = enabled && !lookupLoading && inScope &&
    (isCalendar || !dateBounds || (first >= dateBounds.min && first <= dateBounds.max));
  const selected = rows?.filter((row) => row.included && row.templateId && !occupied.has(row.date)) ?? [];
  const unmapped = [...new Set(rows?.filter((row) => !row.needsReview && row.text && !row.templateId && !restCode(row.text))
    .map((row) => shiftCode(row.text)) ?? [])];

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!file || showPreview) { setUrl(''); return; }
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file, showPreview]);

  const loadPhoto = (next?: File) => {
    setError(''); setMessage(''); setSize(null); setUrl('');
    if (!next) { setFile(null); return; }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(next.type) || next.size > MAX_SHIFT_PHOTO_BYTES) {
      setError(t('JPEG・PNG・WebPの12MB以下の画像を選んでください。'));
      setFile(null);
      return;
    }
    setFile(next);
  };
  const clearSelection = () => {
    setFile(null); setSize(null); setUrl(''); setError(''); setMessage('');
    setFirstOverride(null); setCountOverride(null); setGridWeeks(null);
  };
  const checkSize = () => {
    if (!image.current) return;
    const { naturalWidth: width, naturalHeight: height } = image.current;
    if (!width || !height || width * height > MAX_SHIFT_PHOTO_PIXELS) {
      setError(t('画像が大きすぎます。2,000万画素以下の写真を選んでください。'));
      setFile(null);
    } else setSize({ width, height });
  };

  const read = async (crop: Crop, rotation: Rotation) => {
    if (!image.current || !canRead || pending.current || accountScopeBlocked()) return;
    pending.current = true;
    setBusy(true); setError(''); setMessage('');
    const scope = accountScopeGeneration();
    const alive = () => mounted.current && !accountScopeBlocked() && scope === accountScopeGeneration();
    try {
      const output = makeOcrImage(image.current, crop, rotation, grid);
      let tokens: OcrToken[] = [];
      try { tokens = await recognizeShiftPhoto(output.image); }
      catch {
        if (alive()) setMessage(t('自動読み取りを利用できません。日付ごとに勤務を選べます。'));
      }
      if (!alive()) return;
      const next = photoRows(dates, tokens, output.annotated, shifts.templates, preset)
        .filter((row) => !isCalendar || row.date.startsWith(month + '-'))
        .map((row) => row.date.startsWith(month + '-') ? row : { ...row, included: false });
      // 同じ日を追加で読み取っても、前に確認した選択を自動で上書きしない。
      const combined = new Map(rows?.map((row) => [row.date, row]));
      for (const row of next) {
        if (!combined.has(row.date)) combined.set(row.date, row);
      }
      const sorted = [...combined.values()].sort((a, b) => a.date.localeCompare(b.date));
      setRows(sorted);
      setShowPreview(true);
      setSize(null);
      if (calendar) {
        const result = await occupiedShiftDates(calendar.id, sorted.map((row) => row.date)).catch(() => null);
        if (alive()) {
          if (result?.ok) setOccupied(result.value);
          else setError(t('登録済みの勤務を確認できません。通信状態を確認してから再試行してください。'));
        }
      }
    } catch {
      if (alive()) setError(t('切り出しの幅と高さを調整し、もう一度試してください。'));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const reset = () => {
    setRows(null); setShowPreview(false); setOccupied(new Set()); clearSelection();
    retryIds.current.clear();
  };
  const addRange = () => {
    setShowPreview(false); setMessage(''); setError('');
    const nextDate = monthDates.find((date) => !rows?.some((row) => row.date === date));
    if (preset === 'single' || preset === 'weekly') setFirstOverride(nextDate ?? null);
  };
  const commit = async () => {
    if (!calendar || !session || !enabled || !selected.length || !rows || pending.current || accountScopeBlocked()) return;
    pending.current = true;
    setBusy(true); setError(''); setMessage('');
    const scope = accountScopeGeneration();
    const alive = () => mounted.current && !accountScopeBlocked() && scope === accountScopeGeneration();
    let saved = 0;
    try {
      const existing = await occupiedShiftDates(calendar.id, rows.map((row) => row.date));
      if (!alive()) return;
      if (!existing.ok) {
        setError(t('登録済みの勤務を確認できません。通信状態を確認してから再試行してください。'));
        return;
      }
      const closed = new Set(existing.value);
      setOccupied(new Set(closed));
      setFile(null);
      for (const template of shifts.templates) {
        const batch = selected.filter((row) => row.templateId === template.id && !closed.has(row.date));
        if (!batch.length || !alive()) continue;
        const ids = batch.map((row) => {
          const key = `${calendar.id}/${template.id}/${row.date}`;
          const previous = retryIds.current.get(key);
          if (previous) return previous;
          const id = crypto.randomUUID();
          retryIds.current.set(key, id);
          return id;
        });
        const result = await createShifts(calendar.id, template, batch.map((row) => row.date), ids);
        if (!alive()) return;
        if (!result.ok) {
          setError(t('途中で登録できなかった勤務があります。登録済みの日を除き、再試行できます。'));
          break;
        }
        saved += result.value.length;
        batch.forEach((row) => closed.add(row.date));
        setOccupied(new Set(closed));
      }
      if (saved) setMessage(t('{0}件の勤務を登録しました。', [saved]));
      else if (selected.every((row) => closed.has(row.date))) setMessage(t('選択した日には勤務が登録済みです。'));
    } catch {
      if (alive()) setError(t('途中で登録できなかった勤務があります。登録済みの日を除き、再試行できます。'));
    } finally {
      if (saved && alive()) void refreshFeaturedWidget();
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <Screen title={t('勤務表を写真から取り込む')}>
      <div className="flex flex-col gap-4">
        {error && <p role="alert" className="rounded-md border border-danger p-3 text-body text-danger">{error}</p>}
        {(calendars.errorKey || shifts.errorKey) &&
          <p role="alert" className="text-body text-danger">{t(calendars.errorKey ?? shifts.errorKey ?? '')}</p>}
        {message && <p role="status" className="rounded-md bg-surface-raised p-3 text-body">{message}</p>}
        {!showPreview || !rows ? (
          <>
            <fieldset disabled={busy || Boolean(rows)} className="grid min-w-0 gap-3 rounded-lg border border-border-hairline bg-surface-raised p-3">
              <legend className="px-1 text-meta font-semibold">{t('取り込み設定')}</legend>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid min-w-0 gap-1 text-meta">{t('勤務表の年')}
                  <select className={field} value={year} required onChange={(event) => { setYear(event.target.value); clearSelection(); }}>
                    <option value="">{t('年を選ぶ')}</option>
                    {Array.from({ length: 21 }, (_, index) => currentYear + 5 - index).map((value) =>
                      <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <label className="grid min-w-0 gap-1 text-meta">{t('何月度')}
                  <select className={field} value={monthNumber} required onChange={(event) => { setMonthNumber(event.target.value); clearSelection(); }}>
                    <option value="">{t('月を選ぶ')}</option>
                    {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map((value) =>
                      <option key={value} value={value}>{t('{0}月度', [Number(value)])}</option>)}
                  </select>
                </label>
              </div>
              <label className="grid gap-1 text-meta">{t('勤務表の形式')}
                <select className={field} value={preset} onChange={(event) => { setPreset(event.target.value as PhotoPreset); clearSelection(); }}>
                  {presets.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                </select>
              </label>
            </fieldset>
            <fieldset disabled={busy || !month} className="grid min-w-0 gap-3 rounded-lg border border-border-hairline bg-surface-raised p-3">
              <label className="grid gap-1 text-meta">{t('勤務表の写真')}
                <input type="file" accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => { loadPhoto(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }}
                  className="min-h-11 w-full text-meta file:mr-2 file:rounded-md file:border-0 file:bg-accent-weak file:p-2 file:text-ink-primary" />
              </label>
              {file && (isCalendar ? (
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid min-w-0 gap-1 text-meta">{t('週の始まり')}
                    <select className={field} value={weekStart} onChange={(event) => { setWeekStart(event.target.value === '1' ? 1 : 0); setGridWeeks(null); }}>
                      <option value="0">{t('日曜日')}</option>
                      <option value="1">{t('月曜日')}</option>
                    </select>
                  </label>
                  <label className="grid min-w-0 gap-1 text-meta">{t('表の週数')}
                    <select className={field} value={grid.rows} onChange={(event) => setGridWeeks(Number(event.target.value))}>
                      {Array.from({ length: 7 - minWeeks }, (_, index) => index + minWeeks).map((value) =>
                        <option key={value} value={value}>{value}</option>)}
                    </select>
                  </label>
                </div>
              ) : <div className={preset === 'single' ? 'grid gap-2' : 'grid grid-cols-[minmax(0,1fr)_6rem] gap-2'}>
                <label className="grid min-w-0 gap-1 text-meta">{preset === 'single' ? t('このマスの日付') : isVertical ? t('最上段の日付') : t('左端の日付')}
                  <input className={field} type="date" min={preset === 'single' ? monthDates[0] : dateBounds?.min}
                    max={preset === 'single' ? monthDates.at(-1) : dateBounds?.max} value={first}
                    onChange={(event) => setFirstOverride(event.target.value)} />
                </label>
                {preset !== 'single' && <label className="grid min-w-0 gap-1 text-meta">{isVertical ? t('勤務欄の行数') : t('勤務欄の列数')}
                  <input className={field} type="number" min={1} max={31} value={countOverride ?? String(count)}
                    onChange={(event) => setCountOverride(event.target.value)} />
                </label>}
              </div>)}
            </fieldset>
            {!month && <p className="text-meta text-ink-secondary">{t('写真を選ぶ前に、勤務表の年と月を選んでください。')}</p>}
            {file && !inScope && <p className="text-meta text-ink-secondary">{t('選んだ月を含むよう、開始日とマスの数を確認してください。')}</p>}
            {file && inScope && <p className="text-meta text-ink-secondary">{t('読み取り範囲の日付：{0}〜{1}', [
              isCalendar ? monthDates[0] : dates[0], isCalendar ? monthDates.at(-1) : dates.at(-1),
            ])}</p>}
            {url && file && <ShiftPhotoCrop key={url} url={url} image={image} size={size} onLoad={checkSize}
              onError={() => { setFile(null); setError(t('写真を開けませんでした。')); }}
              onRead={(crop, rotation) => void read(crop, rotation)}
              busy={busy} readDisabled={!canRead} preset={preset} grid={grid} />}
            {rows && <button className={field} type="button" disabled={busy} onClick={() => setShowPreview(true)}>{t('プレビューに戻る')}</button>}
            {(busy || lookupLoading) && <p role="status" className="text-meta text-ink-secondary">{t('読み込み中…')}</p>}
          </>
        ) : (
          <>
            <section className="grid gap-2" aria-label={t('取り込みプレビュー')}>
              <h2 className="text-title font-semibold">{t('取り込みプレビュー')}</h2>
              <p className="text-meta tabular-nums">{t('対象月：{0}', [month])}</p>
              <p className="text-meta text-ink-secondary">{t('日付と勤務を確認し、登録する日だけを選んでください。登録済みの日は変更しません。')}</p>
              {!shifts.templates.length && <Link to="/shift-templates" className="min-h-11 py-2 text-accent">{t('＋ お気に入りシフトを作る')}</Link>}
              {unmapped.map((code) => (
                <label key={code} className="grid gap-1 rounded-md border border-border-hairline bg-surface-raised p-2 text-meta">
                  {t('記号「{0}」の勤務をまとめて選ぶ', [code])}
                  <select className={field} disabled={busy} value="" onChange={(event) => {
                    const templateId = event.currentTarget.value;
                    if (templateId) setRows((value) => value?.map((row) =>
                      !row.needsReview && shiftCode(row.text) === code && !row.templateId
                        ? { ...row, templateId, included: row.date.startsWith(month + '-') && !occupied.has(row.date) } : row) ?? null);
                  }}>
                    <option value="">{t('勤務を選ぶ')}</option>
                    {shifts.templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
                  </select>
                </label>
              ))}
              <ul className="divide-y divide-border-hairline rounded-lg border border-border-hairline bg-surface-raised px-2">
                {rows.map((row) => {
                  const done = occupied.has(row.date);
                  return (
                    <li className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-1 py-2" key={row.date}>
                      <label className="flex h-11 items-center justify-center">
                        <input type="checkbox" aria-label={t('{0}を選択', [row.date])} checked={row.included && !done}
                          disabled={done || !row.templateId || busy} onChange={(event) => {
                            const included = event.currentTarget.checked;
                            setRows((value) => value?.map((item) => item.date === row.date ? { ...item, included } : item) ?? null);
                          }} />
                      </label>
                      <div className="grid gap-1">
                        <p className="text-body font-semibold tabular-nums">{row.date}</p>
                        <p className="break-words text-meta text-ink-secondary">
                          {row.text || t('記号なし')}{row.needsReview && ` · ${t('要確認')}`}{done && ` · ${t('登録済み')}`}
                          {!row.date.startsWith(month + '-') && ` · ${t('選択月の範囲外')}`}
                        </p>
                        {!done && <select className={field} aria-label={t('{0}の勤務', [row.date])}
                          disabled={busy} value={row.templateId} onChange={(event) => {
                            const templateId = event.currentTarget.value;
                            setRows((value) => value?.map((item) => item.date === row.date
                              ? { ...item, templateId, included: Boolean(templateId) } : item) ?? null);
                          }}>
                          <option value="">{t('取り込まない')}</option>
                          {shifts.templates.map((template) => <option key={template.id} value={template.id}>
                            {template.name}{template.allDay ? ` · ${t('終日')}` : ` · ${template.startLocal}–${template.endLocal}`}
                          </option>)}
                        </select>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
            <button className="min-h-11 rounded-md bg-accent px-3 font-semibold text-on-accent disabled:opacity-50"
              type="button" disabled={busy || !calendar || !selected.length || !enabled} onClick={() => void commit()}>
              {busy ? t('読み込み中…') : t('選択した{0}件を取り込む', [selected.length])}
            </button>
            <div className="flex flex-wrap gap-2">
              <button className={field} type="button" disabled={busy} onClick={addRange}>{t('別の範囲を追加する')}</button>
              <button className={field} type="button" disabled={busy} onClick={reset}>{t('写真を選び直す')}</button>
              <button className={field} type="button" disabled={busy} onClick={() => navigate('/calendar')}>{t('カレンダーに戻る')}</button>
            </div>
          </>
        )}
      </div>
    </Screen>
  );
}
