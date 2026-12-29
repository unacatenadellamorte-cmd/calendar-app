import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('@capacitor/core', () => ({
  SystemBarsStyle: { Dark: 'DARK', Light: 'LIGHT', Default: 'DEFAULT' },
  SystemBars: { setStyle: vi.fn().mockResolvedValue(undefined) },
  Capacitor: { isNativePlatform: vi.fn(() => true) },
}));
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { applyTheme, readStoredTheme } from './useTheme';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('readStoredTheme', () => {
  it('保存済みの有効な値を返す', () => {
    window.localStorage.setItem('calendar-app.theme', 'dark');
    expect(readStoredTheme()).toBe('dark');
  });

  it('未保存・不正値のときは system を返す', () => {
    expect(readStoredTheme()).toBe('system');
    window.localStorage.setItem('calendar-app.theme', 'bogus');
    expect(readStoredTheme()).toBe('system');
  });

  it('localStorage が例外を投げるときは system にフォールバックする', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('localStorage disabled');
    });
    expect(readStoredTheme()).toBe('system');
  });
});

describe('applyTheme', () => {
  it('追加配色を保存値から復元し、標準テーマへ戻すと配色を解除する', () => {
    for (const theme of ['sakura', 'leaf', 'ocean', 'lavender', 'glass', 'gold', 'silver'] as const) {
      window.localStorage.setItem('calendar-app.theme', theme);
      applyTheme(readStoredTheme());
      expect(document.documentElement.dataset.theme).toBe(theme);
      expect(document.documentElement.style.getPropertyValue('--color-accent')).not.toBe('');
    }
    applyTheme('system');
    expect(document.documentElement.style.getPropertyValue('--color-accent')).toBe('');
  });
  it('light / dark は data-theme を設定し、system は属性を外す', () => {
    applyTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    applyTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    applyTheme('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
  it('各テーマの上部と下部を本文パレットに合わせ、明暗に応じてアイコンを切り替える', () => {
    const setStyle = vi.mocked(SystemBars.setStyle);
    for (const theme of ['light', 'dark', 'ocean', 'glass', 'sakura', 'leaf', 'gold', 'silver', 'lavender', 'system'] as const) {
      applyTheme(theme);
      expect(Capacitor.isNativePlatform).toHaveBeenCalled();
      const dark = ['dark', 'ocean', 'gold'].includes(theme);
      expect(setStyle).toHaveBeenLastCalledWith({
        style: theme === 'system' ? SystemBarsStyle.Default : dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
      });
      expect(document.documentElement.style.getPropertyValue('--color-chrome-ink')).toBe('var(--color-ink-primary)');
      expect(document.documentElement.style.colorScheme).toBe(theme === 'system' ? 'light dark' : dark ? 'dark' : 'light');
    }
  });
  it('不明な保存値(例: 旧版にない名前)はsystemへ戻す', () => {
    window.localStorage.setItem('calendar-app.theme', 'platinum');
    expect(readStoredTheme()).toBe('system');
  });
});
