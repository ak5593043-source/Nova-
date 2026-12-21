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
    private val onOpenApp: (String) -> Boolean,
    private val onOpenWhatsApp: (String, String) -> Boolean,
    private val onSetAlarm: (Int, Int, String) -> Boolean,
    private val onSetTimer: (Int, String) -> Boolean,
    private val onScheduleReminder: (String, String, Long) -> Boolean,
    private val onCancelReminder: (String) -> Boolean,
    private val onDialPhone: (String) -> Boolean,
    private val onSendSms: (String, String) -> Boolean,
    private val onSetFlashlight: (Boolean) -> Boolean,
    private val onAdjustVolume: (String) -> Boolean,
    private val onOpenSystemSettings: (String) -> Boolean,
    private val onOpenAssistantSettings: () -> Boolean,
    private val onOpenInstagramAction: (String, String, String) -> Boolean,
    private val onSearchYouTube: (String) -> Boolean,
    private val onSearchMaps: (String, Boolean) -> Boolean,
    private val onSearchSpotify: (String) -> Boolean,
    private val onSearchWeb: (String) -> Boolean,
    private val onOpenTelegram: (String, String) -> Boolean,
    private val onSetUserName: (String) -> Unit,
    private val onSetAccentColors: (String, String, String) -> Unit,
    private val onIsAccessibilityEnabled: () -> Boolean,
    private val onOpenAccessibilitySettings: () -> Boolean,
    private val onOpenAppInfoSettings: () -> Boolean,
    private val onStartAgentTask: (String) -> Unit,
    private val onPauseAgentTask: () -> Unit,
    private val onResumeAgentTask: () -> Unit,
    private val onStopAgentTask: () -> Unit,
    private val onConfirmAgentAction: (Boolean) -> Unit,
    private val onGetAgentStatus: () -> String,
    private val onIsPhoneSilent: () -> Boolean = { false },
    private val onSetPreferredVoice: (String, String) -> Unit = { _, _ -> },
    private val onSetPreferredVoiceConfig: (String, String, String, String, String) -> Unit = { _, _, _, _, _ -> },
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
    fun openApp(appKey: String): Boolean {
        return onOpenApp(appKey)
    }

    @JavascriptInterface
    fun openWhatsApp(phone: String, message: String): Boolean {
        return onOpenWhatsApp(phone, message)
    }

    @JavascriptInterface
    fun setAlarm(hour: Int, minute: Int, label: String): Boolean {
        return onSetAlarm(hour, minute, label)
    }

    @JavascriptInterface
    fun setTimer(seconds: Int, label: String): Boolean {
        return onSetTimer(seconds, label)
    }

    @JavascriptInterface
    fun scheduleReminder(id: String, title: String, triggerAtMs: Long): Boolean {
        return onScheduleReminder(id, title, triggerAtMs)
    }

    @JavascriptInterface
    fun cancelReminder(id: String): Boolean {
        return onCancelReminder(id)
    }

    @JavascriptInterface
    fun dialPhone(phone: String): Boolean {
        return onDialPhone(phone)
    }

    @JavascriptInterface
    fun sendSms(phone: String, message: String): Boolean {
        return onSendSms(phone, message)
    }

    @JavascriptInterface
    fun setFlashlight(enabled: Boolean): Boolean {
        return onSetFlashlight(enabled)
    }

    @JavascriptInterface
    fun adjustVolume(action: String): Boolean {
        return onAdjustVolume(action)
    }

    @JavascriptInterface
    fun openSystemSettings(settingKey: String): Boolean {
        return onOpenSystemSettings(settingKey)
    }

    @JavascriptInterface
    fun openAssistantSettings(): Boolean {
        return onOpenAssistantSettings()
    }

    @JavascriptInterface
    fun openInstagramAction(mode: String, target: String, message: String): Boolean {
        return onOpenInstagramAction(mode, target, message)
    }

    @JavascriptInterface
    fun searchYouTube(query: String): Boolean {
        return onSearchYouTube(query)
    }

    @JavascriptInterface
    fun searchMaps(query: String, navigate: Boolean): Boolean {
        return onSearchMaps(query, navigate)
    }

    @JavascriptInterface
    fun searchSpotify(query: String): Boolean {
        return onSearchSpotify(query)
    }

    @JavascriptInterface
    fun searchWeb(query: String): Boolean {
        return onSearchWeb(query)
    }

    @JavascriptInterface
    fun openTelegram(username: String, message: String): Boolean {
        return onOpenTelegram(username, message)
    }

    @JavascriptInterface
    fun setUserName(name: String) {
        onSetUserName(name)
    }

    @JavascriptInterface
    fun setAccentColors(primary: String, secondary: String, tertiary: String) {
        onSetAccentColors(primary, secondary, tertiary)
    }

    @JavascriptInterface
    fun isAccessibilityEnabled(): Boolean {
        return onIsAccessibilityEnabled()
    }

    @JavascriptInterface
    fun openAccessibilitySettings(): Boolean {
        return onOpenAccessibilitySettings()
    }

    @JavascriptInterface
    fun openAppInfoSettings(): Boolean {
        return onOpenAppInfoSettings()
    }

    @JavascriptInterface
    fun startAgentTask(goal: String) {
        onStartAgentTask(goal)
    }

    @JavascriptInterface
    fun pauseAgentTask() {
        onPauseAgentTask()
    }

    @JavascriptInterface
    fun resumeAgentTask() {
        onResumeAgentTask()
    }

    @JavascriptInterface
    fun stopAgentTask() {
        onStopAgentTask()
    }

    @JavascriptInterface
    fun confirmAgentAction(approved: Boolean) {
        onConfirmAgentAction(approved)
    }

    @JavascriptInterface
    fun getAgentStatus(): String {
        return onGetAgentStatus()
    }

    @JavascriptInterface
    fun isPhoneSilent(): Boolean {
        return onIsPhoneSilent()
    }

    @JavascriptInterface
    fun setPreferredVoice(voiceUri: String, characterId: String) {
        onSetPreferredVoice(voiceUri, characterId)
    }

    @JavascriptInterface
    fun setPreferredVoiceConfig(
        voiceUri: String,
        characterId: String,
        voiceTone: String,
        modelId: String,
        voiceLabel: String
    ) {
        onSetPreferredVoiceConfig(voiceUri, characterId, voiceTone, modelId, voiceLabel)
    }

    @JavascriptInterface
    fun getAppVersion(): String {
        return BuildConfig.VERSION_NAME
    }
}
