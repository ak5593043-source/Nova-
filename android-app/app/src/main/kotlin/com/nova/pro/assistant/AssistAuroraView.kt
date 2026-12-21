package com.nova.pro.assistant

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.SweepGradient
import android.util.AttributeSet
import android.view.View
import android.view.animation.LinearInterpolator
import android.widget.FrameLayout
import kotlin.math.cos
import kotlin.math.sin

/**
 * Hardware-accelerated soft bottom-edge ambient aurora haze strictly behind the bottom pill.
 * Zero harsh lines or full-screen borders; automatically softens for Light Mode.
 */
class AssistAuroraView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var phaseRad = 0f
    private var targetLevel = 0.18f
    private var smoothLevel = 0.18f
    private var isProcessing = false
    private var isLightMode = false

    private val bloomPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val shadeMatrix = Matrix()

    private var palette = intArrayOf(
        Color.parseColor("#4285F4"),
        Color.parseColor("#06B6D4"),
        Color.parseColor("#8B5CF6"),
        Color.parseColor("#EC4899"),
        Color.parseColor("#38BDF8")
    )

    private val animator = ValueAnimator.ofFloat(0f, (Math.PI * 2.0).toFloat()).apply {
        duration = 7600L
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            val v = it.animatedValue as Float
            phaseRad = if (isProcessing) v * 2.0f else v
            smoothLevel += (targetLevel - smoothLevel) * 0.14f
            invalidate()
        }
    }

    fun setDynamicPalette(colors: IntArray) {
        if (colors.size >= 3) {
            palette = colors
            invalidate()
        }
    }

    fun setLightMode(light: Boolean) {
        isLightMode = light
        invalidate()
    }

    fun setVoiceLevel(level: Float) {
        targetLevel = level.coerceIn(0.12f, 1.0f)
    }

    fun setProcessingMode(active: Boolean) {
        isProcessing = active
        if (active) targetLevel = 0.56f
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (!animator.isStarted) animator.start()
    }

    override fun onDetachedFromWindow() {
        animator.cancel()
        super.onDetachedFromWindow()
    }

    private fun withAlpha(color: Int, alpha: Int): Int {
        return Color.argb(
            alpha.coerceIn(0, 255),
            Color.red(color),
            Color.green(color),
            Color.blue(color)
        )
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val modeScale = if (isLightMode) 0.58f else 0.88f
        val intensity = ((0.64f + smoothLevel * 0.42f) * modeScale).coerceIn(0.32f, 1.05f)
        val c0 = palette[0 % palette.size]
        val c1 = palette[1 % palette.size]
        val c2 = palette[2 % palette.size]
        val c3 = palette[3 % palette.size]

        val centers = floatArrayOf(
            w * (0.20f + 0.06f * sin(phaseRad)),
            w * (0.44f + 0.07f * cos(phaseRad * 1.1f)),
            w * (0.68f + 0.06f * sin(phaseRad * 0.9f + 1.4f)),
            w * (0.85f + 0.05f * cos(phaseRad * 1.2f + 2.2f))
        )
        val bloomColors = intArrayOf(c0, c1, c2, c3)
        val baseAlphas = intArrayOf(115, 128, 120, 105)
        val radiiX = floatArrayOf(w * 0.44f, w * 0.46f, w * 0.44f, w * 0.40f)
        val baseCy = h * (0.97f - smoothLevel * 0.08f)

        for (i in 0..3) {
            val rx = radiiX[i] * (0.92f + smoothLevel * 0.14f)
            val ry = h * (0.62f + smoothLevel * 0.18f)
            val cx = centers[i]
            val cy = baseCy - (i % 2) * h * 0.04f * sin(phaseRad + i)
            val a = (baseAlphas[i] * intensity).toInt().coerceIn(0, 175)
            val col = bloomColors[i]

            val radial = RadialGradient(
                cx,
                cy,
                rx.coerceAtLeast(1f),
                intArrayOf(
                    withAlpha(col, a),
                    withAlpha(col, (a * 0.42f).toInt()),
                    withAlpha(col, 0)
                ),
                floatArrayOf(0f, 0.50f, 1f),
                Shader.TileMode.CLAMP
            )
            shadeMatrix.reset()
            shadeMatrix.setScale(1f, (ry / rx).coerceAtLeast(0.24f), cx, cy)
            radial.setLocalMatrix(shadeMatrix)
            bloomPaint.shader = radial
            canvas.drawRect(0f, 0f, w, h, bloomPaint)
        }
    }
}

/**
 * Self-contained pill container that paints a silky rotating iridescent rim STRICTLY
 * along its own exact measured bounds inside dispatchDraw().
 * Mathematically impossible to stretch full-screen or draw stray lines over the display.
 */
