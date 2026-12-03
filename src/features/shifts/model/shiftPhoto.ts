import { addDays } from '@/lib/calendar-view';
import { isValidLocalDate } from '@/lib/datetime';
import type { ShiftTemplate } from '@/data/shift-templates';

export const MAX_SHIFT_PHOTO_BYTES = 12 * 1024 * 1024;
export const MAX_SHIFT_PHOTO_PIXELS = 20_000_000;
export const MAX_SHIFT_PHOTO_DAYS = 31;
const MAX_GRID_CELLS = 42;
const COLS = 8;
const TILE_W = 128;
const TILE_H = 80;
export type Rotation = 0 | 1 | 2 | 3;
export type Crop = { left: number; top: number; right: number; bottom: number };
export type OcrToken = { text: string; x: number; y: number; width: number; height: number };
export type PhotoDay = { date: string; text: string; needsReview: boolean; templateId: string; included: boolean };
export type PhotoPreset = 'horizontal' | 'vertical' | 'time-columns' | 'weekly' | 'calendar' | 'single';
export type PhotoGrid = { columns: number; rows: number };

export function monthPhotoDates(month: string): string[] {
  const first = `${month}-01`;
  if (!/^\d{4}-\d{2}$/.test(month) || !isValidLocalDate(first)) return [];
  return photoDates(first, MAX_SHIFT_PHOTO_DAYS).filter((date) => date.startsWith(month + '-'));
}

export function monthGridStart(month: string, weekStarts: 0 | 1): string {
  const first = monthPhotoDates(month)[0];
  if (!first) return '';
  const weekday = new Date(`${first}T00:00:00Z`).getUTCDay();
  return addDays(first, -((weekday - weekStarts + 7) % 7));
}

export function photoDates(date: string, count: number, calendarCells = false): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValidLocalDate(date) ||
      !Number.isInteger(count) || count < 1 || count > (calendarCells ? MAX_GRID_CELLS : MAX_SHIFT_PHOTO_DAYS)) return [];
  const dates = Array.from({ length: count }, (_, index) => addDays(date, index));
  return dates.every((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)) ? dates : [];
}

