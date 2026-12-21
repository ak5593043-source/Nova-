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
import kotlin.math.cos
import kotlin.math.sin

/**
 * Hardware-accelerated Google Gemini inspired bottom-edge ambient aurora haze.
 * Soft feathered radial light blooms drift smoothly behind the frosted obsidian pill
 * and breathe organically with live microphone amplitude (zero software-blur clipping/jank).
 */
class AssistAuroraView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var phaseRad = 0f
    private var targetLevel = 0.20f
    private var smoothLevel = 0.20f
    private var isProcessing = false

    private val bloomPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val shadeMatrix = Matrix()

    private var palette = intArrayOf(
        Color.parseColor("#2563EB"),
        Color.parseColor("#06B6D4"),
        Color.parseColor("#8B5CF6"),
        Color.parseColor("#EC4899"),
        Color.parseColor("#38BDF8")
    )

    private val animator = ValueAnimator.ofFloat(0f, (Math.PI * 2.0).toFloat()).apply {
        duration = 7200L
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

    fun setVoiceLevel(level: Float) {
        targetLevel = level.coerceIn(0.14f, 1.0f)
    }

    fun setProcessingMode(active: Boolean) {
        isProcessing = active
        if (active) targetLevel = 0.62f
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

        val intensity = (0.72f + smoothLevel * 0.45f).coerceIn(0.65f, 1.25f)
        val c0 = palette[0 % palette.size]
        val c1 = palette[1 % palette.size]
        val c2 = palette[2 % palette.size]
        val c3 = palette[3 % palette.size]

        // 4 layered soft radial blooms drifting along the bottom edge (pure GPU alpha blending)
        val centers = floatArrayOf(
            w * (0.18f + 0.08f * sin(phaseRad)),
            w * (0.44f + 0.09f * cos(phaseRad * 1.1f)),
            w * (0.68f + 0.08f * sin(phaseRad * 0.9f + 1.4f)),
            w * (0.86f + 0.06f * cos(phaseRad * 1.2f + 2.2f))
        )
        val bloomColors = intArrayOf(c0, c1, c2, c3)
        val baseAlphas = intArrayOf(130, 145, 138, 120)
        val radiiX = floatArrayOf(w * 0.46f, w * 0.48f, w * 0.46f, w * 0.42f)
        val baseCy = h * (0.94f - smoothLevel * 0.12f)

        for (i in 0..3) {
            val rx = radiiX[i] * (0.92f + smoothLevel * 0.16f)
            val ry = h * (0.64f + smoothLevel * 0.22f)
            val cx = centers[i]
            val cy = baseCy - (i % 2) * h * 0.06f * sin(phaseRad + i)
            val a = (baseAlphas[i] * intensity).toInt().coerceIn(0, 210)
            val col = bloomColors[i]

            val radial = RadialGradient(
                cx,
                cy,
                rx.coerceAtLeast(1f),
                intArrayOf(
                    withAlpha(col, a),
                    withAlpha(col, (a * 0.46f).toInt()),
                    withAlpha(col, 0)
                ),
                floatArrayOf(0f, 0.52f, 1f),
                Shader.TileMode.CLAMP
            )
            // Squash vertically into a wide silky horizon glow
            shadeMatrix.reset()
            shadeMatrix.setScale(1f, (ry / rx).coerceAtLeast(0.25f), cx, cy)
            radial.setLocalMatrix(shadeMatrix)
            bloomPaint.shader = radial
            canvas.drawRect(0f, 0f, w, h, bloomPaint)
        }
    }
}

/**
 * Single crisp rotating iridescent border hugging the frosted Gemini-style pill capsule.
 * Replaces stacked double-borders with one silky hardware-accelerated sweep stroke + soft halo.
 */
class GeminiPillRimView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var angleDeg = 0f
    private var targetLevel = 0.20f
    private var smoothLevel = 0.20f
    private var isProcessing = false

    private val rect = RectF()
    private val mat = Matrix()
    private val haloPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private var sweepShader: SweepGradient? = null

    private var palette = intArrayOf(
        Color.parseColor("#38BDF8"),
        Color.parseColor("#3B82F6"),
        Color.parseColor("#8B5CF6"),
        Color.parseColor("#EC4899"),
        Color.parseColor("#38BDF8")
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

    fun setDynamicPalette(colors: IntArray) {
        if (colors.size >= 2) {
            palette = if (colors.first() == colors.last()) colors else colors + colors.first()
            sweepShader = null
            invalidate()
        }
    }

    fun setVoiceLevel(level: Float) {
        targetLevel = level.coerceIn(0.14f, 1.0f)
    }

    fun setProcessingMode(active: Boolean) {
        isProcessing = active
        if (active) targetLevel = 0.60f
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

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val d = resources.displayMetrics.density
        val inset = 2.6f * d
        rect.set(inset, inset, w - inset, h - inset)
        val r = rect.height() * 0.5f

        val cx = w * 0.5f
        val cy = h * 0.5f
        val sh = sweepShader ?: SweepGradient(cx, cy, palette, null).also { sweepShader = it }
        mat.setRotate(angleDeg, cx, cy)
        sh.setLocalMatrix(mat)

        // Subtle outer luminous halo (hardware-safe alpha layered strokes)
        haloPaint.shader = sh
        haloPaint.strokeWidth = (4.8f + smoothLevel * 3.0f) * d
        haloPaint.alpha = (55 + (smoothLevel * 65f).toInt()).coerceIn(45, 130)
        canvas.drawRoundRect(rect, r, r, haloPaint)

        // Crisp 1.4dp iridescent glass edge rim
        rimPaint.shader = sh
        rimPaint.strokeWidth = 1.45f * d
        rimPaint.alpha = 235
        canvas.drawRoundRect(rect, r, r, rimPaint)
    }
}

/**
 * Iconic smooth 4-point Gemini sparkle + mini companion sparkle with animated gradient sheen.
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

    private var cStart = Color.parseColor("#38BDF8")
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
