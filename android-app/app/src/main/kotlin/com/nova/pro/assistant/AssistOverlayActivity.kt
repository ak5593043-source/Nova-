package com.nova.pro.assistant

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.camera2.CameraManager
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.ImageReader
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.AlarmClock
import android.provider.MediaStore
import android.provider.Settings
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.text.method.ScrollingMovementMethod
import android.transition.AutoTransition
import android.transition.TransitionManager
import android.util.Base64
import android.util.DisplayMetrics
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.view.animation.OvershootInterpolator
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Floating translucent Google-AI-Assistant-style bottom capsule Activity.
 * - Opens as a sleek bottom pill capsule over whatever app/screen is behind it (never hijacks full app!).
 * - Greets the user warmly by name ("Namaste Jagjit, aaj abhi aap kaise hain?") and speaks it aloud.
 * - Runs hands-free continuous live conversation (auto-opens mic after greeting & after every reply!).
 * - Executes multi-step chained commands step-by-step with a live progress tray above the capsule.
 * - Supports one-shot user-approved Screen View via official Android MediaProjection (Play Protect safe).
 * - Answers general questions & screen-analysis queries right inside the capsule via /api/chat.
 */
class AssistOverlayActivity : AppCompatActivity() {

    private val handler = Handler(Looper.getMainLooper())
    private val networkExecutor = Executors.newSingleThreadExecutor()

    private var mediaRecorder: MediaRecorder? = null
    private var recordedAudioFile: File? = null
    private var vadRunnable: Runnable? = null
    private var maxRecordRunnable: Runnable? = null
    private var recordStartedAtMs = 0L
    private var lastSpeechDetectedAtMs = 0L
    private var speechEnergyFrames = 0
    private var noiseFloorAmp = 450.0
    private var captureSessionSeq = 0

    private var ttsPlayer: MediaPlayer? = null
    private var ttsTempFile: File? = null
    private var ttsPlaybackSeq = 0
    private var audioFocusRequest: AudioFocusRequest? = null
    private var isTtsReady = true
    private var isListening = false
    private var isSpeaking = false
    private var isBusy = false
    private var isClosing = false
    private var isManuallyPaused = false
    private var isAwaitingSystemDialog = false
    private var silentRetryCount = 0
    private var pendingGreetingAfterTts = true
    private var pendingScreenPrompt: String? = null
    private var hasLaunchedExternalApp = false
    private var autoListenRunnable: Runnable? = null

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null

    private lateinit var rootOverlay: FrameLayout
    private lateinit var auroraView: AssistAuroraView
    private lateinit var pillBorderWrap: GeminiPillBorderLayout
    private lateinit var sparkleOrb: GeminiSparkleView
    private lateinit var dockStack: LinearLayout
    private lateinit var stepTray: LinearLayout
    private lateinit var stepTrayBg: GradientDrawable
    private lateinit var capsuleCard: LinearLayout
    private lateinit var capsuleBg: GradientDrawable
    private lateinit var statusBadgeBg: GradientDrawable
    private lateinit var miniOrbWrap: FrameLayout
    private lateinit var miniOrbRimBg: GradientDrawable
    private lateinit var miniOrbInner: TextView
    private var isMiniOrbMode = false
    private var isTextInputMode = false
    private lateinit var taskTrackerCard: LinearLayout
    private lateinit var taskTrackerCardBg: GradientDrawable
    private lateinit var taskTrackerHeader: LinearLayout
    private lateinit var taskTrackerBody: LinearLayout
    private lateinit var taskTrackerFooter: LinearLayout
    private lateinit var taskTrackerTitle: TextView
    private lateinit var taskTrackerSubtitle: TextView
    private lateinit var taskTrackerProgress: ProgressBar
    private lateinit var taskTrackerStepsBox: LinearLayout
    private lateinit var taskTrackerMiniBtn: TextView
    private lateinit var taskTrackerCollapseBtn: TextView
    private var isTrackerExpanded = true
    private var isTrackerMinimized = false
    private var trackerStatusTopPx = 0
    private lateinit var statusText: TextView
    private lateinit var captionText: TextView
    private lateinit var promptInput: EditText
    private lateinit var textCol: LinearLayout
    private lateinit var micBtn: FrameLayout
    private lateinit var micBtnBg: GradientDrawable
    private lateinit var micIconView: GoogleMicIconView
    private lateinit var screenBtn: FrameLayout
    private lateinit var screenBtnBg: GradientDrawable
    private lateinit var screenIconView: ScreenShareIconView
    private lateinit var fullAppBtn: FrameLayout
    private lateinit var fullAppBtnBg: GradientDrawable
    private lateinit var fullAppIconView: FullAppIconView
    private lateinit var closeBtn: FrameLayout
    private lateinit var closeBtnBg: GradientDrawable
    private lateinit var closeIconView: CloseIconView
    private lateinit var sendBtn: FrameLayout
    private lateinit var sendBtnBg: GradientDrawable
    private lateinit var sendIconView: SendIconView

    private val micPermissionCode = 2048

    private val agentListener: (JSONObject) -> Unit = { payload ->
        handler.post {
            if (!isClosing) renderAgentPayload(payload)
        }
    }

