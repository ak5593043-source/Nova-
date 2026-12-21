package com.nova.pro.assistant

import android.accessibilityservice.AccessibilityService
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import org.json.JSONObject

/**
 * Real system-level floating Task Tracker card rendered using TYPE_ACCESSIBILITY_OVERLAY.
 * - Requires ZERO SYSTEM_ALERT_WINDOW permission (uses the user-enabled AccessibilityService).
 * - Stays 100% VISIBLE directly ON TOP of WhatsApp, Instagram, YouTube, Settings, and any app
 *   while continuous multi-step automation runs!
 * - Uses FLAG_NOT_FOCUSABLE so target apps keep full keyboard and touch input focus.
 * - Auto-adapts to phone system Dark / Light mode.
 * - Supports live drag, Minimize, Pause/Resume, Approve/Cancel, Emergency Stop, and auto-hide on done.
 */
class AgentFloatingOverlay(private val service: AccessibilityService) {

    private val handler = Handler(Looper.getMainLooper())
    private val windowManager: WindowManager? =
        service.getSystemService(Context.WINDOW_SERVICE) as? WindowManager

    private var rootView: LinearLayout? = null
    private var params: WindowManager.LayoutParams? = null
    private var isAdded = false
    private var isMinimized = false
    private var autoHideRunnable: Runnable? = null

    private var cardBg: GradientDrawable? = null
    private var titleView: TextView? = null
    private var subtitleView: TextView? = null
    private var progressBar: ProgressBar? = null
    private var bodyBox: LinearLayout? = null
    private var stepsBox: LinearLayout? = null
    private var footerBox: LinearLayout? = null
    private var miniBtn: TextView? = null
    private var lastPayload: JSONObject? = null

    private fun dp(value: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value.toFloat(),
        service.resources.displayMetrics
    ).toInt()

    private fun isDark(): Boolean =
        (service.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    fun update(payload: JSONObject) {
        handler.post {
            val status = payload.optString("status", "idle")
            if (status == "idle") {
                hide()
                return@post
            }
            lastPayload = payload
            cancelAutoHide()
            ensureOverlayCreated()
            render(payload)

            if (status == "done" || status == "stopped" || status == "error") {
                val delayMs = if (status == "done") 4500L else 15000L
                val r = Runnable { hide() }
                autoHideRunnable = r
                handler.postDelayed(r, delayMs)
            }
        }
    }

    private fun cancelAutoHide() {
        autoHideRunnable?.let { handler.removeCallbacks(it) }
        autoHideRunnable = null
    }

    private fun ensureOverlayCreated() {
        if (isAdded && rootView != null) return
        val wm = windowManager ?: return
        val dark = isDark()

        val maxW = (service.resources.displayMetrics.widthPixels - dp(32)).coerceAtMost(dp(296))

        val bg = GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            if (dark) {
                intArrayOf(Color.parseColor("#EC0B1222"), Color.parseColor("#E8101628"))
            } else {
                intArrayOf(Color.parseColor("#F5FFFFFF"), Color.parseColor("#F2F1F5F9"))
            }
        ).apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(18).toFloat()
            setStroke(dp(1), Color.parseColor(if (dark) "#6638BDF8" else "#332563EB"))
        }
        cardBg = bg

        val card = LinearLayout(service).apply {
            orientation = LinearLayout.VERTICAL
            background = bg
            elevation = dp(18).toFloat()
        }

