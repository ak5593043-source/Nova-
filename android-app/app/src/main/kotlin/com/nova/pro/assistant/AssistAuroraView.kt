package com.nova.pro.assistant

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import android.view.animation.LinearInterpolator
import kotlin.math.sin

/**
 * Google-AI-Assistant / Gemini style bottom-edge glowing aurora ribbon animation.
 * Distinct from the full-app Voice Mode sphere: renders silky multi-band waves
 * hugging the bottom edge of the floating overlay, reacting smoothly to live mic volume.
 */
class AssistAuroraView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    private var phase = 0f
    private var targetLevel = 0.16f
    private var smoothLevel = 0.16f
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

    private val animator = ValueAnimator.ofFloat(0f, (Math.PI * 2.0).toFloat()).apply {
        duration = 2800L
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            val v = it.animatedValue as Float
            phase = if (isProcessing) v * 2.1f else v
            smoothLevel += (targetLevel - smoothLevel) * 0.18f
            invalidate()
        }
    }

    fun setVoiceLevel(level: Float) {
        targetLevel = level.coerceIn(0.08f, 1.0f)
    }

    fun setProcessingMode(active: Boolean) {
        isProcessing = active
        if (active) {
            targetLevel = 0.42f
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

        val shift = (sin(phase.toDouble()).toFloat() * 0.5f + 0.5f) * w * 0.45f
        val c1 = Color.parseColor("#38BDF8") // Electric cyan
        val c2 = Color.parseColor("#6366F1") // Indigo
        val c3 = Color.parseColor("#A855F7") // Violet
        val c4 = Color.parseColor("#EC4899") // Soft rose glow

        // Soft diffused bottom aurora haze
        val baseHeight = h * (0.34f + smoothLevel * 0.34f)
        glowPaint.shader = LinearGradient(
            -shift * 0.4f, h, w + shift * 0.4f, h - baseHeight * 1.4f,
            intArrayOf(
                Color.argb(120, 56, 189, 248),
                Color.argb(145, 99, 102, 241),
                Color.argb(140, 168, 85, 247),
                Color.argb(115, 236, 72, 153)
            ),
            floatArrayOf(0f, 0.35f, 0.7f, 1f),
            Shader.TileMode.MIRROR
        )
        drawWaveRibbon(canvas, w, h, baseHeight, 1.0f, 0f, glowPaint, fill = true)

        // Bright secondary sweeping ribbon
        ribbonPaint.shader = LinearGradient(
            shift, h, w + shift, h,
            intArrayOf(
                Color.argb(185, Color.red(c1), Color.green(c1), Color.blue(c1)),
                Color.argb(200, Color.red(c2), Color.green(c2), Color.blue(c2)),
                Color.argb(205, Color.red(c3), Color.green(c3), Color.blue(c3)),
                Color.argb(175, Color.red(c4), Color.green(c4), Color.blue(c4))
            ),
            floatArrayOf(0f, 0.34f, 0.68f, 1f),
            Shader.TileMode.MIRROR
        )
        drawWaveRibbon(canvas, w, h, baseHeight * 0.64f, 1.45f, 1.35f, ribbonPaint, fill = true)

        // Crisp luminous top filament
        edgePaint.strokeWidth = resources.displayMetrics.density * 2.6f
        edgePaint.shader = LinearGradient(
            shift * 1.15f, 0f, w + shift * 1.15f, 0f,
            intArrayOf(c1, c2, c3, c4, c1),
            null,
            Shader.TileMode.MIRROR
        )
        drawWaveRibbon(canvas, w, h, baseHeight * 0.64f, 1.45f, 1.35f, edgePaint, fill = false)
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
        val steps = 42
        if (fill) {
            wavePath.moveTo(0f, h)
        }
        for (i in 0..steps) {
            val t = i.toFloat() / steps.toFloat()
            val x = t * w
            // Bell envelope so the glowing wave peaks smoothly in the center like Google Assistant
            val env = sin(t * Math.PI).toFloat()
            val w1 = sin((t * Math.PI * 2.0 * freqScale + phase + phaseOffset)).toFloat()
            val w2 = sin((t * Math.PI * 3.4 * freqScale - phase * 1.35 + phaseOffset)).toFloat()
            val wave = (0.58f + 0.28f * w1 + 0.14f * w2) * env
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