    private val screenCaptureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        isAwaitingSystemDialog = false
        val data = result.data
        if (result.resultCode == Activity.RESULT_OK && data != null) {
            val prompt = pendingScreenPrompt.orEmpty()
                .ifBlank { "Mere display par abhi jo dikh raha hai use simple Hinglish mein short me batao." }
            pendingScreenPrompt = null
            captureSingleScreenFrameAndAnalyze(result.resultCode, data, prompt)
        } else {
            pendingScreenPrompt = null
            isBusy = false
            setCapsuleStatus("Live · Listening", false)
            captionText.text = "Screen share cancel ho gaya. Boliye!"
            scheduleAutoListen(500L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT

        buildCapsuleUi()
        initQuickTts()

        // Smooth Gemini-style bottom spring entrance (aurora haze blooms in smoothly behind pill)
        auroraView.alpha = 0f
        auroraView.animate()
            .alpha(1f)
            .setDuration(380L)
            .setInterpolator(DecelerateInterpolator(2.0f))
            .start()
        dockStack.translationY = dp(82).toFloat()
        dockStack.scaleX = 0.94f
        dockStack.scaleY = 0.94f
        dockStack.alpha = 0f
        dockStack.animate()
            .translationY(0f)
            .scaleX(1f)
            .scaleY(1f)
            .alpha(1f)
            .setDuration(320L)
            .setInterpolator(OvershootInterpolator(0.75f))
            .start()

        val initialGreeting = buildPersonalizedGreeting()
        if (isPhoneSilent()) {
            // Silent/Vibrate mode: never speak aloud on launch — immediately listen silently for task command
            pendingGreetingAfterTts = false
            captionText.text = "Silent mode · Boliye..."
            statusText.text = "Xenosh · Listening"
            handler.postDelayed({
                if (!isClosing && !isBusy) ensureMicAndStartListening()
            }, 180L)
        } else {
            captionText.text = initialGreeting
            statusText.text = "Xenosh Live"
            handler.postDelayed({
                if (pendingGreetingAfterTts && !isClosing) {
                    speakGreetingAndListen(initialGreeting)
                }
            }, 180L)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (isTextInputMode) {
                    exitTextInputMode(clearText = false)
                } else {
                    dismissSmoothly()
                }
            }
        })
        DeviceAgentController.addListener(agentListener)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        isClosing = false
        isBusy = false
        isManuallyPaused = false
        isAwaitingSystemDialog = false
        hasLaunchedExternalApp = false
        silentRetryCount = 0
        clearPendingAutoListen()
        clearStepTray()
        if (isPhoneSilent()) {
            pendingGreetingAfterTts = false
            captionText.text = "Silent mode · Boliye..."
            statusText.text = "Xenosh · Listening"
            ensureMicAndStartListening()
        } else {
            val greeting = buildPersonalizedGreeting()
            captionText.text = greeting
            speakGreetingAndListen(greeting)
        }
    }

    override fun onPause() {
        super.onPause()
        clearPendingAutoListen()
        if (!isAwaitingSystemDialog && !isClosing) {
            cancelListening()
            if (isSpeaking) stopSpeaking()
        }
    }

    override fun onResume() {
        super.onResume()
        applyDynamicAuraTheme()
        if (isClosing || isAwaitingSystemDialog) return
        try {
            val st = JSONObject(DeviceAgentController.getStatusJson())
            val status = st.optString("status", "idle")
            if (status == "running" || status == "paused" || status == "awaiting_confirmation") {
                renderAgentPayload(st)
                return
            }
        } catch (_: Exception) {}
        if (!isTextInputMode && !isManuallyPaused && !isBusy && !isSpeaking && !isListening && !pendingGreetingAfterTts && !hasLaunchedExternalApp) {
            scheduleAutoListen(350L)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyDynamicAuraTheme()
    }

    private fun dp(value: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value.toFloat(),
        resources.displayMetrics
    ).toInt()

    private fun getSavedUserName(): String {
        val prefs = getSharedPreferences("xenosh_prefs", Context.MODE_PRIVATE)
        val raw = prefs.getString("user_name", null)?.trim().orEmpty()
        return if (raw.length >= 2) raw else "Jagjit"
    }

    private fun buildPersonalizedGreeting(): String {
        val name = getSavedUserName()
        return "Hi $name, kaise ho?"
    }

    private fun isSystemDarkMode(): Boolean {
        return (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    }

    private fun buildCapsuleUi() {
        // Subtle scrim so the underlying app stays completely clear with zero harsh overlay box
        rootOverlay = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#24020612"))
            setOnClickListener {
                if (isTextInputMode) {
                    exitTextInputMode(clearText = false)
                } else {
                    dismissSmoothly()
                }
            }
        }

        // Soft feathered bottom-edge aurora bloom strictly behind the floating pill
        auroraView = AssistAuroraView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(156),
                Gravity.BOTTOM
            )
            isClickable = false
            isFocusable = false
        }
        rootOverlay.addView(auroraView)

        // Strict bottom dock anchored right above gesture nav bar / keyboard
        val bottomDock = FrameLayout(this).apply {
            clipChildren = false
            clipToPadding = false
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            )
            setOnClickListener { /* consume taps inside dock */ }
        }

        dockStack = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            clipChildren = false
            clipToPadding = false
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            ).apply {
                leftMargin = dp(12)
                rightMargin = dp(12)
                bottomMargin = dp(14)
            }
        }

        // Slim live step-by-step execution tray (hidden when idle)
        stepTrayBg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(20).toFloat()
            setColor(Color.parseColor("#E00E1422"))
            setStroke(dp(1), Color.parseColor("#38FFFFFF"))
        }
        stepTray = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = stepTrayBg
            setPadding(dp(14), dp(10), dp(14), dp(10))
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(10)
                leftMargin = dp(4)
                rightMargin = dp(4)
            }
        }
        dockStack.addView(stepTray)

        // Self-contained pill border layout: draws the silky iridescent rim STRICTLY around its own bounds
        // (zero full-screen stretching lines ever!)
        pillBorderWrap = GeminiPillBorderLayout(this).apply {
            clipChildren = false
            clipToPadding = false
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        capsuleBg = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(
                Color.parseColor("#EB131824"),
                Color.parseColor("#F20B0F19")
            )
        ).apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(32).toFloat()
        }

        capsuleCard = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = capsuleBg
            elevation = dp(14).toFloat()
            setPadding(dp(12), dp(9), dp(8), dp(9))
            minimumHeight = dp(56)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                setMargins(dp(2), dp(2), dp(2), dp(2))
            }
        }

        // Swipe L/R on pill -> shrink to corner Dynamic Orb, Swipe UP -> open full app
        var swipeDownX = 0f
        var swipeDownY = 0f
        var isSwiping = false
        capsuleCard.setOnTouchListener { v, event ->
            if (isTextInputMode) return@setOnTouchListener false
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    swipeDownX = event.rawX
                    swipeDownY = event.rawY
                    isSwiping = false
                    false
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - swipeDownX
                    val dy = event.rawY - swipeDownY
                    if (!isSwiping && (kotlin.math.abs(dx) > dp(16) || kotlin.math.abs(dy) > dp(16))) {
                        isSwiping = true
                    }
                    if (isSwiping) {
                        pillBorderWrap.translationX = (dx * 0.55f).coerceIn(-dp(76).toFloat(), dp(76).toFloat())
                        pillBorderWrap.translationY = (dy * 0.55f).coerceIn(-dp(72).toFloat(), dp(14).toFloat())
                        true
                    } else false
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    val dx = event.rawX - swipeDownX
                    val dy = event.rawY - swipeDownY
                    pillBorderWrap.animate().translationX(0f).translationY(0f).setDuration(200L).start()
                    if (isSwiping) {
                        isSwiping = false
                        if (kotlin.math.abs(dx) >= dp(54) && kotlin.math.abs(dx) > kotlin.math.abs(dy)) {
                            toggleMiniOrbMode(true)
                        } else if (dy <= -dp(54) && kotlin.math.abs(dy) > kotlin.math.abs(dx)) {
                            openMainAppWithPrompt("")
                        }
                        v.parent?.requestDisallowInterceptTouchEvent(false)
                        true
                    } else false
                }
                else -> false
            }
        }

        // 1-tap Gemini sparkle logo -> opens full Xenosh app immediately
        sparkleOrb = GeminiSparkleView(this).apply {
            contentDescription = "Open full Xenosh app"
            layoutParams = LinearLayout.LayoutParams(dp(28), dp(28)).apply {
                rightMargin = dp(8)
            }
            setOnClickListener { openMainAppWithPrompt("") }
        }
        capsuleCard.addView(sparkleOrb)

        // Tap-to-type / live expanding caption column
        textCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                rightMargin = dp(6)
            }
            setOnClickListener {
                if (!isTextInputMode) enterTextInputMode()
            }
        }

        statusBadgeBg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(999).toFloat()
            setColor(Color.parseColor("#2638BDF8"))
        }
        statusText = TextView(this).apply {
            text = "Xenosh Live"
            setTextColor(Color.parseColor("#BAE6FD"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            background = statusBadgeBg
            setPadding(dp(7), dp(1), dp(7), dp(1))
            maxLines = 1
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(2)
            }
        }
        textCol.addView(statusText)

        captionText = TextView(this).apply {
            text = "Ask Xenosh..."
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
            maxLines = 6
            isVerticalScrollBarEnabled = true
            movementMethod = ScrollingMovementMethod()
            setLineSpacing(dp(1).toFloat(), 1.12f)
            setOnClickListener {
                if (!isTextInputMode) enterTextInputMode()
            }
        }
        textCol.addView(captionText)

        promptInput = EditText(this).apply {
            hint = "Ask anything..."
            setHintTextColor(Color.parseColor("#94A3B8"))
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f)
            background = null
            minLines = 1
            maxLines = 5
            isSingleLine = false
            inputType = InputType.TYPE_CLASS_TEXT or
                InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            imeOptions = EditorInfo.IME_ACTION_SEND
            setPadding(0, dp(2), 0, dp(2))
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_SEND || actionId == EditorInfo.IME_ACTION_DONE) {
                    submitTypedQuestion()
                    true
                } else false
            }
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                override fun afterTextChanged(s: Editable?) {
                    val hasText = !s.isNullOrBlank()
                    val showSend = isTextInputMode && hasText
                    if (sendBtn.visibility != (if (showSend) View.VISIBLE else View.GONE)) {
                        beginPillTransition()
                        sendBtn.visibility = if (showSend) View.VISIBLE else View.GONE
                    }
                    updatePillCornerShape()
                }
            })
        }
        textCol.addView(promptInput)
        capsuleCard.addView(textCol)

        // WhatsApp-style Screen Share button
        screenBtnBg = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor("#1EFFFFFF"))
        }
        screenIconView = ScreenShareIconView(this).apply {
            layoutParams = FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER)
        }
        screenBtn = FrameLayout(this).apply {
            background = screenBtnBg
            contentDescription = "Share screen"
            layoutParams = LinearLayout.LayoutParams(dp(34), dp(34)).apply {
                leftMargin = dp(4)
            }
            addView(screenIconView)
            setOnClickListener {
                exitTextInputMode(clearText = false)
                requestScreenCaptureAndAnalyze("")
            }
        }
        capsuleCard.addView(screenBtn)

        // 1-Tap Full App Access button
        fullAppBtnBg = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor("#1EFFFFFF"))
        }
        fullAppIconView = FullAppIconView(this).apply {
            layoutParams = FrameLayout.LayoutParams(dp(18), dp(18), Gravity.CENTER)
        }
        fullAppBtn = FrameLayout(this).apply {
            background = fullAppBtnBg
            contentDescription = "Open full app"
            layoutParams = LinearLayout.LayoutParams(dp(34), dp(34)).apply {
                leftMargin = dp(4)
            }
            addView(fullAppIconView)
            setOnClickListener {
                openMainAppWithPrompt(promptInput.text?.toString()?.trim().orEmpty())
            }
        }
        capsuleCard.addView(fullAppBtn)

        // Send button (shown cleanly when typing a question directly in the bar)
        sendBtnBg = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor("#4285F4"))
        }
        sendIconView = SendIconView(this).apply {
            layoutParams = FrameLayout.LayoutParams(dp(18), dp(18), Gravity.CENTER)
        }
        sendBtn = FrameLayout(this).apply {
            background = sendBtnBg
            contentDescription = "Send question"
            elevation = dp(3).toFloat()
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(dp(36), dp(36)).apply {
                leftMargin = dp(5)
            }
            addView(sendIconView)
            setOnClickListener { submitTypedQuestion() }
        }
        capsuleCard.addView(sendBtn)

        // Google-style 4-color Mic button
        micBtnBg = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.WHITE)
        }
        micIconView = GoogleMicIconView(this).apply {
            layoutParams = FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER)
        }
        micBtn = FrameLayout(this).apply {
            background = micBtnBg
            elevation = dp(4).toFloat()
            contentDescription = "Voice mic"
            layoutParams = LinearLayout.LayoutParams(dp(38), dp(38)).apply {
                leftMargin = dp(5)
            }
            addView(micIconView)
            setOnClickListener {
                if (isTextInputMode) {
                    exitTextInputMode(clearText = false)
                }
                if (isListening) {
                    if (speechEnergyFrames >= 2) {
                        finishRecordingAndTranscribe(captureSessionSeq)
                    } else {
                        isManuallyPaused = true
                        clearPendingAutoListen()
                        cancelListening()
                        setCapsuleStatus("Paused · Tap mic", false)
                    }
                } else {
                    isManuallyPaused = false
                    silentRetryCount = 0
                    isBusy = false
                    clearPendingAutoListen()
                    stopSpeaking()
                    ensureMicAndStartListening()
                }
            }
        }
        capsuleCard.addView(micBtn)

        // Minimal Close button
        closeBtnBg = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor("#18FFFFFF"))
        }
        closeIconView = CloseIconView(this).apply {
            layoutParams = FrameLayout.LayoutParams(dp(18), dp(18), Gravity.CENTER)
        }
        closeBtn = FrameLayout(this).apply {
            background = closeBtnBg
            contentDescription = "Close assistant"
            layoutParams = LinearLayout.LayoutParams(dp(32), dp(32)).apply {
                leftMargin = dp(4)
            }
            addView(closeIconView)
            setOnClickListener {
                if (isTextInputMode && !promptInput.text.isNullOrBlank()) {
                    promptInput.setText("")
                } else {
                    dismissSmoothly()
                }
            }
        }
        capsuleCard.addView(closeBtn)

        pillBorderWrap.addView(capsuleCard)
        dockStack.addView(pillBorderWrap)
        bottomDock.addView(dockStack)
        rootOverlay.addView(bottomDock)

        // Upper-left draggable Live Task Tracker (hidden when idle)
        taskTrackerCard = buildUpperLeftTaskTracker(rootOverlay)
        rootOverlay.addView(taskTrackerCard)

        // Tiny draggable floating Dynamic Orb (shown when minimized via swipe or task automation)
        miniOrbWrap = buildMiniFloatingOrb(rootOverlay)
        rootOverlay.addView(miniOrbWrap)
        applyDynamicAuraTheme()

        ViewCompat.setOnApplyWindowInsetsListener(rootOverlay) { _, insets ->
            val navBottom = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
            val imeBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            val statusTop = insets.getInsets(
                WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout()
            ).top
            trackerStatusTopPx = statusTop
            val bottomLift = maxOf(navBottom, imeBottom)
            val lp = dockStack.layoutParams as FrameLayout.LayoutParams
            lp.bottomMargin = (if (imeBottom > 0) dp(10) else dp(18)) + bottomLift
            dockStack.layoutParams = lp
            val tlp = taskTrackerCard.layoutParams as FrameLayout.LayoutParams
            if (taskTrackerCard.translationY == 0f) {
                tlp.topMargin = dp(14) + statusTop
                taskTrackerCard.layoutParams = tlp
            }
            insets
        }

        // Smoothly expand pill radius when multi-line caption/input wraps
        captionText.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            updatePillCornerShape()
        }

        setContentView(rootOverlay)
    }

    private fun beginPillTransition() {
        try {
            TransitionManager.beginDelayedTransition(
                dockStack,
                AutoTransition().apply {
                    duration = 190L
                    interpolator = DecelerateInterpolator(1.6f)
                }
            )
        } catch (_: Exception) {}
    }

    private fun updatePillCornerShape() {
        if (!::capsuleBg.isInitialized || !::pillBorderWrap.isInitialized) return
        val lineCount = if (isTextInputMode) {
            promptInput.lineCount.coerceAtLeast(1)
        } else {
            captionText.lineCount.coerceAtLeast(1)
        }
        val radiusPx = if (lineCount >= 2 || isTextInputMode) dp(26).toFloat() else dp(999).toFloat()
        capsuleBg.cornerRadius = radiusPx
        pillBorderWrap.setMaxCornerRadius(radiusPx)
    }

    private fun enterTextInputMode() {
        if (isTextInputMode) return
        isTextInputMode = true
        isManuallyPaused = true
        clearPendingAutoListen()
        cancelListening()
        stopSpeaking()
        beginPillTransition()
        captionText.visibility = View.GONE
        statusText.visibility = View.GONE
        promptInput.visibility = View.VISIBLE
        sendBtn.visibility = if (!promptInput.text.isNullOrBlank()) View.VISIBLE else View.GONE
        capsuleCard.gravity = Gravity.BOTTOM
        updatePillCornerShape()
        promptInput.requestFocus()
        promptInput.post {
            try {
                val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                imm?.showSoftInput(promptInput, InputMethodManager.SHOW_IMPLICIT)
            } catch (_: Exception) {}
        }
    }

    private fun exitTextInputMode(clearText: Boolean) {
        if (!isTextInputMode) return
        isTextInputMode = false
        try {
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            imm?.hideSoftInputFromWindow(promptInput.windowToken, 0)
        } catch (_: Exception) {}
        beginPillTransition()
        if (clearText) promptInput.setText("")
        promptInput.visibility = View.GONE
        sendBtn.visibility = View.GONE
        statusText.visibility = View.VISIBLE
        captionText.visibility = View.VISIBLE
        capsuleCard.gravity = Gravity.CENTER_VERTICAL
        updatePillCornerShape()
    }

    private fun submitTypedQuestion() {
        val text = promptInput.text?.toString()?.trim().orEmpty()
        if (text.isBlank()) return
        exitTextInputMode(clearText = true)
        isManuallyPaused = false
        isBusy = false
        silentRetryCount = 0
        captionText.text = text
        setCapsuleStatus("Thinking...", true)
        handleSpokenCommand(text)
    }

    private fun buildUpperLeftTaskTracker(root: FrameLayout): LinearLayout {
        taskTrackerCardBg = GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            intArrayOf(
                Color.parseColor("#E00B1222"),
                Color.parseColor("#DC070B16"),
                Color.parseColor("#E0110E22")
            )
        ).apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(20).toFloat()
            setStroke(dp(1), Color.parseColor("#5C93C5FD"))
        }

        val maxW = (resources.displayMetrics.widthPixels - dp(32)).coerceAtMost(dp(298))
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = taskTrackerCardBg
            elevation = dp(18).toFloat()
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                maxW,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.START
            ).apply {
                leftMargin = dp(12)
                topMargin = dp(42)
            }
            setOnClickListener { /* consume taps so background doesn't dismiss */ }
        }

        // Draggable header bar
        taskTrackerHeader = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(9), dp(8), dp(7))
        }

        val titleCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        taskTrackerTitle = TextView(this).apply {
            text = "OBSERVE · 0%"
            setTextColor(Color.parseColor("#BAE6FD"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            maxLines = 1
        }
        taskTrackerSubtitle = TextView(this).apply {
            text = "Xenosh Live Task"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            maxLines = 1
        }
        titleCol.addView(taskTrackerTitle)
        titleCol.addView(taskTrackerSubtitle)
        taskTrackerHeader.addView(titleCol)

        taskTrackerCollapseBtn = makeTinyTrackerBtn("▾") {
            isTrackerExpanded = !isTrackerExpanded
            isTrackerMinimized = false
            taskTrackerBody.visibility = if (isTrackerExpanded) View.VISIBLE else View.GONE
            taskTrackerFooter.visibility = if (isTrackerExpanded) View.VISIBLE else View.GONE
            taskTrackerCollapseBtn.text = if (isTrackerExpanded) "▾" else "▸"
        }
        taskTrackerMiniBtn = makeTinyTrackerBtn("—") {
            isTrackerMinimized = !isTrackerMinimized
            if (isTrackerMinimized) {
                taskTrackerBody.visibility = View.GONE
                taskTrackerFooter.visibility = View.GONE
                taskTrackerProgress.visibility = View.GONE
                taskTrackerSubtitle.visibility = View.GONE
                taskTrackerMiniBtn.text = "⤢"
                card.layoutParams = (card.layoutParams as FrameLayout.LayoutParams).apply {
                    width = ViewGroup.LayoutParams.WRAP_CONTENT
                }
            } else {
                taskTrackerProgress.visibility = View.VISIBLE
                taskTrackerSubtitle.visibility = View.VISIBLE
                taskTrackerBody.visibility = if (isTrackerExpanded) View.VISIBLE else View.GONE
                taskTrackerFooter.visibility = if (isTrackerExpanded) View.VISIBLE else View.GONE
                taskTrackerMiniBtn.text = "—"
                card.layoutParams = (card.layoutParams as FrameLayout.LayoutParams).apply {
                    width = maxW
                }
            }
        }
        val closeTrackerBtn = makeTinyTrackerBtn("✕") {
            val st = try {
                JSONObject(DeviceAgentController.getStatusJson()).optString("status", "idle")
            } catch (_: Exception) { "idle" }
            if (st == "running" || st == "paused" || st == "awaiting_confirmation") {
                taskTrackerMiniBtn.performClick()
            } else {
                card.visibility = View.GONE
            }
        }
        taskTrackerHeader.addView(taskTrackerCollapseBtn)
        taskTrackerHeader.addView(taskTrackerMiniBtn)
        taskTrackerHeader.addView(closeTrackerBtn)

        // Smooth drag-to-reposition clamped to screen bounds
        var dX = 0f
        var dY = 0f
        var downRawX = 0f
        var downRawY = 0f
        taskTrackerHeader.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    dX = card.translationX - event.rawX
                    dY = card.translationY - event.rawY
                    downRawX = event.rawX
                    downRawY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val maxTx = (root.width - card.width - dp(16)).coerceAtLeast(0).toFloat()
                    val maxTy = (root.height - card.height - dp(110) - trackerStatusTopPx).coerceAtLeast(0).toFloat()
                    card.translationX = (event.rawX + dX).coerceIn(0f, maxTx)
                    card.translationY = (event.rawY + dY).coerceIn(0f, maxTy)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    val moved = kotlin.math.abs(event.rawX - downRawX) + kotlin.math.abs(event.rawY - downRawY)
                    moved > dp(6)
                }
                else -> false
            }
        }
        card.addView(taskTrackerHeader)

        // Live progress bar
        taskTrackerProgress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progress = 0
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(4)
            ).apply {
                leftMargin = dp(12)
                rightMargin = dp(12)
                bottomMargin = dp(6)
            }
        }
        card.addView(taskTrackerProgress)

        // Expandable workflow steps & confirmation area
        taskTrackerBody = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(2), dp(12), dp(8))
        }
        taskTrackerStepsBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        taskTrackerBody.addView(taskTrackerStepsBox)
        card.addView(taskTrackerBody)

        // Control footer (Pause / Resume / Emergency Stop / Recovery)
        taskTrackerFooter = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(4), dp(10), dp(10))
        }
        card.addView(taskTrackerFooter)

        return card
    }

    private fun makeTinyTrackerBtn(symbol: String, onClick: () -> Unit): TextView {
        val bg = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor("#1AFFFFFF"))
        }
        return TextView(this).apply {
            text = symbol
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#E2E8F0"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
            background = bg
            layoutParams = LinearLayout.LayoutParams(dp(26), dp(26)).apply {
                leftMargin = dp(4)
            }
            setOnClickListener { onClick() }
        }
    }

    private fun makeCapsuleIconButton(
        symbol: String,
        bgHex: String,
        fgHex: String,
        onClick: () -> Unit
    ): TextView {
        val bg = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor(bgHex))
        }
        return TextView(this).apply {
            text = symbol
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor(fgHex))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            background = bg
            layoutParams = LinearLayout.LayoutParams(dp(32), dp(32)).apply {
                leftMargin = dp(4)
            }
            setOnClickListener { onClick() }
        }
    }

    private fun setCapsuleStatus(label: String, processing: Boolean) {
        statusText.text = label
        auroraView.setProcessingMode(processing)
        if (::pillBorderWrap.isInitialized) pillBorderWrap.setProcessingMode(processing)
        if (::sparkleOrb.isInitialized) sparkleOrb.setActive(isListening || isSpeaking || processing)
        applyDynamicAuraTheme()
    }

    private fun safeParseColor(hex: String?, fallback: String): Int {
        return try {
            if (!hex.isNullOrBlank() && hex.startsWith("#")) Color.parseColor(hex)
            else Color.parseColor(fallback)
        } catch (_: Exception) {
            Color.parseColor(fallback)
        }
    }

    private fun computeDynamicPalette(): IntArray {
        val prefs = getSharedPreferences("xenosh_prefs", Context.MODE_PRIVATE)
        val a1 = safeParseColor(prefs.getString("accent_c1", null), "#4285F4")
        val a2 = safeParseColor(prefs.getString("accent_c2", null), "#8B5CF6")
        val a3 = safeParseColor(prefs.getString("accent_c3", null), "#06B6D4")
        val accessOn = XenoshAccessibilityService.isServiceEnabled()
        return when {
            isListening -> intArrayOf(
                Color.parseColor("#4285F4"),
                a3,
                a1,
                a2,
                Color.parseColor("#22D3EE"),
                Color.parseColor("#4285F4")
            )
            accessOn -> intArrayOf(
                Color.parseColor("#10B981"),
                Color.parseColor("#34A853"),
                a3,
                a1,
                a2,
                Color.parseColor("#10B981")
            )
            else -> intArrayOf(
                Color.parseColor("#4285F4"),
                a1,
                a2,
                Color.parseColor("#EC4899"),
                a3,
                Color.parseColor("#4285F4")
            )
        }
    }

    private fun applyDynamicAuraTheme() {
        val palette = computeDynamicPalette()
        val dark = isSystemDarkMode()

        if (::rootOverlay.isInitialized) {
            rootOverlay.setBackgroundColor(
                Color.parseColor(if (dark) "#24020612" else "#120F172A")
            )
        }
        if (::auroraView.isInitialized) {
            auroraView.setLightMode(!dark)
            auroraView.setDynamicPalette(palette)
        }
        if (::pillBorderWrap.isInitialized) {
            pillBorderWrap.setLightMode(!dark)
            pillBorderWrap.setDynamicPalette(palette)
        }
        if (::sparkleOrb.isInitialized) {
            sparkleOrb.setPalette(palette)
        }
        if (::miniOrbRimBg.isInitialized) {
            miniOrbRimBg.colors = palette
        }
        if (::miniOrbInner.isInitialized) {
            miniOrbInner.setTextColor(if (dark) Color.WHITE else Color.parseColor("#0F172A"))
            miniOrbInner.background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor(if (dark) "#E610131C" else "#F5FFFFFF"))
            }
        }
        if (::capsuleBg.isInitialized) {
            capsuleBg.colors = if (dark) {
                intArrayOf(Color.parseColor("#EB131824"), Color.parseColor("#F20B0F19"))
            } else {
                intArrayOf(Color.parseColor("#F5FFFFFF"), Color.parseColor("#F0F4F7FC"))
            }
        }
        if (::stepTrayBg.isInitialized) {
            stepTrayBg.setColor(Color.parseColor(if (dark) "#E00E1422" else "#F2FFFFFF"))
            stepTrayBg.setStroke(dp(1), Color.parseColor(if (dark) "#38FFFFFF" else "#1F0F172A"))
        }
        if (::taskTrackerCardBg.isInitialized) {
            taskTrackerCardBg.colors = if (dark) {
                intArrayOf(Color.parseColor("#E00B1222"), Color.parseColor("#DC070B16"), Color.parseColor("#E0110E22"))
            } else {
                intArrayOf(Color.parseColor("#F5FFFFFF"), Color.parseColor("#F2F1F5F9"), Color.parseColor("#F5EEF2FF"))
            }
            taskTrackerCardBg.setStroke(dp(1), Color.parseColor(if (dark) "#5C93C5FD" else "#332563EB"))
        }
        if (::taskTrackerTitle.isInitialized) {
            taskTrackerTitle.setTextColor(Color.parseColor(if (dark) "#BAE6FD" else "#0369A1"))
        }
        if (::taskTrackerSubtitle.isInitialized) {
            taskTrackerSubtitle.setTextColor(if (dark) Color.WHITE else Color.parseColor("#0F172A"))
        }
        if (::statusBadgeBg.isInitialized && ::statusText.isInitialized) {
            statusBadgeBg.setColor(Color.parseColor(if (dark) "#2638BDF8" else "#1A0284C7"))
            statusText.setTextColor(Color.parseColor(if (dark) "#BAE6FD" else "#0369A1"))
        }
        if (::captionText.isInitialized) {
            captionText.setTextColor(if (dark) Color.parseColor("#F8FAFC") else Color.parseColor("#0F172A"))
        }
        if (::promptInput.isInitialized) {
            promptInput.setTextColor(if (dark) Color.parseColor("#F8FAFC") else Color.parseColor("#0F172A"))
            promptInput.setHintTextColor(Color.parseColor(if (dark) "#94A3B8" else "#64748B"))
        }
        val iconCircleHex = if (dark) "#1EFFFFFF" else "#120F172A"
        val iconFg = Color.parseColor(if (dark) "#E2E8F0" else "#1E293B")
        val closeFg = Color.parseColor(if (dark) "#CBD5E1" else "#334155")
        if (::screenBtnBg.isInitialized) screenBtnBg.setColor(Color.parseColor(iconCircleHex))
        if (::screenIconView.isInitialized) screenIconView.setIconColor(iconFg)
        if (::fullAppBtnBg.isInitialized) fullAppBtnBg.setColor(Color.parseColor(iconCircleHex))
        if (::fullAppIconView.isInitialized) fullAppIconView.setIconColor(iconFg)
        if (::closeBtnBg.isInitialized) closeBtnBg.setColor(Color.parseColor(if (dark) "#18FFFFFF" else "#0F0F172A"))
        if (::closeIconView.isInitialized) closeIconView.setIconColor(closeFg)
        if (::micBtnBg.isInitialized && ::micIconView.isInitialized) {
            if (isListening) {
                micBtnBg.setColor(Color.parseColor("#4285F4"))
                micIconView.setListening(true)
            } else {
                micBtnBg.setColor(Color.parseColor(if (dark) "#F8FAFC" else "#FFFFFF"))
                micBtnBg.setStroke(if (dark) 0 else dp(1), Color.parseColor("#1A0F172A"))
                micIconView.setListening(false)
            }
        }
        if (::sendBtnBg.isInitialized && ::sendIconView.isInitialized) {
            sendBtnBg.setColor(Color.parseColor(if (dark) "#3B82F6" else "#2563EB"))
            sendIconView.setIconColor(Color.WHITE)
        }
    }

    private fun buildMiniFloatingOrb(root: FrameLayout): FrameLayout {
        miniOrbRimBg = GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            computeDynamicPalette()
        ).apply { shape = GradientDrawable.OVAL }

        val orb = FrameLayout(this).apply {
            background = miniOrbRimBg
            elevation = dp(20).toFloat()
            setPadding(dp(3), dp(3), dp(3), dp(3))
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                dp(56),
                dp(56),
                Gravity.BOTTOM or Gravity.END
            ).apply {
                rightMargin = dp(18)
                bottomMargin = dp(96)
            }
        }
        miniOrbInner = TextView(this).apply {
            text = "✦"
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#E010131C"))
            }
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        orb.addView(miniOrbInner)

        var dX = 0f
        var dY = 0f
        var downX = 0f
        var downY = 0f
        orb.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    dX = orb.translationX - event.rawX
                    dY = orb.translationY - event.rawY
                    downX = event.rawX
                    downY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val maxLeft = -(root.width - orb.width - dp(24)).coerceAtLeast(0).toFloat()
                    val maxUp = -(root.height - orb.height - dp(120)).coerceAtLeast(0).toFloat()
                    orb.translationX = (event.rawX + dX).coerceIn(maxLeft, 0f)
                    orb.translationY = (event.rawY + dY).coerceIn(maxUp, 0f)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    val moved = kotlin.math.abs(event.rawX - downX) + kotlin.math.abs(event.rawY - downY)
                    if (moved <= dp(8)) {
                        toggleMiniOrbMode(false)
                    }
                    true
                }
                else -> false
            }
        }
        return orb
    }

    private fun toggleMiniOrbMode(minimize: Boolean) {
        isMiniOrbMode = minimize
        if (minimize) {
            dockStack.visibility = View.GONE
            auroraView.visibility = View.GONE
            miniOrbWrap.visibility = View.VISIBLE
            applyDynamicAuraTheme()
        } else {
            miniOrbWrap.visibility = View.GONE
            dockStack.visibility = View.VISIBLE
            auroraView.visibility = View.VISIBLE
            applyDynamicAuraTheme()
        }
    }

    private fun isPhoneSilent(): Boolean {
        return try {
            val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            val mode = am?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
            mode != AudioManager.RINGER_MODE_NORMAL
        } catch (_: Exception) {
            false
        }
    }

    private fun clearStepTray() {
        stepTray.removeAllViews()
        stepTray.visibility = View.GONE
    }

    private fun renderSteps(steps: List<Pair<String, String>>) {
        // Pair(label, state: "pending" | "running" | "done")
        if (steps.isEmpty()) {
            clearStepTray()
            return
        }
        stepTray.removeAllViews()
        stepTray.visibility = View.VISIBLE
        val dark = isSystemDarkMode()
        steps.forEachIndexed { idx, (label, state) ->
            val icon = when (state) {
                "done" -> "✓"
                "running" -> "⏳"
                else -> "•"
            }
            val colorHex = when (state) {
                "done" -> if (dark) "#6EE7B7" else "#059669"
                "running" -> if (dark) "#FFFFFF" else "#0F172A"
                else -> if (dark) "#94A3B8" else "#64748B"
            }
            val row = TextView(this).apply {
                text = "$icon Step ${idx + 1}: $label"
                setTextColor(Color.parseColor(colorHex))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                maxLines = 1
                setPadding(0, dp(2), 0, dp(2))
            }
            stepTray.addView(row)
        }
    }

    private fun initQuickTts() {
        // Pure ElevenLabs Studio TTS via /api/tts + MediaPlayer (no Android TextToSpeech robot/overlap).
        isTtsReady = true
    }

    private fun speakGreetingAndListen(text: String) {
        pendingGreetingAfterTts = false
        if (isPhoneSilent()) {
            captionText.text = "Silent mode · Boliye..."
            ensureMicAndStartListening()
            return
        }
        captionText.text = text
        speakAndAutoListen(text)
    }

    private fun speakAndAutoListen(text: String) {
        val clean = text.replace(Regex("[*#_`]+"), "").replace(Regex("\\s+"), " ").trim()
        if (isPhoneSilent()) {
            isSpeaking = false
            setCapsuleStatus("Silent · Ready", false)
            scheduleAutoListen(280L)
            return
        }
        if (clean.isBlank()) {
            scheduleAutoListen(280L)
            return
        }
        // Strict half-duplex turn-taking: always stop mic BEFORE preparing or speaking TTS
        // so the assistant never talks over the user or captures its own speaker echo.
        clearPendingAutoListen()
        cancelListening()
        stopSpeaking()
        val seq = ++ttsPlaybackSeq
        isSpeaking = true
        setCapsuleStatus("Live · Preparing voice", true)

        networkExecutor.execute {
            var conn: HttpURLConnection? = null
            try {
                val url = URL("${BuildConfig.NOVA_API_BASE_URL}/api/tts")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 9000
                    readTimeout = 16000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    SecureKeyStore.getSecret(applicationContext, "auth_bearer")?.let { token ->
                        setRequestProperty("Authorization", "Bearer $token")
                    }
                }
                val prefs = getSharedPreferences("xenosh_voice_prefs", Context.MODE_PRIVATE)
                val voiceUri = prefs.getString("voice_uri", "el:cgSgspJ2msm6clMCkdW9") ?: "el:cgSgspJ2msm6clMCkdW9"
                val charId = prefs.getString("character_id", "jarvis-female") ?: "jarvis-female"
                val voiceTone = prefs.getString("voice_tone", "nova-studio") ?: "nova-studio"
                val modelId = prefs.getString("model_id", "eleven_multilingual_v2") ?: "eleven_multilingual_v2"
                val voiceLabel = prefs.getString("voice_label", "") ?: ""
                val payload = JSONObject().apply {
                    put("text", clean.take(400))
                    put("voiceName", voiceUri)
                    put("characterId", charId)
                    put("voiceTone", voiceTone)
                    put("modelId", modelId)
                    if (voiceLabel.isNotBlank()) put("voiceLabel", voiceLabel)
                }
                conn.outputStream.use { os ->
                    os.write(payload.toString().toByteArray(Charsets.UTF_8))
                }
                val code = conn.responseCode
                if (code != 200) throw IllegalStateException("TTS HTTP $code")
                val body = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { it.readText() }
                val json = JSONObject(body)
                if (!json.optBoolean("success", false)) {
                    throw IllegalStateException(json.optString("message", "ElevenLabs voice unavailable"))
                }
                val b64 = json.optString("audioBase64", "")
                if (b64.isBlank()) throw IllegalStateException("Empty ElevenLabs audio")
                val mime = json.optString("format", "audio/mpeg").lowercase(Locale.ROOT)
                val ext = if (mime.contains("wav")) "wav" else "mp3"
                val audioBytes = Base64.decode(b64, Base64.DEFAULT)
                val outFile = File(cacheDir, "xenosh_el_tts_$seq.$ext")
                outFile.writeBytes(audioBytes)

                handler.post {
                    if (isClosing || seq != ttsPlaybackSeq) {
                        outFile.delete()
                        return@post
                    }
                    playStudioAudioFile(outFile, seq)
                }
            } catch (err: Exception) {
                val msg = err.message?.take(64).orEmpty()
                handler.post {
                    if (seq != ttsPlaybackSeq) return@post
                    isSpeaking = false
                    if (!isClosing && !hasLaunchedExternalApp) {
                        setCapsuleStatus(
                            if (msg.contains("HTTP") || msg.contains("ElevenLabs")) "Voice unavailable" else "Ready · Listening",
                            false
                        )
                        scheduleAutoListen(340L)
                    }
                }
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {}
            }
        }
    }

    private fun requestSpeechAudioFocus() {
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            val attrs = AudioAttributes.Builder()
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .build()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(attrs)
                    .setWillPauseWhenDucked(false)
                    .build()
                audioFocusRequest = req
                am.requestAudioFocus(req)
            } else {
                @Suppress("DEPRECATION")
                am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            }
        } catch (_: Exception) {}
    }

    private fun abandonSpeechAudioFocus() {
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { am.abandonAudioFocusRequest(it) }
                audioFocusRequest = null
            } else {
                @Suppress("DEPRECATION")
                am.abandonAudioFocus(null)
            }
        } catch (_: Exception) {}
    }

    private fun playStudioAudioFile(file: File, seq: Int) {
        try {
            releaseTtsPlayer()
            ttsTempFile = file
            val player = MediaPlayer()
            ttsPlayer = player
            // Use USAGE_MEDIA (identical to the Web App HTMLAudioElement) so HiOS/Android 16 plays
            // full 44.1kHz ElevenLabs studio quality instead of thin mono accessibility audio.
            player.setAudioAttributes(
                AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .build()
            )
            player.setDataSource(file.absolutePath)
            player.setOnPreparedListener { mp ->
                if (isClosing || seq != ttsPlaybackSeq) {
                    releaseTtsPlayer()
                    return@setOnPreparedListener
                }
                requestSpeechAudioFocus()
                isSpeaking = true
                setCapsuleStatus("Live · Speaking", true)
                mp.start()
            }
            player.setOnCompletionListener {
                if (seq != ttsPlaybackSeq) return@setOnCompletionListener
                releaseTtsPlayer()
                isSpeaking = false
                if (!isClosing && !hasLaunchedExternalApp) {
                    scheduleAutoListen(360L)
                }
            }
            player.setOnErrorListener { _, _, _ ->
                if (seq != ttsPlaybackSeq) return@setOnErrorListener true
                releaseTtsPlayer()
                isSpeaking = false
                if (!isClosing && !hasLaunchedExternalApp) {
                    scheduleAutoListen(380L)
                }
                true
            }
            player.prepareAsync()
        } catch (_: Exception) {
            releaseTtsPlayer()
            isSpeaking = false
            if (!isClosing && !hasLaunchedExternalApp) {
                scheduleAutoListen(380L)
            }
        }
    }

    private fun releaseTtsPlayer() {
        try {
            ttsPlayer?.stop()
        } catch (_: Exception) {}
        try {
            ttsPlayer?.reset()
            ttsPlayer?.release()
        } catch (_: Exception) {}
        ttsPlayer = null
        abandonSpeechAudioFocus()
        try {
            ttsTempFile?.delete()
        } catch (_: Exception) {}
        ttsTempFile = null
    }

    private fun stopSpeaking() {
        ttsPlaybackSeq += 1
        isSpeaking = false
        releaseTtsPlayer()
    }

    private fun clearPendingAutoListen() {
        autoListenRunnable?.let { handler.removeCallbacks(it) }
        autoListenRunnable = null
    }

    private fun scheduleAutoListen(delayMs: Long) {
        clearPendingAutoListen()
        if (isClosing || isDestroyed || isFinishing || isBusy || isManuallyPaused || hasLaunchedExternalApp) return
        val r = Runnable {
            autoListenRunnable = null
            if (!isClosing && !isDestroyed && !isFinishing && !isBusy && !isManuallyPaused &&
                !isSpeaking && !isListening && !hasLaunchedExternalApp
            ) {
                ensureMicAndStartListening()
            }
        }
        autoListenRunnable = r
        handler.postDelayed(r, delayMs)
    }

    private fun ensureMicAndStartListening() {
        if (isClosing || isDestroyed || isFinishing || isManuallyPaused) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            isAwaitingSystemDialog = true
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), micPermissionCode)
            return
        }
        startNativeRecognition()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == micPermissionCode) {
            isAwaitingSystemDialog = false
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                isManuallyPaused = false
                startNativeRecognition()
            } else {
                isManuallyPaused = true
                setCapsuleStatus("Mic permission needed", false)
                captionText.text = "Please allow microphone permission to talk hands-free."
            }
        }
    }

    private fun teardownRecorder(deleteFile: Boolean = true) {
        vadRunnable?.let { handler.removeCallbacks(it) }
        vadRunnable = null
        maxRecordRunnable?.let { handler.removeCallbacks(it) }
        maxRecordRunnable = null
        val rec = mediaRecorder
        mediaRecorder = null
        if (rec != null) {
            try { rec.stop() } catch (_: Exception) {}
            try { rec.reset() } catch (_: Exception) {}
            try { rec.release() } catch (_: Exception) {}
        }
        if (deleteFile) {
            try { recordedAudioFile?.delete() } catch (_: Exception) {}
            recordedAudioFile = null
        }
    }

    private fun cancelListening() {
        captureSessionSeq++
        isListening = false
        teardownRecorder(deleteFile = true)
        auroraView.setVoiceLevel(0.12f)
        if (::pillBorderWrap.isInitialized) pillBorderWrap.setVoiceLevel(0.12f)
        applyDynamicAuraTheme()
    }

    /**
     * 100% ZERO-BEEP voice capture using silent MediaRecorder + adaptive amplitude VAD
     * sent to /api/transcribe. Never invokes Android SpeechRecognizer (eliminates HiOS/Android 16 chimes permanently).
     */
    private fun startNativeRecognition() {
        if (isClosing || isDestroyed || isFinishing) return
        teardownRecorder(deleteFile = true)
        val sessionId = ++captureSessionSeq

        val outFile = File(cacheDir, "xenosh_assist_${sessionId}.m4a")
        recordedAudioFile = outFile
        speechEnergyFrames = 0
        noiseFloorAmp = 450.0
        recordStartedAtMs = System.currentTimeMillis()
        lastSpeechDetectedAtMs = recordStartedAtMs

        try {
            val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(this)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }
            rec.setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
            rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            rec.setAudioSamplingRate(16000)
            rec.setAudioEncodingBitRate(48000)
            rec.setOutputFile(outFile.absolutePath)
            rec.prepare()
            rec.start()
            mediaRecorder = rec
            isListening = true
            setCapsuleStatus(if (isPhoneSilent()) "Silent · Listening" else "Live · Listening", false)
            auroraView.setProcessingMode(false)
        } catch (_: Exception) {
            teardownRecorder(deleteFile = true)
            isListening = false
            setCapsuleStatus("Mic error · Tap mic", false)
            return
        }

        val vadPoll = object : Runnable {
            override fun run() {
                if (sessionId != captureSessionSeq || !isListening || isClosing) return
                val rec = mediaRecorder ?: return
                val amp = try { rec.maxAmplitude.toDouble() } catch (_: Exception) { 0.0 }
                val norm = (amp / 14000.0).coerceIn(0.08, 1.0).toFloat()
                auroraView.setVoiceLevel(norm)
                if (::pillBorderWrap.isInitialized) pillBorderWrap.setVoiceLevel(norm)

                val now = System.currentTimeMillis()
                val elapsed = now - recordStartedAtMs
                // Adaptive background noise tracking during initial silence
                if (speechEnergyFrames < 4 && elapsed > 200L) {
                    noiseFloorAmp = noiseFloorAmp * 0.85 + amp * 0.15
                }
                val threshold = maxOf(1050.0, noiseFloorAmp * 2.55)
                if (amp > threshold) {
                    speechEnergyFrames++
                    lastSpeechDetectedAtMs = now
                    silentRetryCount = 0
                }

                // Wait until user actually finishes speaking (1.45s natural quiet after sustained speech)
                if (speechEnergyFrames >= 4 && (now - lastSpeechDetectedAtMs) >= 1450L) {
                    finishRecordingAndTranscribe(sessionId)
                    return
                }
                // Timeout gently on prolonged silence (8.0s)
                if (speechEnergyFrames < 4 && elapsed >= 8000L) {
                    cancelListening()
                    if (silentRetryCount < 3) {
                        silentRetryCount++
                        setCapsuleStatus("Live · Waiting...", false)
                        scheduleAutoListen(400L)
                    } else {
                        setCapsuleStatus("Paused · Tap mic", false)
                        captionText.text = "Dubara bolne ke liye mic tap karein."
                    }
                    return
                }

                vadRunnable = this
                handler.postDelayed(this, 65L)
            }
        }
        vadRunnable = vadPoll
        handler.postDelayed(vadPoll, 120L)

        // Hard safety cap (18s max utterance)
        val cap = Runnable {
            if (sessionId == captureSessionSeq && isListening) {
                finishRecordingAndTranscribe(sessionId)
            }
        }
        maxRecordRunnable = cap
        handler.postDelayed(cap, 18000L)
    }

    private fun finishRecordingAndTranscribe(sessionId: Int) {
        if (sessionId != captureSessionSeq) return
        captureSessionSeq++
        isListening = false
        val audioFile = recordedAudioFile
        teardownRecorder(deleteFile = false)
        auroraView.setVoiceLevel(0.14f)
        setCapsuleStatus("Understanding...", true)

        if (audioFile == null || !audioFile.exists() || audioFile.length() < 1200L) {
            try { audioFile?.delete() } catch (_: Exception) {}
            recordedAudioFile = null
            if (silentRetryCount < 3) {
                silentRetryCount++
                scheduleAutoListen(350L)
            }
            return
        }

        val capturedBytes = try {
            audioFile.readBytes()
        } catch (_: Exception) {
            ByteArray(0)
        } finally {
            try { audioFile.delete() } catch (_: Exception) {}
            recordedAudioFile = null
        }

        if (capturedBytes.size < 1200) {
            scheduleAutoListen(350L)
            return
        }

        val dataUrl = "data:audio/mp4;base64," + Base64.encodeToString(capturedBytes, Base64.NO_WRAP)
        networkExecutor.execute {
            var transcript = ""
            var conn: HttpURLConnection? = null
            try {
                val url = URL("${BuildConfig.NOVA_API_BASE_URL}/api/transcribe")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 9000
                    readTimeout = 18000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    SecureKeyStore.getSecret(applicationContext, "auth_bearer")?.let { token ->
                        setRequestProperty("Authorization", "Bearer $token")
                    }
                }
                val payload = JSONObject().apply {
                    put("audioBase64", dataUrl)
                    put("mimeType", "audio/mp4")
                    put("language", "hi")
                }
                conn.outputStream.use { os ->
                    os.write(payload.toString().toByteArray(Charsets.UTF_8))
                }
                if (conn.responseCode in 200..299) {
                    val bodyStr = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                    val obj = JSONObject(bodyStr)
                    transcript = obj.optString("text", "").trim()
                }
            } catch (_: Exception) {
                transcript = ""
            } finally {
                try { conn?.disconnect() } catch (_: Exception) {}
            }

            handler.post {
                if (isClosing || isDestroyed || isBusy || hasLaunchedExternalApp) return@post
                if (transcript.isBlank()) {
                    if (silentRetryCount < 3) {
                        silentRetryCount++
                        setCapsuleStatus("Live · Listening", false)
                        scheduleAutoListen(350L)
                    } else {
                        setCapsuleStatus("Paused · Tap mic", false)
                        captionText.text = "Awaaz clear nahi aayi — mic tap karke dubara boliye."
                    }
                    return@post
                }
                silentRetryCount = 0
                captionText.text = transcript
                handleSpokenCommand(transcript)
            }
        }
    }

    /**
     * Hands-free command router with:
     * 1. Dismiss commands ("bye / band karo / close / ruk jao")
     * 2. Explicit Screen View trigger ("screen dekho / display par kya hai")
     * 3. Multi-step chained phone commands with LIVE visual step-by-step tray
     * 4. General AI Q&A answered RIGHT inside the floating capsule (never forces full app open!)
     */
    private fun handleSpokenCommand(fullText: String) {
        val trimmed = fullText.trim()
        val lower = trimmed.lowercase(Locale.ROOT)
        auroraView.setProcessingMode(true)

        // 1. Hands-free close
        if (Regex("^(bye|good\\s*bye|close|exit|stop|band\\s*karo|band\\s*kar\\s*do|ruk\\s*jao|bas\\s*karo|chup\\s*ho\\s*jao|alvida)\\b[.!?]*$", RegexOption.IGNORE_CASE).matches(trimmed)) {
            dismissSmoothly()
            return
        }

        // 2. Explicit full-app request
        if (Regex("\\b(full\\s*app|pura\\s*app|xenosh\\s*kholo|open\\s*xenosh)\\b", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            openMainAppWithPrompt("")
            return
        }

        // 3. Screen / Display content question -> official one-shot MediaProjection
        val mentionsScreen = Regex("\\b(screen|display|isme|is\\s*screen|ye\\s*kya|yeh\\s*kya)\\b|स्क्रीन|डिस्प्ले", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        val asksLook = Regex("\\b(dekho|dekh|read|padho|batao|explain|what|analyze|kya\\s*hai|dikhao|check)\\b|देखो|पढ़ो|बताओ|क्या\\s*है", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        if (mentionsScreen && asksLook) {
            requestScreenCaptureAndAnalyze(trimmed)
            return
        }

        // 3b. Accessibility-service autonomous multi-step agent (Observe -> Plan -> Act -> Verify)
        // Route ANY multi-step app workflow (e.g., "WhatsApp kholo, Suman Kumar search karke Hi message bhejo")
        // directly to DeviceAgentController so it doesn't stop after merely launching the app!
        val mentionsApp = Regex(
            "\\b(whatsapp|watsep|watsapp|whatsap|instagram|insta|ig|youtube|yt|telegram|spotify|maps|chrome|settings|play\\s*store|messages|sms)\\b|व्हाट्सएप|इंस्टाग्राम|यूट्यूब|टेलीग्राम|स्पॉटिफाई|मैप्स|सेटिंग्स",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(lower)
        val hasFollowUpTask = Regex(
            "\\b(search|find|dhundho|dhoondho|dekho|nikalo|message|massage|msg|dm|chat|text|bhejo|bhej|send|likho|likh|play|bajao|chalao|comment|post|share|reply|profile|follow|like|tap|click|scroll|swipe|type|aur|phir|then|and|karke|kar\\s*ke|jao|jaake|jake|jakar|contact|naam|number|call|video|status|group|baat|padho|batao|mil|usko|usse|usme|isme)\\b|सर्च|ढूंढो|मैसेज|भेज|चलाओ|बजाओ|कमेंट|पोस्ट|शेयर|प्रोफाइल|करके|फिर|और|जाकर|चैट|कॉल|बात|मिल",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(lower)
        val wantsDirectControl = Regex(
            "\\b(tap|click|scroll|swipe|type|likho|comment|post|share|reply|back\\s*jao|go\\s*back|go\\s*home|recents|notifications|accessibility)\\b|क्लिक|स्क्रॉल|टाइप|वापस|कमेंट|पोस्ट|शेयर",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(lower)
        if (wantsDirectControl || (mentionsApp && hasFollowUpTask)) {
            if (XenoshAccessibilityService.isServiceEnabled()) {
                isBusy = true
                clearPendingAutoListen()
                cancelListening()
                stopSpeaking()
                // Minimize overlay into the corner orb so the target app (WhatsApp/Instagram/etc.)
                // owns full foreground window focus while the top-left tracker shows live progress.
                toggleMiniOrbMode(true)
                DeviceAgentController.startTask(this, trimmed)
                return
            } else {
                showAccessibilityDisclosureCard(trimmed)
                speakAndAutoListen("Accessibility service abhi band hai. App open karne se pehle Accessibility on karein, tabhi Xenosh andar ka kaam kar payega.")
                return
            }
        }
        if (lower.contains("accessibility") && !XenoshAccessibilityService.isServiceEnabled()) {
            showAccessibilityDisclosureCard(trimmed)
            speakAndAutoListen("Accessibility service abhi band hai. Screen par instruction di gayi hai.")
            return
        }

        // 4. Multi-step chained commands split on aur / phir / then / uske baad / and / , / और / फिर
        val rawSegments = trimmed
            .split(Regex("\\s+(?:aur|phir|then|uske\\s*baad|and)\\s+|,\\s*|और\\s+|फिर\\s+", RegexOption.IGNORE_CASE))
            .map { it.trim() }
            .filter { it.length >= 3 }

        // First try cohesive rich Instagram/YouTube/Maps/Spotify/WhatsApp chain
        val wholeAction = tryExecuteSingleCommand(trimmed, dryRun = true)
        if (wholeAction != null) {
            val steps = mutableListOf(trimmed to wholeAction)
            if (rawSegments.size >= 2) {
                for (seg in rawSegments) {
                    val segLower = seg.lowercase(Locale.ROOT)
                    val isSideAction =
                        (segLower.contains("torch") || segLower.contains("flashlight") ||
                            segLower.contains("volume") || segLower.contains("remind") ||
                            segLower.contains("alarm") || segLower.contains("timer")) &&
                            !lower.startsWith(segLower)
                    if (isSideAction) {
                        tryExecuteSingleCommand(seg, dryRun = true)?.let { steps.add(seg to it) }
                    }
                }
            }
            executeStepsSequentially(steps)
            return
        }

        // Otherwise resolve each segment independently step-by-step
        if (rawSegments.size >= 2) {
            var activeApp = ""
            val resolved = mutableListOf<Pair<String, String>>()
            for (seg in rawSegments) {
                val cmdToRun = if (tryExecuteSingleCommand(seg, dryRun = true) != null) {
                    seg
                } else if (activeApp.isNotEmpty() && tryExecuteSingleCommand("$activeApp $seg", dryRun = true) != null) {
                    "$activeApp $seg"
                } else null

                if (cmdToRun != null) {
                    val label = tryExecuteSingleCommand(cmdToRun, dryRun = true) ?: cmdToRun
                    resolved.add(cmdToRun to label)
                    val sl = seg.lowercase(Locale.ROOT)
                    when {
                        sl.contains("instagram") || sl.contains("insta") || sl.contains("इंस्टाग्राम") -> activeApp = "instagram"
                        sl.contains("youtube") || sl.contains("यूट्यूब") -> activeApp = "youtube"
                        sl.contains("maps") || sl.contains("मैप्स") -> activeApp = "maps"
                        sl.contains("spotify") || sl.contains("स्पॉटिफाई") -> activeApp = "spotify"
                        sl.contains("whatsapp") || sl.contains("watsep") -> activeApp = "whatsapp"
                    }
                }
            }
            if (resolved.isNotEmpty()) {
                executeStepsSequentially(resolved)
                return
            }
        }

        // 5. General AI Q&A -> answer right inside the floating capsule (never opens full app!)
        askBackendAiInline(trimmed, screenBase64Jpeg = null)
    }

    private fun executeStepsSequentially(steps: List<Pair<String, String>>) {
        isBusy = true
        val uiStates = steps.map { it.second to "pending" }.toMutableList()
        val confirmations = mutableListOf<String>()

        fun syncTracker(activeIdx: Int, finished: Boolean) {
            isTrackerMinimized = false
            taskTrackerCard.visibility = View.VISIBLE
            val doneCount = uiStates.count { it.second == "done" }
            val pct = if (finished) 100 else ((doneCount.toFloat() / steps.size.coerceAtLeast(1)) * 90f).toInt().coerceIn(8, 92)
            taskTrackerTitle.text = if (finished) "COMPLETED · 100%" else "EXECUTING · $pct%"
            taskTrackerSubtitle.text = steps.firstOrNull()?.second?.take(38) ?: "Running task"
            taskTrackerProgress.progress = pct
            taskTrackerStepsBox.removeAllViews()
            val dark = isSystemDarkMode()
            uiStates.forEachIndexed { idx, (label, st) ->
                val (icon, color) = when {
                    st == "done" -> "✓" to (if (dark) "#6EE7B7" else "#059669")
                    idx == activeIdx && !finished -> "●" to (if (dark) "#38BDF8" else "#0284C7")
                    else -> "○" to (if (dark) "#64748B" else "#94A3B8")
                }
                taskTrackerStepsBox.addView(TextView(this).apply {
                    text = "$icon Step ${idx + 1}: $label"
                    setTextColor(Color.parseColor(color))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                    typeface = if (idx == activeIdx && !finished) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                    maxLines = 1
                    setPadding(0, dp(2), 0, dp(2))
                })
            }
            taskTrackerFooter.removeAllViews()
            if (finished) {
                taskTrackerFooter.addView(
                    makeTrayPill(
                        "Close",
                        if (dark) "#26FFFFFF" else "#140F172A",
                        if (dark) "#E2E8F0" else "#0F172A"
                    ) {
                        taskTrackerCard.visibility = View.GONE
                    }
                )
            }
        }

        fun runNext(index: Int) {
            if (isClosing) {
                isBusy = false
                return
            }
            if (index >= steps.size) {
                isBusy = false
                val reply = confirmations.distinct().joinToString(" ")
                setCapsuleStatus("Done", false)
                captionText.text = reply
                syncTracker(steps.size, finished = true)
                speakAndAutoListen(reply)
                return
            }
            uiStates[index] = uiStates[index].first to "running"
            renderSteps(uiStates)
            syncTracker(index, finished = false)
            setCapsuleStatus("Step ${index + 1}/${steps.size}", true)

            val (cmd, _) = steps[index]
            val resultText = tryExecuteSingleCommand(cmd, dryRun = false)
            if (resultText != null) {
                confirmations.add(resultText)
                uiStates[index] = resultText.take(52) to "done"
            } else {
                uiStates[index] = uiStates[index].first to "done"
            }
            renderSteps(uiStates)
            syncTracker(index, finished = false)

            handler.postDelayed({ runNext(index + 1) }, 340L)
        }

        runNext(0)
    }

    private fun requestScreenCaptureAndAnalyze(prompt: String) {
        val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
        if (mpm == null) {
            captionText.text = "Is phone par screen capture available nahi hai."
            speakAndAutoListen("Is phone par screen capture available nahi hai.")
            return
        }
        isBusy = true
        clearPendingAutoListen()
        cancelListening()
        stopSpeaking()
        pendingScreenPrompt = prompt
        setCapsuleStatus("Allow screen view", true)
        captionText.text = "Screen share allow karein — sirf 1 photo lekar turant band ho jayega."
        try {
            isAwaitingSystemDialog = true
            screenCaptureLauncher.launch(mpm.createScreenCaptureIntent())
        } catch (_: Exception) {
            isAwaitingSystemDialog = false
            isBusy = false
            captionText.text = "Screen capture start nahi ho saka."
            scheduleAutoListen(500L)
        }
    }

    private fun captureSingleScreenFrameAndAnalyze(resultCode: Int, data: Intent, prompt: String) {
        setCapsuleStatus("Seeing screen...", true)
        captionText.text = "Display dekh rahi hoon..."

        try {
            val svcIntent = Intent(this, ScreenCaptureService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svcIntent)
            } else {
                startService(svcIntent)
            }
        } catch (_: Exception) {
            isBusy = false
            captionText.text = "Screen service start nahi ho saki."
            scheduleAutoListen(500L)
            return
        }

        // Poll until ScreenCaptureService finishes startForeground() (Android 14–16 requirement)
        fun attemptStartProjection(retriesLeft: Int) {
            if (isClosing || isDestroyed) {
                cleanupScreenCapture()
                return
            }
            if (!ScreenCaptureService.isRunning && retriesLeft > 0) {
                handler.postDelayed({ attemptStartProjection(retriesLeft - 1) }, 120L)
                return
            }
            try {
                val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
                val projection = mpm?.getMediaProjection(resultCode, data)
                if (projection == null) {
                    cleanupScreenCapture()
                    isBusy = false
                    captionText.text = "Screen access nahi mila."
                    scheduleAutoListen(500L)
                    return
                }
                mediaProjection = projection
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    projection.registerCallback(object : MediaProjection.Callback() {
                        override fun onStop() {
                            cleanupScreenCapture()
                        }
                    }, handler)
                }

                val (rawW, rawH, _) = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    val bounds = windowManager.currentWindowMetrics.bounds
                    Triple(bounds.width(), bounds.height(), resources.displayMetrics.densityDpi)
                } else {
                    val metrics = DisplayMetrics()
                    @Suppress("DEPRECATION")
                    windowManager.defaultDisplay.getRealMetrics(metrics)
                    Triple(metrics.widthPixels, metrics.heightPixels, metrics.densityDpi)
                }
                val targetW = (rawW / 2).coerceIn(360, 720)
                val targetH = (rawH / 2).coerceIn(640, 1280)
                val reader = ImageReader.newInstance(targetW, targetH, PixelFormat.RGBA_8888, 2)
                imageReader = reader

                virtualDisplay = projection.createVirtualDisplay(
                    "XenoshOneShot",
                    targetW,
                    targetH,
                    metricsOrDensity(targetW, targetH),
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                    reader.surface,
                    null,
                    handler
                )

                var captured = false
                reader.setOnImageAvailableListener({ ir ->
                    if (captured) return@setOnImageAvailableListener
                    val img = ir.acquireLatestImage() ?: return@setOnImageAvailableListener
                    captured = true
                    try {
                        val plane = img.planes[0]
                        val buffer = plane.buffer
                        val pixelStride = plane.pixelStride
                        val rowStride = plane.rowStride
                        val rowPadding = rowStride - pixelStride * targetW
                        val rawBitmap = Bitmap.createBitmap(
                            targetW + rowPadding / pixelStride,
                            targetH,
                            Bitmap.Config.ARGB_8888
                        )
                        rawBitmap.copyPixelsFromBuffer(buffer)
                        val cropped = Bitmap.createBitmap(rawBitmap, 0, 0, targetW, targetH)
                        rawBitmap.recycle()

                        val out = ByteArrayOutputStream()
                        cropped.compress(Bitmap.CompressFormat.JPEG, 78, out)
                        cropped.recycle()
                        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)

                        // Immediately release screen capture after 1 single snapshot!
                        cleanupScreenCapture()
                        askBackendAiInline(prompt, b64)
                    } catch (_: Exception) {
                        cleanupScreenCapture()
                        isBusy = false
                        captionText.text = "Screen photo read nahi ho payi."
                        scheduleAutoListen(500L)
                    } finally {
                        img.close()
                    }
                }, handler)

                // Safety timeout so capture service never lingers
                handler.postDelayed({
                    if (!captured) {
                        cleanupScreenCapture()
                        isBusy = false
                        captionText.text = "Screen capture timeout ho gaya."
                        scheduleAutoListen(500L)
                    }
                }, 4000L)
            } catch (_: Exception) {
                cleanupScreenCapture()
                isBusy = false
                captionText.text = "Screen capture fail ho gaya."
                scheduleAutoListen(500L)
            }
        }
        attemptStartProjection(retriesLeft = 12)
    }

    private fun metricsOrDensity(@Suppress("UNUSED_PARAMETER") w: Int, @Suppress("UNUSED_PARAMETER") h: Int): Int =
        resources.displayMetrics.densityDpi

    private fun cleanupScreenCapture() {
        try {
            imageReader?.setOnImageAvailableListener(null, null)
            imageReader?.close()
            imageReader = null
        } catch (_: Exception) {}
        try {
            virtualDisplay?.release()
            virtualDisplay = null
        } catch (_: Exception) {}
        try {
            mediaProjection?.stop()
            mediaProjection = null
        } catch (_: Exception) {}
        try {
            stopService(Intent(this, ScreenCaptureService::class.java))
        } catch (_: Exception) {}
    }

    private fun askBackendAiInline(prompt: String, screenBase64Jpeg: String?) {
        isBusy = true
        setCapsuleStatus(if (screenBase64Jpeg != null) "Reading screen..." else "Thinking...", true)
        captionText.text = if (screenBase64Jpeg != null) "Screen samajh rahi hoon..." else "Soch rahi hoon..."

        networkExecutor.execute {
            var replyText = ""
            var errorHint = ""
            for (attempt in 0..1) {
                var conn: HttpURLConnection? = null
                try {
                    val url = URL("${BuildConfig.NOVA_API_BASE_URL}/api/chat")
                    conn = (url.openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        connectTimeout = 10000
                        readTimeout = 28000
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                        setRequestProperty("Accept", "text/event-stream")
                        SecureKeyStore.getSecret(applicationContext, "auth_bearer")?.let { token ->
                            setRequestProperty("Authorization", "Bearer $token")
                        }
                    }

                    val name = getSavedUserName()
                    val body = JSONObject().apply {
                        put("messages", JSONArray().apply {
                            put(JSONObject().apply {
                                put("role", "user")
                                put("content", "Short natural Hinglish voice reply (max 2 sentences, user name $name): $prompt")
                            })
                        })
                        put("model", "auto")
                        put("language", "hinglish")
                        put("isVoiceMode", true)
                        put("responseLength", "short")
                        if (!screenBase64Jpeg.isNullOrBlank()) {
                            put("images", JSONArray().apply {
                                put(JSONObject().apply {
                                    put("mimeType", "image/jpeg")
                                    put("base64", screenBase64Jpeg)
                                    put("name", "screen-snapshot.jpg")
                                })
                            })
                        }
                    }

                    conn.outputStream.use { os ->
                        os.write(body.toString().toByteArray(Charsets.UTF_8))
                    }

                    val code = conn.responseCode
                    if (code in 200..299) {
                        val sb = StringBuilder()
                        var currentEvent = ""
                        BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { br ->
                            var line: String?
                            while (br.readLine().also { line = it } != null) {
                                if (isClosing) break
                                val l = line.orEmpty()
                                if (l.isEmpty()) {
                                    currentEvent = ""
                                } else if (l.startsWith("event:")) {
                                    currentEvent = l.substringAfter("event:").trim()
                                } else if (l.startsWith("data:")) {
                                    val dataStr = l.substringAfter("data:").trim()
                                    if (currentEvent == "delta") {
                                        try {
                                            val obj = JSONObject(dataStr)
                                            sb.append(obj.optString("content", ""))
                                        } catch (_: Exception) {}
                                    } else if (currentEvent == "error") {
                                        try {
                                            errorHint = JSONObject(dataStr).optString("error", "")
                                        } catch (_: Exception) {}
                                    }
                                }
                            }
                        }
                        replyText = sb.toString()
                            .replace(Regex("\\[ACTION:.*?\\]|\\[FOLLOWUPS:.*?\\]", RegexOption.DOT_MATCHES_ALL), "")
                            .replace(Regex("[*#_`]+"), "")
                            .replace(Regex("\\s+"), " ")
                            .trim()
                        break
                    } else {
                        val errBody = try {
                            conn.errorStream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                        } catch (_: Exception) { "" }
                        errorHint = try {
                            JSONObject(errBody).optString("error", "")
                        } catch (_: Exception) { "" }
                        if (code !in 500..504 && code != 429) break
                    }
                } catch (_: Exception) {
                    if (attempt == 1) replyText = ""
                } finally {
                    try { conn?.disconnect() } catch (_: Exception) {}
                }
                if (attempt == 0 && !isClosing) {
                    try { Thread.sleep(700L) } catch (_: InterruptedException) { break }
                }
            }

            handler.post {
                isBusy = false
                if (isClosing || isDestroyed) return@post
                val finalReply = replyText.ifBlank {
                    errorHint.ifBlank {
                        "Abhi jawab nahi mil paaya — internet check karein ya ↗ dabakar Xenosh kholein."
                    }
                }
                beginPillTransition()
                captionText.text = finalReply.take(420)
                updatePillCornerShape()
                setCapsuleStatus("Live · Speaking", false)
                speakAndAutoListen(finalReply.take(260))
            }
        }
    }

    private fun tryExecuteSingleCommand(raw: String, dryRun: Boolean): String? {
        val text = raw.trim()
        val lower = text.lowercase(Locale.ROOT)

        // 1. Instagram profile / search / DM
        val isInsta = Regex("\\b(instagram|insta|ig)\\b|इंस्टाग्राम", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        val wantsSearch = Regex("\\b(search|find|dhundho|dhoondho|dekho|profile|account|id|nikalo)\\b|सर्च|ढूंढो|प्रोफाइल", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        val wantsDm = Regex("\\b(message|massage|msg|dm|chat|text|bhejo|bhej)\\b|मैसेज|भेजो", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        if (isInsta && (wantsSearch || wantsDm)) {
            val preMsg = if (wantsDm) {
                text.split(Regex("\\b(?:aur|phir|then|and|uske\\s*baad)?\\s*(?:usse|usko|ise|ko)?\\s*(?:message|massage|msg|dm|bhejo|send)\\b|मैसेज", RegexOption.IGNORE_CASE)).firstOrNull() ?: text
            } else text
            val atMatch = Regex("@([a-zA-Z0-9._]{2,30})").find(preMsg)
            val cleanedTarget = atMatch?.groupValues?.get(1) ?: preMsg
                .replace(Regex("\\b(instagram|insta|ig|open|kholo|khol|chalu|karo|usme|isme|mein|me|par|pe|ka|ki|ke|ko|profile|account|id|user|username|name|naam|search|dhundho|dhoondho|find|dekho|nikalo|aur|phir|then|and|message|massage|msg|dm|bhejo|send|karna|hai)\\b|इंस्टाग्राम|खोलो|सर्च|मैसेज|भेजो|प्रोफाइल|नाम|को|में|और", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("[,:;!?]+"), " ")
                .replace(Regex("\\s+"), " ")
                .trim()
            val msgMatch = if (wantsDm) {
                Regex("\\b(?:message|massage|msg|dm|bhejo|send|likho)\\s*(?:ki|that|:|-)?\\s+([\\s\\S]+)$", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1)
                    ?.replace(Regex("\\b(?:karna|bhejna|hai|he|karo)\\s*$", RegexOption.IGNORE_CASE), "")
                    ?.trim()
                    .orEmpty()
            } else ""
            val mode = if (wantsDm) "dm" else if (!cleanedTarget.contains(" ") && cleanedTarget.isNotEmpty()) "profile" else "search"
            if (cleanedTarget.isNotBlank()) {
                if (!dryRun) {
                    if (msgMatch.isNotBlank() && !Regex("^(karo|karna|bhejo|search|profile|hai|he)$", RegexOption.IGNORE_CASE).matches(msgMatch)) {
                        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        cm?.setPrimaryClip(ClipData.newPlainText("Xenosh Message", msgMatch))
                    }
                    hasLaunchedExternalApp = true
                    MainActivity.launchInstagramIntent(this, mode, cleanedTarget, msgMatch)
                }
                return if (wantsDm && msgMatch.isNotBlank()) {
                    "Instagram par $cleanedTarget khola — message copy ho gaya!"
                } else if (wantsDm) {
                    "Instagram par $cleanedTarget khola — message ke liye profile select karo!"
                } else {
                    "Instagram par $cleanedTarget search/open kar raha hoon!"
                }
            }
        }

        // 2. YouTube search
        if (Regex("\\b(youtube|yt|you\\s*tube)\\b|यूट्यूब", RegexOption.IGNORE_CASE).containsMatchIn(lower) &&
            Regex("\\b(search|play|bajao|chalao|dikhao|dhundho|find|dekho|lagao|sunao)\\b|सर्च|चलाओ|बजाओ|दिखाओ", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        ) {
            val q = text.replace(Regex("\\b(youtube|yt|you\\s*tube|open|kholo|khol|chalu|karo|aur|phir|then|and|pe|par|mein|me|search|play|bajao|chalao|dikhao|dhundho|find|dekho|lagao|sunao|video|videos|song|songs|gaana|gana)\\b|यूट्यूब|खोलो|सर्च|चलाओ|बजाओ|दिखाओ|पर|में|और", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("\\s+"), " ").trim()
            if (q.length >= 2) {
                if (!dryRun) {
                    hasLaunchedExternalApp = true
                    MainActivity.launchYouTubeSearchIntent(this, q)
                }
                return "YouTube par \"$q\" search kar raha hoon!"
            }
        }

        // 3. Google Maps search / navigation
        if (Regex("\\b(google\\s*maps|maps|map|direction|directions|navigate|rasta|route)\\b|मैप्स|रास्ता", RegexOption.IGNORE_CASE).containsMatchIn(lower) &&
            Regex("\\b(search|find|dikhao|batao|to|open|kholo|navigate|direction|directions|route|near|nearest)\\b|खोलो|सर्च|दिखाओ", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        ) {
            val nav = Regex("\\b(navigate|direction|directions|rasta|route)\\b|रास्ता", RegexOption.IGNORE_CASE).containsMatchIn(lower)
            val q = text.replace(Regex("\\b(google\\s*maps|maps|map|open|kholo|khol|aur|phir|then|and|pe|par|mein|me|search|find|dikhao|batao|navigate|direction|directions|route|rasta|to|for|karo)\\b|मैप्स|खोलो|सर्च|दिखाओ|रास्ता|और", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("\\s+"), " ").trim()
            if (q.length >= 2) {
                if (!dryRun) {
                    hasLaunchedExternalApp = true
                    MainActivity.launchMapsSearchIntent(this, q, nav)
                }
                return if (nav) "Maps mein $q ka rasta khol raha hoon!" else "Maps par $q search kar raha hoon!"
            }
        }

        // 4. Spotify search
        if (Regex("\\bspotify\\b|स्पॉटिफाई", RegexOption.IGNORE_CASE).containsMatchIn(lower) &&
            Regex("\\b(search|play|bajao|chalao|sunao|lagao|find)\\b|सर्च|बजाओ|चलाओ", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        ) {
            val q = text.replace(Regex("\\b(spotify|open|kholo|khol|aur|phir|then|and|pe|par|mein|me|search|play|bajao|chalao|sunao|lagao|find|karo|song|songs|music|gaana|gana)\\b|स्पॉटिफाई|खोलो|सर्च|बजाओ|चलाओ|और", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("\\s+"), " ").trim()
            if (q.length >= 2) {
                if (!dryRun) {
                    hasLaunchedExternalApp = true
                    MainActivity.launchSpotifySearchIntent(this, q)
                }
                return "Spotify par $q search kar raha hoon!"
            }
        }

        // 5. WhatsApp message
        if (Regex("\\b(whatsapp|watsep|watsapp|whatsap)\\b|व्हाट्सएप", RegexOption.IGNORE_CASE).containsMatchIn(lower) &&
            Regex("\\b(message|massage|msg|bhejo|send|likho|karna)\\b|मैसेज|भेज", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        ) {
            val digits = Regex("(\\+?\\d[\\d\\s-]{8,14}\\d)").find(text)?.groupValues?.get(1)?.replace(Regex("[^0-9]"), "").orEmpty()
            val phone = if (digits.length == 10) "91$digits" else digits
            val msg = Regex("\\b(?:message|massage|msg|bhejo|send|likho|ki)\\s*[:,-]?\\s+([\\s\\S]+)$", RegexOption.IGNORE_CASE)
                .find(text)?.groupValues?.get(1)?.trim().orEmpty()
            if (msg.isNotBlank() && !Regex("^(karna|hai|he|bhejna)$", RegexOption.IGNORE_CASE).matches(msg)) {
                if (!dryRun) {
                    val uri = if (phone.isNotEmpty()) {
                        Uri.parse("https://api.whatsapp.com/send?phone=$phone&text=${Uri.encode(msg)}")
                    } else {
                        Uri.parse("https://wa.me/?text=${Uri.encode(msg)}")
                    }
                    val i = Intent(Intent.ACTION_VIEW, uri).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        if (packageManager.getLaunchIntentForPackage("com.whatsapp") != null) {
                            setPackage("com.whatsapp")
                        }
                    }
                    hasLaunchedExternalApp = true
                    startActivity(i)
                }
                return "WhatsApp message ready hai — Send tap kar dijiye!"
            }
        }

        // 6. Flashlight
        if (Regex("\\b(flashlight|flash\\s*light|torch)\\b|टॉर्च|फ्लैशलाइट", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            val off = Regex("\\b(off|band|stop|close)\\b|बंद", RegexOption.IGNORE_CASE).containsMatchIn(lower)
            val on = Regex("\\b(on|chalu|jala|start|open)\\b|चालू|ऑन", RegexOption.IGNORE_CASE).containsMatchIn(lower)
            if (on || off) {
                val enabled = on && !off
                if (!dryRun && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    val cm = getSystemService(Context.CAMERA_SERVICE) as? CameraManager
                    cm?.cameraIdList?.firstOrNull()?.let { cm.setTorchMode(it, enabled) }
                }
                return if (enabled) "Torch on kar diya!" else "Torch band kar diya!"
            }
        }

        // 7. Volume
        if (Regex("\\b(volume|awaaz|awaz|sound)\\b|आवाज़|वॉल्यूम", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return null
            return when {
                lower.contains("unmute") -> {
                    if (!dryRun) am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI)
                    "Unmute kar diya!"
                }
                lower.contains("mute") || lower.contains("chup") || lower.contains("म्यूट") -> {
                    if (!dryRun) am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI)
                    "Phone mute kar diya!"
                }
                Regex("\\b(up|badhao|badha|tez|increase|high)\\b|बढ़ा", RegexOption.IGNORE_CASE).containsMatchIn(lower) -> {
                    if (!dryRun) am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                    "Volume badha diya!"
                }
                Regex("\\b(down|kam|dheere|decrease|low)\\b|कम", RegexOption.IGNORE_CASE).containsMatchIn(lower) -> {
                    if (!dryRun) am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                    "Volume kam kar diya!"
                }
                else -> null
            }
        }

        // 8. Alarm
        if (Regex("\\balarm\\b|अलार्म", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            val m = Regex("(\\d{1,2})(?::(\\d{2}))?\\s*(baje|am|pm|बजे)", RegexOption.IGNORE_CASE).find(lower)
            if (m != null) {
                var hour = m.groupValues[1].toIntOrNull() ?: 7
                val min = m.groupValues[2].toIntOrNull() ?: 0
                val isNight = Regex("pm|shaam|sham|raat|night|शाम|रात", RegexOption.IGNORE_CASE).containsMatchIn(lower)
                if (isNight && hour < 12) hour += 12
                if (!dryRun) {
                    hasLaunchedExternalApp = true
                    startActivity(
                        Intent(AlarmClock.ACTION_SET_ALARM)
                            .putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
                            .putExtra(AlarmClock.EXTRA_MINUTES, min.coerceIn(0, 59))
                            .putExtra(AlarmClock.EXTRA_MESSAGE, "Xenosh Alarm")
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                }
                return "Alarm set karne ke liye Clock khol diya!"
            }
        }

        // 9. Reminder (Play Protect safe setAndAllowWhileIdle)
        if (Regex("\\b(remind|reminder|yaad\\s*dila)\\b|रिमाइंडर|याद\\s*दिला", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            val rel = Regex("(\\d+)\\s*(min|minute|sec|second|ghanta|ghante|hr|hour)", RegexOption.IGNORE_CASE).find(lower)
            val triggerMs: Long? = if (rel != null) {
                val v = rel.groupValues[1].toLongOrNull() ?: 10L
                val u = rel.groupValues[2].lowercase(Locale.ROOT)
                val add = when {
                    u.startsWith("sec") -> v * 1000L
                    u.startsWith("hr") || u.startsWith("hour") || u.startsWith("ghant") -> v * 3_600_000L
                    else -> v * 60_000L
                }
                System.currentTimeMillis() + add
            } else {
                val baje = Regex("(\\d{1,2})(?::(\\d{2}))?\\s*(baje|am|pm|बजे)", RegexOption.IGNORE_CASE).find(lower)
                if (baje != null) {
                    var h = baje.groupValues[1].toIntOrNull() ?: 8
                    val min = baje.groupValues[2].toIntOrNull() ?: 0
                    val isNight = Regex("pm|shaam|sham|raat|night|शाम|रात", RegexOption.IGNORE_CASE).containsMatchIn(lower)
                    if (isNight && h < 12) h += 12
                    val cal = Calendar.getInstance().apply {
                        set(Calendar.HOUR_OF_DAY, h.coerceIn(0, 23))
                        set(Calendar.MINUTE, min.coerceIn(0, 59))
                        set(Calendar.SECOND, 0)
                    }
                    if (cal.timeInMillis <= System.currentTimeMillis()) cal.add(Calendar.DAY_OF_YEAR, 1)
                    cal.timeInMillis
                } else null
            }
            if (triggerMs != null) {
                val title = text.replace(Regex("\\b(mujhe|remind|reminder|karna|karo|yaad|dila|dena|ki|baje|subah|shaam|raat|kal|min|minute|baad|am|pm)\\b|\\d+[:\\d]*", RegexOption.IGNORE_CASE), " ")
                    .replace(Regex("\\s+"), " ").trim().ifBlank { "Xenosh Reminder" }
                if (!dryRun) {
                    val am = getSystemService(Context.ALARM_SERVICE) as? AlarmManager
                    val remId = "ov_${System.currentTimeMillis()}"
                    val intent = Intent(this, NovaReminderReceiver::class.java).apply {
                        putExtra(NovaReminderReceiver.EXTRA_ID, remId)
                        putExtra(NovaReminderReceiver.EXTRA_TITLE, title)
                    }
                    val pi = PendingIntent.getBroadcast(
                        this, remId.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                    )
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am?.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, pi)
                    } else {
                        am?.set(AlarmManager.RTC_WAKEUP, triggerMs, pi)
                    }
                }
                return "Reminder set: \"$title\""
            }
        }

        // 10. Web search
        if (Regex("\\b(google|chrome)\\b|गूगल|क्रोम", RegexOption.IGNORE_CASE).containsMatchIn(lower) &&
            Regex("\\b(search|find|dhundho)\\b|सर्च|ढूंढो", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        ) {
            val q = text.replace(Regex("\\b(google|chrome|open|kholo|aur|phir|pe|par|search|for|find|karo)\\b|गूगल|क्रोम|खोलो|सर्च", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("\\s+"), " ").trim()
            if (q.length >= 2) {
                if (!dryRun) {
                    hasLaunchedExternalApp = true
                    MainActivity.launchWebSearchIntent(this, q)
                }
                return "Google par \"$q\" search kar raha hoon!"
            }
        }

        // 11. Dial phone
        if (Regex("\\b(call|dial)\\b|कॉल", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            val digits = Regex("(\\+?\\d[\\d\\s-]{8,14}\\d)").find(text)?.groupValues?.get(1)?.replace(Regex("[^0-9+]"), "").orEmpty()
            if (digits.length >= 10) {
                if (!dryRun) {
                    hasLaunchedExternalApp = true
                    startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$digits")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
                return "Dialer khol diya hai!"
            }
        }

        // 12. Open common apps
        if (Regex("\\b(open|kholo|khol|chalu|launch|start)\\b|खोलो|खोल", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            val apps = listOf(
                "instagram" to "com.instagram.android",
                "insta" to "com.instagram.android",
                "whatsapp" to "com.whatsapp",
                "youtube" to "com.google.android.youtube",
                "spotify" to "com.spotify.music",
                "maps" to "com.google.android.apps.maps",
                "telegram" to "org.telegram.messenger",
                "chrome" to "com.android.chrome",
                "calculator" to "com.google.android.calculator",
                "calendar" to "com.google.android.calendar",
                "playstore" to "com.android.vending"
            )
            for ((k, pkg) in apps) {
                if (lower.contains(k)) {
                    val launch = packageManager.getLaunchIntentForPackage(pkg)
                    if (launch != null) {
                        if (!dryRun) {
                            hasLaunchedExternalApp = true
                            startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        }
                        return "${k.replaceFirstChar { it.uppercase() }} khol raha hoon!"
                    }
                }
            }
            if (lower.contains("camera") || lower.contains("कैमरा")) {
                if (!dryRun) {
                    hasLaunchedExternalApp = true
                    startActivity(Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
                return "Camera khol raha hoon!"
            }
            if (lower.contains("settings") || lower.contains("सेटिंग्स")) {
                if (!dryRun) {
                    hasLaunchedExternalApp = true
                    startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
                return "Settings khol raha hoon!"
            }
        }

        return null
    }

    private fun openMainAppWithPrompt(prompt: String) {
        val intent = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            if (prompt.isNotBlank()) {
                putExtra(MainActivity.EXTRA_PROMPT_TEXT, prompt)
            }
        }
        startActivity(intent)
        dismissSmoothly()
    }

    private fun dismissSmoothly() {
        if (isClosing) return
        isClosing = true
        cleanupScreenCapture()
        cancelListening()
        stopSpeaking()
        dockStack.animate()
            .translationY(dp(90).toFloat())
            .alpha(0f)
            .setDuration(170L)
            .withEndAction {
                finish()
                @Suppress("DEPRECATION")
                overridePendingTransition(0, 0)
            }
            .start()
    }

    private fun showAccessibilityDisclosureCard(goal: String) {
        isTrackerMinimized = false
        isTrackerExpanded = true
        taskTrackerCard.visibility = View.VISIBLE
        taskTrackerProgress.visibility = View.VISIBLE
        taskTrackerProgress.progress = 0
        taskTrackerSubtitle.visibility = View.VISIBLE
        taskTrackerBody.visibility = View.VISIBLE
        taskTrackerFooter.visibility = View.VISIBLE
        taskTrackerTitle.text = "ACCESS DISCLOSURE"
        taskTrackerSubtitle.text = "Explicit consent required"
        taskTrackerStepsBox.removeAllViews()

        val lines = listOf(
            "• Reads visible screen layout only while a task runs.",
            "• Zero background monitoring when idle; Stop notification visible.",
            "• Passwords, PINs, OTPs, banking, UPI & auth screens are blocked.",
            "1. Tap App Info (⋮) → Allow restricted settings.",
            "2. Then tap Accessibility → turn Xenosh on manually."
        )
        val dark = isSystemDarkMode()
        lines.forEachIndexed { idx, line ->
            taskTrackerStepsBox.addView(TextView(this).apply {
                text = line
                setTextColor(
                    Color.parseColor(
                        if (idx >= 3) {
                            if (dark) "#BAE6FD" else "#0369A1"
                        } else {
                            if (dark) "#E2E8F0" else "#1E293B"
                        }
                    )
                )
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                setPadding(0, dp(2), 0, dp(3))
            })
        }

        taskTrackerFooter.removeAllViews()
        taskTrackerFooter.addView(
            makeTrayPill(
                "Not now",
                if (dark) "#26FFFFFF" else "#140F172A",
                if (dark) "#E2E8F0" else "#0F172A"
            ) {
                taskTrackerCard.visibility = View.GONE
            }
        )
        taskTrackerFooter.addView(makeTrayPill("App Info (⋮)", "#CC7C3AED", "#FFFFFF") {
            try {
                startActivity(
                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                        data = Uri.fromParts("package", packageName, null)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                )
            } catch (_: Exception) {}
        })
        taskTrackerFooter.addView(makeTrayPill("Accessibility", "#CC0EA5E9", "#FFFFFF") {
            try {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: Exception) {}
        })
        captionText.text = "Task ready: ${goal.take(60)} — tap App Info (⋮) then Accessibility."
    }

    private fun renderAgentPayload(payload: JSONObject) {
        val status = payload.optString("status", "idle")
        if (status == "idle") return
        val phase = payload.optString("phase", status).lowercase(Locale.ROOT)
        val message = payload.optString("message", "")
        val goal = payload.optString("goal", "Live Phone Task")
        val pct = payload.optInt("progressPct", if (status == "done") 100 else 15).coerceIn(0, 100)

        setCapsuleStatus("${phase.uppercase(Locale.ROOT)} · $pct%", status == "running")
        if (message.isNotBlank()) captionText.text = message.take(180)

        // Update upper-left draggable Liquid Glass task tracker
        taskTrackerCard.visibility = View.VISIBLE
        taskTrackerTitle.text = "${phase.uppercase(Locale.ROOT)} · $pct%"
        taskTrackerSubtitle.text = goal.take(42)
        taskTrackerProgress.progress = pct
        taskTrackerStepsBox.removeAllViews()

        val workflowLabels = listOf(
            "observe" to "Observe screen state",
            "plan" to "Plan next safe step",
            "show" to "Show steps to user",
            "confirm" to "User approval if sensitive",
            "act" to "Execute approved action",
            "verify" to "Verify screen result",
            "complete" to "Task completed"
        )
        val activeIdx = when {
            status == "done" -> workflowLabels.size
            phase == "observe" -> 0
            phase == "plan" -> 1
            phase == "show" -> 2
            status == "awaiting_confirmation" || phase == "confirm" -> 3
            phase == "act" -> 4
            phase == "verify" -> 5
            else -> 4
        }
        val dark = isSystemDarkMode()
        val plannedArr = payload.optJSONArray("plannedSteps")
        if (plannedArr != null && plannedArr.length() > 0) {
            for (i in 0 until plannedArr.length()) {
                val p = plannedArr.optJSONObject(i) ?: continue
                val st = p.optString("status", "pending")
                val (icon, colorHex) = when (st) {
                    "done" -> "✓" to (if (dark) "#6EE7B7" else "#059669")
                    "running" -> "●" to (if (dark) "#38BDF8" else "#0284C7")
                    "error" -> "✕" to (if (dark) "#FDA4AF" else "#DC2626")
                    else -> "○" to (if (dark) "#64748B" else "#94A3B8")
                }
                taskTrackerStepsBox.addView(TextView(this).apply {
                    text = "$icon ${p.optInt("step", i + 1)}. ${p.optString("title")}"
                    setTextColor(Color.parseColor(colorHex))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.2f)
                    typeface = if (st == "running") Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                    maxLines = 1
                    setPadding(0, dp(2), 0, dp(2))
                })
            }
        } else {
            workflowLabels.forEachIndexed { idx, (_, label) ->
                val (icon, colorHex) = when {
                    idx < activeIdx -> "✓" to (if (dark) "#6EE7B7" else "#059669")
                    idx == activeIdx && (status == "error" || phase == "blocked") -> "✕" to (if (dark) "#FDA4AF" else "#DC2626")
                    idx == activeIdx -> "●" to (if (dark) "#38BDF8" else "#0284C7")
                    else -> "○" to (if (dark) "#64748B" else "#94A3B8")
                }
                taskTrackerStepsBox.addView(TextView(this).apply {
                    text = "$icon $label"
                    setTextColor(Color.parseColor(colorHex))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                    typeface = if (idx == activeIdx) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                    maxLines = 1
                    setPadding(0, dp(2), 0, dp(2))
                })
            }
        }

        // Latest real executed Android actions
        val stepsArr = payload.optJSONArray("steps")
        if (stepsArr != null && stepsArr.length() > 0) {
            val start = (stepsArr.length() - 3).coerceAtLeast(0)
            for (i in start until stepsArr.length()) {
                val st = stepsArr.optJSONObject(i) ?: continue
                val icon = when (st.optString("status")) {
                    "done" -> "✓"
                    "error" -> "✕"
                    else -> "⏳"
                }
                val color = when (st.optString("status")) {
                    "done" -> if (dark) "#6EE7B7" else "#059669"
                    "error" -> if (dark) "#FDA4AF" else "#DC2626"
                    else -> if (dark) "#FFFFFF" else "#0F172A"
                }
                taskTrackerStepsBox.addView(TextView(this).apply {
                    text = "  $icon #${st.optInt("step", i + 1)} ${st.optString("summary")}"
                    setTextColor(Color.parseColor(color))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f)
                    maxLines = 1
                    setPadding(0, dp(1), 0, dp(1))
                })
            }
        }

        // Control footer (Approve/Cancel, Pause/Resume, Emergency Stop, Recovery)
        taskTrackerFooter.removeAllViews()
        val confirmObj = payload.optJSONObject("pendingConfirmation")
        if (status == "awaiting_confirmation" && confirmObj != null) {
            taskTrackerFooter.addView(
                makeTrayPill(
                    "Cancel",
                    if (dark) "#26FFFFFF" else "#140F172A",
                    if (dark) "#E2E8F0" else "#0F172A"
                ) {
                    DeviceAgentController.resolveConfirmation(false)
                }
            )
            taskTrackerFooter.addView(makeTrayPill("Approve", "#D910B981", "#052E16") {
                DeviceAgentController.resolveConfirmation(true)
            })
        } else {
            if (status == "running") {
                taskTrackerFooter.addView(
                    makeTrayPill(
                        "Pause",
                        if (dark) "#33F59E0B" else "#26D97706",
                        if (dark) "#FDE68A" else "#92400E"
                    ) {
                        DeviceAgentController.pause()
                    }
                )
            } else if (status == "paused") {
                taskTrackerFooter.addView(
                    makeTrayPill(
                        "Resume",
                        if (dark) "#3310B981" else "#26059669",
                        if (dark) "#A7F3D0" else "#065F46"
                    ) {
                        DeviceAgentController.resume()
                    }
                )
            }
            if (status == "running" || status == "paused" || status == "awaiting_confirmation") {
                taskTrackerFooter.addView(makeTrayPill("Stop", "#CCDC2626", "#FFFFFF") {
                    DeviceAgentController.emergencyStop(applicationContext)
                    isBusy = false
                })
            }
            if (status == "error" && !XenoshAccessibilityService.isServiceEnabled()) {
                taskTrackerFooter.addView(makeTrayPill("Settings", "#CC0EA5E9", "#FFFFFF") {
                    try {
                        startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (_: Exception) {}
                })
            }
            if (status == "done" || status == "stopped" || status == "error") {
                taskTrackerFooter.addView(
                    makeTrayPill(
                        "Close",
                        if (dark) "#26FFFFFF" else "#140F172A",
                        if (dark) "#E2E8F0" else "#0F172A"
                    ) {
                        taskTrackerCard.visibility = View.GONE
                    }
                )
            }
        }

        if (status == "awaiting_confirmation") {
            clearPendingAutoListen()
            cancelListening()
        }

        if (status == "done" || status == "stopped" || status == "error") {
            isBusy = false
            hasLaunchedExternalApp = false
            speakAndAutoListen(message.ifBlank { "Task finished." })
        }
    }

    private fun makeTrayPill(label: String, bgHex: String, fgHex: String, onClick: () -> Unit): TextView {
        val bg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(999).toFloat()
            setColor(Color.parseColor(bgHex))
        }
        return TextView(this).apply {
            text = label
            setTextColor(Color.parseColor(fgHex))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            background = bg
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

    override fun onDestroy() {
        isClosing = true
        DeviceAgentController.removeListener(agentListener)
        handler.removeCallbacksAndMessages(null)
        cleanupScreenCapture()
        teardownRecorder(deleteFile = true)
        try {
            networkExecutor.shutdownNow()
        } catch (_: Exception) {}
        releaseTtsPlayer()
        super.onDestroy()
    }
}
