package jp.ryo.multicalendar.widget

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.glance.GlanceModifier
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import androidx.glance.action.Action
import androidx.glance.action.clickable
import jp.ryo.multicalendar.R
import kotlin.math.roundToInt

/** ホーム画面のぼかしに依存せず、テーマの薄色と反射でガラス面を描く。 */
internal fun widgetGlassTint(appearance: WidgetAppearance): Color =
    mixWidgetColor(appearance.backgroundColor, appearance.accentColor, 0.08f)

private fun mixWidgetColor(from: Color, to: Color, amount: Float): Color = Color(
    red = from.red * (1 - amount) + to.red * amount,
    green = from.green * (1 - amount) + to.green * amount,
    blue = from.blue * (1 - amount) + to.blue * amount,
)

/**
 * 背景面のグラデーション3点(左上・中央・右下)の不透明度。全テーマ共通で本人設定の透過度に従う。
 * 壁紙の明暗は分からず、ウィジェットの文字には影も付けられないため、透過100%でも面を30%残し(文字の保護面)、
 * テーマ色の面の上でテーマの文字色が読めるようにする。
 * アプリから外観を受け取っていない旧データでは従来の不透明寄りの面。
 */
internal fun widgetGlassFaceAlphas(appearance: WidgetAppearance): FloatArray {
    if (!appearance.glass) return floatArrayOf(0.96f, 0.94f, 0.96f)
    val face = 1f - WIDGET_GLASS_CLEAR_RANGE * appearance.glassTransparency.coerceIn(0f, 1f)
    // 光の当たる左上をわずかに厚く残し、面の向きを透明時にも伝える。
    return floatArrayOf((face + 0.05f).coerceAtMost(1f), face, (face + 0.02f).coerceAtMost(1f))
}

/** 透過100%で消える面の割合(残り30%は文字の保護面)。 */
internal const val WIDGET_GLASS_CLEAR_RANGE = 0.7f

/** 面の下側の陰影。透明になるほど壁紙を濁さないよう弱める。 */
internal fun widgetGlassBottomShade(appearance: WidgetAppearance): Float =
    if (appearance.glass) 0.08f * (1f - 0.5f * appearance.glassTransparency.coerceIn(0f, 1f)) else 0.10f

/**
 * ウィジェットのガラス表現の強さ。ホーム壁紙の実時間の屈折・ぼかしはRemoteViewsでは不可のため、
 * 「屈折の強さ」は縁の反射・内側の明暗・色分散へ、「透過度」の低さ(マット側)は面内の散乱光へ割り当てる。
 * 参考の丸い凸ガラスに合わせ、太い白枠ではなく、光の当たる右下だけ細く明るい線と内側の柔らかな明暗で厚みを出す。
 */
internal data class WidgetGlassOptics(
    /** 縁の線幅(dp)。細いまま、屈折が強いほどわずかに太る(1〜1.5dp)。 */
    val rimWidthDp: Float,
    /** 右下の縁の反射の白さ。 */
    val rimAlpha: Float,
    /** 縁の内側の柔らかな明部(厚みを通った光)の白さ。 */
    val sheenAlpha: Float,
    /** 縁の色分散の濃さ。屈折0では消える。 */
    val dispersionAlpha: Float,
    /** すりガラスの散乱光(面の内側に広がる淡い白)。透明側0、マット側で最大。 */
    val frostVeil: Float,
    /** 左上の縁の細い影と内側の暗部の濃さ。 */
    val shadeAlpha: Float,
    /**
     * マット面の表面の粗さ(細かな明暗の粒)の濃さ。透明側0、マット側で最大。
     * 壁紙はぼかせないため、Blenderのすりガラス板(粗さ0.5)の粒状の散乱を面の質感として描く。
     */
    val grainAlpha: Float = 0f,
)

private fun WidgetAppearance.rimStrength(): Float {
    val s = if (glassRefraction.isFinite()) glassRefraction.coerceIn(0f, 1f) else DEFAULT_WIDGET_GLASS_REFRACTION
    return s * (0.6f + 0.4f * s)
}

