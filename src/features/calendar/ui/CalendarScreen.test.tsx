import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EventItem } from '@/data/events';
import type { Calendar } from '@/data/calendars';
import { DEVICE_PHOTOS_ENABLED_STORAGE_KEY, resetDevicePhotosEnabledForTests } from '@/features/settings/model/useDevicePhotosEnabled';

// 写真の経路は製品の画面・設定・フックを使い、外部OSだけを模擬する。
const photoPlatform = vi.hoisted(() => ({ native: false }));
const photoPlugin = vi.hoisted(() => ({
  checkPermission: vi.fn(async () => ({ status: 'granted' })),
  listAssets: vi.fn(async () => ({ assets: [{ id: 'qa-photo', createdMs: Date.UTC(2026, 8, 8, 1) }], hasMore: false })),
  loadImage: vi.fn(async () => ({ dataUrl: 'data:image/jpeg;base64,QQ==' })),
  hasPhotosInRanges: vi.fn(async ({ ranges }: { ranges: unknown[] }) => ({ hasPhotos: ranges.map(() => false) })),
  cancelDayChecks: vi.fn(async () => {}),
  cancelLoads: vi.fn(async () => {}),
  cancelLoad: vi.fn(async () => {}),
}));
vi.mock('@capacitor/core', async (original) => ({
  ...(await original<typeof import('@capacitor/core')>()),
  Capacitor: { isNativePlatform: () => photoPlatform.native, getPlatform: () => photoPlatform.native ? 'ios' : 'web' },
  registerPlugin: (name: string) => name === 'DevicePhotos' ? photoPlugin : {},
}));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({ remove: async () => {} })) } }));

vi.mock('@/app/AdBanner', () => ({ AdBanner: () => <div data-testid="calendar-ad-slot" /> }));

const navigateMock = vi.fn();
const backHandlers = vi.hoisted(() => new Set<() => void>());
vi.mock('@/platform/layerBack', () => ({
  registerLayerBack: (handler: () => void) => {
    backHandlers.add(handler);
    return () => {
      backHandlers.delete(handler);
    };
  },
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => navigateMock }));

const calendar: Calendar = {
  id: 'c1',
  name: '仕事',
  color: '#C6413B',
  source: 'local',
  isShift: false,
  isVisible: true,
  priority: 0,
  createdAt: '',
  updatedAt: '',
};

const sampleEvent: EventItem = {
  id: 'e1',
  calendarId: 'c1',
  title: '会議アルファ',
  allDay: false,
  startsAt: '2026-09-08T01:00:00Z',
  endsAt: '2026-09-08T02:00:00Z',
  eventDate: null,
  note: null,
  source: 'local',
  breakMinutes: null,
  hourlyWage: null,
  workplaceLabel: null,
  shiftTemplateId: null,
  reminderMinutes: null,
  isSecret: false,
  createdAt: '',
  updatedAt: '',
};

let authState: { state: string } = { state: 'guest' };
let calState: Record<string, unknown>;
let evState: Record<string, unknown>;
let secretState: { unlocked: boolean } = { unlocked: false };

vi.mock('@/app/auth-context', () => ({ useAuth: () => authState }));
vi.mock('@/features/calendars/model/useCalendars', () => ({ useCalendars: () => calState }));
vi.mock('@/features/events/model/useEvents', () => ({ useEvents: () => evState }));
vi.mock('@/features/shifts/model/useShiftTemplates', () => ({
  useShiftTemplates: () => ({ templates: [], loading: false, errorKey: null }),
}));
vi.mock('@/app/secret-mode-context', () => ({ useSecretMode: () => secretState }));
// 写真表示は有料ガードの権利で決まる。既定は無権利(guest)、写真テストだけ権利を付ける。
const entitlement = vi.hoisted(() => ({ canViewPhotos: false, loading: false }));
vi.mock('@/features/billing/model/useEntitlements', () => ({ useEntitlements: () => ({ ...entitlement }) }));

const { CalendarScreen } = await import('./CalendarScreen');

beforeEach(() => {
  photoPlugin.listAssets.mockResolvedValue({ assets: [{ id: 'qa-photo', createdMs: Date.UTC(2026, 8, 8, 1) }], hasMore: false });
  photoPlatform.native = false;
  entitlement.canViewPhotos = false;
  resetDevicePhotosEnabledForTests();
  // 日付付きの検証データに合わせ、実行日の月替わりに依存させない。
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-08T00:00:00+09:00'));
  navigateMock.mockClear();
  authState = { state: 'guest' };
  secretState = { unlocked: false };
  calState = {
    calendars: [calendar],
    loading: false,
    errorKey: null,
    pendingDelete: null,
    dismissError: vi.fn(),
  };
  evState = {
    events: [sampleEvent],
    loading: false,
    errorKey: null,
    pendingDelete: null,
    create: vi.fn().mockResolvedValue(true),
    addLocal: vi.fn(),
    update: vi.fn().mockResolvedValue(true),
    remove: vi.fn(),
    setReminder: vi.fn().mockResolvedValue(true),
    undoDelete: vi.fn(),
    dismissError: vi.fn(),
  };
});

