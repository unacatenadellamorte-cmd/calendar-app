import { t, useLanguage } from '@/i18n';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { EventItem } from '@/data/events';
import type { Calendar } from '@/data/calendars';
import { eventLabelColor, labelTextColor } from '@/lib/event-label';
import { formatClock } from '@/lib/datetime';
import { EventStamp } from '@/ui/EventStamp';
import { eventStampName, isEventStampId } from '@/lib/event-stamps';
import type { MonthEventSlot } from '@/lib/month-event-layout';
interface EventChipProps {
  event: EventItem;
  calendar: Calendar | undefined;
  onTap: (event: EventItem) => void;
  /** タイムライン配置用の絶対座標(週ビュー)。省略時は通常フロー(月ビュー)。 */
  style?: CSSProperties;
  /** true でタイトルを折り返す(週ビューの縦長チップ)。既定は1行省略。 */
  wrap?: boolean;
  /** 月表示では件名を優先し、時刻は読み上げと詳細だけに残す。 */
  showTime?: boolean;
  /** 月表示の狭いセル向け。件名が収まらないときだけ横に流す。 */
  month?: boolean;
  connection?: Omit<MonthEventSlot, 'event'>;
  stampAnimation?: boolean;
}
/**
 * 予定チップ。カレンダーの色バー(色だけで意味を運ばないため name/time と併用)+ 時刻 + タイトル。
 * 月ビューと週ビューで共有する。
 */
export function EventChip({
  event,
  calendar,
  onTap,
  style,
  wrap = false,
  showTime = true,
  month = false,
  connection,
  stampAnimation = false,
}: EventChipProps) {
  useLanguage();
  const titleViewportRef = useRef<HTMLSpanElement>(null);
  const titleTextRef = useRef<HTMLSpanElement>(null);
  const [marqueeDistance, setMarqueeDistance] = useState(0);
  const time = event.allDay ? t('終日') : event.startsAt ? formatClock(event.startsAt) : '';
  const filled = event.source === 'local';
  const color = filled
    ? eventLabelColor(event, calendar)
    : (calendar?.color ?? 'var(--color-ink-disabled)');
  const knownStampId = isEventStampId(event.stampId) ? event.stampId : null;
  const stampOnly = Boolean(event.stampOnly && knownStampId);
  const label = [
    time,
    stampOnly && knownStampId ? t(eventStampName(knownStampId)) : event.title,
    calendar?.name,
  ]
    .filter(Boolean)
    .join(' ');
  const marqueeDuration = Math.max(4, Math.min(14, 4 + marqueeDistance * 0.055));
  useEffect(() => {
    if (!month) return;
    const viewport = titleViewportRef.current;
    const text = titleTextRef.current;
    if (!viewport || !text) return;
    const measure = () => {
      const distance = Math.max(0, text.scrollWidth - viewport.clientWidth);
      setMarqueeDistance(distance);
    };
    measure();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(viewport);
    observer?.observe(text);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [event.title, event.stampOnly, month]);
  const stampSize = month ? '1.4em' : '1.25em';
  const visibleTitle =
    stampOnly && knownStampId ? (
      <EventStamp id={knownStampId} size={stampSize} />
    ) : (
      <>
        {knownStampId && <EventStamp id={knownStampId} size={stampSize} />}
        <span>{event.title}</span>
      </>
    );
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onTap(event);
      }}
      style={{
        ...style,
        '--event-stripe': color,
        borderColor: color,
        ...(filled
          ? {
              backgroundColor: color,
              color: `var(--metal-label-ink, ${labelTextColor(color)})`,
              '--calendar-label-source-color': color,
              borderLeftWidth: 0,
              paddingInlineEnd: 2,
              paddingInlineStart: 'var(--metal-label-inline-start, 2px)',
            }
          : {}),
        ...(connection ? {
          height: '100%',
          ...(filled && (connection.joinedBefore || connection.joinedAfter) ? {
            position: 'relative',
            zIndex: 3,
            backgroundColor: 'transparent',
            borderTopLeftRadius: connection.joinedBefore ? 0 : undefined,
            borderBottomLeftRadius: connection.joinedBefore ? 0 : undefined,
            borderTopRightRadius: connection.joinedAfter ? 0 : undefined,
            borderBottomRightRadius: connection.joinedAfter ? 0 : undefined,
          } : {}),
        } : {}),
      } as CSSProperties}
      data-metal-label-color={filled || undefined}
      data-shift-label={calendar?.isShift || !!event.shiftTemplateId || undefined}
      data-event-id={event.id}
      data-joined-before={connection?.joinedBefore || undefined}
      data-joined-after={connection?.joinedAfter || undefined}
      aria-label={label}
      title={
        calendar
          ? `${stampOnly && knownStampId ? t(eventStampName(knownStampId)) : event.title} ・ ${calendar.name}`
          : stampOnly && knownStampId
            ? t(eventStampName(knownStampId))
            : event.title
      }
      className={[
        'calendar-label flex w-full items-baseline gap-1 overflow-hidden rounded-sm border-l-[3px]',
        stampAnimation ? 'shift-stamp-arrival' : '',
        month
          ? 'month-event-chip bg-surface-raised px-0 py-0 text-left text-[0.5rem] leading-tight text-ink-primary'
          : 'bg-surface-raised px-1.5 py-0.5 text-left text-meta text-ink-primary',
      ].join(' ')}
    >
      {connection?.continuesBefore && !connection.joinedBefore && <span aria-hidden="true" className="shrink-0">←</span>}
      {showTime && time && (
        <span
          className={filled ? 'flex-none tabular' : 'flex-none tabular text-ink-secondary'}
        >
          {time}
        </span>
      )}
      {month && stampOnly ? (
        <span className="flex-none">{visibleTitle}</span>
      ) : month ? (
        <span
          ref={titleViewportRef}
          className={['month-event-title', marqueeDistance > 0 ? 'is-marquee' : ''].join(' ')}
          style={
            {
              '--month-marquee-distance': `${marqueeDistance}px`,
              '--month-marquee-duration': `${marqueeDuration}s`,
            } as CSSProperties
          }
        >
          <span ref={titleTextRef}>{visibleTitle}</span>
        </span>
      ) : (
        <span
          className={['inline-flex min-w-0 items-center gap-1', wrap ? '' : 'truncate'].join(
            ' ',
          )}
        >
          {visibleTitle}
        </span>
      )}
      {connection?.continuesAfter && !connection.joinedAfter && <span aria-hidden="true" className="shrink-0">→</span>}
    </button>
  );
}
