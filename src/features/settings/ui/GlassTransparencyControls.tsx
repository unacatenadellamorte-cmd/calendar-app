import { useId } from 'react';
import { t } from '@/i18n';
import { canRefractBackdrop } from '@/features/settings/model/glassRefraction';
import {
  GLASS_TRANSPARENCY_MAX,
  GLASS_TRANSPARENCY_MIN,
  useGlassTransparency,
} from '@/features/settings/model/glassAppearance';

interface SliderProps {
  label: string;
  ends?: readonly [string, string];
  value: number;
  onChange: (next: number) => void;
  /** 表示単位。屈折の強さは物理量ではないので%を付けない。 */
  unit?: '%' | '';
}

/** 0〜100のスライダー。ラベル・現在値・キーボード操作(矢印/PageUp/Home/End)を備える。 */
function TransparencySlider({ label, ends, value, onChange, unit = '%' }: SliderProps) {
  const id = useId();
  const text = `${value}${unit}`;
  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-body text-ink-primary">
          {label}
        </label>
        <output htmlFor={id} className="text-body font-semibold tabular-nums text-ink-primary" aria-hidden="true">
          {text}
        </output>
      </div>
      <input
        id={id}
        type="range"
        className="glass-transparency-slider mt-1"
        min={GLASS_TRANSPARENCY_MIN}
        max={GLASS_TRANSPARENCY_MAX}
        step={1}
        value={value}
        aria-valuetext={text}
        aria-describedby={ends ? id + '-ends' : undefined}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      {ends && (
        <div id={id + '-ends'} className="flex justify-between gap-2 text-meta text-ink-secondary">
          <span>{ends[0]}</span><span>{ends[1]}</span>
        </div>
      )}
    </div>
  );
}

/** 全テーマ共通のガラス設定(アプリ/ウィジェットのガラス濃度・屈折の強さ)。テーマ色がガラスの着色になる。 */
export function GlassTransparencyControls({ showMetalGloss = false }: { showMetalGloss?: boolean }) {
  const { appTransparency, widgetTransparency, setAppTransparency, setWidgetTransparency, refraction, setRefraction, metalGloss, setMetalGloss } =
    useGlassTransparency();
  const refracts = canRefractBackdrop();
  return (
    <div
      className="mt-3 rounded-md border border-border-hairline bg-surface-raised"
      data-testid="glass-transparency-controls"
    >
      <TransparencySlider
        label={t('アプリのガラス濃度')}
        ends={[t('透明'), t('すりガラス')]}
        value={100 - appTransparency}
        onChange={(density) => setAppTransparency(100 - density)}
      />
      <div className="border-t border-border-hairline">
        <TransparencySlider
          label={t('ウィジェットのガラス濃度')}
          ends={[t('薄い'), t('濃い')]}
          value={100 - widgetTransparency}
          onChange={(density) => setWidgetTransparency(100 - density)}
        />
      </div>
      <div className="border-t border-border-hairline">
        <TransparencySlider label={t('屈折の強さ')} ends={[t('屈折なし'), t('強い')]} value={refraction} onChange={setRefraction} unit="" />
      </div>
      {showMetalGloss && (
        <div className="border-t border-border-hairline">
          <TransparencySlider label={t('アプリの光沢')} value={metalGloss} onChange={setMetalGloss} />
        </div>
      )}
      <p className="border-t border-border-hairline px-4 py-3 text-meta text-ink-secondary">
        {t('アプリの濃度は0%で透明、100%ですりガラスになります。')}
        {' '}
        {refracts ? t('屈折を強めると背景が縁で大きく曲がります。ウィジェットでは縁の反射が変わります。') : (
          t('この端末ではアプリとウィジェットの縁の反射だけが変わります。')
        )}
      </p>
    </div>
  );
}
