package com.nova.pro.assistant

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Rect
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.SystemClock
import android.provider.AlarmClock
import android.provider.MediaStore
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Base64
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.Locale

class MainActivity : AppCompatActivity() {

    companion object {
        private const val LOCAL_APP_HOST = "appassets.androidplatform.net"
        private const val LOCAL_APP_ENTRY_URL = "https://$LOCAL_APP_HOST/index.html"
        const val ACTION_XENOSH_VOICE_ASSIST = "com.nova.pro.assistant.ACTION_VOICE_ASSIST"
        const val EXTRA_PROMPT_TEXT = "com.nova.pro.assistant.EXTRA_PROMPT_TEXT"

        fun launchInstagramIntent(context: Context, mode: String, target: String, message: String): Boolean {
            val clean = target.trim().removePrefix("@")
            val handleOnly = clean.isNotEmpty() && !clean.contains(" ") && Regex("^[a-zA-Z0-9._]{2,30}$").matches(clean)
            val candidates = mutableListOf<Intent>()
            if (mode == "dm" && handleOnly) {
                candidates.add(Intent(Intent.ACTION_VIEW, Uri.parse("https://ig.me/m/${Uri.encode(clean)}")).apply {
                    setPackage("com.instagram.android")
                })
                candidates.add(Intent(Intent.ACTION_VIEW, Uri.parse("https://ig.me/m/${Uri.encode(clean)}")))
            }
            if (handleOnly) {
                candidates.add(Intent(Intent.ACTION_VIEW, Uri.parse("http://instagram.com/_u/${Uri.encode(clean)}")).apply {
                    setPackage("com.instagram.android")
                })
                candidates.add(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.instagram.com/${Uri.encode(clean)}/")))
            } else {
                candidates.add(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.instagram.com/explore/search/keyword/?q=${Uri.encode(clean)}")))
                context.packageManager.getLaunchIntentForPackage("com.instagram.android")?.let {
                    candidates.add(it)
                }
            }
            for (intent in candidates) {
                try {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(intent)
                    return true
                } catch (_: Exception) {}
            }
            return false
        }

        fun launchYouTubeSearchIntent(context: Context, query: String): Boolean {
            val q = Uri.encode(query.trim())
            val candidates = listOf(
                Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=$q")).apply {
                    setPackage("com.google.android.youtube")
                },
                Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=$q"))
            )
            for (intent in candidates) {
                try {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(intent)
                    return true
                } catch (_: Exception) {}
            }
            return false
        }

        fun launchMapsSearchIntent(context: Context, query: String, navigate: Boolean): Boolean {
            val q = Uri.encode(query.trim())
            val primaryUri = if (navigate) Uri.parse("google.navigation:q=$q") else Uri.parse("geo:0,0?q=$q")
            val webUri = if (navigate) {
                Uri.parse("https://www.google.com/maps/dir/?api=1&destination=$q")
            } else {
                Uri.parse("https://www.google.com/maps/search/?api=1&query=$q")
            }
            val candidates = listOf(
                Intent(Intent.ACTION_VIEW, primaryUri).apply { setPackage("com.google.android.apps.maps") },
                Intent(Intent.ACTION_VIEW, webUri)
            )
            for (intent in candidates) {
                try {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(intent)
                    return true
                } catch (_: Exception) {}
            }
            return false
        }

        fun launchSpotifySearchIntent(context: Context, query: String): Boolean {
            val q = Uri.encode(query.trim())
            val candidates = listOf(
                Intent(Intent.ACTION_VIEW, Uri.parse("spotify:search:$q")).apply { setPackage("com.spotify.music") },
                Intent(Intent.ACTION_VIEW, Uri.parse("https://open.spotify.com/search/$q"))
            )
            for (intent in candidates) {
                try {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(intent)
                    return true
                } catch (_: Exception) {}
            }
            return false
        }

        fun launchWebSearchIntent(context: Context, query: String): Boolean {
            val q = Uri.encode(query.trim())
            return try {
                context.startActivity(
                    Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/search?q=$q"))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
                true
            } catch (_: Exception) {
                false
            }
        }

        fun launchTelegramIntent(context: Context, username: String): Boolean {
            val u = Uri.encode(username.trim().removePrefix("@"))
            val candidates = listOf(
                Intent(Intent.ACTION_VIEW, Uri.parse("tg://resolve?domain=$u")),
                Intent(Intent.ACTION_VIEW, Uri.parse("https://t.me/$u"))
            )
            for (intent in candidates) {
                try {
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    context.startActivity(intent)
                    return true
                } catch (_: Exception) {}
            }
            return false
        }
    }

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private lateinit var connectivityManager: ConnectivityManager
    private lateinit var credentialManager: CredentialManager

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var isNetworkCallbackRegistered = false
    private var hasPageLoaded = false
    private var isGoogleSignInInProgress = false
    private var pendingGoogleIdToken: String? = null
    private var pendingGoogleAuthError: String? = null
    private var lastImeBottomCssPx: Int = 0
    private var globalLayoutListener: ViewTreeObserver.OnGlobalLayoutListener? = null
    private var nativeTts: TextToSpeech? = null
    private var isNativeTtsReady = false
    private var audioManager: AudioManager? = null
    private var audioFocusRequest: AudioFocusRequest? = null
    private var isBackgroundSpeakActive = false
    private var hasTriggeredInitialKeyboard = false
    private var pendingInitialKeyboard = false
    private var pendingAssistAutoListen = false
    private var pendingPromptText: String? = null
    private var isWebViewDestroyed = false
    private var agentStateListener: ((JSONObject) -> Unit)? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null

        if (result.resultCode != RESULT_OK || result.data == null) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }

        val data = result.data
        val uris = mutableListOf<Uri>()
        data?.clipData?.let { clip ->
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i).uri?.let { uris.add(it) }
            }
        } ?: data?.data?.let { singleUri ->
            uris.add(singleUri)
        }

        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private val webMediaPermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val pending = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (pending != null) {
            val audioGranted = results[Manifest.permission.RECORD_AUDIO] == true ||
                ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED

            // Camera access is strictly disabled — only grant microphone capture when requested
            if (pending.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && audioGranted) {
                pending.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
            } else {
                pending.deny()
            }
        }
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            notifyWebNetworkState(isDeviceOnline())
        }

        override fun onLost(network: Network) {
            notifyWebNetworkState(isDeviceOnline())
        }

        override fun onCapabilitiesChanged(
            network: Network,
            networkCapabilities: NetworkCapabilities
        ) {
            notifyWebNetworkState(isDeviceOnline())
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        credentialManager = CredentialManager.create(this)

        // Serve all bundled frontend assets locally from app/src/main/assets/www/
        assetLoader = WebViewAssetLoader.Builder()
            .setDomain(LOCAL_APP_HOST)
            .addPathHandler("/", AssetsWwwPathHandler(this))
            .build()

        // Wrap WebView inside a parent FrameLayout so applying system-bar + IME padding
        // physically resizes the WebView's real layout height (WebView.setPadding alone
        // is ignored by Chromium Blink's HTML viewport / 100dvh / visualViewport sizing).
        rootContainer = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#030912"))
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            isFocusable = true
            isFocusableInTouchMode = true
        }
        rootContainer.addView(webView)
        setContentView(rootContainer)
        setupWindowInsetsAndKeyboardResize(rootContainer)
        webView.requestFocus(View.FOCUS_DOWN)
        applySystemBarTheme(isDark = true)

        configureWebView(webView)
        initNativeOfflineTts()
        registerNetworkMonitor()
        setupBackNavigation()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            // Load locally bundled frontend immediately — zero internet required!
            webView.loadUrl(LOCAL_APP_ENTRY_URL)
        }

        handleAssistIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAssistIntent(intent)
    }

    private fun handleAssistIntent(incoming: Intent?) {
        val prompt = incoming?.getStringExtra(EXTRA_PROMPT_TEXT)?.trim().orEmpty()
        if (prompt.isNotEmpty()) {
            pendingPromptText = prompt
            pendingInitialKeyboard = false
            hasTriggeredInitialKeyboard = true
            flushPendingAssistLaunch()
            return
        }
        val action = incoming?.action ?: return
        if (action == Intent.ACTION_ASSIST ||
            action == Intent.ACTION_VOICE_COMMAND ||
            action == ACTION_XENOSH_VOICE_ASSIST
        ) {
            pendingAssistAutoListen = true
            pendingInitialKeyboard = false
            hasTriggeredInitialKeyboard = true
            flushPendingAssistLaunch()
        }
    }

    private fun flushPendingAssistLaunch() {
        if (!hasPageLoaded || isWebViewDestroyed || !::webView.isInitialized) {
            return
        }
        val prompt = pendingPromptText
        if (!prompt.isNullOrBlank()) {
            pendingPromptText = null
            val quoted = JSONObject.quote(prompt)
            runOnUiThread {
                if (!isWebViewDestroyed && ::webView.isInitialized) {
                    webView.evaluateJavascript(
                        "window.__onNovaAssistPrompt && window.__onNovaAssistPrompt($quoted);",
                        null
                    )
                }
            }
            return
        }
        if (!pendingAssistAutoListen) return
        pendingAssistAutoListen = false
        runOnUiThread {
            if (!isWebViewDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.__onNovaAssistLaunch && window.__onNovaAssistLaunch();",
                    null
                )
            }
        }
    }

    private var lastImeVisible: Boolean = false
    private var lastNavBottomCssPx: Int = 0
    private var lastStatusTopCssPx: Int = 0
    private var pendingImeResizeRunnable: Runnable? = null
    private var lastAppliedContainerBottomPx: Int = -1

    /**
     * Android 7–15 (targetSdk 35) Zero-Freeze Edge-to-Edge & Soft Keyboard (IME) Resize:
     * - Applies container bottom padding ONCE per settled IME state (NEVER resizes Chromium WebView
     *   60 times/sec inside WindowInsetsAnimationCompat.onProgress, which stalls the RenderThread
     *   and freezes Gboard/IME on Android WebView).
     * - Zero `isImeAnimating` lock so canceled IME gestures can never leave the keyboard stuck.
     * - Consumes only the IME inset while passing system-bar/cutout insets cleanly to WebView.
     */
    private fun setupWindowInsetsAndKeyboardResize(container: View) {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
            window.isStatusBarContrastEnforced = false
        }

        ViewCompat.setOnApplyWindowInsetsListener(container) { _, insets ->
            val imeInsets = insets.getInsets(WindowInsetsCompat.Type.ime())
            val navInsets = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
            val topBarsInsets = insets.getInsets(
                WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val imeBottomPx = imeInsets.bottom.coerceAtLeast(0)
            val navBottomPx = navInsets.bottom.coerceAtLeast(0)
            val statusTopPx = topBarsInsets.top.coerceAtLeast(0)
            val imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime()) && imeBottomPx > 0

            val targetContainerBottom = if (imeVisible) {
                (imeBottomPx - navBottomPx).coerceAtLeast(0)
            } else {
                0
            }

            // While keyboard is already open, ignore minor toolbar/suggestion-bar height jitter (< 24px)
            // so Gboard autofill/emoji bar fluctuations NEVER resize WebView mid-keystroke and freeze IME.
            val prevApplied = if (lastAppliedContainerBottomPx >= 0) lastAppliedContainerBottomPx else container.paddingBottom
            val isMinorOpenJitter = imeVisible && lastImeVisible && kotlin.math.abs(targetContainerBottom - prevApplied) < 24
            if (!isMinorOpenJitter && container.paddingBottom != targetContainerBottom) {
                pendingImeResizeRunnable?.let { container.removeCallbacks(it) }
                val applyPadding = Runnable {
                    if (!isFinishing && !isDestroyed && container.paddingBottom != targetContainerBottom) {
                        lastAppliedContainerBottomPx = targetContainerBottom
                        container.setPadding(0, 0, 0, targetContainerBottom)
                    }
                }
                pendingImeResizeRunnable = applyPadding
                // Coalesce rapid inset bursts cleanly on next frame so WebView resizes once, never mid-frame
                container.postDelayed(applyPadding, 28L)
            }

            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            val imeCssPx = if (imeVisible) (imeBottomPx / density).toInt() else 0
            val navCssPx = (navBottomPx / density).toInt().coerceIn(0, 72)
            val statusTopCssPx = (statusTopPx / density).toInt().coerceIn(0, 72)

            // Only notify JS when keyboard visibility flips or system bar sizes change — NEVER on minor IME height jitters
            val shouldNotifyJs =
                imeVisible != lastImeVisible ||
                navCssPx != lastNavBottomCssPx ||
                statusTopCssPx != lastStatusTopCssPx

            lastImeVisible = imeVisible
            lastNavBottomCssPx = navCssPx
            lastStatusTopCssPx = statusTopCssPx
            lastImeBottomCssPx = imeCssPx

            if (shouldNotifyJs) {
                notifyWebKeyboardState(imeVisible, navCssPx, imeCssPx, statusTopCssPx)
            }

            WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build()
        }

        // Legacy fallback strictly for Android 7–10 (API < 30) where WindowInsetsCompat.Type.ime() is unavailable
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            val decorView = window.decorView
            val listener = ViewTreeObserver.OnGlobalLayoutListener {
                val visibleRect = Rect()
                decorView.getWindowVisibleDisplayFrame(visibleRect)
                val screenHeight = decorView.rootView.height
                if (screenHeight <= 0) return@OnGlobalLayoutListener

                val rootInsets = ViewCompat.getRootWindowInsets(container)
                val navBottom = rootInsets?.getInsets(WindowInsetsCompat.Type.navigationBars())?.bottom ?: 0
                val statusTop = rootInsets?.getInsets(
                    WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout()
                )?.top ?: 0
                val obscuredBottomPx = (screenHeight - visibleRect.bottom).coerceAtLeast(0)
                val isLikelyKeyboard = obscuredBottomPx > (screenHeight * 0.16f).toInt()
                val targetBottom = if (isLikelyKeyboard) (obscuredBottomPx - navBottom).coerceAtLeast(0) else 0

                val isMinorJitter = isLikelyKeyboard && lastImeVisible && kotlin.math.abs(targetBottom - container.paddingBottom) < 24
                if (!isMinorJitter && container.paddingBottom != targetBottom) {
                    lastAppliedContainerBottomPx = targetBottom
                    container.setPadding(0, 0, 0, targetBottom)
                }

                val density = resources.displayMetrics.density.coerceAtLeast(1f)
                val imeCssPx = if (isLikelyKeyboard) (obscuredBottomPx / density).toInt() else 0
                val navCssPx = (navBottom / density).toInt().coerceIn(0, 72)
                val statusTopCssPx = (statusTop / density).toInt().coerceIn(0, 72)
                if (isLikelyKeyboard != lastImeVisible || navCssPx != lastNavBottomCssPx || statusTopCssPx != lastStatusTopCssPx) {
                    lastImeVisible = isLikelyKeyboard
                    lastNavBottomCssPx = navCssPx
                    lastStatusTopCssPx = statusTopCssPx
                    lastImeBottomCssPx = imeCssPx
                    notifyWebKeyboardState(isLikelyKeyboard, navCssPx, imeCssPx, statusTopCssPx)
                }
            }
            decorView.viewTreeObserver.addOnGlobalLayoutListener(listener)
            globalLayoutListener = listener
        }

        ViewCompat.requestApplyInsets(container)
    }

    private fun notifyWebKeyboardState(
        imeVisible: Boolean,
        navBottomCssPx: Int,
        imeCssPx: Int,
        statusTopCssPx: Int = lastStatusTopCssPx
    ) {
        runOnUiThread {
            if (::webView.isInitialized && !isWebViewDestroyed && hasPageLoaded) {
                webView.evaluateJavascript(
                    "(function(){var r=document.documentElement.style;r.setProperty('--nova-nav-bar-bottom','${navBottomCssPx}px');r.setProperty('--nova-status-bar-top','${statusTopCssPx}px');if(window.__onNovaKeyboardState){window.__onNovaKeyboardState(${imeVisible},${navBottomCssPx});}else if(window.__onNovaKeyboardHeight){window.__onNovaKeyboardHeight(${imeCssPx});}})();",
                    null
                )
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(wv: WebView) {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        val settings = wv.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.setSupportMultipleWindows(false)
        settings.javaScriptCanOpenWindowsAutomatically = false

        // Hardened file-system access: assets are served securely via WebViewAssetLoader HTTPS origin
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        @Suppress("DEPRECATION")
        settings.allowFileAccessFromFileURLs = false
        @Suppress("DEPRECATION")
        settings.allowUniversalAccessFromFileURLs = false

        // Persist cookies/session tokens for Firebase Auth across app restarts
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(wv, true)

        val bridge = NovaWebBridge(
            onStartGoogleSignIn = { runOnUiThread { startNativeGoogleSignIn() } },
            onSignOutNative = { clearNativeCredentialState() },
            checkOnline = { isDeviceOnline() },
            onThemeChanged = { isDark -> runOnUiThread { applySystemBarTheme(isDark) } },
            onSavePdf = { base64Data, filename -> savePdfToDownloads(base64Data, filename) },
            onShowKeyboard = { showSoftKeyboard() },
            onHideKeyboard = { hideSoftKeyboard() },
            onSpeakOffline = { text, langTag, rate, pitch, isFemale ->
                speakNativeOffline(text, langTag, rate, pitch, isFemale)
            },
            onStopOfflineSpeech = { stopNativeOfflineSpeech() },
            onSetBackgroundSpeakMode = { active -> setBackgroundSpeakMode(active) },
            onShowToast = { msg ->
                runOnUiThread {
                    if (msg.isNotBlank()) {
                        Toast.makeText(this@MainActivity, msg, Toast.LENGTH_LONG).show()
                    }
                }
            },
            onOpenApp = { appKey -> openNativeApp(appKey) },
            onOpenWhatsApp = { phone, message -> openNativeWhatsApp(phone, message) },
            onSetAlarm = { hour, minute, label -> setNativeAlarm(hour, minute, label) },
            onSetTimer = { seconds, label -> setNativeTimer(seconds, label) },
            onScheduleReminder = { id, title, triggerAtMs -> scheduleNativeReminder(id, title, triggerAtMs) },
            onCancelReminder = { id -> cancelNativeReminder(id) },
            onDialPhone = { phone -> openNativeDialer(phone) },
            onSendSms = { phone, message -> openNativeSms(phone, message) },
            onSetFlashlight = { enabled -> toggleNativeFlashlight(enabled) },
            onAdjustVolume = { action -> adjustNativeVolume(action) },
            onOpenSystemSettings = { settingKey -> openNativeSettings(settingKey) },
            onOpenAssistantSettings = { openNativeAssistantSettings() },
            onOpenInstagramAction = { mode, target, msg -> launchInstagramIntent(this@MainActivity, mode, target, msg) },
            onSearchYouTube = { query -> launchYouTubeSearchIntent(this@MainActivity, query) },
            onSearchMaps = { query, nav -> launchMapsSearchIntent(this@MainActivity, query, nav) },
            onSearchSpotify = { query -> launchSpotifySearchIntent(this@MainActivity, query) },
            onSearchWeb = { query -> launchWebSearchIntent(this@MainActivity, query) },
            onOpenTelegram = { username, _ -> launchTelegramIntent(this@MainActivity, username) },
            onSetUserName = { rawName ->
                val clean = rawName.trim().take(40)
                if (clean.isNotEmpty()) {
                    getSharedPreferences("xenosh_prefs", Context.MODE_PRIVATE)
                        .edit()
                        .putString("user_name", clean)
                        .apply()
                }
            },
            onSetAccentColors = { c1, c2, c3 ->
                getSharedPreferences("xenosh_prefs", Context.MODE_PRIVATE)
                    .edit()
                    .putString("accent_c1", c1.trim().take(16))
                    .putString("accent_c2", c2.trim().take(16))
                    .putString("accent_c3", c3.trim().take(16))
                    .apply()
            },
            onIsAccessibilityEnabled = { XenoshAccessibilityService.isServiceEnabled() },
            onOpenAccessibilitySettings = {
                try {
                    startActivity(
                        Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                    true
                } catch (_: Exception) {
                    false
                }
            },
            onOpenAppInfoSettings = {
                try {
                    startActivity(
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                            data = Uri.fromParts("package", packageName, null)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                    )
                    true
                } catch (_: Exception) {
                    false
                }
            },
            onStartAgentTask = { goal -> DeviceAgentController.startTask(this@MainActivity, goal) },
            onPauseAgentTask = { DeviceAgentController.pause() },
            onResumeAgentTask = { DeviceAgentController.resume() },
            onStopAgentTask = { DeviceAgentController.emergencyStop(applicationContext) },
            onConfirmAgentAction = { approved -> DeviceAgentController.resolveConfirmation(approved) },
            onGetAgentStatus = { DeviceAgentController.getStatusJson() },
            onIsPhoneSilent = {
                val ringer = audioManager?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
                ringer != AudioManager.RINGER_MODE_NORMAL
            },
            onSetPreferredVoice = { voiceUri, characterId ->
                try {
                    getSharedPreferences("xenosh_voice_prefs", Context.MODE_PRIVATE)
                        .edit()
                        .putString("voice_uri", voiceUri.trim().ifBlank { "el:cgSgspJ2msm6clMCkdW9" })
                        .putString("character_id", if (characterId == "jarvis-male") "jarvis-male" else "jarvis-female")
                        .apply()
                } catch (_: Exception) {}
            },
            onSetPreferredVoiceConfig = { voiceUri, characterId, voiceTone, modelId, voiceLabel ->
                try {
                    getSharedPreferences("xenosh_voice_prefs", Context.MODE_PRIVATE)
                        .edit()
                        .putString("voice_uri", voiceUri.trim().ifBlank { "el:cgSgspJ2msm6clMCkdW9" })
                        .putString("character_id", if (characterId == "jarvis-male") "jarvis-male" else "jarvis-female")
                        .putString("voice_tone", voiceTone.trim().ifBlank { "nova-studio" })
                        .putString("model_id", modelId.trim().ifBlank { "eleven_multilingual_v2" })
                        .putString("voice_label", voiceLabel.trim())
                        .apply()
                } catch (_: Exception) {}
            },
        )
        wv.addJavascriptInterface(bridge, "NovaAndroidBridge")

        agentStateListener?.let { DeviceAgentController.removeListener(it) }
        val listener: (JSONObject) -> Unit = { payload ->
            val quoted = JSONObject.quote(payload.toString())
            runOnUiThread {
                if (!isWebViewDestroyed && ::webView.isInitialized) {
                    webView.evaluateJavascript(
                        "window.__onNovaAgentEvent && window.__onNovaAgentEvent(JSON.parse($quoted));",
                        null
                    )
                }
            }
        }
        agentStateListener = listener
        DeviceAgentController.addListener(listener)

        wv.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                if (request.url.host.equals(LOCAL_APP_HOST, ignoreCase = true)) {
                    return assetLoader.shouldInterceptRequest(request.url)
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url
                // Keep local bundled app navigation inside WebView
                if (uri.host.equals(LOCAL_APP_HOST, ignoreCase = true)) {
                    return false
                }
                // Open external citation/web links securely in Chrome Custom Tabs / system browser
                openExternalUri(uri)
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                injectRuntimeConfig(view)
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                hasPageLoaded = true
                injectRuntimeConfig(view)
                flushPendingGoogleAuthToWeb()
                notifyWebKeyboardState(lastImeVisible, lastNavBottomCssPx, lastImeBottomCssPx, lastStatusTopCssPx)
                if (pendingAssistAutoListen || !pendingPromptText.isNullOrBlank()) {
                    flushPendingAssistLaunch()
                } else if (!hasTriggeredInitialKeyboard) {
                    scheduleInitialKeyboardOpen()
                }
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) {
                    notifyWebNetworkState(isDeviceOnline())
                }
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail
            ): Boolean {
                // Recover gracefully from Chromium renderer OOM/crash instead of crashing the APK.
                // Per Android WebView contract, a WebView whose renderer died cannot be reused.
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        isWebViewDestroyed = true
                        try {
                            (view.parent as? ViewGroup)?.removeView(view)
                            view.destroy()
                        } catch (_: Exception) {
                            // Ignore cleanup errors on dead renderer
                        }
                        recreate()
                    }
                }
                return true
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }

                return try {
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                // Camera access is strictly disabled; only allow microphone capture for Voice Mode
                val needsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                if (!needsAudio) {
                    request.deny()
                    return
                }

                if (ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.RECORD_AUDIO
                    ) == PackageManager.PERMISSION_GRANTED
                ) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    pendingWebPermissionRequest?.deny()
                    pendingWebPermissionRequest = request
                    webMediaPermissionsLauncher.launch(arrayOf(Manifest.permission.RECORD_AUDIO))
                }
            }
        }
    }

    private fun startNativeGoogleSignIn() {
        if (!isDeviceOnline()) {
            dispatchJsGoogleError("Connect to the internet to sign in with Google.")
            return
        }

        val webClientId = BuildConfig.GOOGLE_WEB_CLIENT_ID.trim()
        if (webClientId.isBlank()) {
            dispatchJsGoogleError("Google Web Client ID is not configured in android-app/app/build.gradle.kts.")
            return
        }

        isGoogleSignInInProgress = true
        pendingGoogleIdToken = null
        pendingGoogleAuthError = null

        lifecycleScope.launch {
            try {
                // Primary flow: explicit "Sign in with Google" full account picker
                // (avoids One Tap throttling and fresh-install NoCredentialException)
                val signInWithGoogleOption = GetSignInWithGoogleOption.Builder(webClientId).build()
                val explicitRequest = GetCredentialRequest.Builder()
                    .addCredentialOption(signInWithGoogleOption)
                    .build()

                val result = credentialManager.getCredential(
                    context = this@MainActivity,
                    request = explicitRequest
                )
                handleGoogleCredentialResponse(result)
            } catch (_: GetCredentialCancellationException) {
                dispatchJsGoogleError("__NOVA_AUTH_CANCELLED__")
            } catch (primaryErr: Exception) {
                // Always try general Google ID option as resilient fallback before surfacing error
                try {
                    val googleIdOption = GetGoogleIdOption.Builder()
                        .setFilterByAuthorizedAccounts(false)
                        .setServerClientId(webClientId)
                        .setAutoSelectEnabled(false)
                        .build()

                    val fallbackRequest = GetCredentialRequest.Builder()
                        .addCredentialOption(googleIdOption)
                        .build()

                    val fallbackResult = credentialManager.getCredential(
                        context = this@MainActivity,
                        request = fallbackRequest
                    )
                    handleGoogleCredentialResponse(fallbackResult)
                } catch (_: GetCredentialCancellationException) {
                    dispatchJsGoogleError("__NOVA_AUTH_CANCELLED__")
                } catch (fallbackErr: NoCredentialException) {
                    val reason = (primaryErr as? GetCredentialException)?.errorMessage?.toString()?.trim()
                        ?.takeIf { it.isNotEmpty() }
                        ?: fallbackErr.errorMessage?.toString()?.trim()?.takeIf { it.isNotEmpty() }
                    val suffix = if (reason != null) " ($reason)" else ""
                    dispatchJsGoogleError(
                        "Google Sign-In could not verify this APK. Add the Debug SHA-1 from GitHub Actions Summary in Firebase Console for com.nova.pro.assistant, and ensure a Google account is signed in on this phone.$suffix"
                    )
                } catch (fallbackErr: Exception) {
                    val detail = (fallbackErr as? GetCredentialException)
                        ?.errorMessage?.toString()?.trim()?.takeIf { it.isNotEmpty() }
                        ?: (primaryErr as? GetCredentialException)
                            ?.errorMessage?.toString()?.trim()?.takeIf { it.isNotEmpty() }
                        ?: fallbackErr.localizedMessage
                        ?: primaryErr.localizedMessage
                        ?: "Google Sign-In failed."
                    dispatchJsGoogleError(detail)
                }
            } finally {
                isGoogleSignInInProgress = false
            }
        }
    }

    private fun handleGoogleCredentialResponse(result: GetCredentialResponse) {
        val credential = result.credential
        try {
            val idToken = when {
                credential is GoogleIdTokenCredential -> credential.idToken
                credential is CustomCredential &&
                    credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL -> {
                    GoogleIdTokenCredential.createFrom(credential.data).idToken
                }
                else -> null
            }

            if (!idToken.isNullOrBlank()) {
                dispatchJsGoogleIdToken(idToken.trim())
            } else {
                dispatchJsGoogleError("Unexpected Google credential type returned (${credential.type}).")
            }
        } catch (err: GoogleIdTokenParsingException) {
            dispatchJsGoogleError("Invalid Google ID token received: ${err.localizedMessage ?: "parse error"}")
        } catch (err: Exception) {
            dispatchJsGoogleError("Could not read Google credential: ${err.localizedMessage ?: "unknown error"}")
        }
    }

    private fun clearNativeCredentialState() {
        lifecycleScope.launch {
            try {
                credentialManager.clearCredentialState(ClearCredentialStateRequest())
            } catch (_: Exception) {
                // Non-fatal
            }
        }
    }

    private fun dispatchJsGoogleIdToken(idToken: String) {
        pendingGoogleIdToken = idToken
        pendingGoogleAuthError = null
        deliverPendingGoogleIdToken(attempt = 0)
    }

    private fun deliverPendingGoogleIdToken(attempt: Int) {
        val token = pendingGoogleIdToken ?: return
        val quoted = JSONObject.quote(token)
        runOnUiThread {
            if (!::webView.isInitialized || isWebViewDestroyed) return@runOnUiThread
            webView.evaluateJavascript(
                "(function(){ if (typeof window.__onNovaGoogleIdToken === 'function') { window.__onNovaGoogleIdToken($quoted); return 'consumed'; } return 'missing'; })();"
            ) { result ->
                if (result != null && result.contains("consumed")) {
                    pendingGoogleIdToken = null
                } else if (attempt < 5) {
                    webView.postDelayed({ deliverPendingGoogleIdToken(attempt + 1) }, 260L)
                }
            }
        }
    }

    private fun dispatchJsGoogleError(message: String) {
        pendingGoogleIdToken = null
        pendingGoogleAuthError = message
        deliverPendingGoogleError(attempt = 0)
    }

    private fun deliverPendingGoogleError(attempt: Int) {
        val message = pendingGoogleAuthError ?: return
        val quoted = JSONObject.quote(message)
        runOnUiThread {
            if (!::webView.isInitialized || isWebViewDestroyed) return@runOnUiThread
            webView.evaluateJavascript(
                "(function(){ if (typeof window.__onNovaGoogleAuthError === 'function') { window.__onNovaGoogleAuthError($quoted); return 'consumed'; } return 'missing'; })();"
            ) { result ->
                if (result != null && result.contains("consumed")) {
                    pendingGoogleAuthError = null
                } else if (attempt < 4) {
                    webView.postDelayed({ deliverPendingGoogleError(attempt + 1) }, 260L)
                }
            }
        }
    }

    private fun flushPendingGoogleAuthToWeb() {
        if (pendingGoogleIdToken != null) {
            deliverPendingGoogleIdToken(attempt = 0)
        } else if (pendingGoogleAuthError != null) {
            deliverPendingGoogleError(attempt = 0)
        }
    }

    private fun savePdfToDownloads(base64Data: String, rawFilename: String): Boolean {
        return try {
            val bytes = Base64.decode(base64Data, Base64.DEFAULT)
            val safeName = rawFilename
                .replace(Regex("[^a-zA-Z0-9._-]"), "_")
                .let { if (it.endsWith(".pdf", ignoreCase = true)) it else "$it.pdf" }

            var openedUri: Uri? = null

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                    put(MediaStore.Downloads.MIME_TYPE, "application/pdf")
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/NOVA")
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    openedUri = uri
                }
            } else {
                val outDir = File(cacheDir, "pdfs").apply { mkdirs() }
                val outFile = File(outDir, safeName)
                FileOutputStream(outFile).use { it.write(bytes) }
                openedUri = FileProvider.getUriForFile(
                    this,
                    "${BuildConfig.APPLICATION_ID}.fileprovider",
                    outFile
                )
            }

            runOnUiThread {
                Toast.makeText(this, "Saved PDF: $safeName", Toast.LENGTH_SHORT).show()
                openedUri?.let { uri ->
                    val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(uri, "application/pdf")
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    try {
                        startActivity(Intent.createChooser(viewIntent, "Open PDF"))
                    } catch (_: Exception) {
                        // Saved cleanly even if no PDF viewer is installed
                    }
                }
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openExternalUri(uri: Uri) {
        try {
            val scheme = uri.scheme?.lowercase()
            if (scheme == "http" || scheme == "https") {
                CustomTabsIntent.Builder().build().launchUrl(this, uri)
            } else {
                startActivity(Intent(Intent.ACTION_VIEW, uri))
            }
        } catch (_: Exception) {
            // Ignore unresolvable external URIs
        }
    }

    private fun applySystemBarTheme(isDark: Boolean) {
        val bgColor = if (isDark) Color.parseColor("#030912") else Color.parseColor("#FAFAF9")
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        if (::rootContainer.isInitialized) {
            rootContainer.setBackgroundColor(bgColor)
        }
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = !isDark
        controller.isAppearanceLightNavigationBars = !isDark
    }

    private fun injectRuntimeConfig(view: WebView) {
        val safeApiBase = JSONObject.quote(BuildConfig.NOVA_API_BASE_URL)
        val onlineNow = isDeviceOnline()
        view.evaluateJavascript(
            """
            (function() {
              window.__NOVA_API_BASE__ = $safeApiBase;
              if (typeof window.__onNovaNetworkChange === 'function') {
                window.__onNovaNetworkChange($onlineNow);
              }
            })();
            """.trimIndent(),
            null
        )
    }

    private fun isDeviceOnline(): Boolean {
        return try {
            val network = connectivityManager.activeNetwork ?: return false
            val caps = connectivityManager.getNetworkCapabilities(network) ?: return false
            val hasInternet = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            val hasTransport =
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            hasInternet && hasTransport
        } catch (_: Exception) {
            true
        }
    }

    private fun notifyWebNetworkState(online: Boolean) {
        runOnUiThread {
            if (::webView.isInitialized && !isWebViewDestroyed) {
                webView.evaluateJavascript(
                    "window.__onNovaNetworkChange && window.__onNovaNetworkChange($online);",
                    null
                )
            }
        }
    }

    private fun registerNetworkMonitor() {
        try {
            val request = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            connectivityManager.registerNetworkCallback(request, networkCallback)
            isNetworkCallbackRegistered = true
        } catch (_: Exception) {
            isNetworkCallbackRegistered = false
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (::webView.isInitialized && webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    private fun scheduleInitialKeyboardOpen(attempt: Int = 0) {
        if (hasTriggeredInitialKeyboard || isFinishing || isDestroyed || !::webView.isInitialized) return
        if (!hasWindowFocus()) {
            pendingInitialKeyboard = true
            return
        }
        pendingInitialKeyboard = false
        val delayMs = if (attempt == 0) 180L else 260L
        webView.postDelayed({
            if (hasTriggeredInitialKeyboard || isFinishing || isDestroyed || !::webView.isInitialized) return@postDelayed
            if (lastImeVisible) {
                hasTriggeredInitialKeyboard = true
                return@postDelayed
            }
            webView.evaluateJavascript(
                "(function(){try{if(typeof window.__novaFocusComposer==='function'){return window.__novaFocusComposer();}}catch(e){}return {ok:false};})();"
            ) { rawResult ->
                if (hasTriggeredInitialKeyboard || isFinishing || isDestroyed || !::webView.isInitialized) return@evaluateJavascript
                try {
                    val cleanJson = rawResult?.trim().orEmpty()
                    val obj = if (cleanJson.startsWith("{")) JSONObject(cleanJson) else null
                    val ok = obj?.optBoolean("ok", false) == true
                    val cssX = obj?.optDouble("x", -1.0) ?: -1.0
                    val cssY = obj?.optDouble("y", -1.0) ?: -1.0

                    if (ok && cssX > 0.0 && cssY > 0.0) {
                        hasTriggeredInitialKeyboard = true
                        dispatchSyntheticComposerTap(cssX.toFloat(), cssY.toFloat())
                    } else if (attempt < 6) {
                        scheduleInitialKeyboardOpen(attempt + 1)
                    }
                } catch (_: Exception) {
                    if (attempt < 6) {
                        scheduleInitialKeyboardOpen(attempt + 1)
                    }
                }
            }
        }, delayMs)
    }

    /**
     * Dispatches a single clean synthetic touch tap directly at the composer textarea's viewport
     * coordinates so Chromium WebView treats it as an authentic user gesture, binds Android's
     * InputConnection cleanly, and opens the soft keyboard reliably on cold launch.
     */
    private fun dispatchSyntheticComposerTap(cssX: Float, cssY: Float) {
        runOnUiThread {
            if (isFinishing || isDestroyed || !::webView.isInitialized || webView.width <= 0 || webView.height <= 0) {
                return@runOnUiThread
            }
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            val pxX = (cssX * density).coerceIn(8f, (webView.width - 8).toFloat())
            val pxY = (cssY * density).coerceIn(8f, (webView.height - 8).toFloat())

            webView.isFocusable = true
            webView.isFocusableInTouchMode = true
            if (!webView.hasFocus()) {
                webView.requestFocus()
            }

            val downTime = SystemClock.uptimeMillis()
            val downEvent = MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN, pxX, pxY, 0)
            val upEvent = MotionEvent.obtain(downTime, downTime + 24L, MotionEvent.ACTION_UP, pxX, pxY, 0)
            try {
                webView.dispatchTouchEvent(downEvent)
                webView.dispatchTouchEvent(upEvent)
            } finally {
                downEvent.recycle()
                upEvent.recycle()
            }

            // Gentle safety nudge ONLY if IME didn't start opening after synthetic tap
            webView.postDelayed({
                if (!isFinishing && !isDestroyed && ::webView.isInitialized && hasWindowFocus() && !lastImeVisible) {
                    val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    WindowInsetsControllerCompat(window, webView).show(WindowInsetsCompat.Type.ime())
                    imm?.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT)
                }
            }, 180L)
        }
    }

    private fun showSoftKeyboard() {
        runOnUiThread {
            if (isFinishing || isDestroyed || !::webView.isInitialized || lastImeVisible) return@runOnUiThread
            webView.isFocusable = true
            webView.isFocusableInTouchMode = true
            if (!webView.hasFocus()) {
                webView.requestFocus()
            }
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            WindowInsetsControllerCompat(window, webView).show(WindowInsetsCompat.Type.ime())
            imm?.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT)
        }
    }

    private fun hideSoftKeyboard() {
        runOnUiThread {
            if (!::webView.isInitialized) return@runOnUiThread
            WindowInsetsControllerCompat(window, webView).hide(WindowInsetsCompat.Type.ime())
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            imm?.hideSoftInputFromWindow(webView.windowToken, 0)
        }
    }

    override fun onPause() {
        super.onPause()
        if (::webView.isInitialized && !isWebViewDestroyed && !isBackgroundSpeakActive) {
            webView.onPause()
            webView.pauseTimers()
        }
        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized && !isWebViewDestroyed) {
            webView.onResume()
            webView.resumeTimers()
        }
        if (hasPageLoaded) {
            notifyWebNetworkState(isDeviceOnline())
            flushPendingGoogleAuthToWeb()
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && hasPageLoaded) {
            if (!isGoogleSignInInProgress) {
                flushPendingGoogleAuthToWeb()
            }
            if (pendingInitialKeyboard && !hasTriggeredInitialKeyboard) {
                scheduleInitialKeyboardOpen()
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::webView.isInitialized && !isWebViewDestroyed) {
            webView.saveState(outState)
        }
    }

    private fun initNativeOfflineTts() {
        try {
            nativeTts = TextToSpeech(applicationContext) { status ->
                isNativeTtsReady = status == TextToSpeech.SUCCESS
                if (isNativeTtsReady) {
                    try {
                        nativeTts?.setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build()
                        )
                    } catch (_: Exception) {
                        // ignore on older OEM TTS implementations
                    }
                    nativeTts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {
                            runOnUiThread {
                                if (::webView.isInitialized) {
                                    webView.evaluateJavascript(
                                        "window.__onNovaNativeTtsStart && window.__onNovaNativeTtsStart();",
                                        null
                                    )
                                }
                            }
                        }

                        override fun onDone(utteranceId: String?) {
                            runOnUiThread {
                                if (::webView.isInitialized) {
                                    webView.evaluateJavascript(
                                        "window.__onNovaNativeTtsEnd && window.__onNovaNativeTtsEnd();",
                                        null
                                    )
                                }
                            }
                        }

                        @Deprecated("Deprecated in Android API")
                        override fun onError(utteranceId: String?) {
                            runOnUiThread {
                                if (::webView.isInitialized) {
                                    webView.evaluateJavascript(
                                        "window.__onNovaNativeTtsError && window.__onNovaNativeTtsError();",
                                        null
                                    )
                                }
                            }
                        }

                        override fun onError(utteranceId: String?, errorCode: Int) {
                            runOnUiThread {
                                if (::webView.isInitialized) {
                                    webView.evaluateJavascript(
                                        "window.__onNovaNativeTtsError && window.__onNovaNativeTtsError();",
                                        null
                                    )
                                }
                            }
                        }
                    })
                }
            }
        } catch (_: Exception) {
            isNativeTtsReady = false
        }
    }

    private fun isAndroidMaleVoiceName(name: String): Boolean {
        val n = name.lowercase(Locale.ROOT)
        if (n.contains("female") || n.contains("-f-")) return false
        return n.contains("male") ||
            n.contains("-m-") ||
            n.contains("hid") ||
            n.contains("hie") ||
            n.contains("hif") ||
            n.contains("him") ||
            n.contains("end") ||
            n.contains("ene") ||
            n.contains("enf") ||
            n.contains("inm") ||
            n.contains("ahp") ||
            n.contains("madhur") ||
            n.contains("prabhat") ||
            n.contains("ravi") ||
            n.contains("hemant")
    }

    private fun isAndroidFemaleVoiceName(name: String): Boolean {
        val n = name.lowercase(Locale.ROOT)
        return n.contains("female") ||
            n.contains("-f-") ||
            n.contains("hia") ||
            n.contains("hic") ||
            n.contains("hig") ||
            n.contains("ena") ||
            n.contains("enc") ||
            n.contains("inf") ||
            n.contains("swara") ||
            n.contains("neerja") ||
            n.contains("heera") ||
            n.contains("kalpana") ||
            n.contains("veena")
    }

    private fun speakNativeOffline(
        text: String,
        langTag: String,
        rate: Float,
        pitch: Float,
        isFemale: Boolean
    ): Boolean {
        val tts = nativeTts
        if (!isNativeTtsReady || tts == null || text.isBlank()) return false
        return try {
            val locale = if (langTag.startsWith("hi", ignoreCase = true)) {
                Locale("hi", "IN")
            } else {
                Locale.US
            }
            val langRes = tts.setLanguage(locale)
            if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.US)
            }
            // Strictly pick matching gender voice on Android (prefer offline, then online Google TTS voices)
            val voices = tts.voices
            if (voices != null && voices.isNotEmpty()) {
                val langPrefix = locale.language.lowercase(Locale.ROOT)
                val matchesGender: (android.speech.tts.Voice) -> Boolean = { v ->
                    if (isFemale) isAndroidFemaleVoiceName(v.name) else isAndroidMaleVoiceName(v.name)
                }
                val isAllowedPreferred: (android.speech.tts.Voice) -> Boolean = { v ->
                    val n = v.name.lowercase(Locale.ROOT)
                    !n.contains("swara") && !n.contains("neerja") && !n.contains("heera") && !n.contains("kalpana") && !n.contains("veena")
                }
                val preferred =
                    voices.firstOrNull { v ->
                        !v.isNetworkConnectionRequired &&
                            isAllowedPreferred(v) &&
                            v.locale.language.lowercase(Locale.ROOT) == langPrefix &&
                            matchesGender(v)
                    }
                        ?: voices.firstOrNull { v ->
                            isAllowedPreferred(v) &&
                                v.locale.language.lowercase(Locale.ROOT) == langPrefix &&
                                matchesGender(v)
                        }
                        ?: if (!isFemale) {
                            voices.firstOrNull { v ->
                                (v.locale.language.lowercase(Locale.ROOT) == "hi" ||
                                    (v.locale.language.lowercase(Locale.ROOT) == "en" &&
                                        v.locale.country.equals("IN", ignoreCase = true))) &&
                                    isAndroidMaleVoiceName(v.name)
                            }
                        } else {
                            null
                        }

                if (preferred != null) {
                    tts.voice = preferred
                } else if (!isFemale) {
                    // Fallback: pick any non-female voice for the target language
                    val nonFemale = voices.firstOrNull { v ->
                        v.locale.language.lowercase(Locale.ROOT) == langPrefix &&
                            !isAndroidFemaleVoiceName(v.name)
                    }
                    if (nonFemale != null) {
                        tts.voice = nonFemale
                    }
                }
            }
            tts.setSpeechRate(rate.coerceIn(0.85f, 1.15f))
            tts.setPitch(1.0f)
            val utteranceId = "nova_offline_${System.currentTimeMillis()}"
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId) == TextToSpeech.SUCCESS
        } catch (_: Exception) {
            false
        }
    }

    private fun stopNativeOfflineSpeech() {
        try {
            nativeTts?.stop()
        } catch (_: Exception) {
            // ignore
        }
    }

    private fun setBackgroundSpeakMode(active: Boolean) {
        isBackgroundSpeakActive = active
        runOnUiThread {
            if (isFinishing || isDestroyed) return@runOnUiThread
            try {
                if (active) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    volumeControlStream = AudioManager.STREAM_MUSIC
                    val am = audioManager
                    if (am != null) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            val req = audioFocusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                                .setAudioAttributes(
                                    AudioAttributes.Builder()
                                        .setUsage(AudioAttributes.USAGE_MEDIA)
                                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                        .build()
                                )
                                .setAcceptsDelayedFocusGain(true)
                                .setWillPauseWhenDucked(false)
                                .build()
                                .also { audioFocusRequest = it }
                            am.requestAudioFocus(req)
                        } else {
                            @Suppress("DEPRECATION")
                            am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
                        }
                    }
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    val am = audioManager
                    if (am != null) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            audioFocusRequest?.let { am.abandonAudioFocusRequest(it) }
                        } else {
                            @Suppress("DEPRECATION")
                            am.abandonAudioFocus(null)
                        }
                    }
                }
            } catch (_: Exception) {
                // Non-fatal
            }
        }
    }

    override fun onDestroy() {
        agentStateListener?.let {
            DeviceAgentController.removeListener(it)
            agentStateListener = null
        }
        setBackgroundSpeakMode(false)
        pendingImeResizeRunnable?.let { runnable ->
            if (::rootContainer.isInitialized) {
                rootContainer.removeCallbacks(runnable)
            }
            pendingImeResizeRunnable = null
        }
        globalLayoutListener?.let { listener ->
            try {
                window.decorView.viewTreeObserver.removeOnGlobalLayoutListener(listener)
            } catch (_: Exception) {
                // ignore
            }
            globalLayoutListener = null
        }
        try {
            nativeTts?.stop()
            nativeTts?.shutdown()
            nativeTts = null
        } catch (_: Exception) {
            // ignore
        }
        if (isNetworkCallbackRegistered) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback)
            } catch (_: Exception) {
                // ignore
            }
        }
        CookieManager.getInstance().flush()
        super.onDestroy()
    }

    private fun openNativeApp(appKey: String): Boolean {
        val key = appKey.trim().lowercase(Locale.ROOT)
        val pkgMap = mapOf(
            "whatsapp" to "com.whatsapp",
            "youtube" to "com.google.android.youtube",
            "instagram" to "com.instagram.android",
            "spotify" to "com.spotify.music",
            "maps" to "com.google.android.apps.maps",
            "telegram" to "org.telegram.messenger",
            "chrome" to "com.android.chrome",
            "calendar" to "com.google.android.calendar",
            "calculator" to "com.google.android.calculator",
            "playstore" to "com.android.vending",
        )
        return try {
            when (key) {
                "settings" -> {
                    startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    true
                }
                "camera" -> {
                    startActivity(Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    true
                }
                "clock" -> {
                    startActivity(Intent(AlarmClock.ACTION_SHOW_ALARMS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    true
                }
                "phone" -> {
                    startActivity(Intent(Intent.ACTION_DIAL).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    true
                }
                "messages" -> {
                    startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MESSAGING).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    true
                }
                "gallery" -> {
                    startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_GALLERY).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    true
                }
                "files" -> {
                    startActivity(Intent(Intent.ACTION_VIEW).setType("*/*").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    true
                }
                else -> {
                    val pkg = pkgMap[key] ?: return false
                    val launch = packageManager.getLaunchIntentForPackage(pkg)
                        ?: if (key == "whatsapp") packageManager.getLaunchIntentForPackage("com.whatsapp.w4b") else null
                    if (launch != null) {
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(launch)
                        true
                    } else {
                        false
                    }
                }
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun openNativeWhatsApp(phone: String, message: String): Boolean {
        val cleanPhone = phone.replace(Regex("[^0-9]"), "")
        val encodedMsg = Uri.encode(message)
        return try {
            if (cleanPhone.isNotEmpty()) {
                val waUri = Uri.parse("https://api.whatsapp.com/send?phone=$cleanPhone&text=$encodedMsg")
                val intent = Intent(Intent.ACTION_VIEW, waUri).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    if (packageManager.getLaunchIntentForPackage("com.whatsapp") != null) {
                        setPackage("com.whatsapp")
                    }
                }
                startActivity(intent)
                true
            } else {
                val sendIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TEXT, message)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    if (packageManager.getLaunchIntentForPackage("com.whatsapp") != null) {
                        setPackage("com.whatsapp")
                    }
                }
                startActivity(sendIntent)
                true
            }
        } catch (_: Exception) {
            try {
                val fallback = Intent(
                    Intent.ACTION_VIEW,
                    Uri.parse(if (cleanPhone.isNotEmpty()) "https://wa.me/$cleanPhone?text=$encodedMsg" else "https://wa.me/?text=$encodedMsg")
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(fallback)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    private fun setNativeAlarm(hour: Int, minute: Int, label: String): Boolean {
        return try {
            val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
                putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
                putExtra(AlarmClock.EXTRA_MESSAGE, label.ifBlank { "Xenosh Alarm" })
                putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun setNativeTimer(seconds: Int, label: String): Boolean {
        return try {
            val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                putExtra(AlarmClock.EXTRA_LENGTH, seconds.coerceAtLeast(1))
                putExtra(AlarmClock.EXTRA_MESSAGE, label.ifBlank { "Xenosh Timer" })
                putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun scheduleNativeReminder(id: String, title: String, triggerAtMs: Long): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                runOnUiThread {
                    requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1042)
                }
            }
            val am = getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
            val intent = Intent(this, NovaReminderReceiver::class.java).apply {
                putExtra(NovaReminderReceiver.EXTRA_ID, id)
                putExtra(NovaReminderReceiver.EXTRA_TITLE, title)
            }
            val pending = PendingIntent.getBroadcast(
                this,
                id.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val safeTrigger = maxOf(triggerAtMs, System.currentTimeMillis() + 3000L)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, safeTrigger, pending)
            } else {
                am.set(AlarmManager.RTC_WAKEUP, safeTrigger, pending)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun cancelNativeReminder(id: String): Boolean {
        return try {
            val am = getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
            val intent = Intent(this, NovaReminderReceiver::class.java)
            val pending = PendingIntent.getBroadcast(
                this,
                id.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            am.cancel(pending)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openNativeDialer(phone: String): Boolean {
        return try {
            val clean = phone.replace(Regex("[^0-9+]"), "")
            val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$clean")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openNativeSms(phone: String, message: String): Boolean {
        return try {
            val clean = phone.replace(Regex("[^0-9+]"), "")
            val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$clean")).apply {
                putExtra("sms_body", message)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun toggleNativeFlashlight(enabled: Boolean): Boolean {
        return try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false
            val cm = getSystemService(Context.CAMERA_SERVICE) as? CameraManager ?: return false
            val cameraId = cm.cameraIdList.firstOrNull() ?: return false
            cm.setTorchMode(cameraId, enabled)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun adjustNativeVolume(action: String): Boolean {
        return try {
            val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
            when (action.lowercase(Locale.ROOT)) {
                "up" -> am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                "down" -> am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                "mute" -> am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI)
                "unmute" -> am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI)
                else -> return false
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openNativeSettings(settingKey: String): Boolean {
        val action = when (settingKey.lowercase(Locale.ROOT)) {
            "wifi" -> Settings.ACTION_WIFI_SETTINGS
            "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
            "display" -> Settings.ACTION_DISPLAY_SETTINGS
            "sound" -> Settings.ACTION_SOUND_SETTINGS
            "airplane" -> Settings.ACTION_AIRPLANE_MODE_SETTINGS
            "battery" -> Settings.ACTION_BATTERY_SAVER_SETTINGS
            "apps" -> Settings.ACTION_APPLICATION_SETTINGS
            else -> Settings.ACTION_SETTINGS
        }
        return try {
            startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openNativeAssistantSettings(): Boolean {
        val candidates = listOf(
            Settings.ACTION_VOICE_INPUT_SETTINGS,
            "android.settings.MANAGE_DEFAULT_APPS_SETTINGS",
            Settings.ACTION_SETTINGS,
        )
        for (action in candidates) {
            try {
                startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return true
            } catch (_: Exception) {
                // Try next settings screen
            }
        }
        return false
    }
}
