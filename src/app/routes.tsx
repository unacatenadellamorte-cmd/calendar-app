import { useLocation, useRoutes, useSearchParams, type RouteObject } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { t } from '@/i18n';
import { AppShell } from './AppShell';
import { HomeScreen } from '@/features/home/ui/HomeScreen';
import { CalendarScreen } from '@/features/calendar/ui/CalendarScreen';
import { SettingsScreen } from '@/features/settings/ui/SettingsScreen';
import { AuthScreen } from '@/features/auth/ui/AuthScreen';
import { CalendarsScreen } from '@/features/calendars/ui/CalendarsScreen';
import { ShiftTemplatesScreen } from '@/features/shifts/ui/ShiftTemplatesScreen';
import { EventTagsScreen } from '@/features/tags/ui/EventTagsScreen';
import { QuickShiftScreen } from '@/features/shifts/ui/QuickShiftScreen';
import { GoogleCallbackScreen } from '@/features/connections/ui/GoogleCallbackScreen';
import { GoogleCalendarPicker } from '@/features/connections/ui/GoogleCalendarPicker';
import { DeviceCalendarPicker } from '@/features/connections/ui/DeviceCalendarPicker';
import { ProfileScreen } from '@/features/profile/ui/ProfileScreen';
import { SecretModeSettingsScreen } from '@/features/settings/ui/SecretModeSettingsScreen';
import { isValidLocalDate } from '@/lib/datetime';

const ShiftPhotoImportScreen = lazy(() => import('@/features/shifts/ui/ShiftPhotoImportScreen'));

/**
 * `/calendar?date=YYYY-MM-DD`(ホームの代表予定タップ等)と
 * `/calendar?event=<id>`(ディープリンク `calendar-app://event/{id}` 由来、AD-16)を
 * CalendarScreen に渡す。
 */
function CalendarRoute() {
  const [params] = useSearchParams();
  const location = useLocation();
  const raw = params.get('date');
  // 手書き URL 等の不正値でカレンダー描画が壊れないよう、暦日の形だけ通す。
  const initialDate = raw && isValidLocalDate(raw) ? raw : undefined;
  // 形式チェックはしない。存在しない/不正な ID は CalendarScreen 側で
  // 該当予定が見つからず、静かにフォールバックする(I/O & Edge-Case Matrix)。
  const initialEventId = params.get('event') ?? undefined;
  const rawCreate = params.get('create');
  const initialCreateDate = rawCreate && isValidLocalDate(rawCreate) ? rawCreate : undefined;
  return (
    <CalendarScreen
      // 同じ日付の再タップでも、以前開いた入力シートや表示モードを持ち越さない。
      key={initialDate ? location.key : undefined}
      initialDate={initialDate}
      initialEventId={initialEventId}
      initialCreateDate={initialCreateDate}
      // location.key は同じ日付を同じウィジェットから再度開いたときの要求識別子になる。
      initialRequestKey={initialCreateDate || initialEventId ? location.key : undefined}
    />
  );
}

const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <HomeScreen /> },
      { path: 'calendar', element: <CalendarRoute /> },
      { path: 'settings', element: <SettingsScreen /> },
      // タブ外。設定のアカウント欄から遷移する。
      { path: 'auth', element: <AuthScreen /> },
      // タブ外。ホーム見出しと設定から遷移する。
      { path: 'calendars', element: <CalendarsScreen /> },
      // タブ外。設定から遷移する。
      { path: 'shift-templates', element: <ShiftTemplatesScreen /> },
      { path: 'event-tags', element: <EventTagsScreen /> },
      // タブ外。設定から遷移する(spec-secret-mode)。
      { path: 'secret-mode', element: <SecretModeSettingsScreen /> },
      // タブ外。上部アバターアイコン・設定から遷移する。
      { path: 'profile', element: <ProfileScreen /> },
      // タブ外。カレンダー画面ヘッダーの「シフトを追加」から遷移(月表示タップ再設計でシート→専用ページ化)。
      { path: 'shifts/add', element: <QuickShiftScreen /> },
      { path: 'shifts/photo', element: (
        <Suspense fallback={<p role="status">{t('読み込み中…')}</p>}>
          <ShiftPhotoImportScreen />
        </Suspense>
      ) },
      // タブ外。Google OAuth のリダイレクト先(Story 3.1)。
      { path: 'connections/google/callback', element: <GoogleCallbackScreen /> },
      // タブ外。設定の接続欄から遷移(Story 3.2)。
      { path: 'connections/google/calendars', element: <GoogleCalendarPicker /> },
      // タブ外。設定の接続欄から遷移(Story 5.2)。
      { path: 'connections/device/calendars', element: <DeviceCalendarPicker /> },
    ],
  },
];

/**
 * ルート設定を宣言的にレンダリングする。`<BrowserRouter>` / `<MemoryRouter>` の内側で使う。
 * data router(createBrowserRouter)を使わないので、テストで loader 用の fetch 機構を回避できる。
 */
export function AppRoutes() {
  return useRoutes(routes);
}