class GeminiPillBorderLayout @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : FrameLayout(context, attrs, defStyleAttr) {

    private var angleDeg = 0f
    private var targetLevel = 0.18f
    private var smoothLevel = 0.18f
    private var isProcessing = false
    private var isLightMode = false
    private var maxCornerRadiusPx = 0f

    private val rect = RectF()
    private val mat = Matrix()
    private val haloPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private var sweepShader: SweepGradient? = null

    private var palette = intArrayOf(
        Color.parseColor("#4285F4"),
        Color.parseColor("#38BDF8"),
        Color.parseColor("#8B5CF6"),
        Color.parseColor("#EC4899"),
        Color.parseColor("#4285F4")
    )

    private val animator = ValueAnimator.ofFloat(0f, 360f).apply {
        duration = 5600L
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            val v = it.animatedValue as Float
            angleDeg = if (isProcessing) (v * 2.2f) % 360f else v
            smoothLevel += (targetLevel - smoothLevel) * 0.16f
            invalidate()
        }
    }

    init {
        setWillNotDraw(false)
    }

    fun setDynamicPalette(colors: IntArray) {
        if (colors.size >= 2) {
            palette = if (colors.first() == colors.last()) colors else colors + colors.first()
            sweepShader = null
            invalidate()
        }
    }

    fun setLightMode(light: Boolean) {
        isLightMode = light
        invalidate()
    }

    fun setMaxCornerRadius(px: Float) {
        maxCornerRadiusPx = px.coerceAtLeast(0f)
        invalidate()
    }

    fun setVoiceLevel(level: Float) {
        targetLevel = level.coerceIn(0.12f, 1.0f)
    }

    fun setProcessingMode(active: Boolean) {
        isProcessing = active
        if (active) targetLevel = 0.62f
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        sweepShader = null
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (!animator.isStarted) animator.start()
    }

    override fun onDetachedFromWindow() {
        animator.cancel()
        super.onDetachedFromWindow()
    }

    override fun dispatchDraw(canvas: Canvas) {
        super.dispatchDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val d = resources.displayMetrics.density
        val inset = 2.0f * d
        rect.set(inset, inset, w - inset, h - inset)
        val naturalR = rect.height() * 0.5f
        val r = if (maxCornerRadiusPx > 0f) minOf(naturalR, maxCornerRadiusPx) else naturalR

        val cx = w * 0.5f
        val cy = h * 0.5f
        val sh = sweepShader ?: SweepGradient(cx, cy, palette, null).also { sweepShader = it }
        mat.setRotate(angleDeg, cx, cy)
        sh.setLocalMatrix(mat)

        haloPaint.shader = sh
        haloPaint.strokeWidth = (3.4f + smoothLevel * 2.2f) * d
        val baseHalo = if (isLightMode) 48 else 62
        haloPaint.alpha = (baseHalo + (smoothLevel * 48f).toInt()).coerceIn(36, 120)
        canvas.drawRoundRect(rect, r, r, haloPaint)

        rimPaint.shader = sh
        rimPaint.strokeWidth = if (isLightMode) 1.55f * d else 1.4f * d
        rimPaint.alpha = if (isLightMode) 220 else 235
        canvas.drawRoundRect(rect, r, r, rimPaint)
    }
}

/**
 * Safe legacy rim view with explicit WRAP_CONTENT-safe onMeasure so it can never blow up to full screen.
 */
class GeminiPillRimView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val w = if (MeasureSpec.getMode(widthMeasureSpec) == MeasureSpec.EXACTLY) {
            MeasureSpec.getSize(widthMeasureSpec)
        } else 0
        val h = if (MeasureSpec.getMode(heightMeasureSpec) == MeasureSpec.EXACTLY) {
            MeasureSpec.getSize(heightMeasureSpec)
        } else 0
        setMeasuredDimension(w, h)
    }
}

/**
 * Smooth 4-point Gemini sparkle + mini companion sparkle with animated gradient sheen.
 */
