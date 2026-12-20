package com.nova.pro.assistant

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import android.view.animation.LinearInterpolator
import kotlin.math.sin

/**
 * Gemini-reference Dynamic Rainbow Aura ribbon & soft bottom glow animation.
 * Smoothly cycles green -> cyan -> electric blue -> violet -> magenta -> red -> orange -> yellow
 * and reacts dynamically to live microphone volume and processing state.
 */
class AssistAuroraView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var phase = 0f
    private var targetLevel = 0.18f
    private var smoothLevel = 0.18f
    private var isProcessing = false

    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val ribbonPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val edgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val wavePath = Path()
    private val rainbowRect = RectF()

    private var rainbowColors = intArrayOf(
        Color.parseColor("#22C55E"), // Emerald
        Color.parseColor("#06B6D4"), // Cyan
        Color.parseColor("#3B82F6"), // Electric Blue
        Color.parseColor("#8B5CF6"), // Violet
        Color.parseColor("#EC4899"), // Magenta
        Color.parseColor("#EF4444"), // Red
        Color.parseColor("#F97316"), // Orange
        Color.parseColor("#EAB308"), // Amber Yellow
        Color.parseColor("#22C55E")
    )

    fun setDynamicPalette(colors: IntArray) {
        if (colors.size >= 2) {
            rainbowColors = colors
            invalidate()
        }
    }

    private val animator = ValueAnimator.ofFloat(0f, (Math.PI * 2.0).toFloat()).apply {
        duration = 3200L
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            val v = it.animatedValue as Float
            phase = if (isProcessing) v * 2.2f else v
            smoothLevel += (targetLevel - smoothLevel) * 0.18f
            invalidate()
        }
    }

    fun setVoiceLevel(level: Float) {
        targetLevel = level.coerceIn(0.10f, 1.0f)
    }

    fun setProcessingMode(active: Boolean) {
        isProcessing = active
        if (active) {
            targetLevel = 0.48f
        }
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

        val shift = (phase / (Math.PI * 2.0).toFloat()) * w
        val baseHeight = h * (0.42f + smoothLevel * 0.34f)

        // Wide diffused rainbow outer aura behind the floating blur-glass pill
        glowPaint.shader = LinearGradient(
            -shift, h, w - shift, h * 0.2f,
            rainbowColors.map { Color.argb(118, Color.red(it), Color.green(it), Color.blue(it)) }.toIntArray(),
            null,
            Shader.TileMode.REPEAT
        )
        rainbowRect.set(0f, h - baseHeight * 1.25f, w, h)
        canvas.drawRoundRect(rainbowRect, h * 0.5f, h * 0.5f, glowPaint)

        // Vibrant flowing rainbow wave ribbon
        ribbonPaint.shader = LinearGradient(
            shift, h, w + shift, h,
            rainbowColors.map { Color.argb(195, Color.red(it), Color.green(it), Color.blue(it)) }.toIntArray(),
            null,
            Shader.TileMode.REPEAT
        )
        drawWaveRibbon(canvas, w, h, baseHeight * 0.72f, 1.35f, 0.9f, ribbonPaint, fill = true)

        // Crisp neon rainbow filament edge
        edgePaint.strokeWidth = resources.displayMetrics.density * 3.0f
        edgePaint.shader = LinearGradient(
            shift * 1.2f, 0f, w + shift * 1.2f, 0f,
            rainbowColors,
            null,
            Shader.TileMode.REPEAT
        )
        drawWaveRibbon(canvas, w, h, baseHeight * 0.72f, 1.35f, 0.9f, edgePaint, fill = false)
    }

    private fun drawWaveRibbon(
        canvas: Canvas,
        w: Float,
        h: Float,
        ampBase: Float,
        freqScale: Float,
        phaseOffset: Float,
        paint: Paint,
        fill: Boolean
    ) {
        wavePath.reset()
        val steps = 44
        if (fill) {
            wavePath.moveTo(0f, h)
        }
        for (i in 0..steps) {
            val t = i.toFloat() / steps.toFloat()
            val x = t * w
            val env = sin(t * Math.PI).toFloat()
            val w1 = sin((t * Math.PI * 2.0 * freqScale + phase + phaseOffset)).toFloat()
            val w2 = sin((t * Math.PI * 3.4 * freqScale - phase * 1.35 + phaseOffset)).toFloat()
            val wave = (0.56f + 0.28f * w1 + 0.16f * w2) * env
            val y = h - (ampBase * wave).coerceAtLeast(resources.displayMetrics.density * 2.5f)
            if (i == 0 && !fill) {
                wavePath.moveTo(x, y)
            } else {
                wavePath.lineTo(x, y)
            }
        }
        if (fill) {
            wavePath.lineTo(w, h)
            wavePath.close()
        }
        canvas.drawPath(wavePath, paint)
    }
}
