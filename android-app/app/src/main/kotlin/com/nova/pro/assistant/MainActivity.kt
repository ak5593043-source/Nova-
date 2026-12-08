package com.nova.pro.assistant

import android.Manifest
import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Rect
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import android.webkit.CookieManager
import android.webkit.PermissionRequest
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
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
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
    private var hasTriggeredInitialKeyboard = false
    private var pendingInitialKeyboard = false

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
    }

    private var lastImeVisible: Boolean = false
    private var lastNavBottomCssPx: Int = 0
    private var isImeAnimating: Boolean = false

    /**
     * Android 7–15 (targetSdk 35) Zero-Jump Edge-to-Edge & Soft Keyboard (IME) Resize:
     * - Tracks `isImeAnimating` so OnApplyWindowInsetsListener NEVER prematurely snaps padding
     *   to full IME height before WindowInsetsAnimationCompat.onProgress begins animating.
     * - Subtracts `navInsets.bottom` from container bottom padding while ChatInput maintains a
     *   constant `--nova-nav-bar-bottom + 12dp` bottom offset, eliminating the end-of-animation snap.
     * - Restricts OnGlobalLayoutListener strictly to Android 7–10 (API < 30).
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

        fun applyInsetsToContainer(insets: WindowInsetsCompat, fromAnimationFrame: Boolean = false) {
            val imeInsets = insets.getInsets(WindowInsetsCompat.Type.ime())
            val navInsets = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
            val imeBottomPx = imeInsets.bottom.coerceAtLeast(0)
            val navBottomPx = navInsets.bottom.coerceAtLeast(0)
            val imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime()) && imeBottomPx > 0

            // Subtract persistent nav inset so container padding + constant CSS bottom safe-area
            // stays 1:1 locked to the top edge of the IME with zero jump or end-snap.
            val targetContainerBottom = if (imeBottomPx > 0) {
                (imeBottomPx - navBottomPx).coerceAtLeast(0)
            } else {
                0
            }

            if (container.paddingLeft != 0 ||
                container.paddingTop != 0 ||
                container.paddingRight != 0 ||
                container.paddingBottom != targetContainerBottom
            ) {
                container.setPadding(0, 0, 0, targetContainerBottom)
            }

            // Push clean state updates to JS only when not mid-animation frame
            if (!fromAnimationFrame) {
                val density = resources.displayMetrics.density.coerceAtLeast(1f)
                val imeCssPx = if (imeVisible) (imeBottomPx / density).toInt() else 0
                val navCssPx = (navBottomPx / density).toInt().coerceIn(0, 72)
                if (imeVisible != lastImeVisible || navCssPx != lastNavBottomCssPx || imeCssPx != lastImeBottomCssPx) {
                    lastImeVisible = imeVisible
                    lastNavBottomCssPx = navCssPx
                    lastImeBottomCssPx = imeCssPx
                    notifyWebKeyboardState(imeVisible, navCssPx, imeCssPx)
                }
            }
        }

        ViewCompat.setOnApplyWindowInsetsListener(container) { _, insets ->
            // Do NOT snap container padding mid-animation; WindowInsetsAnimationCompat drives every frame smoothly.
            if (!isImeAnimating) {
                applyInsetsToContainer(insets, fromAnimationFrame = false)
            }
            WindowInsetsCompat.CONSUMED
        }

        // Smooth frame-by-frame native container lift on Android 11–15 (API 30–35)
        ViewCompat.setWindowInsetsAnimationCallback(
            container,
            object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
                override fun onPrepare(animation: WindowInsetsAnimationCompat) {
                    if ((animation.typeMask and WindowInsetsCompat.Type.ime()) != 0) {
                        isImeAnimating = true
                    }
                }

                override fun onStart(
                    animation: WindowInsetsAnimationCompat,
                    bounds: WindowInsetsAnimationCompat.BoundsCompat
                ): WindowInsetsAnimationCompat.BoundsCompat {
                    if ((animation.typeMask and WindowInsetsCompat.Type.ime()) != 0) {
                        isImeAnimating = true
                    }
                    return bounds
                }

                override fun onProgress(
                    insets: WindowInsetsCompat,
                    runningAnimations: MutableList<WindowInsetsAnimationCompat>
                ): WindowInsetsCompat {
                    applyInsetsToContainer(insets, fromAnimationFrame = true)
                    return insets
                }

                override fun onEnd(animation: WindowInsetsAnimationCompat) {
                    super.onEnd(animation)
                    if ((animation.typeMask and WindowInsetsCompat.Type.ime()) != 0) {
                        isImeAnimating = false
                        ViewCompat.getRootWindowInsets(container)?.let {
                            applyInsetsToContainer(it, fromAnimationFrame = false)
                        }
                    }
                }
            }
        )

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
                val obscuredBottomPx = (screenHeight - visibleRect.bottom).coerceAtLeast(0)
                val isLikelyKeyboard = obscuredBottomPx > (screenHeight * 0.16f).toInt()
                val targetBottom = if (isLikelyKeyboard) (obscuredBottomPx - navBottom).coerceAtLeast(0) else 0

                if (container.paddingBottom != targetBottom) {
                    container.setPadding(0, 0, 0, targetBottom)
                }

                val density = resources.displayMetrics.density.coerceAtLeast(1f)
                val imeCssPx = if (isLikelyKeyboard) (obscuredBottomPx / density).toInt() else 0
                val navCssPx = (navBottom / density).toInt().coerceIn(0, 72)
                if (isLikelyKeyboard != lastImeVisible || navCssPx != lastNavBottomCssPx) {
                    lastImeVisible = isLikelyKeyboard
                    lastNavBottomCssPx = navCssPx
                    lastImeBottomCssPx = imeCssPx
                    notifyWebKeyboardState(isLikelyKeyboard, navCssPx, imeCssPx)
                }
            }
            decorView.viewTreeObserver.addOnGlobalLayoutListener(listener)
            globalLayoutListener = listener
        }

        ViewCompat.requestApplyInsets(container)
    }

    private fun notifyWebKeyboardState(imeVisible: Boolean, navBottomCssPx: Int, imeCssPx: Int) {
        runOnUiThread {
            if (::webView.isInitialized && hasPageLoaded) {
                webView.evaluateJavascript(
                    "(function(){document.documentElement.style.setProperty('--nova-nav-bar-bottom','${navBottomCssPx}px');if(window.__onNovaKeyboardState){window.__onNovaKeyboardState(${imeVisible},${navBottomCssPx});}else if(window.__onNovaKeyboardHeight){window.__onNovaKeyboardHeight(${imeCssPx});}})();",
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
            onShowToast = { msg ->
                runOnUiThread {
                    if (msg.isNotBlank()) {
                        Toast.makeText(this@MainActivity, msg, Toast.LENGTH_LONG).show()
                    }
                }
            },
        )
        wv.addJavascriptInterface(bridge, "NovaAndroidBridge")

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
                notifyWebKeyboardState(lastImeVisible, lastNavBottomCssPx, lastImeBottomCssPx)
                if (!hasTriggeredInitialKeyboard) {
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
            if (!::webView.isInitialized) return@runOnUiThread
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
            if (!::webView.isInitialized) return@runOnUiThread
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
            if (::webView.isInitialized) {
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

    private fun scheduleInitialKeyboardOpen() {
        if (hasTriggeredInitialKeyboard || isFinishing || isDestroyed || !::webView.isInitialized) return
        if (!hasWindowFocus()) {
            pendingInitialKeyboard = true
            return
        }
        hasTriggeredInitialKeyboard = true
        pendingInitialKeyboard = false
        webView.postDelayed({
            if (isFinishing || isDestroyed || !::webView.isInitialized) return@postDelayed
            webView.evaluateJavascript(
                "(function(){try{if(typeof window.__novaFocusComposer==='function'){return JSON.stringify(window.__novaFocusComposer());}}catch(e){}return '{\"ok\":false}';})();"
            ) { result ->
                if (result != null && result.contains("\"ok\":true")) {
                    showSoftKeyboard()
                }
            }
        }, 180L)
    }

    private fun showSoftKeyboard() {
        runOnUiThread {
            if (isFinishing || isDestroyed || !::webView.isInitialized) return@runOnUiThread
            webView.isFocusable = true
            webView.isFocusableInTouchMode = true
            webView.requestFocus(View.FOCUS_DOWN)

            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            WindowInsetsControllerCompat(window, webView).show(WindowInsetsCompat.Type.ime())
            val shown = imm?.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT) ?: false
            if (!shown) {
                webView.postDelayed({
                    if (!isFinishing && !isDestroyed && ::webView.isInitialized && hasWindowFocus()) {
                        webView.requestFocus(View.FOCUS_DOWN)
                        WindowInsetsControllerCompat(window, webView).show(WindowInsetsCompat.Type.ime())
                        imm?.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT)
                    }
                }, 160L)
            }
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

    override fun onResume() {
        super.onResume()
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
        if (::webView.isInitialized) {
            webView.saveState(outState)
        }
    }

    private fun initNativeOfflineTts() {
        try {
            nativeTts = TextToSpeech(applicationContext) { status ->
                isNativeTtsReady = status == TextToSpeech.SUCCESS
                if (isNativeTtsReady) {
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
                Locale("en", "IN")
            }
            val langRes = tts.setLanguage(locale)
            if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.US)
            }
            // Prefer matching gender voice offline when installed on Android device
            val voices = tts.voices
            if (voices != null && voices.isNotEmpty()) {
                val langPrefix = locale.language.lowercase()
                val preferred = voices.firstOrNull { v ->
                    !v.isNetworkConnectionRequired &&
                        v.locale.language.lowercase() == langPrefix &&
                        if (isFemale) {
                            v.name.contains("female", ignoreCase = true) ||
                                v.name.contains("-f-", ignoreCase = true) ||
                                v.name.contains("hie", ignoreCase = true) ||
                                v.name.contains("hid", ignoreCase = true)
                        } else {
                            v.name.contains("male", ignoreCase = true) ||
                                v.name.contains("-m-", ignoreCase = true) ||
                                v.name.contains("hif", ignoreCase = true)
                        }
                }
                if (preferred != null) {
                    tts.voice = preferred
                }
            }
            tts.setSpeechRate(rate.coerceIn(0.6f, 1.6f))
            val tunedPitch = if (isFemale) (pitch * 1.08f).coerceIn(0.85f, 1.35f) else (pitch * 0.88f).coerceIn(0.65f, 1.15f)
            tts.setPitch(tunedPitch)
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

    override fun onDestroy() {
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
}