class GeminiSparkleView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var pulse = 0f
    private var isActive = false
    private val mainPath = Path()
    private val miniPath = Path()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private var shader: LinearGradient? = null

    private var cStart = Color.parseColor("#4285F4")
    private var cMid = Color.parseColor("#8B5CF6")
    private var cEnd = Color.parseColor("#EC4899")

    private val animator = ValueAnimator.ofFloat(0f, (Math.PI * 2.0).toFloat()).apply {
        duration = 2800L
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            pulse = it.animatedValue as Float
            invalidate()
        }
    }

    fun setPalette(colors: IntArray) {
        if (colors.size >= 3) {
            cStart = colors[0]
            cMid = colors[1]
            cEnd = colors[2]
            shader = null
            invalidate()
        }
    }

    fun setActive(active: Boolean) {
        isActive = active
        invalidate()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        shader = null
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (!animator.isStarted) animator.start()
    }

    override fun onDetachedFromWindow() {
        animator.cancel()
        super.onDetachedFromWindow()
    }

    private fun buildFourPointStar(path: Path, cx: Float, cy: Float, radius: Float) {
        val inner = radius * 0.22f
        path.reset()
        path.moveTo(cx, cy - radius)
        path.cubicTo(cx + inner * 0.3f, cy - inner, cx + inner, cy - inner * 0.3f, cx + radius, cy)
        path.cubicTo(cx + inner, cy + inner * 0.3f, cx + inner * 0.3f, cy + inner, cx, cy + radius)
        path.cubicTo(cx - inner * 0.3f, cy + inner, cx - inner, cy + inner * 0.3f, cx - radius, cy)
        path.cubicTo(cx - inner, cy - inner * 0.3f, cx - inner * 0.3f, cy - inner, cx, cy - radius)
        path.close()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val grad = shader ?: LinearGradient(
            0f, 0f, w, h,
            intArrayOf(cStart, cMid, cEnd),
            floatArrayOf(0f, 0.55f, 1f),
            Shader.TileMode.CLAMP
        ).also { shader = it }
        paint.shader = grad

        val scale = if (isActive) 1.0f + 0.08f * sin(pulse * 1.8f) else 0.96f + 0.04f * sin(pulse)
        val rot = if (isActive) 10f * sin(pulse * 1.2f) else 4f * sin(pulse * 0.6f)

        canvas.save()
        canvas.translate(w * 0.44f, h * 0.48f)
        canvas.rotate(rot)
        canvas.scale(scale, scale)
        buildFourPointStar(mainPath, 0f, 0f, minOf(w, h) * 0.40f)
        canvas.drawPath(mainPath, paint)
        canvas.restore()

        val miniScale = 0.85f + 0.18f * cos(pulse * 1.5f)
        canvas.save()
        canvas.translate(w * 0.78f, h * 0.74f)
        canvas.scale(miniScale, miniScale)
        buildFourPointStar(miniPath, 0f, 0f, minOf(w, h) * 0.16f)
        canvas.drawPath(miniPath, paint)
        canvas.restore()
    }
}

/**
 * Clean iconic Google-style 4-color Microphone icon (Blue capsule, Red/Yellow arc, Green stem).
 * Shifts to crisp solid white on blue circle while actively listening.
 */
class GoogleMicIconView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var activeListening = false
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val arcRect = RectF()
    private val capsuleRect = RectF()

    fun setListening(listening: Boolean) {
        if (activeListening != listening) {
            activeListening = listening
            invalidate()
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val s = minOf(w, h)
        val cx = w * 0.5f
        val cy = h * 0.5f
        val stroke = s * 0.082f

        // 1. Mic capsule body
        val capW = s * 0.24f
        val capTop = cy - s * 0.30f
        val capBottom = cy + s * 0.06f
        capsuleRect.set(cx - capW * 0.5f, capTop, cx + capW * 0.5f, capBottom)
        paint.style = Paint.Style.FILL
        paint.color = if (activeListening) Color.WHITE else Color.parseColor("#4285F4")
        canvas.drawRoundRect(capsuleRect, capW * 0.5f, capW * 0.5f, paint)

        // 2. Cradle U-arc (Google Yellow left-bottom, Google Red right-bottom)
        val arcRx = s * 0.22f
        val arcRy = s * 0.20f
        arcRect.set(cx - arcRx, cy - s * 0.14f, cx + arcRx, cy + s * 0.18f)
        paint.style = Paint.Style.STROKE
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeWidth = stroke
        if (activeListening) {
            paint.color = Color.WHITE
            canvas.drawArc(arcRect, 0f, 180f, false, paint)
        } else {
            paint.color = Color.parseColor("#FBBC05")
            canvas.drawArc(arcRect, 118f, 62f, false, paint)
            paint.color = Color.parseColor("#EA4335")
            canvas.drawArc(arcRect, 0f, 120f, false, paint)
        }

        // 3. Green vertical stem & horizontal base
        val stemTop = cy + s * 0.18f
        val stemBottom = cy + s * 0.32f
        paint.color = if (activeListening) Color.WHITE else Color.parseColor("#34A853")
        canvas.drawLine(cx, stemTop, cx, stemBottom, paint)
        canvas.drawLine(cx - s * 0.12f, stemBottom, cx + s * 0.12f, stemBottom, paint)
    }
}

/**
 * Clean WhatsApp / Android style Screen Share icon:
 * Rounded device/display frame with a crisp curved outward share arrow inside.
 */
