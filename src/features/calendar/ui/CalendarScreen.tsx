import { t, useLanguage } from '@/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Screen } from '@/ui/Screen';
import { AdBanner } from '@/app/AdBanner';
import { useAuth } from '@/app/auth-context';
import { useSecretMode } from '@/app/secret-mode-context';
import { resolveMessage } from '@/data/messages';
import { hideSecretEvents, type EventItem, type NewEventInput } from '@/data/events';
import {
  addDays,
  groupEventsByDay,
  makePriorityOf,
  monthGridDays,
  weekRowOf,
  ymd,
} from '@/lib/calendar-view';
import { isValidLocalDate, nowLocalInput, todayLocalDate } from '@/lib/datetime';
import { useCalendars } from '@/features/calendars/model/useCalendars';
import { useEvents } from '@/features/events/model/useEvents';
import { EventFormSheet, type EventSeed } from '@/features/events/ui/EventFormSheet';
import { EventDetailSheet } from '@/features/events/ui/EventDetailSheet';
import { useCalendarView } from '@/features/calendar/model/useCalendarView';
import { registerLayerBack } from '@/platform/layerBack';
import { isDevicePhotosSupported } from '@/platform/devicePhotos';
import { useDevicePhotosEnabled } from '@/features/settings/model/useDevicePhotosEnabled';
import { useEntitlements } from '@/features/billing/model/useEntitlements';
import { useMonthPhotoDays } from '@/features/calendar/model/useMonthPhotoDays';
import { ViewSwitcher } from './ViewSwitcher';
import { DateNav } from './DateNav';
import { MonthView } from './MonthView';
import { WeekView } from './WeekView';
import { ListView } from './ListView';
import { YearView } from './YearView';
import { DayEventPanel } from './DayEventPanel';
import { DayPhotoSection } from './DayPhotoSection';
import { MonthShiftTiles } from './MonthShiftTiles';
import { calculateMonthlyPay } from '@/features/pay/model/usePayEstimate';
interface CalendarScreenProps {
  /** ホームの代表予定タップ等で「この日を開く」指定(`?date=` 由来)。 */
  initialDate?: string;
  /** ディープリンク(`calendar-app://event/{id}`)由来の「この予定を開く」指定。 */
  initialEventId?: string;
  /** ウィジェットの新規作成リンク(`calendar-app://create/{date}`)由来の指定日。 */
  initialCreateDate?: string;
  /** 同じ日付のリンクを繰り返し処理するための要求識別子。 */
  initialRequestKey?: string;
}
/**
 * カレンダー画面。月 / 日(cursor当日の1日タイムライン、内部値は 'week') / リスト / 年の4ビューと日付ナビ。
 * 表示オンのカレンダーの予定だけを描画し、日セル / 空きスロットのタップで追加、
 * チップのタップで編集につなぐ。
 */