internal fun widgetGlassOptics(appearance: WidgetAppearance): WidgetGlassOptics {
    val refraction = appearance.rimStrength()
    val frost = 1f - appearance.glassTransparency.let { if (it.isFinite()) it.coerceIn(0f, 1f) else DEFAULT_WIDGET_GLASS_TRANSPARENCY }
    return WidgetGlassOptics(
        rimWidthDp = 1f + 0.5f * refraction,
        rimAlpha = 0.55f + 0.35f * refraction,
        sheenAlpha = 0.22f + 0.26f * refraction,
        dispersionAlpha = 0.42f * refraction,
        frostVeil = 0.18f * frost,
        shadeAlpha = 0.10f + 0.10f * refraction,
        grainAlpha = 0.16f * frost,
    )
}

/** OSの押下反応を使い、更新待ちの間も操作をすぐに伝える。 */
internal fun GlanceModifier.widgetClickable(action: Action, appearance: WidgetAppearance): GlanceModifier =
    clickable(action, rippleOverride = widgetRippleResource(appearance))

/** RemoteViewsで使える描画資産を、保存済みテーマのアクセント色に対応させる。 */
internal fun widgetRippleResource(appearance: WidgetAppearance): Int = when (appearance.accentColor.toArgb() and 0xffffff) {
    0x5cc4e6, 0x99c9ff -> R.drawable.widget_touch_feedback_dark
    0xa52c62, 0xa43459 -> R.drawable.widget_touch_feedback_sakura
    0x326c36, 0x116448 -> R.drawable.widget_touch_feedback_leaf
    0x086d9e, 0x62ebdd -> R.drawable.widget_touch_feedback_ocean
    0x7042a8, 0x643aa1 -> R.drawable.widget_touch_feedback_lavender
    0x0a6fa5, 0x006579 -> R.drawable.widget_touch_feedback_glass
    0x8a6110, 0xf2cb7c -> R.drawable.widget_touch_feedback_gold
    0x3f4754, 0x394b65 -> R.drawable.widget_touch_feedback_silver
    else -> R.drawable.widget_touch_feedback
}

internal fun widgetMetalLabelInk(metal: WidgetMetal): Color? = when (metal) {
    WidgetMetal.GOLD -> Color(0xFF2D160B)
    WidgetMetal.SILVER -> Color(0xFF182835)
    WidgetMetal.NONE -> null
}

/** 予定の色と文字の明暗を保ち、金属面の反射はボタンに絞る。 */
internal fun GlanceModifier.widgetAgendaLabel(eventColor: Color, filled: Boolean, appearance: WidgetAppearance): GlanceModifier {
    return when {
        appearance.metal != WidgetMetal.NONE -> background(widgetMetalFace(appearance.metal))
        filled -> background(eventColor)
        else -> this
    }
}

/** 細い文字には強い鏡面反射を重ねず、明るさを揃えた金属面を使う。 */
internal fun widgetMetalFace(metal: WidgetMetal): Color =
    if (metal == WidgetMetal.GOLD) Color(0xFFF0D598) else Color(0xFFD9DEE6)

internal val WidgetAppearance.controlInk: Color
    get() = widgetMetalLabelInk(metal) ?: accentColor

/** ラベルの配置とタップ領域を揃え、文字の拡大時も操作面の中央に置く。 */
@Composable
internal fun WidgetControl(symbol: String, modifier: GlanceModifier, appearance: WidgetAppearance,
                           action: Action, size: Float, font: WidgetAppearance = appearance) {
    Box(modifier = modifier.widgetControlBackground(appearance).widgetClickable(action, appearance),
        contentAlignment = Alignment.Center) {
        Text(symbol, maxLines = 1, style = TextStyle(fontSize = scaledSp(size, font),
            fontWeight = FontWeight.Bold, color = ColorProvider(appearance.controlInk)))
    }
}

