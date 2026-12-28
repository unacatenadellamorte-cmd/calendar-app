import { beforeEach, describe, expect, it } from 'vitest';
import { buildWidgetAppearance } from './widgetAppearance';

describe('buildWidgetAppearance', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('style');
  });

  it.each([
    ['light', '#f8f6f0', '#202d3a', '#305b72'],
    ['dark', '#101725', '#f0f4ff', '#99c9ff'],
    ['sakura', '#fff1ed', '#482432', '#a43459'],
    ['leaf', '#e7f2e2', '#142f27', '#116448'],
    ['ocean', '#063047', '#e5fcff', '#62ebdd'],
    ['lavender', '#ede6ff', '#36234e', '#643aa1'],
    ['glass', '#def6fe', '#0c3646', '#006579'],
    ['gold', '#201b19', '#fff3d9', '#f2cb7c'],
    ['silver', '#e3e6eb', '#1b2330', '#394b65'],
  ] as const)('%s は壁紙用の背景・文字・操作色をまとめて渡す', (theme, backgroundColor, primaryTextColor, accentColor) => {
    expect(buildWidgetAppearance(theme)).toMatchObject({ theme, backgroundColor, primaryTextColor, accentColor });
  });

  it('端末追従はテーマを固定せず、文字サイズを維持する', () => {
    localStorage.setItem('calendar-app.month-event-size', 'large');
    expect(buildWidgetAppearance('system')).toMatchObject({ theme: 'system', appFontScale: 1.2 });
  });

  it('不正なfontサイズはsmallの安全既定値になる', () => {
    localStorage.setItem('calendar-app.month-event-size', 'broken');
    expect(buildWidgetAppearance().appFontScale).toBe(0.8);
  });

  it('夜紺は明るい文字と操作色を使う', () => {
    expect(buildWidgetAppearance('dark')).toMatchObject({
      backgroundColor: '#101725', primaryTextColor: '#f0f4ff', accentColor: '#99c9ff',
    });
  });

  it('屈折の強さを0〜100の整数で送り、欠損・不正・範囲外は安全な値にする', () => {
    expect(buildWidgetAppearance().widgetRefraction).toBe(50);
    localStorage.setItem('calendar-app.glass-refraction', '82');
    expect(buildWidgetAppearance().widgetRefraction).toBe(82);
    localStorage.setItem('calendar-app.glass-refraction', 'broken');
    expect(buildWidgetAppearance().widgetRefraction).toBe(50);
    expect(buildWidgetAppearance('glass', 'medium', 35, 250).widgetRefraction).toBe(100);
    expect(buildWidgetAppearance('glass', 'medium', 35, -4).widgetRefraction).toBe(0);
  });
});
