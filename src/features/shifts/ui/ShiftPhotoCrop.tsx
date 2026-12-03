import { useRef, useState, type PointerEvent, type RefObject } from 'react';
import { t } from '@/i18n';
import type { Crop, PhotoGrid, PhotoPreset, Rotation } from '../model/shiftPhoto';

const full = { left: 0, top: 0, right: 1, bottom: 1 };
const edges: { key: keyof Crop; title: string }[] = [
  { key: 'left', title: '切り出しの左端' }, { key: 'right', title: '切り出しの右端' },
  { key: 'top', title: '切り出しの上端' }, { key: 'bottom', title: '切り出しの下端' },
];

export function ShiftPhotoCrop({ url, image, size, onLoad, onError, onRead, busy, readDisabled, preset, grid }: {
  url: string;
  image: RefObject<HTMLImageElement | null>;
  size: { width: number; height: number } | null;
  onLoad: () => void;
  onError: () => void;
  onRead: (crop: Crop, rotation: Rotation) => void;
  busy: boolean;
  readDisabled: boolean;
  preset: PhotoPreset;
  grid: PhotoGrid;
}) {
  const [rotation, setRotation] = useState<Rotation>(0);
  const [crop, setCrop] = useState<Crop>(full);
  const [zoom, setZoom] = useState(1);
  const [drawing, setDrawing] = useState(true);
  const origin = useRef<{ id: number; x: number; y: number } | null>(null);
  const ratio = size ? (rotation % 2 ? size.height / size.width : size.width / size.height) : 1;
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const start = origin.current;
    if (!start || start.id !== event.pointerId) return;
    const { x, y } = point(event);
    if (Math.abs(x - start.x) < 0.002 || Math.abs(y - start.y) < 0.002) return;
    setCrop({ left: Math.min(x, start.x), top: Math.min(y, start.y), right: Math.max(x, start.x), bottom: Math.max(y, start.y) });
  };
  const bound = (edge: keyof Crop, value: number) => {
    const lower = { left: 0, top: 0, right: crop.left + 0.002, bottom: crop.top + 0.002 }[edge];
    const upper = { left: crop.right - 0.002, top: crop.bottom - 0.002, right: 1, bottom: 1 }[edge];
    setCrop({ ...crop, [edge]: Math.max(lower, Math.min(upper, value)) });
  };
  return (
    <fieldset disabled={busy} className="grid min-w-0 gap-3">
      <p className="text-meta text-ink-secondary">{
        preset === 'calendar' ? t('曜日見出しを除き、7列すべてのマスを囲んでください。') :
        preset === 'vertical' ? t('日付や氏名の列を除き、自分の勤務欄を上から下まで囲んでください。') :
        preset === 'time-columns' ? t('自分の開始・終了時刻の2列だけを上から下まで囲んでください。') :
        preset === 'single' ? t('指定した日付の勤務欄だけを囲んでください。') :
        t('氏名や他の人の行を除き、本人の勤務記号だけを左端から右端まで囲んでください。')
      }</p>
      <div className="flex flex-wrap gap-2">
        <button className="min-h-11 rounded-md border border-border-hairline px-3" type="button"
          onClick={() => { setRotation((value) => ((value + 1) % 4) as Rotation); setCrop(full); }}>
          {t('右に90度回転')}
        </button>
        <button className="min-h-11 rounded-md border border-border-hairline px-3" type="button"
          onClick={() => { setZoom((value) => value === 4 ? 1 : value * 2); setDrawing(zoom === 4); }}>
          {t('画像の拡大 {0}倍', [zoom])}
        </button>
        {zoom > 1 && <button className="min-h-11 rounded-md border border-border-hairline px-3" type="button"
          onClick={() => setDrawing(!drawing)}>
          {drawing ? t('画像を移動する') : t('範囲を囲む')}
        </button>}
      </div>
      <div className="max-h-[52dvh] overflow-auto rounded-md bg-surface-sunken">
      <div
        className="relative mx-auto overflow-hidden rounded-md bg-black"
        style={{
          width: `min(${zoom * 100}%, ${44 * ratio * zoom}dvh)`,
          aspectRatio: ratio,
          touchAction: drawing ? 'none' : 'pan-x pan-y',
        }}
        onPointerDown={(event) => {
          if (!drawing || busy || !size || event.button !== 0 || origin.current) return;
          origin.current = { id: event.pointerId, ...point(event) };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={(event) => { move(event); origin.current = null; }}
        onPointerCancel={() => { origin.current = null; }}
        onLostPointerCapture={() => { origin.current = null; }}
      >
        <img
          ref={image} src={url} alt={t('勤務表の写真')} draggable={false}
          onLoad={onLoad} onError={onError}
          className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
          style={{
            width: `${rotation % 2 ? 100 / ratio : 100}%`,
            transform: `translate(-50%, -50%) rotate(${rotation * 90}deg)`,
          }}
        />
        {size && <div aria-hidden="true" className="pointer-events-none absolute border-2 border-sky-400"
          style={{
            left: `${crop.left * 100}%`, top: `${crop.top * 100}%`,
            width: `${(crop.right - crop.left) * 100}%`, height: `${(crop.bottom - crop.top) * 100}%`,
            boxShadow: '0 0 0 150vmax rgb(0 0 0 / 0.48)',
            backgroundImage: 'linear-gradient(to right, rgb(56 189 248 / 0.55) 1px, transparent 1px), linear-gradient(to bottom, rgb(56 189 248 / 0.55) 1px, transparent 1px)',
            backgroundSize: `${100 / Math.max(1, grid.columns)}% ${100 / Math.max(1, grid.rows)}%`,
          }} />}
      </div>
      </div>
      <details className="rounded-md border border-border-hairline p-2">
        <summary className="min-h-9 cursor-pointer py-1 text-meta">{t('端の位置を細かく調整')}</summary>
        <div className="grid gap-3 sm:grid-cols-2">
          {edges.map(({ key, title }) => <label key={key} className="grid gap-1 text-meta">
            {t(title)}
            <input type="range" min={0} max={1000} value={Math.round(crop[key] * 1000)}
              onChange={(event) => bound(key, Number(event.currentTarget.value) / 1000)} />
          </label>)}
        </div>
      </details>
      <button type="button" disabled={readDisabled || !size || (crop.right - crop.left > 0.998 && crop.bottom - crop.top > 0.998) || busy}
        onClick={() => onRead(crop, rotation)}
        className="min-h-11 rounded-md bg-accent px-3 font-semibold text-on-accent disabled:opacity-50">
        {busy ? t('読み込み中…') : t('切り出した範囲を読み取る')}
      </button>
    </fieldset>
  );
}