export function shiftCode(text: string): string {
  return text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function restCode(text: string): boolean {
  return /^(?:[x×✕✗]|休|休み|公休)$/.test(shiftCode(text));
}

/** 画像に開始・終了が明記されていれば、同じ時刻のお気に入りシフトを照合する。 */
function shiftTimes(text: string, separateColumns: boolean): [string, string] | null {
  const code = shiftCode(text);
  const range = /^(\d{1,2})(?::(\d{2}))?\s*[-–—~〜～−]\s*(\d{1,2})(?::(\d{2}))?$/.exec(code) ??
    (separateColumns ? /^(\d{1,2}):(\d{2})\s+(\d{1,2}):(\d{2})$/.exec(code) : null);
  if (!range) return null;
  const [, start = '', startMin = '00', end = '', endMin = '00'] = range;
  if (+start > 23 || +end > 24 || +startMin > 59 || +endMin > 59 || (+end === 24 && +endMin !== 0)) return null;
  return [`${start.padStart(2, '0')}:${startMin}`, `${end === '24' ? '00' : end.padStart(2, '0')}:${endMin}`];
}

export function photoRows(
  dates: string[], tokens: OcrToken[], annotated: Set<number>, templates: ShiftTemplate[],
  preset: PhotoPreset = 'horizontal',
): PhotoDay[] {
  const calendarCells = preset === 'calendar';
  const width = COLS * TILE_W;
  const height = Math.ceil(dates.length / COLS) * TILE_H;
  const cells = dates.map(() => [] as { x: number; y: number; text: string }[]);
  const uncertain = new Set(annotated);
  for (const token of tokens) {
    if (typeof token.text !== 'string' || ![token.x, token.y, token.width, token.height].every(Number.isFinite) ||
        token.x < 0 || token.y < 0 || token.width <= 0 || token.height <= 0 ||
        token.x + token.width > 1.001 || token.y + token.height > 1.001) continue;
    const col = Math.floor((token.x + token.width / 2) * width / TILE_W);
    const row = Math.floor((token.y + token.height / 2) * height / TILE_H);
    const index = row * COLS + col;
    if (col >= COLS || !cells[index]) continue;
    const overlaps = token.x * width < col * TILE_W - 1 || (token.x + token.width) * width > (col + 1) * TILE_W + 1 ||
      token.y * height < row * TILE_H - 1 || (token.y + token.height) * height > (row + 1) * TILE_H + 1;
    if (overlaps) {
      // 複数セルをまたぐ結果をどの日にも割り当てない。
      for (let n = 0; n < dates.length; n++) {
        const x = n % COLS * TILE_W;
        const y = Math.floor(n / COLS) * TILE_H;
        if (token.x * width < x + TILE_W && (token.x + token.width) * width > x &&
            token.y * height < y + TILE_H && (token.y + token.height) * height > y) uncertain.add(n);
      }
      continue;
    }
    const text = token.text.trim().slice(0, 80);
    if (text) cells[index]!.push({ text, x: token.x, y: token.y });
  }
  return dates.map((date, index) => {
    let parts = cells[index]!;
    if (calendarCells && parts.length > 1) {
      const top = parts.reduce((first, part) => part.y < first.y ? part : first);
      const heading = /^(\d{1,2})\s*日?$/.exec(shiftCode(top.text));
      if (heading && parts.every((other) => other === top || (other.y - top.y) * height > 10)) {
        if (Number(heading[1]) !== Number(date.slice(-2))) uncertain.add(index);
        else parts = parts.filter((part) => part !== top);
      }
    }
    const text = parts.sort((a, b) => a.x - b.x).map((part) => part.text).join(' ').slice(0, 100);
    const code = shiftCode(text);
    const times = shiftTimes(text, preset === 'time-columns');
    // カレンダーのマスに単独で残った数字は日付と区別できない。
    const dateOnly = calendarCells && /^\d{1,2}\s*日?$/.test(code);
    const incompleteTime = preset === 'time-columns' && !times && !restCode(code);
    const needsReview = uncertain.has(index) || dateOnly || incompleteTime || (parts.length !== 1 && !times);
    const matching = needsReview || !code || restCode(code)
      ? [] : templates.filter((template) => shiftCode(template.name) === code ||
        (times && !template.allDay && template.startLocal === times[0] && template.endLocal === times[1]));
    const templateId = matching.length === 1 ? matching[0]!.id : '';
    return { date, text, needsReview, templateId, included: Boolean(templateId) };
  });
}

export function makeOcrImage(image: HTMLImageElement, crop: Crop, rotation: Rotation, grid: PhotoGrid) {
  const { columns, rows } = grid;
  const count = columns * rows;
  const sourceWidth = image.naturalWidth;
  const sourceHeight = image.naturalHeight;
  const width = rotation % 2 ? sourceHeight : sourceWidth;
  const height = rotation % 2 ? sourceWidth : sourceHeight;
  const cellWidth = (crop.right - crop.left) * width / columns;
  const cellHeight = (crop.bottom - crop.top) * height / rows;
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1 || count > MAX_GRID_CELLS ||
      cellWidth < 4 || cellHeight < 4 || cellHeight > cellWidth * 3)
    throw new Error('invalid-crop');
  const canvas = document.createElement('canvas');
  canvas.width = COLS * TILE_W;
  canvas.height = Math.ceil(count / COLS) * TILE_H;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('canvas');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const annotated = new Set<number>();
    for (let index = 0; index < count; index++) {
      const x = index % COLS * TILE_W + 12;
      const y = Math.floor(index / COLS) * TILE_H + 12;
      const scale = Math.min((TILE_W - 24) / cellWidth, (TILE_H - 24) / cellHeight);
      const w = Math.round(cellWidth * scale);
      const h = Math.round(cellHeight * scale);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.translate(x, y);
      ctx.scale(w / cellWidth, h / cellHeight);
      ctx.translate(-(crop.left * width + (index % columns) * cellWidth),
        -(crop.top * height + Math.floor(index / columns) * cellHeight));
      if (rotation === 1) ctx.translate(sourceHeight, 0);
      if (rotation === 2) ctx.translate(sourceWidth, sourceHeight);
      if (rotation === 3) ctx.translate(0, sourceWidth);
      ctx.rotate(rotation * Math.PI / 2);
      ctx.drawImage(image, 0, 0);
      ctx.restore();
      // 赤い書き込みが重なるセルは、OCR が元の印字だけ拾っても自動選択しない。
      const pixels = ctx.getImageData(x, y, w, h).data;
      let red = 0;
      for (let n = 0; n < pixels.length; n += 4) {
        const r = pixels[n]!, g = pixels[n + 1]!, b = pixels[n + 2]!;
        if (r > 108 && r - g > 23 && r - b > 23 && Math.abs(g - b) < 45) red++;
      }
      if (red >= Math.max(4, w * h * 0.012)) annotated.add(index);
    }
    return { image: canvas.toDataURL('image/png').split(',')[1]!, annotated };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