class ScreenShareIconView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var iconColor = Color.parseColor("#E2E8F0")
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val frameRect = RectF()
    private val arrowPath = Path()

    fun setIconColor(color: Int) {
        iconColor = color
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val s = minOf(w, h)
        val cx = w * 0.5f
        val cy = h * 0.5f
        val stroke = s * 0.08f
        paint.color = iconColor
        paint.strokeWidth = stroke

        // Display screen rounded rectangle
        val fw = s * 0.54f
        val fh = s * 0.42f
        frameRect.set(cx - fw * 0.5f, cy - fh * 0.5f - s * 0.02f, cx + fw * 0.5f, cy + fh * 0.5f - s * 0.02f)
        canvas.drawRoundRect(frameRect, s * 0.09f, s * 0.09f, paint)

        // Subtle stand line under display
        val standY = frameRect.bottom + s * 0.10f
        canvas.drawLine(cx - s * 0.16f, standY, cx + s * 0.16f, standY, paint)

        // Curved outward screen-share arrow inside frame (WhatsApp style)
        arrowPath.reset()
        arrowPath.moveTo(cx - s * 0.12f, frameRect.centerY() + s * 0.09f)
        arrowPath.quadTo(
            cx - s * 0.09f,
            frameRect.centerY() - s * 0.05f,
            cx + s * 0.10f,
            frameRect.centerY() - s * 0.04f
        )
        canvas.drawPath(arrowPath, paint)

        // Arrowhead pointing up-right
        val ax = cx + s * 0.11f
        val ay = frameRect.centerY() - s * 0.04f
        canvas.drawLine(ax - s * 0.07f, ay - s * 0.07f, ax, ay, paint)
        canvas.drawLine(ax - s * 0.07f, ay + s * 0.07f, ax, ay, paint)
    }
}

/**
 * Clean minimal 1-tap Full App expand icon (open-in-full rounded frame + diagonal arrow).
 */
class FullAppIconView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var iconColor = Color.parseColor("#E2E8F0")
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val boxPath = Path()

    fun setIconColor(color: Int) {
        iconColor = color
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val s = minOf(w, h)
        val cx = w * 0.5f
        val cy = h * 0.5f
        val r = s * 0.24f
        paint.color = iconColor
        paint.strokeWidth = s * 0.082f

        // Open rounded L-box on left & bottom (classic open-full-app glyph)
        boxPath.reset()
        boxPath.moveTo(cx - r * 0.05f, cy - r)
        boxPath.lineTo(cx - r * 0.7f, cy - r)
        boxPath.quadTo(cx - r, cy - r, cx - r, cy - r * 0.7f)
        boxPath.lineTo(cx - r, cy + r * 0.7f)
        boxPath.quadTo(cx - r, cy + r, cx - r * 0.7f, cy + r)
        boxPath.lineTo(cx + r * 0.7f, cy + r)
        boxPath.quadTo(cx + r, cy + r, cx + r, cy + r * 0.7f)
        boxPath.lineTo(cx + r, cy + r * 0.05f)
        canvas.drawPath(boxPath, paint)

        // Diagonal outward arrow to top-right
        val tipX = cx + r * 1.05f
        val tipY = cy - r * 1.05f
        canvas.drawLine(cx - r * 0.15f, cy + r * 0.15f, tipX, tipY, paint)
        canvas.drawLine(tipX - r * 0.65f, tipY, tipX, tipY, paint)
        canvas.drawLine(tipX, tipY + r * 0.65f, tipX, tipY, paint)
    }
}

/**
 * Crisp balanced vector Close (X) icon adapting to dark/light mode.
 */
class CloseIconView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var iconColor = Color.parseColor("#CBD5E1")
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }

    fun setIconColor(color: Int) {
        iconColor = color
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        val s = minOf(w, h)
        val cx = w * 0.5f
        val cy = h * 0.5f
        val r = s * 0.19f
        paint.color = iconColor
        paint.strokeWidth = s * 0.088f
        canvas.drawLine(cx - r, cy - r, cx + r, cy + r, paint)
        canvas.drawLine(cx + r, cy - r, cx - r, cy + r, paint)
    }
}

/**
 * Clean upward Send arrow icon for inline typed questions.
 */
class SendIconView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var iconColor = Color.WHITE
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    fun setIconColor(color: Int) {
        iconColor = color
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        val s = minOf(w, h)
        val cx = w * 0.5f
        val cy = h * 0.5f
        paint.color = iconColor
        paint.strokeWidth = s * 0.095f
        canvas.drawLine(cx, cy + s * 0.22f, cx, cy - s * 0.20f, paint)
        canvas.drawLine(cx - s * 0.18f, cy - s * 0.03f, cx, cy - s * 0.21f, paint)
        canvas.drawLine(cx + s * 0.18f, cy - s * 0.03f, cx, cy - s * 0.21f, paint)
    }
}
