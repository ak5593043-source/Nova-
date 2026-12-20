package com.nova.pro.assistant

import android.Manifest
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.AlarmClock
import android.provider.MediaStore
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.util.Calendar
import java.util.Locale

/**
 * Floating translucent Google-AI-Assistant-style bottom overlay Activity.
 * - Launched directly by Power-button long-press (ACTION_ASSIST / ACTION_VOICE_COMMAND).
 * - Floats cleanly over whatever app or home screen is currently open (zero full-app hijack!).
 * - Uses official Android Digital Assistant API (100% Google Play Protect & Play Store safe —
 *   zero BIND_ACCESSIBILITY_SERVICE and zero SYSTEM_ALERT_WINDOW needed).
 * - Supports multi-step chained Hinglish/Hindi/English commands right over the active screen
 *   (Instagram profile/search/DM, YouTube search, Maps, Spotify, Google search, Telegram,
 *   WhatsApp, reminders, alarms, timers, calls, SMS, flashlight, volume, apps, settings).
 */
class AssistOverlayActivity : AppCompatActivity() {

    private val handler = Handler(Looper.getMainLooper())
    private var speechRecognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var isTtsReady = false
    private var isListening = false
    private var hasCompletedAction = false

    private lateinit var auroraView: AssistAuroraView
    private lateinit var sheetCard: LinearLayout
    private lateinit var statusText: TextView
    private lateinit var transcriptText: TextView
    private lateinit var actionRow: LinearLayout

    private val micPermissionCode = 2048

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.addFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT

        buildOverlayUi()
        initQuickTts()

        // Smooth bottom slide-up entrance distinct from the full Voice Mode sphere
        sheetCard.translationY = dp(120).toFloat()
        sheetCard.alpha = 0f
        sheetCard.animate()
            .translationY(0f)
            .alpha(1f)
            .setDuration(260L)
            .setInterpolator(DecelerateInterpolator(2.2f))
            .start()