describe('CalendarScreen', () => {
  it('検索語でタイトル・場所・メモを絞り、条件解除で戻せる', async () => {
    evState.events = [
      { ...sampleEvent, id: 'match', title: '公開会議', location: '京都', note: '確認' },
      { ...sampleEvent, id: 'other', title: '別予定', location: '大阪', note: '別件' },
    ];
    render(<CalendarScreen />);
    const search = screen.getByRole('textbox', { name: '予定を検索' });
    await userEvent.setup().type(search, '京都');
    expect(screen.getByText('公開会議')).toBeInTheDocument();
    expect(screen.queryByText('別予定')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: '条件を解除' }));
    expect(screen.getByText('別予定')).toBeInTheDocument();
  });

  it('ヘッダーの予定・シフト操作は44px以上の領域を持つ', () => {
    render(<CalendarScreen />);
    expect(screen.getByRole('button', { name: '＋予定' })).toHaveClass('min-h-11');
    expect(screen.getByRole('button', { name: '＋シフト' })).toHaveClass('min-h-11');
  });

  it('ヘッダーの＋予定はカレンダーの選択日と現在の時刻を引き継ぐ', async () => {
    vi.setSystemTime(new Date(2026, 8, 8, 14, 25));
    const user = userEvent.setup();
    render(<CalendarScreen />);
    await user.click(screen.getByRole('button', { name: '9月20日を開く' }));
    await user.click(screen.getByRole('button', { name: '＋予定' }));
    expect(screen.getByLabelText('開始')).toHaveValue('2026-09-20T14:25');
    expect(screen.getByLabelText('終了')).toHaveValue('2026-09-20T15:25');
  });

  it('ロック中の秘密予定を削除したUndoバーはタイトルを表示しない', () => {
    evState.pendingDelete = { ...sampleEvent, title: '秘密の給与予定', isSecret: true };
    render(<CalendarScreen />);
    expect(screen.getByText('「予定」を削除しました')).toBeInTheDocument();
    expect(screen.queryByText('秘密の給与予定')).not.toBeInTheDocument();
  });

  it.each([
    ['月', 'local', '予定を編集'],
    ['月', 'google', '予定の詳細'],
    ['日', 'local', '予定を編集'],
    ['日', 'google', '予定の詳細'],
  ] as const)('%s表示で写真の拡大中に%s予定を開くと、写真を閉じて%sだけ表示する', async (view, source, title) => {
    photoPlatform.native = true;
    entitlement.canViewPhotos = true;
    window.localStorage.setItem(DEVICE_PHOTOS_ENABLED_STORAGE_KEY, 'true');
    resetDevicePhotosEnabledForTests();
    evState.events = [{ ...sampleEvent, source }];
    const user = userEvent.setup();
    const page = render(<CalendarScreen />);
    if (view === '日') await user.click(screen.getByRole('radio', { name: '日' }));
    else await user.dblClick(screen.getByRole('button', { name: '9月8日を開く' }));
    await user.click(await screen.findByRole('button', { name: /の写真を拡大/ }));
    expect(screen.getByRole('dialog', { name: '写真' })).toBeInTheDocument();
    page.rerender(<CalendarScreen initialEventId="e1" initialRequestKey="photos-to-event" />);
    expect(screen.queryByRole('dialog', { name: '写真' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
  it('各ビューで表示切替と年月見出しの間に広告枠を置く', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    for (const label of ['年', '月', '日', 'リスト']) {
      await user.click(screen.getByRole('radio', { name: label }));
      const slot = screen.getByTestId('calendar-ad-slot');
      expect(slot.previousElementSibling).toContainElement(screen.getByRole('radio', { name: label }));
      expect(slot.nextElementSibling).toContainElement(screen.getByRole('button', { name: '今日' }));
    }
  });

  it('同日の複数予定でも月表示は各ラベル色を保ち、取得内容の更新を反映する', () => {
    const coloredEvents: EventItem[] = [
      { ...sampleEvent, labelColor: '#FFCC00' },
      { ...sampleEvent, id: 'e2', title: '別の予定', labelColor: '#06B6D4' },
    ];
    evState.events = coloredEvents;
    const view = render(<CalendarScreen />);
    const month = () => within(screen.getByTestId('month-grid'));
    expect(month().getByRole('button', { name: /会議アルファ/ })).toHaveStyle({ backgroundColor: '#FFCC00' });
    expect(month().getByRole('button', { name: /別の予定/ })).toHaveStyle({ backgroundColor: '#06B6D4' });
    evState = { ...evState, events: coloredEvents.map(event => event.id === 'e1'
      ? { ...event, labelColor: '#aabbcc' } : event) };
    view.rerender(<CalendarScreen />);
    expect(month().getByRole('button', { name: /会議アルファ/ })).toHaveStyle({ backgroundColor: '#aabbcc' });
    expect(month().getByRole('button', { name: /別の予定/ })).toHaveStyle({ backgroundColor: '#06B6D4' });
  });
  it('予定取得失敗ではリンクを消費せず、再取得成功後に開く', () => {
    evState = { ...evState, events: [], errorKey: 'events.listFailed' };
    const view = render(<CalendarScreen initialEventId="e1" initialRequestKey="retry-event" />);
    expect(navigateMock).not.toHaveBeenCalled();
    evState = { ...evState, events: [sampleEvent], errorKey: null };
    view.rerender(<CalendarScreen initialEventId="e1" initialRequestKey="retry-event" />);
    expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
    expect(navigateMock).toHaveBeenCalledWith('/calendar', { replace: true });
  });
  it('折りたたみでDOM位置が変わっても同じ位置の2回目タップで元の日付を拡大する(日ビューへは切り替えない)', () => {
    render(<CalendarScreen />);
    const day = screen.getByRole('button', { name: '9月8日を開く' });
    fireEvent.click(day, { detail: 1, clientX: 150, clientY: 420 });
    expect(screen.queryByRole('button', { name: '月表示に戻る' })).not.toBeInTheDocument();
    fireEvent(
      document.body,
      Object.assign(new Event('pointerdown', { bubbles: true }), {
        button: 0,
        isPrimary: true,
        pointerType: 'touch',
        clientX: 151,
        clientY: 420,
      }),
    );
    expect(screen.getByRole('button', { name: '月表示に戻る' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '月' })).toHaveAttribute('aria-checked', 'true');
  });

  it('週一覧でAndroidの戻るを押すと同じ日付の月表示へ戻り、画面遷移しない', () => {
    render(<CalendarScreen />);
    fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
    expect(backHandlers.size).toBe(1);
    act(() => Array.from(backHandlers).at(-1)?.());
    expect(screen.getByRole('button', { name: '9月1日を開く' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '9月8日を開く' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByRole('button', { name: '月表示に戻る' })).not.toBeInTheDocument();
    expect(backHandlers.size).toBe(0);
    expect(navigateMock).not.toHaveBeenCalled();
  });
  it('週一覧から予定入力を開いたときは入力レイヤーだけが戻るを受け取る', async () => {
    render(<CalendarScreen />);
    fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
    fireEvent.click(screen.getByRole('button', { name: '＋ この日に予定を追加' }));
    expect(backHandlers.size).toBe(1);
    act(() => Array.from(backHandlers).at(-1)?.());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: '9月1日を開く' })).toBeInTheDocument();
    // 退出後のDOM更新に続く、戻る処理の解除まで確認する。
    await waitFor(() => expect(backHandlers.size).toBe(0));
    expect(navigateMock).not.toHaveBeenCalled();
  });
  it('予定が詰まった日は予定名タップでは選択だけで、ダブルタップで週と一覧を開き、一覧から編集できる', async () => {
    const user = userEvent.setup();
    evState.events = Array.from({ length: 5 }, (_, i) => ({
      ...sampleEvent,
      id: `busy-${i}`,
      title: `予定${i}`,
    }));
    render(<CalendarScreen />);
    await user.click(screen.getByRole('button', { name: /予定0/ }));
    expect(screen.queryByRole('button', { name: '月表示に戻る' })).not.toBeInTheDocument();
    await user.dblClick(screen.getByRole('button', { name: '9月8日を開く' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '月表示に戻る' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '＋ この日に予定を追加' })).toBeInTheDocument();
    const panel = screen.getByRole('heading', { name: '9月8日(火)' }).closest('section')!;
    expect(within(panel).getAllByRole('listitem')).toHaveLength(5);
    await user.click(within(panel).getByRole('button', { name: /予定0/ }));
    expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
  });
  it('予定のある日でも予定チップを長押しすると、その日の新規追加レイヤーを直接開く', () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-08T00:00:00+09:00'));
    try {
      render(<CalendarScreen />);
      const chip = screen.getByRole('button', { name: /会議アルファ/ });
      fireEvent(
        chip,
        Object.assign(new Event('pointerdown', { bubbles: true }), {
          button: 0,
          isPrimary: true,
          clientX: 20,
          clientY: 20,
        }),
      );
      act(() => vi.advanceTimersByTime(500));
      fireEvent.pointerUp(chip);
      fireEvent.click(chip);
      expect(screen.getByRole('dialog', { name: '予定を追加' })).toBeInTheDocument();
      expect(screen.getByLabelText('タイトル')).toHaveValue('');
      expect(screen.getByLabelText('開始')).toHaveValue('2026-09-08T09:00');
      expect(screen.queryByRole('dialog', { name: '予定を編集' })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
  it('タブは年・月・日・リストの順で、日付の通常タップは選択だけで拡大しない', async () => {
    render(<CalendarScreen />);
    expect(screen.getAllByRole('radio').map((button) => button.textContent)).toEqual([
      '年',
      '月',
      '日',
      'リスト',
    ]);
    await userEvent.click(screen.getByRole('button', { name: '9月8日を開く' }));
    expect(screen.getByRole('button', { name: '9月8日を開く' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByRole('button', { name: '月表示に戻る' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '＋ この日に予定を追加' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '9月1日を開く' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('既定は月ビュー(日セルの追加ボタンを描画)', () => {
    render(<CalendarScreen />);
    expect(screen.getByRole('radio', { name: '月', checked: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '9月15日を開く' })).toBeInTheDocument();
  });

  it('initialDate を渡すとその月・その日で開く', () => {
    render(<CalendarScreen initialDate="2026-12-25" />);
    expect(screen.getByRole('button', { name: '2026年12月' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '12月25日を開く' })).toBeInTheDocument();
  });

  it('月見出しの金額は表示月に追従し、表示OFFでもシフトカレンダーを集計する', async () => {
    const user = userEvent.setup();
    calState.calendars = [{ ...calendar, id: 'shift', isShift: true, isVisible: false }];
    evState.events = [
      {
        ...sampleEvent,
        calendarId: 'shift',
        startsAt: '2026-09-08T00:00:00Z',
        endsAt: '2026-09-08T08:00:00Z',
        breakMinutes: 60,
        hourlyWage: 1100,
      },
    ];
    render(<CalendarScreen />);
    expect(screen.getByText('¥7,700')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '次へ' }));
    expect(screen.getByText('¥0')).toBeInTheDocument();
  });

  it('ロック中は秘密シフトの金額を除外し、解除・再ロックに即時追従する', () => {
    calState.calendars = [{ ...calendar, isShift: true }];
    evState.events = [
      {
        ...sampleEvent,
        isSecret: true,
        startsAt: '2026-09-08T00:00:00Z',
        endsAt: '2026-09-08T08:00:00Z',
        breakMinutes: 60,
        hourlyWage: 1100,
      },
    ];
    const { rerender } = render(<CalendarScreen />);
    expect(screen.getByText('¥0')).toBeInTheDocument();
    secretState = { unlocked: true };
    rerender(<CalendarScreen />);
    expect(screen.getByText('¥7,700')).toBeInTheDocument();
    secretState = { unlocked: false };
    rerender(<CalendarScreen />);
    expect(screen.getByText('¥0')).toBeInTheDocument();
    expect(screen.queryByText('¥7,700')).not.toBeInTheDocument();
  });

  it('予定またはカレンダーのロード中は未確定の¥0を表示しない', () => {
    evState.loading = true;
    render(<CalendarScreen />);
    expect(screen.queryByText('¥0')).not.toBeInTheDocument();
  });

  it('「日」を選ぶと日ビュー(1日タイムライン)に切り替わる', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    await user.click(screen.getByRole('radio', { name: '日' }));
    expect(screen.getByRole('radio', { name: '日', checked: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '7時に予定を追加' })).toBeInTheDocument();
  });

  it('「リスト」を選ぶとリストビューに切り替わる', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    await user.click(screen.getByRole('radio', { name: 'リスト' }));
    expect(screen.getByText('会議アルファ')).toBeInTheDocument();
    expect(screen.getByText('9月8日(火)')).toBeInTheDocument();
  });

  describe('シークレット予定の除外(spec-secret-mode)', () => {
    it('ロック中(unlocked=false)はリストビューからシークレット予定を除外する', async () => {
      evState.events = [{ ...sampleEvent, isSecret: true }];
      const user = userEvent.setup();
      render(<CalendarScreen />);
      await user.click(screen.getByRole('radio', { name: 'リスト' }));
      expect(screen.queryByText('会議アルファ')).not.toBeInTheDocument();
    });

    it('解除中(unlocked=true)はリストビューにシークレット予定も表示する', async () => {
      secretState = { unlocked: true };
      evState.events = [{ ...sampleEvent, isSecret: true }];
      const user = userEvent.setup();
      render(<CalendarScreen />);
      await user.click(screen.getByRole('radio', { name: 'リスト' }));
      expect(screen.getByText('会議アルファ')).toBeInTheDocument();
    });

    it('ロック中(unlocked=false)は月ビュー(既定)からシークレット予定を除外する', () => {
      evState.events = [{ ...sampleEvent, isSecret: true }];
      render(<CalendarScreen />);
      expect(screen.queryByText('会議アルファ')).not.toBeInTheDocument();
    });

    it('解除中(unlocked=true)は月ビューにもシークレット予定を表示する', () => {
      secretState = { unlocked: true };
      evState.events = [{ ...sampleEvent, isSecret: true }];
      render(<CalendarScreen />);
      expect(screen.getByText('会議アルファ')).toBeInTheDocument();
    });

    it('ロック中(unlocked=false)は週(日)ビューからシークレット予定を除外する', async () => {
      evState.events = [{ ...sampleEvent, isSecret: true }];
      const user = userEvent.setup();
      render(<CalendarScreen initialDate="2026-09-08" />);
      await user.click(screen.getByRole('radio', { name: '日' }));
      expect(screen.queryByText('会議アルファ')).not.toBeInTheDocument();
    });

    it('解除中(unlocked=true)は週(日)ビューにもシークレット予定を表示する', async () => {
      secretState = { unlocked: true };
      evState.events = [{ ...sampleEvent, isSecret: true }];
      const user = userEvent.setup();
      render(<CalendarScreen initialDate="2026-09-08" />);
      await user.click(screen.getByRole('radio', { name: '日' }));
      expect(screen.getByText('会議アルファ')).toBeInTheDocument();
    });

    it('ロック中(unlocked=false)は年ビューの「予定あり」ドットからシークレット予定を除外する', async () => {
      evState.events = [{ ...sampleEvent, isSecret: true }];
      const user = userEvent.setup();
      render(<CalendarScreen />);
      await user.click(screen.getByRole('radio', { name: '年' }));
      expect(
        screen.queryByRole('button', { name: '2026年9月8日を開く(予定あり)' }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: '2026年9月8日を開く' })).toBeInTheDocument();
    });

    it('解除中(unlocked=true)は年ビューの「予定あり」ドットにもシークレット予定を反映する', async () => {
      secretState = { unlocked: true };
      evState.events = [{ ...sampleEvent, isSecret: true }];
      const user = userEvent.setup();
      render(<CalendarScreen />);
      await user.click(screen.getByRole('radio', { name: '年' }));
      expect(
        screen.getByRole('button', { name: '2026年9月8日を開く(予定あり)' }),
      ).toBeInTheDocument();
    });
  });

  it('「年」を選ぶと年ビュー(1〜12月のミニグリッド)に切り替わる', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    await user.click(screen.getByRole('radio', { name: '年' }));
    expect(screen.getByRole('radio', { name: '年', checked: true })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('2026年');
    expect(screen.getByRole('button', { name: '2026年9月' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2026年9月15日を開く' })).toBeInTheDocument();
  });

  it('年ビューは表示OFFのカレンダーの予定をドットに出さない(visibleEvents 経由の配線)', async () => {
    const user = userEvent.setup();
    const hiddenCalendar = { ...calendar, id: 'c2', name: '非表示', isVisible: false };
    calState.calendars = [calendar, hiddenCalendar];
    evState.events = [
      sampleEvent,
      {
        ...sampleEvent,
        id: 'hidden-ev',
        calendarId: 'c2',
        startsAt: '2026-09-20T01:00:00Z',
        endsAt: '2026-09-20T02:00:00Z',
      },
    ];
    render(<CalendarScreen />);
    await user.click(screen.getByRole('radio', { name: '年' }));
    const cell = screen.getByRole('button', { name: '2026年9月20日を開く' });
    expect(cell.querySelector('[aria-hidden="true"]')).not.toBeInTheDocument();
  });

  it('年ビューで日付セルをタップすると、その日を cursor にして月ビューへ切り替わる', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    await user.click(screen.getByRole('radio', { name: '年' }));
    await user.click(screen.getByRole('button', { name: '2026年12月25日を開く' }));
    expect(screen.getByRole('radio', { name: '月', checked: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2026年12月' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '12月25日を開く' })).toBeInTheDocument();
  });

  it('年ビューで月見出しをタップすると、その月1日を cursor にして月ビューへ切り替わる', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    await user.click(screen.getByRole('radio', { name: '年' }));
    await user.click(screen.getByRole('button', { name: '2026年3月' }));
    expect(screen.getByRole('radio', { name: '月', checked: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2026年3月' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '3月1日を開く' })).toBeInTheDocument();
  });

  it('月ビューで「他 N 件」をタップするとその日を選択するだけで、週表示へ折りたたまない', async () => {
    const user = userEvent.setup();
    evState.events = [0, 1, 2, 3].map((i) => ({
      ...sampleEvent,
      id: `s${i}`,
      title: `予定${i}`,
      startsAt: `2026-09-18T0${i}:00:00Z`,
      endsAt: `2026-09-18T0${i + 1}:00:00Z`,
    }));
    render(<CalendarScreen />);
    await user.click(screen.getByRole('button', { name: '他 1 件' }));
    expect(screen.getByRole('radio', { name: '月', checked: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '9月18日を開く' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: '＋ この日に予定を追加' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '9月1日を開く' })).toBeInTheDocument();
  });

  it('月ビューで日セルをダブルタップすると、その日を含む週に折りたたまれ、その日の予定一覧パネルが出る(クイックシフトシートは開かない)', async () => {
    render(<CalendarScreen />);
    fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));

    expect(screen.getByRole('button', { name: '月表示に戻る' })).toBeInTheDocument();
    // 折りたたみ中は同じ月グリッド内でも他の週の日付は消える(9/8を含む週の外)。
    expect(screen.queryByRole('button', { name: '9月1日を開く' })).not.toBeInTheDocument();

    const panel = screen.getByRole('heading', { name: '9月8日(火)' }).closest('section');
    expect(panel).not.toBeNull();
    expect(within(panel as HTMLElement).getByText('会議アルファ')).toBeInTheDocument();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('「月表示に戻る」を押すと全体の月グリッドに戻りパネルが閉じる', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
    await user.click(screen.getByRole('button', { name: '月表示に戻る' }));

    expect(screen.queryByRole('button', { name: '月表示に戻る' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '9月1日を開く' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '9月8日(火)' })).not.toBeInTheDocument();
  });

  it('パネルの「＋ この日に予定を追加」を押すと、その日をシードした予定フォームが開く', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
    await user.click(screen.getByRole('button', { name: '＋ この日に予定を追加' }));

    expect(screen.getByRole('dialog', { name: '予定を追加' })).toBeInTheDocument();
    expect(screen.getByLabelText('開始')).toHaveValue('2026-09-08T09:00');
  });

  it('折りたたみ中に月を送ると selectedDay が自動でクリアされる(パネルが宙に浮かない)', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
    expect(screen.getByRole('button', { name: '月表示に戻る' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '次へ' }));

    expect(screen.queryByRole('button', { name: '月表示に戻る' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '9月8日(火)' })).not.toBeInTheDocument();
    // 10月のフル月グリッドに戻っている(パネルだけが古い日付のまま残っていない)。
    expect(screen.getByRole('button', { name: '10月1日を開く' })).toBeInTheDocument();
  });

  it('折りたたみ中に別ビューへ切り替えると selectedDay が自動でクリアされ、月ビューに戻ってもパネルは出ない', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
    await user.click(screen.getByRole('radio', { name: 'リスト' }));
    await user.click(screen.getByRole('radio', { name: '月' }));

    expect(screen.queryByRole('button', { name: '月表示に戻る' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '9月8日(火)' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '9月1日を開く' })).toBeInTheDocument();
  });

  it('月ビューで日セルをダブルタップしても「日」ビューへは切り替わらず、選択週と当日予定を開く', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    await user.dblClick(screen.getByRole('button', { name: '9月15日を開く' }));

    expect(screen.getByRole('radio', { name: '月', checked: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '7時に予定を追加' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '月表示に戻る' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '9月15日(火)' })).toBeInTheDocument();
  });

  it('ヘッダーの「＋シフト」をタップすると /shifts/add へ遷移する', async () => {
    const user = userEvent.setup();
    render(<CalendarScreen />);
    await user.click(screen.getByRole('button', { name: '＋シフト' }));
    expect(navigateMock).toHaveBeenCalledWith('/shifts/add');
  });

  it('取り込んだ予定(source=google)をタップすると読み取り専用の詳細シートを開く', async () => {
    const user = userEvent.setup();
    calState.calendars = [{ ...calendar, id: 'g1', name: 'ゴミ収集日', source: 'google' }];
    evState.events = [
      { ...sampleEvent, id: 'gx', calendarId: 'g1', title: 'ゴミ収集', source: 'google' },
    ];
    render(<CalendarScreen />);
    await user.click(screen.getByRole('radio', { name: 'リスト' }));
    await user.click(screen.getByRole('button', { name: /ゴミ収集/ }));
    expect(screen.getByRole('dialog', { name: '予定の詳細' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'この予定は Google カレンダーから取り込んだものです。編集はできません。',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '削除' })).not.toBeInTheDocument();
  });

  it('ev.errorKey があるとアラートを表示する', () => {
    evState.errorKey = 'event/offline';
    render(<CalendarScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('オフライン');
  });

  it('cal.errorKey があるとアラートを表示する', () => {
    calState.errorKey = 'data/query';
    render(<CalendarScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('読み込みに失敗');
  });

  it('unavailable では設定を促す文言のみ', () => {
    authState = { state: 'unavailable' };
    render(<CalendarScreen />);
    expect(screen.getByText(/Supabase を設定すると/)).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: '月' })).not.toBeInTheDocument();
  });

  it('月グリッドでのスワイプでカーソルが移動する(左スワイプで翌月)', () => {
    render(<CalendarScreen />);
    const gridContainer = screen.getByTestId('month-grid');
    expect(screen.getByRole('heading', { name: '2026年9月' })).toBeInTheDocument();

    // 左スワイプ: startX=100, endX=30 → deltaX = -70 (翌月へ)
    fireEvent.touchStart(gridContainer, {
      touches: [{ clientX: 100, clientY: 100 }],
    });
    fireEvent.touchEnd(gridContainer, {
      changedTouches: [{ clientX: 30, clientY: 105 }],
    });

    // 10月が表示される(見出しで判定。月初1日は前後の月のパディングセルとしても
    // 描画されうるため、日付ボタンの有無ではなく見出しテキストで判定する)
    expect(screen.getByRole('heading', { name: '2026年10月' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '2026年9月' })).not.toBeInTheDocument();
  });

  it('月グリッドでのスワイプでカーソルが移動する(右スワイプで前月)', () => {
    render(<CalendarScreen />);
    const gridContainer = screen.getByTestId('month-grid');
    expect(screen.getByRole('heading', { name: '2026年9月' })).toBeInTheDocument();

    // 右スワイプ: startX=100, endX=180 → deltaX = +80 (前月へ)
    fireEvent.touchStart(gridContainer, {
      touches: [{ clientX: 100, clientY: 100 }],
    });
    fireEvent.touchEnd(gridContainer, {
      changedTouches: [{ clientX: 180, clientY: 105 }],
    });

    // 8月が表示される(見出しで判定。月初1日は前後の月のパディングセルとしても
    // 描画されうるため、日付ボタンの有無ではなく見出しテキストで判定する)
    expect(screen.getByRole('heading', { name: '2026年8月' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '2026年9月' })).not.toBeInTheDocument();
  });

  describe('閲覧操作(送り・写真・検索)', () => {
    const swipe = (target: Element, from: number, to: number, dy = 0) => {
      fireEvent.touchStart(target, { touches: [{ clientX: from, clientY: 100 }] });
      fireEvent.touchEnd(target, { changedTouches: [{ clientX: to, clientY: 100 + dy }] });
    };

    it.each(['月', '日'])('%sの週帯は指に追従し、同月の次週・前週をページ送りする', (view) => {
      render(<CalendarScreen />);
      if (view === '日') fireEvent.click(screen.getByRole('radio', { name: '日' }));
      else fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
      const strip = () => view === '月' ? screen.getByTestId('month-grid') : screen.getAllByTestId('swipe-surface')[0]!;
      const viewport = () => view === '月' ? strip().closest('[data-testid="month-slide"]')! : strip().querySelector('[data-testid="month-slide"]')!;
      fireEvent.touchStart(strip(), { touches: [{ clientX: 150, clientY: 100 }] });
      fireEvent.touchMove(strip(), { touches: [{ clientX: 90, clientY: 102 }] });
      expect((viewport().firstElementChild as HTMLElement).style.transform).toBe('translateX(-60px)');
      fireEvent.touchEnd(strip(), { changedTouches: [{ clientX: 70, clientY: 102 }] });
      expect(screen.getByRole('heading', { name: '9月15日(火)' })).toBeInTheDocument();
      expect(viewport().querySelector('.month-page-exit')).toHaveAttribute('inert');
      expect(viewport().querySelector('.month-page-enter')?.getAttribute('style')).toContain('100% + -60px');
      expect(screen.getByRole('button', { name: '9月15日を開く' })).toBeInTheDocument();
      // 逆方向へ続けて送っても、退出コピーは1枚だけに保つ。
      swipe(strip(), 20, 100);
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
      expect(viewport().querySelectorAll('.month-page-exit')).toHaveLength(1);
      expect(viewport().querySelector('.month-page-enter')?.getAttribute('style')).toContain('-100%');
    });

    it.each(['月', '日'])('%sの当日予定も翌日・前日へスライドし、写真を退出コピーへ含めない', async (view) => {
      photoPlatform.native = true;
      entitlement.canViewPhotos = true;
      window.localStorage.setItem(DEVICE_PHOTOS_ENABLED_STORAGE_KEY, 'true');
      resetDevicePhotosEnabledForTests();
      render(<CalendarScreen />);
      if (view === '日') fireEvent.click(screen.getByRole('radio', { name: '日' }));
      else fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
      await screen.findByRole('button', { name: /の写真を拡大/ });
      const day = () => screen.getAllByTestId('swipe-surface').at(-1)!;
      swipe(day(), 100, 20);
      expect(screen.getByRole('heading', { name: '9月9日(水)' })).toBeInTheDocument();
      const outgoing = day().querySelector('.month-page-exit');
      expect(outgoing).toHaveAttribute('inert');
      expect(outgoing?.querySelector('img')).toBeNull();
      expect(outgoing).not.toHaveTextContent('この日の写真');
      expect(day().querySelector('.month-page-enter')?.getAttribute('style')).toContain('100%');
      expect(screen.getAllByRole('heading', { name: 'この日の写真' })).toHaveLength(1);
      expect(day().querySelector('section[data-date]')).toHaveAttribute('data-date', '2026-09-09');
      swipe(day(), 20, 100);
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
      expect(day().querySelector('.month-page-enter')?.getAttribute('style')).toContain('-100%');
    });

    it('週の退出アニメーション中も秘密の公開範囲が変わればコピーを直ちに消す', () => {
      secretState.unlocked = true;
      evState.events = [{ ...sampleEvent, title: '退出中の秘密予定', isSecret: true }];
      const page = render(<CalendarScreen />);
      fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
      swipe(screen.getByTestId('month-grid'), 100, 20);
      expect(page.container.querySelector('.month-page-exit')).toHaveTextContent('退出中の秘密予定');
      secretState.unlocked = false;
      page.rerender(<CalendarScreen />);
      expect(page.container.querySelector('.month-page-exit')).toBeNull();
      expect(page.container).not.toHaveTextContent('退出中の秘密予定');
    });

    it('日付はキーボードでも当日予定を開ける', () => {
      render(<CalendarScreen />);
      fireEvent.keyDown(screen.getByRole('button', { name: '9月8日を開く' }), { key: 'Enter' });
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
    });

    it.each(['月', '日'])('%sの週送りと日送りは年越しでも表示種別を保つ', (view) => {
      vi.setSystemTime(new Date('2026-12-31T00:00:00+09:00'));
      render(<CalendarScreen />);
      if (view === '日') fireEvent.click(screen.getByRole('radio', { name: '日' }));
      else fireEvent.doubleClick(screen.getByRole('button', { name: '12月31日を開く' }));
      const week = () => view === '月' ? screen.getByTestId('month-grid') : screen.getAllByTestId('swipe-surface')[0]!;
      const day = () => screen.getAllByTestId('swipe-surface').at(-1)!;
      swipe(week(), 100, 20);
      expect(screen.getByRole('heading', { name: '1月7日(木)' })).toBeInTheDocument();
      if (view === '月') expect(screen.getByRole('heading', { name: '2027年1月' })).toBeInTheDocument();
      swipe(week(), 20, 100);
      swipe(day(), 100, 20);
      expect(screen.getByRole('heading', { name: '1月1日(金)' })).toBeInTheDocument();
      swipe(day(), 20, 100);
      expect(screen.getByRole('heading', { name: '12月31日(木)' })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: view, checked: true })).toBeInTheDocument();
    });

    it.each(['月', '日'])('%sの予定を縦に動かし始めた後の横ぶれや取消で日付を送らない', (view) => {
      render(<CalendarScreen />);
      if (view === '日') fireEvent.click(screen.getByRole('radio', { name: '日' }));
      else fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
      const panel = screen.getAllByTestId('swipe-surface').at(-1)!;
      fireEvent.touchStart(panel, { touches: [{ clientX: 100, clientY: 100 }] });
      fireEvent.touchMove(panel, { touches: [{ clientX: 102, clientY: 130 }] });
      fireEvent.touchEnd(panel, { changedTouches: [{ clientX: 250, clientY: 140 }] });
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
      fireEvent.touchStart(panel, { touches: [{ clientX: 100, clientY: 100 }] });
      fireEvent.touchMove(panel, { touches: [{ clientX: 160, clientY: 102 }] });
      fireEvent.touchCancel(panel);
      fireEvent.touchEnd(panel, { changedTouches: [{ clientX: 250, clientY: 102 }] });
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
    });

    it.each(['月', '日'])('%sで写真ダイアログの横操作が背面の日付を送らず、予定スワイプの合成クリックだけを抑止する', async (view) => {
      photoPlatform.native = true;
      entitlement.canViewPhotos = true;
      window.localStorage.setItem(DEVICE_PHOTOS_ENABLED_STORAGE_KEY, 'true');
      resetDevicePhotosEnabledForTests();
      render(<CalendarScreen />);
      if (view === '日') fireEvent.click(screen.getByRole('radio', { name: '日' }));
      else fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
      fireEvent.click(await screen.findByRole('button', { name: /の写真を拡大/ }));
      swipe(screen.getByRole('dialog', { name: '写真' }), 100, 20);
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: '写真' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
      const tile = await screen.findByRole('button', { name: /の写真を拡大/ });
      photoPlugin.listAssets.mockResolvedValue({ assets: [{ id: 'qa-next-photo', createdMs: Date.UTC(2026, 8, 9, 1) }], hasMore: false });
      // 低速な実行環境でも、写真の再描画にかかる実時間と合成クリックの間隔を分離する。
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date('2026-09-08T00:00:00+09:00'));
      swipe(tile, 100, 20);
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      const nextTile = screen.getByRole('button', { name: /の写真を拡大/ });
      fireEvent.click(nextTile, { detail: 1 });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // キーボード由来のクリック(detail=0)は直後でも通す。
      photoPlugin.listAssets.mockResolvedValue({ assets: [{ id: 'qa-photo', createdMs: Date.UTC(2026, 8, 8, 1) }], hasMore: false });
      swipe(nextTile, 20, 100);
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /の写真を拡大/ }), { detail: 0 });
      });
      expect(screen.getByRole('dialog', { name: '写真' })).toBeInTheDocument();
    });

    it('折りたたんだ週の帯は左右で7日ずつ、月をまたいでも折りたたみのまま送る', () => {
      render(<CalendarScreen />);
      fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
      const grid = screen.getByTestId('month-grid');
      swipe(grid, 100, 30);
      expect(screen.getByRole('heading', { name: '9月15日(火)' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '月表示に戻る' })).toBeInTheDocument();
      swipe(screen.getByTestId('month-grid'), 100, 30);
      swipe(screen.getByTestId('month-grid'), 100, 30);
      expect(screen.getByRole('heading', { name: '9月29日(火)' })).toBeInTheDocument();
      swipe(screen.getByTestId('month-grid'), 100, 30);
      expect(screen.getByRole('heading', { name: '10月6日(火)' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '2026年10月' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '月表示に戻る' })).toBeInTheDocument();
      swipe(screen.getByTestId('month-grid'), 30, 100);
      expect(screen.getByRole('heading', { name: '9月29日(火)' })).toBeInTheDocument();
    });

    it('当日予定の左右スワイプは1日ずつ、縦の動きは何も送らず、予定のクリックも誤発火しない', () => {
      render(<CalendarScreen />);
      fireEvent.doubleClick(screen.getByRole('button', { name: '9月8日を開く' }));
      const panel = screen.getAllByTestId('swipe-surface').at(-1)!;
      swipe(panel, 100, 20, 80);
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
      swipe(panel, 100, 20);
      expect(screen.getByRole('heading', { name: '9月9日(水)' })).toBeInTheDocument();
      swipe(screen.getByRole('heading', { name: '9月9日(水)' }).closest('[data-testid=swipe-surface]')!, 20, 100);
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
      // スワイプ直後に合成されるクリックは予定を開かない。
      swipe(screen.getByRole('heading', { name: '9月8日(火)' }).closest('[data-testid=swipe-surface]')!, 100, 20);
      const item = within(screen.getByRole('heading', { name: '9月9日(水)' }).closest('section')!);
      expect(item.queryByRole('button', { name: /会議アルファ/ })).not.toBeInTheDocument();
      swipe(screen.getByRole('heading', { name: '9月9日(水)' }).closest('[data-testid=swipe-surface]')!, 20, 100);
      fireEvent.click(within(screen.getByRole('heading', { name: '9月8日(火)' }).closest('section')!).getByRole('button', { name: /会議アルファ/ }), { detail: 1 });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('日ビューでも週の帯は7日、当日予定は1日ずつ送り、月へは切り替わらない', async () => {
      render(<CalendarScreen />);
      fireEvent.click(screen.getByRole('radio', { name: '日' }));
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
      const [band, day] = screen.getAllByTestId('swipe-surface');
      swipe(band!, 100, 30);
      expect(screen.getByRole('heading', { name: '9月15日(火)' })).toBeInTheDocument();
      swipe(screen.getAllByTestId('swipe-surface')[1]!, 100, 30);
      expect(screen.getByRole('heading', { name: '9月16日(水)' })).toBeInTheDocument();
      swipe(screen.getAllByTestId('swipe-surface')[1]!, 30, 100);
      swipe(screen.getAllByTestId('swipe-surface')[0]!, 30, 100);
      expect(screen.getByRole('heading', { name: '9月8日(火)' })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: '日', checked: true })).toBeInTheDocument();
      expect(day).toBeDefined();
      // スワイプ直後の合成クリック抑止が切れた後、週の帯の日付をタップするとその日へ移る。
      await new Promise((resolve) => setTimeout(resolve, 450));
      fireEvent.click(within(screen.getByTestId('week-strip')).getByRole('button', { name: '9月10日を開く' }));
      expect(screen.getByRole('heading', { name: '9月10日(木)' })).toBeInTheDocument();
    });

    it('月全体では登録シフトの下に選択日の写真を押さずに表示し、拡大後も写真欄は1か所だけにする', async () => {
      photoPlatform.native = true;
      entitlement.canViewPhotos = true;
      window.localStorage.setItem(DEVICE_PHOTOS_ENABLED_STORAGE_KEY, 'true');
      resetDevicePhotosEnabledForTests();
      photoPlugin.listAssets.mockClear();
      const user = userEvent.setup();
      render(<CalendarScreen />);
      const photos = await screen.findByRole('heading', { name: 'この日の写真' });
      const shifts = screen.getByRole('heading', { name: '登録シフト' });
      expect(shifts.compareDocumentPosition(photos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(await screen.findByRole('button', { name: /の写真を拡大/ })).toBeInTheDocument();
      expect(photoPlugin.listAssets).toHaveBeenCalledTimes(1);
      await user.dblClick(screen.getByRole('button', { name: '9月8日を開く' }));
      expect(await screen.findAllByRole('heading', { name: 'この日の写真' })).toHaveLength(1);
      await screen.findByRole('button', { name: /の写真を拡大/ });
      expect(photoPlugin.listAssets).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('heading', { name: '登録シフト' })).not.toBeInTheDocument();
    });

    it('検索は通常1行で、フォーカス中は条件を展開し、入力が残る間は保持して、全解除後に外へ出ると1行へ戻る', async () => {
      const user = userEvent.setup();
      render(<CalendarScreen />);
      expect(screen.queryByRole('combobox', { name: 'カレンダーで絞り込み' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText('開始日')).not.toBeInTheDocument();
      const search = screen.getByRole('textbox', { name: '予定を検索' });
      await user.click(search);
      expect(screen.getByRole('combobox', { name: 'カレンダーで絞り込み' })).toBeInTheDocument();
      expect(screen.getByLabelText('開始日')).toBeInTheDocument();
      // 条件欄へフォーカスを移しても閉じない。
      await user.selectOptions(screen.getByRole('combobox', { name: 'カレンダーで絞り込み' }), 'c1');
      expect(screen.getByLabelText('終了日')).toBeInTheDocument();
      // フォーカスが外へ出ても、条件が残る間は展開したまま。
      await user.click(document.body);
      expect(screen.getByLabelText('開始日')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: '条件を解除' }));
      expect(screen.getByLabelText('開始日')).toBeInTheDocument();
      await user.click(document.body);
      expect(screen.queryByLabelText('開始日')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '条件を解除' })).not.toBeInTheDocument();
    });
  });

  describe('initialEventId(ディープリンク calendar-app://event/{id} 由来)', () => {
    it('該当するローカル予定があれば編集シートを1回だけ開く', () => {
      render(<CalendarScreen initialEventId="e1" />);
      expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
    });

    it('該当する取り込み予定(source=google)があれば読み取り専用の詳細シートを開く', () => {
      evState.events = [{ ...sampleEvent, id: 'gx', source: 'google' }];
      render(<CalendarScreen initialEventId="gx" />);
      expect(screen.getByRole('dialog', { name: '予定の詳細' })).toBeInTheDocument();
    });

    it('ロック中(unlocked=false)はシークレット予定をディープリンク経由でも開けない(レビュー指摘)', () => {
      evState.events = [{ ...sampleEvent, isSecret: true }];
      render(<CalendarScreen initialEventId="e1" />);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('解除中(unlocked=true)ならシークレット予定もディープリンクで開ける', () => {
      secretState = { unlocked: true };
      evState.events = [{ ...sampleEvent, isSecret: true }];
      render(<CalendarScreen initialEventId="e1" />);
      expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
    });

    it('存在しない ID なら何も開かず静かにフォールバックする(エラー表示なし)', () => {
      render(<CalendarScreen initialEventId="not-found" />);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      // 通常の月ビューが変わらず表示される。
      expect(screen.getByRole('radio', { name: '月', checked: true })).toBeInTheDocument();
    });

    it('ev がロード中の間は開かず、ロード完了後に開く', () => {
      evState.loading = true;
      const { rerender } = render(<CalendarScreen initialEventId="e1" />);
      expect(screen.queryByRole('dialog', { name: '予定を編集' })).not.toBeInTheDocument();
      expect(navigateMock).not.toHaveBeenCalled();

      evState = { ...evState, loading: false };
      rerender(<CalendarScreen initialEventId="e1" />);
      expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
      expect(navigateMock).toHaveBeenCalledWith('/calendar', { replace: true });
    });

    it('cal がロード中の間は開かず、ロード完了後に開く(「不明なカレンダー」表示の防止)', () => {
      calState.loading = true;
      const { rerender } = render(<CalendarScreen initialEventId="e1" />);
      expect(screen.queryByRole('dialog', { name: '予定を編集' })).not.toBeInTheDocument();

      calState = { ...calState, loading: false };
      rerender(<CalendarScreen initialEventId="e1" />);
      expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
    });

    it('auth 解決前(cold launch, enabled=false)は開かず、解決後に開く', () => {
      authState = { state: 'loading' };
      const { rerender } = render(<CalendarScreen initialEventId="e1" />);
      expect(screen.queryByRole('dialog', { name: '予定を編集' })).not.toBeInTheDocument();

      authState = { state: 'guest' };
      rerender(<CalendarScreen initialEventId="e1" />);
      expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
    });

    it('initialEventId が別の値に変わったら、同じマウント内でも再度処理して切り替わる(ラッチの誤固定防止)', async () => {
      const user = userEvent.setup();
      const secondEvent = { ...sampleEvent, id: 'e2', title: '別の予定' };
      evState.events = [sampleEvent, secondEvent];
      const { rerender } = render(<CalendarScreen initialEventId="e1" />);
      expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
      expect(screen.getByLabelText('タイトル')).toHaveValue('会議アルファ');

      // 一旦閉じてから、別の予定への2件目のディープリンクを想定。
      await user.click(screen.getByRole('button', { name: '閉じる' }));
      rerender(<CalendarScreen initialEventId="e2" />);
      expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
      expect(screen.getByLabelText('タイトル')).toHaveValue('別の予定');
    });

    it('同じ予定でも requestKey が変われば、閉じた後に再度開いてクエリを消費する', async () => {
      const user = userEvent.setup();
      const { rerender } = render(
        <CalendarScreen initialEventId="e1" initialRequestKey="event-request-1" />,
      );
      expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
      expect(navigateMock).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('button', { name: '閉じる' }));
      rerender(
        <CalendarScreen initialEventId="e1" initialRequestKey="event-request-2" />,
      );

      expect(screen.getByRole('dialog', { name: '予定を編集' })).toBeInTheDocument();
      expect(navigateMock).toHaveBeenCalledTimes(2);
      expect(navigateMock).toHaveBeenLastCalledWith('/calendar', { replace: true });
    });
  });

  describe('initialCreateDate(ウィジェット calendar-app://create/{date} 由来)', () => {
    it('ロード済みなら指定日をシードした新規入力を一度だけ開き、クエリを消費する', () => {
      const { rerender } = render(
        <CalendarScreen initialCreateDate="2026-12-25" initialRequestKey="request-1" />,
      );
      expect(screen.getByRole('dialog', { name: '予定を追加' })).toBeInTheDocument();
      expect(screen.getByLabelText('開始')).toHaveValue('2026-12-25T09:00');
      expect(navigateMock).toHaveBeenCalledWith('/calendar', { replace: true });

      rerender(<CalendarScreen initialCreateDate="2026-12-25" initialRequestKey="request-1" />);
      expect(screen.getAllByRole('dialog', { name: '予定を追加' })).toHaveLength(1);
      expect(navigateMock).toHaveBeenCalledTimes(1);
    });

    it('認証・データロード中はリンクを保持し、準備後に開く', () => {
      authState = { state: 'loading' };
      evState.loading = true;
      calState.loading = true;
      const { rerender } = render(
        <CalendarScreen initialCreateDate="2026-12-25" initialRequestKey="request-2" />,
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(navigateMock).not.toHaveBeenCalled();

      authState = { state: 'guest' };
      evState = { ...evState, loading: false };
      calState = { ...calState, loading: false };
      rerender(
        <CalendarScreen initialCreateDate="2026-12-25" initialRequestKey="request-2" />,
      );
      expect(screen.getByRole('dialog', { name: '予定を追加' })).toBeInTheDocument();
      expect(navigateMock).toHaveBeenCalledWith('/calendar', { replace: true });
    });

    it('同じ日付でも要求キーが変われば閉じた後に再度開ける', async () => {
      const user = userEvent.setup();
      const { rerender } = render(
        <CalendarScreen initialCreateDate="2026-12-25" initialRequestKey="request-3" />,
      );
      await user.click(screen.getByRole('button', { name: '閉じる' }));
      rerender(<CalendarScreen initialCreateDate="2026-12-25" initialRequestKey="request-4" />);
      expect(screen.getByRole('dialog', { name: '予定を追加' })).toBeInTheDocument();
      expect(navigateMock).toHaveBeenCalledTimes(2);
    });
  });
});

// 他のテストへ固定日付を持ち越さない。
afterEach(() => vi.useRealTimers());
