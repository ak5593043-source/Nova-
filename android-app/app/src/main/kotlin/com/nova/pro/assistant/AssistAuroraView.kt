package com.nova.pro.assistant

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.SweepGradient
import android.graphics.Matrix
import android.util.AttributeSet
import android.view.View
import android.view.animation.LinearInterpolator

/**
 * Integrated perimeter edge-glow aura that hugs the rounded glass pill seamlessly
 * (eliminating the detached wave animation underneath the bar).
 * Smoothly rotates the dynamic state/appearance palette around the capsule rim
 * and breathes subtly with live microphone volume.
 */
class AssistAuroraView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var angleDeg = 0f
    private var targetLevel = 0.22f
    private var smoothLevel = 0.22f
    private var isProcessing = false

    private val matrix = Matrix()
    private val rect = RectF()
    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
    }
    private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
    }

    private var paletteColors = intArrayOf(
        Color.parseColor("#22C55E"),
        Color.parseColor("#06B6D4"),
        Color.parseColor("#3B82F6"),
        Color.parseColor("#8B5CF6"),
        Color.parseColor("#EC4899"),
        Color.parseColor("#F59E0B"),
        Color.parseColor("#22C55E")
    )

    private var shader: SweepGradient? = null

    init {
        setLayerType(LAYER_TYPE_SOFTWARE, null)
    }

    fun setDynamicPalette(colors: IntArray) {
        if (colors.size >= 2) {
            paletteColors = if (colors.first() == colors.last()) {
                colors
            } else {
                colors + colors.first()
            }
            shader = null
            invalidate()
        }
    }

    private val animator = ValueAnimator.ofFloat(0f, 360f).apply {
        duration = 6200L
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            val v = it.animatedValue as Float
            angleDeg = if (isProcessing) (v * 2.1f) % 360f else v
            smoothLevel += (targetLevel - smoothLevel) * 0.16f
            invalidate()
        }
    }

    fun setVoiceLevel(level: Float) {
        targetLevel = level.coerceIn(0.14f, 1.0f)
    }

    fun setProcessingMode(active: Boolean) {
        isProcessing = active
        if (active) targetLevel = 0.56f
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

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val d = resources.displayMetrics.density
        val pad = 7f * d
        rect.set(pad, pad, w - pad, h - pad)
        val radius = rect.height() * 0.5f

        val cx = w * 0.5f
        val cy = h * 0.5f
        val localShader = shader ?: SweepGradient(cx, cy, paletteColors, null).also { shader = it }
        matrix.setRotate(angleDeg, cx, cy)
        localShader.setLocalMatrix(matrix)

        // Soft ambient side-edge glow hugging the exact pill contour
        val blurRadius = (6f + smoothLevel * 4.5f) * d
        glowPaint.shader = localShader
        glowPaint.strokeWidth = (3.5f + smoothLevel * 2.2f) * d
        glowPaint.alpha = (115 + (smoothLevel * 70f).toInt()).coerceIn(95, 195)
        glowPaint.maskFilter = BlurMaskFilter(blurRadius, BlurMaskFilter.Blur.NORMAL)
        canvas.drawRoundRect(rect, radius, radius, glowPaint)

        // Crisp luminous glass edge border
        rimPaint.shader = localShader
        rimPaint.strokeWidth = 1.6f * d
        rimPaint.alpha = 230
        rimPaint.maskFilter = null
        canvas.drawRoundRect(rect, radius, radius, rimPaint)
    }
}