/** 小さい操作面は中央の反射を抑えて、上縁と接地側に明暗を付ける。 */
@Composable
internal fun GlanceModifier.widgetControlBackground(appearance: WidgetAppearance): GlanceModifier {
    val image = remember(appearance) {
        val bitmap = Bitmap.createBitmap(96, 108, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val bounds = RectF(2f, 6f, 94f, 98f)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        val tones = widgetMetalTones(appearance.metal)
        val base = tones?.body ?: appearance.todayColor
        val colors = if (tones == null) {
            listOf(mixWidgetColor(base, Color.White, 0.12f), base, mixWidgetColor(base, appearance.backgroundColor, 0.35f))
        } else {
            listOf(tones.highlight, mixWidgetColor(base, tones.highlight, 0.55f), base,
                mixWidgetColor(base, tones.highlight, 0.76f), base)
        }
        paint.color = 0x24081726
        canvas.drawOval(RectF(3f, 11f, 93f, 104f), paint)
        paint.alpha = 255
        paint.shader = LinearGradient(35f, 5f, 60f, 100f, colors.map { it.toArgb() }.toIntArray(), null, Shader.TileMode.CLAMP)
        canvas.drawOval(bounds, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 2.5f
        paint.shader = LinearGradient(45f, 6f, 55f, 98f, 0xABFFFFFF.toInt(), 0x36071525, Shader.TileMode.CLAMP)
        canvas.drawOval(bounds, paint)
        bitmap
    }
    return background(ImageProvider(image))
}

@Composable
internal fun GlanceModifier.widgetGlassBackground(appearance: WidgetAppearance): GlanceModifier {
    val size = LocalSize.current
    val density = minOf(LocalContext.current.resources.displayMetrics.density, 2f,
        512f / maxOf(size.width.value, size.height.value).coerceAtLeast(1f))
    val bitmap = remember(size, density, appearance) {
        // RemoteViewsの画像転送量を抑え、リサイズ時にも縁の太さを保つ。
        val width = (size.width.value * density).roundToInt().coerceIn(1, 1200)
        val height = (size.height.value * density).roundToInt().coerceIn(1, 1200)
        val image = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(image)
        val bounds = RectF(0.5f * density, 0.5f * density, width - 0.5f * density, height - 0.5f * density)
        val radius = minOf(22f * density, minOf(width, height) / 4f)
        val tint = widgetGlassTint(appearance)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        val faceAlphas = widgetGlassFaceAlphas(appearance)
        paint.shader = LinearGradient(0f, 0f, width.toFloat(), height.toFloat(),
            intArrayOf(mixWidgetColor(tint, Color.White, 0.14f).copy(alpha = faceAlphas[0]).toArgb(),
                tint.copy(alpha = faceAlphas[1]).toArgb(),
                mixWidgetColor(tint, appearance.accentColor, 0.05f).copy(alpha = faceAlphas[2]).toArgb()),
            floatArrayOf(0f, 0.42f, 1f), Shader.TileMode.CLAMP)
        canvas.drawRoundRect(bounds, radius, radius, paint)
        if (appearance.glass) {
            drawGlassLayers(canvas, bounds, radius, width, height, density, appearance)
        } else {
            // 外観未受信(旧データ)の従来面: 下側を沈め、細い1本の縁だけを描く。
            paint.shader = LinearGradient(0f, 0f, 0f, height.toFloat(),
                intArrayOf(Color.Transparent.toArgb(), Color.Transparent.toArgb(),
                    Color.Black.copy(alpha = widgetGlassBottomShade(appearance)).toArgb()),
                floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP)
            canvas.drawRoundRect(bounds, radius, radius, paint)
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = density
            paint.shader = LinearGradient(0f, 0f, width.toFloat(), height.toFloat(),
                Color.White.copy(alpha = 0.62f).toArgb(),
                appearance.accentColor.copy(alpha = 0.22f).toArgb(), Shader.TileMode.CLAMP)
            canvas.drawRoundRect(bounds, radius, radius, paint)
        }
        image
    }
    return background(ImageProvider(bitmap))
}

/**
 * ガラスの描画済みの層(全テーマ共通、テーマ色で着色)。ホーム壁紙をリアルタイムにぼかす・曲げることは
 * OS制限で不可のため、面・散乱光・縁の明暗・色分散を一度だけ描く近似。
 * 縁: 右下は細く明るい反射、左上は細い影。内側: 右下の縁沿いに柔らかな明部、左上の内側に暗部(丸みと厚み)。
 * 均一な白枠・二重線・ネオン色の内側線は使わない。
 */
private fun drawGlassLayers(canvas: Canvas, bounds: RectF, radius: Float, width: Int, height: Int, density: Float, appearance: WidgetAppearance) {
    val optics = widgetGlassOptics(appearance)
    val w = width.toFloat()
    val h = height.toFloat()
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val shadeColor = mixWidgetColor(appearance.primaryTextColor, Color.Black, 0.4f)
    if (optics.frostVeil > 0.005f) {
        // すりガラスの散乱: 左上から中央へ淡く広がる白(壁紙はぼかせないため、光の拡散だけを描く)。
        paint.shader = android.graphics.RadialGradient(w * 0.3f, h * 0.2f, maxOf(w, h) * 0.85f,
            intArrayOf(Color.White.copy(alpha = optics.frostVeil).toArgb(), Color.White.copy(alpha = optics.frostVeil * 0.45f).toArgb()),
            null, Shader.TileMode.CLAMP)
        canvas.drawRoundRect(bounds, radius, radius, paint)
    }
    if (optics.grainAlpha > 0.005f) {
        // すりガラスの表面の粗さ: 固定の粒模様を繰り返して面に重ねる(毎回同じ模様・軽量)。
        paint.shader = BitmapShader(widgetGrainTile(density), Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)
        paint.alpha = (90 * optics.grainAlpha).roundToInt().coerceIn(0, 255)
        canvas.drawRoundRect(bounds, radius, radius, paint)
        paint.alpha = 255
    }
    // 面の下側をわずかに沈める(接地側)。
    paint.shader = LinearGradient(0f, 0f, 0f, h,
        intArrayOf(Color.Transparent.toArgb(), Color.Transparent.toArgb(), shadeColor.copy(alpha = widgetGlassBottomShade(appearance)).toArgb()),
        floatArrayOf(0f, 0.6f, 1f), Shader.TileMode.CLAMP)
    canvas.drawRoundRect(bounds, radius, radius, paint)
    paint.shader = null
    if (minOf(width, height) > 14f * density) {
        // 内側の柔らかな明暗。面の形で切り抜き、太い線をぼかして縁沿いの光と陰だけを残す。
        val save = canvas.save()
        canvas.clipPath(Path().apply { addRoundRect(bounds, radius, radius, Path.Direction.CW) })
        val glow = Paint(Paint.ANTI_ALIAS_FLAG)
        glow.style = Paint.Style.STROKE
        val spread = (3f + 11f * appearance.rimStrength()) * density
        glow.strokeWidth = spread
        glow.maskFilter = BlurMaskFilter(spread * 0.9f, BlurMaskFilter.Blur.NORMAL)
        // 右下へ向かって明るく(光が厚みを通って出る側)。
        glow.shader = LinearGradient(0f, 0f, w, h,
            intArrayOf(Color.Transparent.toArgb(), Color.Transparent.toArgb(), Color.White.copy(alpha = optics.sheenAlpha).toArgb()),
            floatArrayOf(0f, 0.5f, 1f), Shader.TileMode.CLAMP)
        canvas.drawRoundRect(bounds, radius, radius, glow)
        // 左上の内側へ淡い暗部。
        glow.shader = LinearGradient(0f, 0f, w, h,
            intArrayOf(shadeColor.copy(alpha = optics.shadeAlpha * 0.7f).toArgb(), Color.Transparent.toArgb(), Color.Transparent.toArgb()),
            floatArrayOf(0f, 0.45f, 1f), Shader.TileMode.CLAMP)
        canvas.drawRoundRect(bounds, radius, radius, glow)
        canvas.restoreToCount(save)
    }
    // 縁: 1本の細い線。左上は影色、中間は薄れ、右下は明るい反射。
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = optics.rimWidthDp * density
    val rim = RectF(bounds).apply { inset(paint.strokeWidth / 2f, paint.strokeWidth / 2f) }
    val rimRadius = (radius - paint.strokeWidth / 2f).coerceAtLeast(0f)
    paint.shader = LinearGradient(0f, 0f, w, h,
        intArrayOf(shadeColor.copy(alpha = optics.shadeAlpha).toArgb(),
            Color.White.copy(alpha = 0.12f).toArgb(),
            Color.White.copy(alpha = optics.rimAlpha * 0.5f).toArgb(),
            Color.White.copy(alpha = optics.rimAlpha).toArgb()),
        floatArrayOf(0f, 0.4f, 0.7f, 1f), Shader.TileMode.CLAMP)
    canvas.drawRoundRect(rim, rimRadius, rimRadius, paint)
    // 丸みの頂点(上縁)のごく細い映り込み。
    paint.strokeWidth = 0.6f * density
    paint.shader = LinearGradient(0f, 0f, w, 0f,
        intArrayOf(Color.Transparent.toArgb(), Color.White.copy(alpha = 0.35f).toArgb(), Color.Transparent.toArgb()),
        floatArrayOf(0.1f, 0.5f, 0.9f), Shader.TileMode.CLAMP)
    if (bounds.width() > 2f * radius) {
        canvas.drawLine(bounds.left + radius, bounds.top + 0.8f * density, bounds.right - radius, bounds.top + 0.8f * density, paint)
    }
    paint.shader = null
    if (appearance.metal != WidgetMetal.NONE) {
        drawMetalLayers(canvas, bounds, radius, width, height, density, appearance)
        return
    }
    if (optics.dispersionAlpha > 0.01f && width > 40f * density && height > 24f * density) {
        // 上下の縁の中央だけに細い色分散(赤→黄→緑→青)。屈折の強さに比例し、描画は一度だけ。
        val streak = Paint(Paint.ANTI_ALIAS_FLAG)
        streak.style = Paint.Style.STROKE
        streak.strokeWidth = 0.9f * density
        val a = optics.dispersionAlpha
        val colors = intArrayOf(Color.Transparent.toArgb(), Color(0xFFff6b6b).copy(alpha = a).toArgb(),
            Color(0xFFffd84a).copy(alpha = a).toArgb(), Color(0xFF5be3a0).copy(alpha = a * 0.9f).toArgb(),
            Color(0xFF6bb8ff).copy(alpha = a * 0.75f).toArgb(), Color.Transparent.toArgb())
        val stops = floatArrayOf(0f, 0.2f, 0.4f, 0.6f, 0.8f, 1f)
        val inset = optics.rimWidthDp * density
        val topY = bounds.top + inset
        streak.shader = LinearGradient(w * 0.40f, 0f, w * 0.66f, 0f, colors, stops, Shader.TileMode.CLAMP)
        canvas.drawLine(w * 0.40f, topY, w * 0.66f, topY, streak)
        val bottomY = bounds.bottom - inset
        streak.shader = LinearGradient(w * 0.62f, 0f, w * 0.36f, 0f, colors, stops, Shader.TileMode.CLAMP)
        canvas.drawLine(w * 0.36f, bottomY, w * 0.62f, bottomY, streak)
    }
}

/** 粒模様の一片(48dp角)。固定の擬似乱数で白と影の点を置き、どの描画でも同じ模様にする。 */
private fun widgetGrainTile(density: Float): Bitmap {
    val size = (48f * density).roundToInt().coerceIn(16, 256)
    val tile = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(tile)
    val dot = Paint(Paint.ANTI_ALIAS_FLAG)
    var seed = 0x2F6E2B1
    val r = 0.55f * density
    repeat((size * size) / (9f * density * density).roundToInt().coerceAtLeast(1)) {
        seed = seed * 1103515245 + 12345
        val x = ((seed ushr 8) and 0xffff) / 65535f * size
        seed = seed * 1103515245 + 12345
        val y = ((seed ushr 8) and 0xffff) / 65535f * size
        // 明るい粒(光の散乱)を多め、暗い粒(影)を少なめにして面の明るさを保つ。
        dot.color = if (((seed ushr 4) and 3) == 0) Color.Black.copy(alpha = 0.55f).toArgb() else Color.White.toArgb()
        canvas.drawCircle(x, y, r, dot)
    }
    return tile
}

/** 金属の明暗(Blenderの磨いた金/銀の板を同じ固定照明で描いた比較に基づく近似)。 */
internal data class WidgetMetalTones(val highlight: Color, val body: Color, val deep: Color)

internal fun widgetMetalTones(metal: WidgetMetal): WidgetMetalTones? = when (metal) {
    // 白寄りの反射 / 温かい黄金色の明部 / 黒っぽいブロンズの陰。
    WidgetMetal.GOLD -> WidgetMetalTones(Color(0xFFFFF1D2), Color(0xFFD6A23E), Color(0xFF52340E))
    // 白 / 明るいグレー / チャコール(無彩色)。
    WidgetMetal.SILVER -> WidgetMetalTones(Color(0xFFFFFFFF), Color(0xFFBABFC7), Color(0xFF3A3F48))
    WidgetMetal.NONE -> null
}

/**
 * 磨いた金属の面と面取り。面が透明(透過100)でも縁の面取りに材質を残す。
 * 面: 左上と右下の面光源の間に暗部を置く(透過が上がるほど弱める)。
 * 面取り: 左上は暗い段差、右下は材質色→白寄りの反射の幅のある照り返し。虹色の分散は描かない。
 */
private fun drawMetalLayers(canvas: Canvas, bounds: RectF, radius: Float, width: Int, height: Int, density: Float, appearance: WidgetAppearance) {
    val tones = widgetMetalTones(appearance.metal) ?: return
    val w = width.toFloat()
    val h = height.toFloat()
    val face = 1f - appearance.glassTransparency.let { if (it.isFinite()) it.coerceIn(0f, 1f) else DEFAULT_WIDGET_GLASS_TRANSPARENCY }
    val refraction = appearance.rimStrength()
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    // 明部と暗部の境を絞って照明の輪郭を出す。中央の文字にかかる濃さは控えめにする。
    paint.shader = LinearGradient(0f, 0f, w * 0.18f, h,
        intArrayOf(tones.highlight.copy(alpha = 0.04f + 0.12f * face).toArgb(),
            tones.body.copy(alpha = 0.06f + 0.10f * face).toArgb(),
            tones.deep.copy(alpha = 0.12f * face).toArgb(),
            Color.Transparent.toArgb(),
            tones.deep.copy(alpha = 0.14f * face).toArgb(),
            tones.highlight.copy(alpha = 0.04f + 0.12f * face).toArgb()),
        floatArrayOf(0f, 0.105f, 0.145f, 0.62f, 0.86f, 1f), Shader.TileMode.CLAMP)
    canvas.drawRoundRect(bounds, radius, radius, paint)
    paint.shader = null
    if (minOf(width, height) <= 14f * density) return
    val save = canvas.save()
    canvas.clipPath(Path().apply { addRoundRect(bounds, radius, radius, Path.Direction.CW) })
    val bevel = Paint(Paint.ANTI_ALIAS_FLAG)
    bevel.style = Paint.Style.STROKE
    val spread = (4f + 12f * refraction) * density
    bevel.strokeWidth = spread
    bevel.maskFilter = BlurMaskFilter(spread * 0.8f, BlurMaskFilter.Blur.NORMAL)
    // 面取りの陰(左上)と照り返し(右下)。透過に関係なく縁に材質を残す。
    bevel.shader = LinearGradient(0f, 0f, w, h,
        intArrayOf(tones.deep.copy(alpha = 0.55f).toArgb(),
            tones.body.copy(alpha = 0.30f).toArgb(),
            tones.body.copy(alpha = 0.45f).toArgb(),
            tones.highlight.copy(alpha = 0.85f).toArgb()),
        floatArrayOf(0f, 0.35f, 0.7f, 1f), Shader.TileMode.CLAMP)
    canvas.drawRoundRect(bounds, radius, radius, bevel)
    canvas.restoreToCount(save)
    // 外縁: 材質色の細い縁(白枠にしない)。
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = (1f + 0.5f * refraction) * density
    val rim = RectF(bounds).apply { inset(paint.strokeWidth / 2f, paint.strokeWidth / 2f) }
    val rimRadius = (radius - paint.strokeWidth / 2f).coerceAtLeast(0f)
    paint.shader = LinearGradient(0f, 0f, w, h,
        intArrayOf(tones.highlight.toArgb(), tones.body.toArgb(), tones.deep.toArgb(),
            tones.deep.toArgb(), tones.highlight.toArgb(), tones.body.toArgb()),
        floatArrayOf(0f, 0.19f, 0.34f, 0.62f, 0.88f, 1f), Shader.TileMode.CLAMP)
    canvas.drawRoundRect(rim, rimRadius, rimRadius, paint)
}
