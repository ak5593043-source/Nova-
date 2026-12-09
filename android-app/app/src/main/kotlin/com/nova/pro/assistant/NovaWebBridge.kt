package com.nova.pro.assistant

import android.webkit.JavascriptInterface

/**
 * Typed JavaScript bridge exposed to the bundled NOVA frontend as `window.NovaAndroidBridge`.
 * Never exposes any private keys or credentials.
 */
class NovaWebBridge(
    private val onStartGoogleSignIn: () -> Unit,
    private val onSignOutNative: () -> Unit,
    private val checkOnline: () -> Boolean,
    private val onThemeChanged: (Boolean) -> Unit,
    private val onSavePdf: (String, String) -> Boolean,
    private val onShowKeyboard: () -> Unit,
    private val onHideKeyboard: () -> Unit,
    private val onSpeakOffline: (String, String, Float, Float, Boolean) -> Boolean,
    private val onStopOfflineSpeech: () -> Unit,
    private val onSetBackgroundSpeakMode: (Boolean) -> Unit,
    private val onShowToast: (String) -> Unit,
) {
    @JavascriptInterface
    fun startGoogleSignIn() {
        onStartGoogleSignIn()
    }

    @JavascriptInterface
    fun signOutNative() {
        onSignOutNative()
    }

    @JavascriptInterface
    fun isOnline(): Boolean {
        return checkOnline()
    }

    @JavascriptInterface
    fun getApiBaseUrl(): String {
        return BuildConfig.NOVA_API_BASE_URL
    }

    @JavascriptInterface
    fun setSystemBarTheme(isDark: Boolean) {
        onThemeChanged(isDark)
    }

    @JavascriptInterface
    fun saveBase64Pdf(base64Data: String, filename: String): Boolean {
        return onSavePdf(base64Data, filename)
    }

    @JavascriptInterface
    fun showKeyboard() {
        onShowKeyboard()
    }

    @JavascriptInterface
    fun hideKeyboard() {
        onHideKeyboard()
    }

    @JavascriptInterface
    fun speakOffline(text: String, langTag: String, rate: Float, pitch: Float, isFemale: Boolean): Boolean {
        return onSpeakOffline(text, langTag, rate, pitch, isFemale)
    }

    @JavascriptInterface
    fun stopOfflineSpeech() {
        onStopOfflineSpeech()
    }

    @JavascriptInterface
    fun setBackgroundSpeakMode(active: Boolean) {
        onSetBackgroundSpeakMode(active)
    }

    @JavascriptInterface
    fun showToast(message: String) {
        onShowToast(message)
    }

    @JavascriptInterface
    fun getAppVersion(): String {
        return BuildConfig.VERSION_NAME
    }
}
