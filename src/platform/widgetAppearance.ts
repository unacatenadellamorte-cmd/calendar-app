import { readStoredMonthEventSize, type MonthEventSize } from '@/features/settings/model/monthEventSize';
import { readStoredTheme, type ThemePreference } from '@/features/settings/model/useTheme';
import { DEFAULT_GLASS_REFRACTION, DEFAULT_WIDGET_GLASS_TRANSPARENCY, normalizeGlassTransparency, readStoredGlassRefraction, readStoredWidgetGlassTransparency } from '@/features/settings/model/glassAppearance';
export { WIDGET_APPEARANCE_CHANGED } from './widgetAppearanceEvents';

export const WIDGET_APPEARANCE_KEY = 'widgetAppearance';

export interface WidgetAppearance {
  schemaVersion: 1;
  theme: ThemePreference;
  backgroundColor: string;
  surfaceColor: string;
  primaryTextColor: string;
  secondaryTextColor: string;
  mutedTextColor: string;
  accentColor: string;
  todayColor: string;
  todayTextColor: string;
  appFontScale: number;
  /** ガラステーマのウィジェット面の透過度(0〜100)。0=不透明、100=面が透明。schemaVersion 1 への追加項目で、古い読み手は無視する。 */
  widgetTransparency: number;
  /** ガラスの屈折の強さ(0〜100、見た目の調整値でIORではない)。ウィジェットでは縁の厚み・反射・分散の強さに使う。schemaVersion 1 への追加項目で、欠けた旧形式は読み手が既定50とする。 */
  widgetRefraction: number;
}

const FONT_SCALE: Record<MonthEventSize, number> = { small: 0.8, medium: 1, large: 1.2 };
// 写真が透けるホーム画面用。背景・予定面・本文・補助文字・操作色・今日の順。
const widgetColors = {
  light: ['#f8f6f0', '#fffdf7', '#202d3a', '#435869', '#305b72', '#e1ebef'],
  dark: ['#101725', '#121e31', '#f0f4ff', '#bccde1', '#99c9ff', '#233954'],
  sakura: ['#fff1ed', '#fff3f5', '#482432', '#764757', '#a43459', '#f8dce5'],
  leaf: ['#e7f2e2', '#ebf7ef', '#142f27', '#365849', '#116448', '#d0ebdb'],
  ocean: ['#063047', '#062e42', '#e5fcff', '#bce2ea', '#62ebdd', '#124658'],
  lavender: ['#ede6ff', '#f6f1ff', '#36234e', '#624e78', '#643aa1', '#e7dbf8'],
  glass: ['#def6fe', '#e8faff', '#0c3646', '#315868', '#006579', '#ccebf3'],
  gold: ['#201b19', '#231d19', '#fff3d9', '#e2ceb0', '#f2cb7c', '#4b3822'],
  silver: ['#e3e6eb', '#f2f4f8', '#1b2330', '#424e60', '#394b65', '#d4dde8'],
} as const satisfies Record<Exclude<ThemePreference, 'system'>, readonly [string, string, string, string, string, string]>;

export function buildWidgetAppearance(theme: ThemePreference = readStoredTheme(), monthEventSize: MonthEventSize = readStoredMonthEventSize(), widgetTransparency: number = readStoredWidgetGlassTransparency(), widgetRefraction: number = readStoredGlassRefraction()): WidgetAppearance {
  const systemDark = theme === 'system' && typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const key = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
  const [backgroundColor, surfaceColor, primaryTextColor, secondaryTextColor, accentColor, todayColor] = widgetColors[key];
  return {
    schemaVersion: 1, theme, backgroundColor, surfaceColor, primaryTextColor, secondaryTextColor,
    mutedTextColor: secondaryTextColor, accentColor, todayColor, todayTextColor: accentColor,
    appFontScale: FONT_SCALE[monthEventSize],
    widgetTransparency: normalizeGlassTransparency(widgetTransparency, DEFAULT_WIDGET_GLASS_TRANSPARENCY),
    widgetRefraction: normalizeGlassTransparency(widgetRefraction, DEFAULT_GLASS_REFRACTION),
  };
}