        // Draggable header
        val header = LinearLayout(service).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(8), dp(8), dp(6))
        }

        val titleCol = LinearLayout(service).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val tvTitle = TextView(service).apply {
            text = "XENOSH AGENT"
            setTextColor(Color.parseColor(if (dark) "#7DD3FC" else "#0369A1"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.2f)
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            maxLines = 1
        }
        val tvSub = TextView(service).apply {
            text = "Running..."
            setTextColor(if (dark) Color.WHITE else Color.parseColor("#0F172A"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            maxLines = 1
        }
        titleCol.addView(tvTitle)
        titleCol.addView(tvSub)
        header.addView(titleCol)
        titleView = tvTitle
        subtitleView = tvSub

        val tvMini = makeHeaderBtn("—", dark) {
            isMinimized = !isMinimized
            bodyBox?.visibility = if (isMinimized) View.GONE else View.VISIBLE
            footerBox?.visibility = if (isMinimized) View.GONE else View.VISIBLE
            progressBar?.visibility = if (isMinimized) View.GONE else View.VISIBLE
            subtitleView?.visibility = if (isMinimized) View.GONE else View.VISIBLE
            miniBtn?.text = if (isMinimized) "⤢" else "—"
            val p = params
            val rv = rootView
            if (p != null && rv != null) {
                p.width = if (isMinimized) ViewGroup.LayoutParams.WRAP_CONTENT else maxW
                try { wm.updateViewLayout(rv, p) } catch (_: Exception) {}
            }
        }
        miniBtn = tvMini
        val tvClose = makeHeaderBtn("✕", dark) {
            val st = lastPayload?.optString("status", "idle").orEmpty()
            if (st == "running" || st == "paused" || st == "awaiting_confirmation") {
                DeviceAgentController.emergencyStop(service.applicationContext)
            }
            hide()
        }
        header.addView(tvMini)
        header.addView(tvClose)

        var startX = 0
        var startY = 0
        var touchX = 0f
        var touchY = 0f
        header.setOnTouchListener { _, ev ->
            val p = params ?: return@setOnTouchListener false
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    startX = p.x
                    startY = p.y
                    touchX = ev.rawX
                    touchY = ev.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val maxX = (service.resources.displayMetrics.widthPixels - dp(80)).coerceAtLeast(0)
                    val maxY = (service.resources.displayMetrics.heightPixels - dp(120)).coerceAtLeast(0)
                    p.x = (startX + (ev.rawX - touchX).toInt()).coerceIn(0, maxX)
                    p.y = (startY + (ev.rawY - touchY).toInt()).coerceIn(dp(24), maxY)
                    try { wm.updateViewLayout(card, p) } catch (_: Exception) {}
                    true
                }
                else -> false
            }
        }
        card.addView(header)

        val pb = ProgressBar(service, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progress = 10
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(3)
            ).apply {
                leftMargin = dp(12)
                rightMargin = dp(12)
                bottomMargin = dp(6)
            }
        }
        progressBar = pb
        card.addView(pb)

        val body = LinearLayout(service).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(2), dp(12), dp(6))
        }
        val sb = LinearLayout(service).apply {
            orientation = LinearLayout.VERTICAL
        }
        body.addView(sb)
        bodyBox = body
        stepsBox = sb
        card.addView(body)

        val footer = LinearLayout(service).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(2), dp(10), dp(9))
        }
        footerBox = footer
        card.addView(footer)

        val lp = WindowManager.LayoutParams(
            maxW,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = dp(12)
            y = dp(48)
        }

        try {
            wm.addView(card, lp)
            rootView = card
            params = lp
            isAdded = true
            isMinimized = false
        } catch (_: Exception) {
            isAdded = false
        }
    }

    private fun render(payload: JSONObject) {
        val dark = isDark()
        val status = payload.optString("status", "running")
        val phase = payload.optString("phase", status).uppercase()
        val pct = payload.optInt("progressPct", 15).coerceIn(0, 100)
        val stepCount = payload.optInt("stepCount", payload.optJSONArray("steps")?.length() ?: 0)
        val goal = payload.optString("goal", "Phone Task")
        val message = payload.optString("message", "")

        cardBg?.colors = if (dark) {
            intArrayOf(Color.parseColor("#EC0B1222"), Color.parseColor("#E8101628"))
        } else {
            intArrayOf(Color.parseColor("#F5FFFFFF"), Color.parseColor("#F2F1F5F9"))
        }
        cardBg?.setStroke(dp(1), Color.parseColor(if (dark) "#6638BDF8" else "#332563EB"))

        titleView?.text = when (status) {
            "done" -> "DONE ✓ · $stepCount STEPS"
            "awaiting_confirmation" -> "CONFIRM · STEP $stepCount"
            "paused" -> "PAUSED · STEP $stepCount"
            "stopped", "error" -> "STOPPED · STEP $stepCount"
            else -> if (stepCount > 0) "$phase · STEP $stepCount · $pct%" else "$phase · $pct%"
        }
        titleView?.setTextColor(
            Color.parseColor(
                when (status) {
                    "done" -> if (dark) "#6EE7B7" else "#059669"
                    "error", "stopped" -> if (dark) "#FDA4AF" else "#DC2626"
                    "awaiting_confirmation" -> if (dark) "#FDE68A" else "#B45309"
                    else -> if (dark) "#7DD3FC" else "#0369A1"
                }
            )
        )
        subtitleView?.text = if (message.isNotBlank() && (status == "done" || status == "error")) {
            message.take(46)
        } else {
            goal.take(42)
        }
        subtitleView?.setTextColor(if (dark) Color.WHITE else Color.parseColor("#0F172A"))
        progressBar?.progress = pct

        val sb = stepsBox ?: return
        sb.removeAllViews()
        val plannedArr = payload.optJSONArray("plannedSteps")
        if (plannedArr != null && plannedArr.length() > 0) {
            val startIdx = (plannedArr.length() - 6).coerceAtLeast(0)
            for (i in startIdx until plannedArr.length()) {
                val p = plannedArr.optJSONObject(i) ?: continue
                val st = p.optString("status", "pending")
                val (icon, hex) = when (st) {
                    "done" -> "✓" to (if (dark) "#6EE7B7" else "#059669")
                    "running" -> "●" to (if (dark) "#38BDF8" else "#0284C7")
                    "error" -> "✕" to (if (dark) "#FDA4AF" else "#DC2626")
                    else -> "○" to (if (dark) "#64748B" else "#94A3B8")
                }
                sb.addView(TextView(service).apply {
                    text = "$icon ${p.optInt("step", i + 1)}. ${p.optString("title")}"
                    setTextColor(Color.parseColor(hex))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.2f)
                    typeface = if (st == "running") Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                    maxLines = 1
                    setPadding(0, dp(2), 0, dp(2))
                })
            }
        } else if (message.isNotBlank()) {
            sb.addView(TextView(service).apply {
                text = message.take(80)
                setTextColor(Color.parseColor(if (dark) "#E2E8F0" else "#1E293B"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                maxLines = 2
            })
        }

        val fb = footerBox ?: return
        fb.removeAllViews()
        if (status == "awaiting_confirmation") {
            fb.addView(
                makePillBtn("Cancel", if (dark) "#26FFFFFF" else "#140F172A", if (dark) "#E2E8F0" else "#0F172A") {
                    DeviceAgentController.resolveConfirmation(false)
                }
            )
            fb.addView(
                makePillBtn("Approve", "#D910B981", "#052E16") {
                    DeviceAgentController.resolveConfirmation(true)
                }
            )
        } else if (status == "running") {
            fb.addView(
                makePillBtn("Pause", if (dark) "#33F59E0B" else "#26D97706", if (dark) "#FDE68A" else "#92400E") {
                    DeviceAgentController.pause()
                }
            )
            fb.addView(
                makePillBtn("Stop", "#CCDC2626", "#FFFFFF") {
                    DeviceAgentController.emergencyStop(service.applicationContext)
                }
            )
        } else if (status == "paused") {
            fb.addView(
                makePillBtn("Resume", if (dark) "#3310B981" else "#26059669", if (dark) "#A7F3D0" else "#065F46") {
                    DeviceAgentController.resume()
                }
            )
            fb.addView(
                makePillBtn("Stop", "#CCDC2626", "#FFFFFF") {
                    DeviceAgentController.emergencyStop(service.applicationContext)
                }
            )
        } else {
            if (status == "error" || status == "stopped") {
                fb.addView(
                    makePillBtn("Copy Log", if (dark) "#3338BDF8" else "#260284C7", if (dark) "#BAE6FD" else "#0369A1") {
                        val trace = XenoshAccessibilityService.instance?.getTraceText().orEmpty()
                            .ifBlank { "status=$status phase=$phase msg=$message" }
                        val cm = service.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        try {
                            cm?.setPrimaryClip(ClipData.newPlainText("Xenosh Agent Log", trace))
                            subtitleView?.text = "Log copied! Paste in chat."
                        } catch (_: Exception) {}
                    }
                )
            }
            fb.addView(
                makePillBtn("Close", if (dark) "#26FFFFFF" else "#140F172A", if (dark) "#E2E8F0" else "#0F172A") {
                    hide()
                }
            )
        }
    }

    private fun makeHeaderBtn(label: String, dark: Boolean, onClick: () -> Unit): TextView {
        return TextView(service).apply {
            text = label
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor(if (dark) "#E2E8F0" else "#1E293B"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor(if (dark) "#1FFFFFFF" else "#120F172A"))
            }
            layoutParams = LinearLayout.LayoutParams(dp(24), dp(24)).apply {
                leftMargin = dp(4)
            }
            setOnClickListener { onClick() }
        }
    }

    private fun makePillBtn(label: String, bgHex: String, fgHex: String, onClick: () -> Unit): TextView {
        return TextView(service).apply {
            text = label
            setTextColor(Color.parseColor(fgHex))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(999).toFloat()
                setColor(Color.parseColor(bgHex))
            }
            setPadding(dp(10), dp(4), dp(10), dp(4))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                leftMargin = dp(6)
            }
            setOnClickListener { onClick() }
        }
    }

    fun hide() {
        handler.post {
            cancelAutoHide()
            val rv = rootView
            val wm = windowManager
            if (isAdded && rv != null && wm != null) {
                try { wm.removeView(rv) } catch (_: Exception) {}
            }
            rootView = null
            params = null
            isAdded = false
        }
    }
}