export function CalendarScreen({
  initialDate,
  initialEventId,
  initialCreateDate,
  initialRequestKey,
}: CalendarScreenProps = {}) {
  useLanguage();
  const { state, session } = useAuth();
  const enabled = state === 'guest' || state === 'authenticated';
  const cal = useCalendars(enabled);
  const ev = useEvents(enabled);
  const { unlocked } = useSecretMode();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [stampedEventIds, setStampedEventIds] = useState<string[]>([]);
  useEffect(() => {
    if (stampedEventIds.length === 0) return;
    const timer = setTimeout(() => setStampedEventIds([]), 500);
    return () => clearTimeout(timer);
  }, [stampedEventIds]);
  const [searchCalendarId, setSearchCalendarId] = useState('');
  const [searchFrom, setSearchFrom] = useState('');
  const [searchTo, setSearchTo] = useState('');
  // 検索条件はフォーカス中か条件が残る間だけ展開し、それ以外は入力1行にする。
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const hasSearchCondition = Boolean(searchQuery || searchCalendarId || searchFrom || searchTo);
  const searchExpanded = searchFocused || hasSearchCondition;
  // ロック中はシークレット予定を月・週・年・リストのどのビューからも除外する(spec-secret-mode)。
  const unlockedEvents = useMemo(
    () => hideSecretEvents(ev.events, unlocked),
    [ev.events, unlocked],
  );
  const filteredEvents = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const rangeStart = searchFrom ? new Date(`${searchFrom}T00:00:00`).getTime() : null;
    const rangeEnd = searchTo ? new Date(`${addDays(searchTo, 1)}T00:00:00`).getTime() : null;
    return unlockedEvents.filter((event) => {
      const matchesQuery =
        query === '' ||
        [event.title, event.location ?? '', event.note ?? ''].some((value) =>
          value.toLocaleLowerCase().includes(query),
        );
      let matchesPeriod = true;
      if (searchFrom || searchTo) {
        if (event.allDay && event.eventDate) {
          const endDate = event.eventEndDate ?? addDays(event.eventDate, 1);
          matchesPeriod = (!searchFrom || endDate > searchFrom) && (!searchTo || event.eventDate <= searchTo);
        } else if (event.startsAt) {
          const start = Date.parse(event.startsAt);
          const end = event.endsAt ? Date.parse(event.endsAt) : start;
          matchesPeriod = start === end
            ? (rangeStart === null || start >= rangeStart) && (rangeEnd === null || start < rangeEnd)
            : (rangeEnd === null || start < rangeEnd) && (rangeStart === null || end > rangeStart);
        } else matchesPeriod = false;
      }
      return (
        matchesQuery &&
        (searchCalendarId === '' || event.calendarId === searchCalendarId) &&
        matchesPeriod
      );
    });
  }, [unlockedEvents, searchQuery, searchCalendarId, searchFrom, searchTo]);
  const { view, setView, cursor, visibleEvents, goPrev, goNext, goToday, jumpTo } =
    useCalendarView(filteredEvents, cal.calendars, initialDate);
  const monthPay = useMemo(
    () => calculateMonthlyPay(unlockedEvents, cal.calendars, cursor.slice(0, 7)),
    [unlockedEvents, cal.calendars, cursor],
  );
  const today = todayLocalDate();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<EventItem | null>(null);
  const [detailEvent, setDetailEvent] = useState<EventItem | null>(null);
  const [seed, setSeed] = useState<EventSeed | undefined>(undefined);
  // enabled が false→true になった描画では、データフックの再取得 effect がまだ
  // loading=true を反映していないことがある。create リンクをその描画で消費しないための世代待ち。
  const enabledAtRenderRef = useRef(enabled);
  const authJustResolved = enabled && !enabledAtRenderRef.current;
  const [waitingForAuthData, setWaitingForAuthData] = useState(false);
  useEffect(() => {
    if (authJustResolved) setWaitingForAuthData(true);
    enabledAtRenderRef.current = enabled;
  }, [authJustResolved, enabled]);
  // 月表示: タップした日(選択中)。折りたたみ(その週1行、Option C)+ 下のパネル表示を兼ねる。
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  useEffect(() => {
    // 入力・詳細レイヤーが開いている間は、そのレイヤーの戻る処理を優先する。
    if (!selectedDay || view !== 'month' || sheetOpen || detailEvent) return;
    return registerLayerBack(() => setSelectedDay(null));
  }, [selectedDay, view, sheetOpen, detailEvent]);
  useEffect(() => {
    if (!unlocked) {
      setSheetOpen(false);
      setDetailEvent(null);
    }
  }, [unlocked]);
  const calendarById = useMemo(
    () => new Map(cal.calendars.map((c) => [c.id, c])),
    [cal.calendars],
  );
  // 日ごとの予定グルーピング(優先度順)は MonthView / DayEventPanel の両方が使う派生データなので、
  // ここで一度だけ計算して props で渡す(calendarById と同じ「呼び出し元で計算」の慣習)。
  const priorityOf = useMemo(() => makePriorityOf(calendarById), [calendarById]);
  // 日付移動で作り直す byDay と分け、週送り中も退出ページを保つ。
  // 秘密の公開範囲や予定・カレンダーが変わった場合は即座に破棄する。
  // 写真マーカーの権利・設定・利用者が変わったら、退出アニメーション用の複製も破棄する。
  const { devicePhotosEnabled } = useDevicePhotosEnabled();
  const { canViewPhotos } = useEntitlements();
  const photosAllowed = devicePhotosEnabled && canViewPhotos && isDevicePhotosSupported();
  const photoMarkersWanted = view === 'month' && photosAllowed;
  const pageContentVersion = useMemo(
    () => ({ events: visibleEvents, calendars: calendarById, photosAllowed, userId: session?.user.id }),
    [visibleEvents, calendarById, photosAllowed, session?.user.id],
  );
  const monthCells = useMemo(() => {
    const { year, month } = ymd(cursor);
    return monthGridDays(year, month, today);
  }, [cursor, today]);
  // 月表示だけ、表示グリッド(前後月を含む)の写真の有無を調べる。許可の要求はしない。
  const monthDates = useMemo(() => monthCells.map((cell) => cell.date), [monthCells]);
  const photoDays = useMonthPhotoDays(monthDates, photoMarkersWanted, session?.user.id);
  const byDay = useMemo(
    () => groupEventsByDay(visibleEvents, priorityOf, {
      from: monthCells[0]?.date ?? cursor,
      toExclusive: monthCells.at(-1) ? addDays(monthCells.at(-1)!.date, 1) : addDays(cursor, 1),
    }),
    [visibleEvents, priorityOf, monthCells, cursor],
  );
  const openCreate = (nextSeed?: EventSeed) => {
    setEditing(null);
    setSeed(nextSeed);
    setSheetOpen(true);
  };
  const openEdit = (event: EventItem) => {
    // 取り込んだ予定(source='google')は読み取り専用の詳細シート。ローカルは編集シート。
    if (event.source !== 'local') {
      setDetailEvent(event);
      return;
    }
    setEditing(event);
    setSeed(undefined);
    setSheetOpen(true);
  };
  const openMonthFromYear = (date: string) => {
    // 年ビューの日付/月見出しタップ→その日/月1日を cursor にして月ビューへ(概観から詳細への操作感を統一)。
    jumpTo(date);
    setView('month');
  };
  // 短いタップは日付の選択だけ、ダブルタップは週と当日の一覧、長押しはその日の新規入力を開く。
  const selectDay = (date: string) => {
    jumpTo(date);
    if (selectedDay) setSelectedDay(date);
  };
  const openDayPanel = (date: string) => {
    jumpTo(date);
    setSelectedDay(date);
  };
  const openDayCreate = (date: string) => {
    jumpTo(date);
    openCreate({ date });
  };
  // 「月表示に戻る」: 折りたたみ解除。
  const closeDayPanel = () => setSelectedDay(null);
  // 折りたたみ中の左右スワイプは7日、当日予定の左右スワイプは1日。どちらも選択日と cursor を揃えて動かす。
  const shiftSelectedDay = (days: number) => {
    if (!selectedDay) return;
    const next = addDays(selectedDay, days);
    jumpTo(next);
    setSelectedDay(next);
  };
  // selectedDay(折りたたみ状態)の妥当性を、月送り・ビュー切替・年→月ドリルダウン等の
  // あらゆる画面状態変化のあとに一律で再評価する(個別の遷移経路をそれぞれ塞がない)。
  // 月ビューでなくなった、または selectedDay が現在の cursor の月グリッドに
  // もう含まれない(月を送った等)場合は無効とみなしクリアする。
  useEffect(() => {
    if (!selectedDay) return;
    if (view !== 'month') {
      setSelectedDay(null);
      return;
    }
    const { year, month } = ymd(cursor);
    const stillInGrid = weekRowOf(monthGridDays(year, month, today), selectedDay).length > 0;
    if (!stillInGrid) setSelectedDay(null);
  }, [view, cursor, today, selectedDay]);
  // ディープリンク(`calendar-app://event/{id}`)由来。auth 解決(enabled)・ev/cal のロード完了後に
  // 該当予定を探して openEdit を呼ぶ。見つからなければ何もしない(静かにフォールバック、AD-16)。
  // ラッチは「最後に処理した initialEventId」を保持し、値が変わったら再度処理できるようにする。
  const processedEventIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const requestKey = initialRequestKey ?? initialEventId;
    if (!initialEventId || processedEventIdRef.current === requestKey) return;
    if (!enabled || authJustResolved || ev.loading || cal.loading || ev.errorKey || cal.errorKey) return;
    processedEventIdRef.current = requestKey;
    // ロック中はシークレット予定をディープリンクからも開けない(unlockedEvents で検索する、spec-secret-mode)。
    const target = unlockedEvents.find((e) => e.id === initialEventId);
    if (target) openEdit(target);
    // 認証・データ取得の完了後に消費する。起動直後のタイマーでは要求を失う。
    navigate('/calendar', { replace: true });
    // openEdit は毎レンダー再生成される関数だが、initialEventId/enabled/ev/cal の変化にのみ追従すればよい。
  }, [initialEventId, initialRequestKey, enabled, authJustResolved, ev.loading, ev.errorKey, unlockedEvents, cal.loading, cal.errorKey, navigate]);
  // ウィジェットの create リンクは、認証と予定・カレンダーのロードが済んでから消費する。
  // それまではルートのクエリに残るため、冷起動直後のリンクを失わない。
  const processedCreateRequestRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!initialCreateDate || !isValidLocalDate(initialCreateDate)) return;
    const requestKey = initialRequestKey ?? initialCreateDate;
    if (processedCreateRequestRef.current === requestKey) return;
    if (!enabled || authJustResolved || waitingForAuthData) {
      if (waitingForAuthData && !ev.loading && !cal.loading) setWaitingForAuthData(false);
      return;
    }
    if (ev.loading || cal.loading) return;

    processedCreateRequestRef.current = requestKey;
    setDetailEvent(null);
    setSelectedDay(null);
    jumpTo(initialCreateDate);
    openCreate({ date: initialCreateDate });
    // 先に作成シートを開く要求を出し、処理済みのクエリだけ履歴から消費する。
    navigate('/calendar', { replace: true });
  }, [
    initialCreateDate,
    initialRequestKey,
    enabled,
    ev.loading,
    cal.loading,
    authJustResolved,
    waitingForAuthData,
    jumpTo,
    navigate,
  ]);
  if (state === 'unavailable') {
    return (
      <Screen title={t('カレンダー')} showProfileHeader>
        <p className="text-body text-ink-secondary">
          {t('Supabase を設定すると、予定を作成・表示できます。')}
        </p>
      </Screen>
    );
  }
  const loading = ev.loading || cal.loading;
  return (
    <Screen
      title={t('カレンダー')}
      showProfileHeader
      mainClassName="!px-2"
      contained={view === 'list'}
      action={
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/shifts/add')}
            className="min-h-11 px-1 text-meta text-accent"
          >
            {t('＋シフト')}
          </button>
          <button
            type="button"
            onClick={() => openCreate({ startLocal: `${cursor}T${nowLocalInput().slice(11)}` })}
            className="min-h-11 px-1 text-meta text-accent"
          >
            {t('＋予定')}
          </button>
        </div>
      }
    >
      <div className="mb-3">
        <ViewSwitcher view={view} onChange={setView} />
      </div>

      <AdBanner />

      <DateNav
        view={view}
        cursor={cursor}
        onPrev={goPrev}
        onNext={goNext}
        onToday={goToday}
        onJump={jumpTo}
        monthPayAmount={view === 'month' && !loading ? monthPay.amount : undefined}
      />

      <div
        className="calendar-search mb-3 flex flex-col gap-2 rounded-md border border-border-hairline bg-surface-raised p-3"
        onFocus={() => setSearchFocused(true)}
        onBlur={(event) => {
          // 条件欄の内側へのフォーカス移動では閉じない。
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSearchFocused(false);
        }}
      >
          <svg aria-hidden="true" className="pointer-events-none absolute left-4 top-3" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
            <circle cx="10" cy="10" r="7" /><path d="M15 15L21 21" />
          </svg>
          <input
            ref={searchInputRef}
          aria-label={t('予定を検索')}
          placeholder={t('予定を検索')}
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="min-h-11 rounded-sm border border-border-hairline bg-surface-base px-3 text-body"
        />
        {searchExpanded && (<>
        <label className="flex flex-col gap-1">
          <span className="text-meta text-ink-secondary">{t('カレンダーで絞り込み')}</span>
          <select
            aria-label={t('カレンダーで絞り込み')}
            value={searchCalendarId}
            onChange={(event) => setSearchCalendarId(event.target.value)}
            className="min-h-11 rounded-sm border border-border-hairline bg-surface-base px-3 text-body"
          >
            <option value="">{t('すべてのカレンダー')}</option>
            {cal.calendars.map((calendar) => (
              <option key={calendar.id} value={calendar.id}>{calendar.name}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-meta text-ink-secondary">{t('開始日')}</span>
            <input aria-label={t('開始日')} type="date" value={searchFrom} onChange={(event) => setSearchFrom(event.target.value)} className="min-h-11 rounded-sm border border-border-hairline bg-surface-base px-2 text-body" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-meta text-ink-secondary">{t('終了日')}</span>
            <input aria-label={t('終了日')} type="date" value={searchTo} onChange={(event) => setSearchTo(event.target.value)} className="min-h-11 rounded-sm border border-border-hairline bg-surface-base px-2 text-body" />
          </label>
        </div>
        {hasSearchCondition && (
          <button
            type="button"
            className="min-h-11 self-start text-meta text-accent"
            onClick={() => {
              setSearchQuery('');
              setSearchCalendarId('');
              setSearchFrom('');
              setSearchTo('');
              // 押したボタンは消えるので、フォーカスを入力欄へ戻す(外へ出た時点で1行に戻る)。
              searchInputRef.current?.focus();
            }}
          >
            {t('条件を解除')}
          </button>
        )}
        </>)}
      </div>

      {cal.errorKey && (
        <p
          role="alert"
          className="mb-3 flex items-center justify-between text-meta text-danger"
        >
          {resolveMessage(cal.errorKey)}
          <button type="button" onClick={cal.dismissError} className="text-accent">
            {t('閉じる')}
          </button>
        </p>
      )}

      {ev.errorKey && (
        <p
          role="alert"
          className="mb-3 flex items-center justify-between text-meta text-danger"
        >
          {resolveMessage(ev.errorKey)}
          <button type="button" onClick={ev.dismissError} className="text-accent">
            {t('閉じる')}
          </button>
        </p>
      )}

      {ev.pendingDelete && (
        <p className="mb-3 flex items-center justify-between rounded-sm bg-surface-raised px-3 py-2 text-meta text-ink-secondary">
          {t('「{0}」を削除しました', [ev.pendingDelete.isSecret && !unlocked ? '予定' : ev.pendingDelete.title])}
          <button type="button" onClick={() => void ev.undoDelete()} className="text-accent">
            {t('取り消す')}
          </button>
        </p>
      )}

      {!loading && (searchQuery || searchCalendarId || searchFrom || searchTo) && visibleEvents.length === 0 ? (
        <p className="mt-2 rounded-md border border-border-hairline bg-surface-raised px-4 py-4 text-meta text-ink-secondary">
          {t('条件に一致する予定はありません')}
        </p>
      ) : loading ? (
        <p className="mt-2 text-meta text-ink-secondary">{t('読み込み中…')}</p>
      ) : view === 'month' ? (
        <>
          {/* 月の表は一枚の厚いガラス面(屈折・反射・接地はこの外枠1つだけ。セルには掛けない)。 */}
          <div className="calendar-glass-panel" data-calendar-surface="month">
          <MonthView
            stampedEventIds={stampedEventIds}
            cursor={cursor}
            byDay={byDay}
            calendarById={calendarById}
            today={today}
            onDayTap={selectDay}
            onDayLongPress={openDayCreate}
            onDayDoubleTap={openDayPanel}
            collapsedToWeekOf={selectedDay ?? undefined}
            onBackToMonth={closeDayPanel}
            contentVersion={pageContentVersion}
            photoDays={photoDays}
            onSwipeLeft={selectedDay ? () => shiftSelectedDay(7) : goNext}
            onSwipeRight={selectedDay ? () => shiftSelectedDay(-7) : goPrev}
          />
          </div>
          {selectedDay && (
            <DayEventPanel
              contentVersion={pageContentVersion}
              date={selectedDay}
              byDay={byDay}
              calendarById={calendarById}
              onEventTap={openEdit}
              onAddEvent={() => openCreate({ date: selectedDay })}
              photosSuspended={sheetOpen || detailEvent !== null}
              userId={session?.user.id}
              onDayShift={(delta) => shiftSelectedDay(delta)}
            />
          )}
          {!selectedDay && (
            <>
            <MonthShiftTiles
              date={cursor}
              calendars={cal.calendars}
              enabled={enabled}
              onCreated={(events) => {
                ev.addLocal(events);
                setStampedEventIds(events.map((event) => event.id));
              }}
              events={visibleEvents}
              onDateChange={jumpTo}
              onRemove={ev.remove}
            />
            <DayPhotoSection
              date={cursor}
              suspended={sheetOpen || detailEvent !== null}
              userId={session?.user.id}
            />
            </>
          )}
        </>
      ) : view === 'week' ? (
        <WeekView
          cursor={cursor}
          events={visibleEvents}
          calendarById={calendarById}
          today={today}
          onSlotTap={(startLocal) => openCreate({ startLocal })}
          onEventTap={openEdit}
          photosSuspended={sheetOpen || detailEvent !== null}
          userId={session?.user.id}
          onDateChange={jumpTo}
        />
      ) : view === 'year' ? (
        <YearView
          cursor={cursor}
          events={visibleEvents}
          calendarById={calendarById}
          today={today}
          onMonthTap={openMonthFromYear}
          onDayTap={openMonthFromYear}
        />
      ) : (
        <ListView
          events={visibleEvents}
          calendarById={calendarById}
          today={today}
          scrollTo={cursor}
          onEventTap={openEdit}
        />
      )}

      <EventFormSheet
        open={sheetOpen}
        editing={editing}
        seed={seed}
        calendars={cal.calendars}
        onClose={() => {
          setSheetOpen(false);
          setSelectedDay(null);
        }}
        onCreate={(input: NewEventInput) => ev.create(input)}
        onUpdate={(current, input) => ev.update(current, input)}
        onDelete={(event) => void ev.remove(event)}
        onSetReminder={(event, minutes) => ev.setReminder(event, minutes)}
      />

      <EventDetailSheet
        event={detailEvent}
        calendar={detailEvent ? calendarById.get(detailEvent.calendarId) : undefined}
        onClose={() => setDetailEvent(null)}
        onSetReminder={(event, minutes) => ev.setReminder(event, minutes)}
      />
    </Screen>
  );
}