        ensureMicAndStartListening()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        hasCompletedAction = false
        transcriptText.text = ""
        statusText.text = "Listening..."
        auroraView.setProcessingMode(false)
        ensureMicAndStartListening()
    }

    private fun dp(value: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value.toFloat(),
        resources.displayMetrics
    ).toInt()

    private fun buildOverlayUi() {
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#59000000")) // Subtle ambient dim over current app
            setOnClickListener { dismissSmoothly() }
        }

        // Bottom container hugging system navigation bar cleanly
        val bottomDock = FrameLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            )
            setOnClickListener { /* consume taps inside dock */ }
        }

        // Google-AI-Assistant glowing aurora bottom ribbon
        auroraView = AssistAuroraView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(88),
                Gravity.BOTTOM
            )
        }
        bottomDock.addView(auroraView)

        // Compact floating glassmorphic card sitting directly above the glowing aurora ribbon
        val cardBg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadii = floatArrayOf(
                dp(28).toFloat(), dp(28).toFloat(),
                dp(28).toFloat(), dp(28).toFloat(),
                dp(24).toFloat(), dp(24).toFloat(),
                dp(24).toFloat(), dp(24).toFloat()
            )
            setColor(Color.parseColor("#EE0B1220"))
            setStroke(dp(1), Color.parseColor("#406366F1"))
        }

        sheetCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg
            setPadding(dp(20), dp(16), dp(20), dp(18))
            elevation = dp(18).toFloat()
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            ).apply {
                leftMargin = dp(14)
                rightMargin = dp(14)
                bottomMargin = dp(24)
            }
        }

        // Header row: Xenosh brand pill + subtle Open Full App action
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        val brandDot = View(this).apply {
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(
                    Color.parseColor("#38BDF8"),
                    Color.parseColor("#A855F7"),
                    Color.parseColor("#EC4899")
                )
            ).apply { shape = GradientDrawable.OVAL }
            layoutParams = LinearLayout.LayoutParams(dp(10), dp(10)).apply {
                rightMargin = dp(8)
            }
        }
        headerRow.addView(brandDot)

        statusText = TextView(this).apply {
            text = "Listening..."
            setTextColor(Color.parseColor("#E0E7FF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        headerRow.addView(statusText)

        val openAppBtn = TextView(this).apply {
            text = "Open Xenosh"
            setTextColor(Color.parseColor("#93C5FD"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(dp(10), dp(4), dp(4), dp(4))
            setOnClickListener {
                openMainAppWithPrompt(transcriptText.text?.toString()?.trim().orEmpty())
            }
        }
        headerRow.addView(openAppBtn)
        sheetCard.addView(headerRow)

        transcriptText = TextView(this).apply {
            text = "Boliye, main sun raha hoon..."
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
            setLineSpacing(dp(2).toFloat(), 1.15f)
            maxLines = 4
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(10)
            }
        }
        sheetCard.addView(transcriptText)

        // Tap-to-speak again / hint footer
        actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(12)
            }
        }

        val hintText = TextView(this).apply {
            text = "Tap card to listen again · Tap outside to close"
            setTextColor(Color.parseColor("#94A3B8"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        actionRow.addView(hintText)
        sheetCard.addView(actionRow)

        sheetCard.setOnClickListener {
            if (!isListening) {
                hasCompletedAction = false
                statusText.text = "Listening..."
                transcriptText.text = "Boliye..."
                auroraView.setProcessingMode(false)
                ensureMicAndStartListening()
            }
        }

        bottomDock.addView(sheetCard)
        root.addView(bottomDock)

        ViewCompat.setOnApplyWindowInsetsListener(bottomDock) { v, insets ->
            val navBottom = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
            val lp = sheetCard.layoutParams as FrameLayout.LayoutParams
            lp.bottomMargin = dp(24) + navBottom
            sheetCard.layoutParams = lp
            v.setPadding(0, 0, 0, 0)
            insets
        }

        setContentView(root)
    }

    private fun initQuickTts() {
        try {
            tts = TextToSpeech(applicationContext) { status ->
                isTtsReady = status == TextToSpeech.SUCCESS
                if (isTtsReady) {
                    val res = tts?.setLanguage(Locale("hi", "IN"))
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts?.setLanguage(Locale.US)
                    }
                    tts?.setSpeechRate(1.04f)
                }
            }
        } catch (_: Exception) {
            isTtsReady = false
        }
    }

    private fun speakBrief(text: String) {
        if (!isTtsReady || text.isBlank()) return
        try {
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "assist_${System.currentTimeMillis()}")
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    private fun ensureMicAndStartListening() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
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
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                startNativeRecognition()
            } else {
                statusText.text = "Microphone permission needed"
                transcriptText.text = "Please allow microphone permission to speak commands."
            }
        }
    }

    private fun startNativeRecognition() {
        try {
            speechRecognizer?.destroy()
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                openMainAppWithPrompt("")
                return
            }
            val sr = SpeechRecognizer.createSpeechRecognizer(this)
            speechRecognizer = sr
            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    isListening = true
                    statusText.text = "Listening..."
                    auroraView.setProcessingMode(false)
                }

                override fun onBeginningOfSpeech() {
                    statusText.text = "Listening..."
                }

                override fun onRmsChanged(rmsdB: Float) {
                    val norm = ((rmsdB + 2f) / 11f).coerceIn(0.1f, 1.0f)
                    auroraView.setVoiceLevel(norm)
                }

                override fun onBufferReceived(buffer: ByteArray?) {}

                override fun onEndOfSpeech() {
                    isListening = false
                    statusText.text = "Understanding..."
                    auroraView.setProcessingMode(true)
                }

                override fun onError(error: Int) {
                    isListening = false
                    auroraView.setVoiceLevel(0.12f)
                    auroraView.setProcessingMode(false)
                    if (!hasCompletedAction) {
                        statusText.text = "Tap to speak again"
                        transcriptText.text = when (error) {
                            SpeechRecognizer.ERROR_NO_MATCH,
                            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Awaaz samajh nahi aayi — dubara bolne ke liye tap karo."
                            SpeechRecognizer.ERROR_NETWORK,
                            SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Internet slow hai — dubara try karo."
                            else -> "Dubara bolne ke liye tap karo."
                        }
                    }
                }

                override fun onResults(results: Bundle?) {
                    isListening = false
                    val spoken = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                        .orEmpty()
                    if (spoken.isEmpty()) {
                        statusText.text = "Tap to speak again"
                        transcriptText.text = "Awaaz sunai nahi di — tap karke dubara bolo."
                        auroraView.setProcessingMode(false)
                        return
                    }
                    transcriptText.text = spoken
                    handleSpokenCommand(spoken)
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val partial = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                        .orEmpty()
                    if (partial.isNotEmpty()) {
                        transcriptText.text = partial
                    }
                }

                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hi-IN")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1300L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1100L)
            }
            sr.startListening(intent)
        } catch (_: Exception) {
            statusText.text = "Opening Xenosh..."
            openMainAppWithPrompt("")
        }
    }

    /**
     * Executes single OR multi-step chained commands straight from the floating overlay!
     * Falls through cleanly to the main Xenosh AI chat for general Q&A requests.
     */
    private fun handleSpokenCommand(fullText: String) {
        val lower = fullText.lowercase(Locale.ROOT)
        auroraView.setProcessingMode(true)

        // Check multi-step chains split on aur/phir/then/and/,/और/फिर
        val rawSegments = fullText
            .split(Regex("\\s+(?:aur|phir|then|uske\\s*baad|and)\\s+|,\\s*|और\\s+|फिर\\s+", RegexOption.IGNORE_CASE))
            .map { it.trim() }
            .filter { it.length >= 3 }

        val confirmations = mutableListOf<String>()
        var executedAny = false

        // First try cohesive rich Instagram / YouTube / Maps / Spotify / WhatsApp / Reminder parsing
        val wholeResult = tryExecuteSingleCommand(fullText)
        if (wholeResult != null) {
            confirmations.add(wholeResult)
            executedAny = true
            // Also check if an extra independent action (e.g., flashlight/volume/reminder) was chained
            if (rawSegments.size >= 2) {
                for (seg in rawSegments) {
                    val segLower = seg.lowercase(Locale.ROOT)
                    val isDifferentSideAction =
                        (segLower.contains("torch") || segLower.contains("flashlight") ||
                            segLower.contains("volume") || segLower.contains("remind") ||
                            segLower.contains("alarm") || segLower.contains("timer")) &&
                            !lower.startsWith(segLower)
                    if (isDifferentSideAction) {
                        tryExecuteSingleCommand(seg)?.let { confirmations.add(it) }
                    }
                }
            }
        } else if (rawSegments.size >= 2) {
            var activeApp = ""
            for (seg in rawSegments) {
                val res = tryExecuteSingleCommand(seg)
                    ?: if (activeApp.isNotEmpty()) tryExecuteSingleCommand("$activeApp $seg") else null
                if (res != null) {
                    confirmations.add(res)
                    executedAny = true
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
        }

        if (executedAny) {
            hasCompletedAction = true
            val reply = confirmations.distinct().joinToString(" ")
            statusText.text = "Done"
            transcriptText.text = reply
            speakBrief(reply)
            handler.postDelayed({ dismissSmoothly() }, 2100L)
        } else {
            // General AI question -> hand off seamlessly to main Xenosh chat with the spoken prompt!
            statusText.text = "Opening Xenosh AI..."
            handler.postDelayed({ openMainAppWithPrompt(fullText) }, 320L)
        }
    }

    private fun tryExecuteSingleCommand(raw: String): String? {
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
            if (msgMatch.isNotBlank() && !Regex("^(karo|karna|bhejo|search|profile|hai|he)$", RegexOption.IGNORE_CASE).matches(msgMatch)) {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                cm?.setPrimaryClip(ClipData.newPlainText("Xenosh Message", msgMatch))
            }
            val mode = if (wantsDm) "dm" else if (!cleanedTarget.contains(" ") && cleanedTarget.isNotEmpty()) "profile" else "search"
            if (cleanedTarget.isNotBlank()) {
                MainActivity.launchInstagramIntent(this, mode, cleanedTarget, msgMatch)
                return if (wantsDm && msgMatch.isNotBlank()) {
                    "Instagram par $cleanedTarget khol raha hoon — message copy kar diya hai, chat mein paste karke Send dabao!"
                } else if (wantsDm) {
                    "Instagram par $cleanedTarget khol raha hoon — message ke liye profile select karo!"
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
                MainActivity.launchYouTubeSearchIntent(this, q)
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
                MainActivity.launchMapsSearchIntent(this, q, nav)
                return if (nav) "Maps mein $q ke liye rasta khol raha hoon!" else "Maps par $q search kar raha hoon!"
            }
        }

        // 4. Spotify search
        if (Regex("\\bspotify\\b|स्पॉटिफाई", RegexOption.IGNORE_CASE).containsMatchIn(lower) &&
            Regex("\\b(search|play|bajao|chalao|sunao|lagao|find)\\b|सर्च|बजाओ|चलाओ", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        ) {
            val q = text.replace(Regex("\\b(spotify|open|kholo|khol|aur|phir|then|and|pe|par|mein|me|search|play|bajao|chalao|sunao|lagao|find|karo|song|songs|music|gaana|gana)\\b|स्पॉटिफाई|खोलो|सर्च|बजाओ|चलाओ|और", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("\\s+"), " ").trim()
            if (q.length >= 2) {
                MainActivity.launchSpotifySearchIntent(this, q)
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
                startActivity(i)
                return "WhatsApp message ready hai — Send tap kar dijiye!"
            }
        }

        // 6. Flashlight
        if (Regex("\\b(flashlight|flash\\s*light|torch)\\b|टॉर्च|फ्लैशलाइट", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            val off = Regex("\\b(off|band|stop|close)\\b|बंद", RegexOption.IGNORE_CASE).containsMatchIn(lower)
            val on = Regex("\\b(on|chalu|jala|start|open)\\b|चालू|ऑन", RegexOption.IGNORE_CASE).containsMatchIn(lower)
            if (on || off) {
                val enabled = on && !off
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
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
                    am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI)
                    "Unmute kar diya."
                }
                lower.contains("mute") || lower.contains("chup") || lower.contains("म्यूट") -> {
                    am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI)
                    "Phone mute kar diya."
                }
                Regex("\\b(up|badhao|badha|tez|increase|high)\\b|बढ़ा", RegexOption.IGNORE_CASE).containsMatchIn(lower) -> {
                    am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                    "Volume badha diya!"
                }
                Regex("\\b(down|kam|dheere|decrease|low)\\b|कम", RegexOption.IGNORE_CASE).containsMatchIn(lower) -> {
                    am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                    "Volume kam kar diya!"
                }
                else -> null
            }
        }

        // 8. Alarm (e.g. "subah 6 baje alarm lagao")
        if (Regex("\\balarm\\b|अलार्म", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            val m = Regex("(\\d{1,2})(?::(\\d{2}))?\\s*(baje|am|pm|बजे)", RegexOption.IGNORE_CASE).find(lower)
            if (m != null) {
                var hour = m.groupValues[1].toIntOrNull() ?: 7
                val min = m.groupValues[2].toIntOrNull() ?: 0
                val isNight = Regex("pm|shaam|sham|raat|night|शाम|रात", RegexOption.IGNORE_CASE).containsMatchIn(lower)
                if (isNight && hour < 12) hour += 12
                startActivity(
                    Intent(AlarmClock.ACTION_SET_ALARM)
                        .putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
                        .putExtra(AlarmClock.EXTRA_MINUTES, min.coerceIn(0, 59))
                        .putExtra(AlarmClock.EXTRA_MESSAGE, "Xenosh Alarm")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
                return "Alarm set karne ke liye Clock khol diya!"
            }
        }

        // 9. Reminder (basic overlay scheduling via AlarmManager.setAndAllowWhileIdle — Play Protect safe!)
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
                return "Done! Reminder set kar diya: \"$title\""
            }
        }

        // 10. Web search
        if (Regex("\\b(google|chrome)\\b|गूगल|क्रोम", RegexOption.IGNORE_CASE).containsMatchIn(lower) &&
            Regex("\\b(search|find|dhundho)\\b|सर्च|ढूंढो", RegexOption.IGNORE_CASE).containsMatchIn(lower)
        ) {
            val q = text.replace(Regex("\\b(google|chrome|open|kholo|aur|phir|pe|par|search|for|find|karo)\\b|गूगल|क्रोम|खोलो|सर्च", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("\\s+"), " ").trim()
            if (q.length >= 2) {
                MainActivity.launchWebSearchIntent(this, q)
                return "Google par \"$q\" search kar raha hoon!"
            }
        }

        // 11. Dial phone
        if (Regex("\\b(call|dial)\\b|कॉल", RegexOption.IGNORE_CASE).containsMatchIn(lower)) {
            val digits = Regex("(\\+?\\d[\\d\\s-]{8,14}\\d)").find(text)?.groupValues?.get(1)?.replace(Regex("[^0-9+]"), "").orEmpty()
            if (digits.length >= 10) {
                startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$digits")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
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
                        startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        return "${k.replaceFirstChar { it.uppercase() }} khol raha hoon!"
                    }
                }
            }
            if (lower.contains("camera") || lower.contains("कैमरा")) {
                startActivity(Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return "Camera khol raha hoon!"
            }
            if (lower.contains("settings") || lower.contains("सेटिंग्स")) {
                startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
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
        sheetCard.animate()
            .translationY(dp(120).toFloat())
            .alpha(0f)
            .setDuration(180L)
            .withEndAction {
                finish()
                @Suppress("DEPRECATION")
                overridePendingTransition(0, 0)
            }
            .start()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        try {
            speechRecognizer?.destroy()
            speechRecognizer = null
        } catch (_: Exception) {}
        try {
            tts?.stop()
            tts?.shutdown()
            tts = null
        } catch (_: Exception) {}
        super.onDestroy()
    }
}
