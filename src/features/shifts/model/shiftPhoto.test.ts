import { describe, expect, it } from 'vitest';
import type { ShiftTemplate } from '@/data/shift-templates';
import { monthGridStart, monthPhotoDates, photoDates, photoRows, type OcrToken } from './shiftPhoto';

const shift = (id: string, name: string): ShiftTemplate => ({
  id, name, allDay: false, startLocal: '08:00', endLocal: '16:00', breakMinutes: 60,
  hourlyWage: 0, workplaceLabel: null, color: '#000000', createdAt: '', updatedAt: '',
});

const token = (column: number, text: string): OcrToken =>
  ({ text, x: column / 8 + 0.04, y: 0.3, width: 0.04, height: 0.4 });

describe('勤務表写真の取り込み候補', () => {
  it('うるう年と曜日始まりを選択月から求める', () => {
    expect(monthPhotoDates('2028-02')).toHaveLength(29);
    expect(monthPhotoDates('2026-02')).toHaveLength(28);
    expect(monthPhotoDates('2026-13')).toEqual([]);
    expect(monthGridStart('2026-11', 0)).toBe('2026-11-01');
    expect(monthGridStart('2026-11', 1)).toBe('2026-10-26');
    expect(photoDates('2026-10-26', 42, true).at(-1)).toBe('2026-12-06');
  });

  it('カレンダーのマス内に別の日付があれば自動選択しない', () => {
    const shifts = [shift('a', '早番')];
    const dates = photoDates('2026-12-01', 3);
    const rows = photoRows(dates, [
      {...token(0, '1日'), y: 0.1, height: 0.15}, {...token(0, '早番'), y: 0.58, height: 0.2},
      {...token(1, '3日'), y: 0.1, height: 0.15}, {...token(1, '早番'), y: 0.58, height: 0.2},
      token(2, '3'),
    ], new Set(), shifts, 'calendar');
    expect(rows.map(({ included, needsReview }) => [included, needsReview])).toEqual([
      [true, false], [false, true], [false, true],
    ]);
  });

  it('時刻2列は指定した形式だけで照合し、同時刻の別シフトがあれば自動選択しない', () => {
    const shifts = [shift('a', '早番'), {...shift('b', '夜勤'), startLocal: '20:00', endLocal: '00:00'}];
    const dates = photoDates('2026-12-01', 3);
    const tokens = [
      {...token(0, '08:00'), x: 0.014}, {...token(0, '16:00'), x: 0.066},
      token(1, '20:00～24:00'), token(2, '08:00-24:30'),
    ];
    expect(photoRows(dates, tokens, new Set(), shifts, 'vertical').map((row) => row.templateId)).toEqual(['', 'b', '']);
    expect(photoRows(dates, tokens, new Set(), shifts, 'time-columns').map((row) => row.templateId)).toEqual(['a', 'b', '']);
    expect(photoRows(dates, tokens, new Set(), [...shifts, shift('c', '別店舗')], 'time-columns')[0]?.included).toBe(false);
  });

  it('切り出した左端の日付から年をまたいで割り当てる', () => {
    expect(photoDates('2026-12-31', 3)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
    expect(photoDates('2026-02-29', 1)).toEqual([]);
    expect(photoDates('2026-12-01', 32)).toEqual([]);
  });

  it('一意の一致を選び、空欄・休み・赤い書き込み・同名の勤務を除外する', () => {
    const dates = photoDates('2026-12-01', 6);
    const rows = photoRows(dates, [
      token(0, '１'), token(1, '×'), token(2, '１'), token(4, '夜勤'), token(5, '不明'),
    ], new Set([2]), [shift('first', '1'), shift('a', '夜勤'), shift('b', '夜勤')]);
    expect(rows.map(({ templateId, included }) => [templateId, included])).toEqual([
      ['first', true], ['', false], ['', false], ['', false], ['', false], ['', false],
    ]);
    expect(rows[2]?.needsReview).toBe(true);
    expect(rows[3]?.needsReview).toBe(true);
  });

  it('セルをまたぐ認識結果に重なった日を全て確認対象にする', () => {
    const dates = photoDates('2026-12-01', 2);
    const crossing = { ...token(0, '1 2'), x: 0.105, width: 0.04 };
    const rows = photoRows(dates, [crossing, token(0, '1'), token(1, '2')],
      new Set(), [shift('a', '1'), shift('b', '2')]);
    expect(rows.every((row) => row.needsReview && !row.included)).toBe(true);
  });
});
