package com.nova.pro.assistant

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/**
 * Provides voice-requested system navigation actions (Back, Home, Recents, Notifications,
 * Quick Settings, Screenshot, Lock Screen) and a hardware assist shortcut (hold both Volume
 * buttons together) to wake Xenosh straight into live listening mode.
 *
 * Note: Android reserves Power-button long-press exclusively for the system Default Digital
 * Assistant app, which MainActivity supports directly via ACTION_ASSIST / ACTION_VOICE_COMMAND.
 */
class XenoshAccessibilityService : AccessibilityService() {

    private var volUpPressed = false
    private var volDownPressed = false
    private var dualHoldFired = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private val dualHoldRunnable = Runnable {
        if (volUpPressed && volDownPressed && !dualHoldFired) {
            dualHoldFired = true
            launchXenoshVoiceListen()
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Intentionally lightweight: no screen text harvesting or logging.
    }

    override fun onInterrupt() {
        // No continuous feedback active
    }

    override fun onKeyEvent(event: KeyEvent?): Boolean {
        if (event == null) return false
        when (event.keyCode) {
            KeyEvent.KEYCODE_VOLUME_UP -> {
                if (event.action == KeyEvent.ACTION_DOWN) {
                    volUpPressed = true
                    if (volDownPressed && !dualHoldFired) {
                        mainHandler.removeCallbacks(dualHoldRunnable)
                        mainHandler.postDelayed(dualHoldRunnable, 450L)
                    }
                } else if (event.action == KeyEvent.ACTION_UP) {
                    volUpPressed = false
                    dualHoldFired = false
                    mainHandler.removeCallbacks(dualHoldRunnable)
                }
            }
            KeyEvent.KEYCODE_VOLUME_DOWN -> {
                if (event.action == KeyEvent.ACTION_DOWN) {
                    volDownPressed = true
                    if (volUpPressed && !dualHoldFired) {
                        mainHandler.removeCallbacks(dualHoldRunnable)
                        mainHandler.postDelayed(dualHoldRunnable, 450L)
                    }
                } else if (event.action == KeyEvent.ACTION_UP) {
                    volDownPressed = false
                    dualHoldFired = false
                    mainHandler.removeCallbacks(dualHoldRunnable)
                }
            }
        }
        return false // Always let normal volume control continue working smoothly
    }

    private fun launchXenoshVoiceListen() {
        try {
            val intent = Intent(this, MainActivity::class.java).apply {
                action = MainActivity.ACTION_XENOSH_VOICE_ASSIST
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            startActivity(intent)
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    override fun onUnbind(intent: Intent?): Boolean {
        mainHandler.removeCallbacks(dualHoldRunnable)
        if (instance === this) instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(dualHoldRunnable)
        if (instance === this) instance = null
        super.onDestroy()
    }

    companion object {
        @Volatile
        private var instance: XenoshAccessibilityService? = null

        fun isEnabled(): Boolean = instance != null

        fun performSystemAction(actionKey: String): Boolean {
            val svc = instance ?: return false
            val globalAction = when (actionKey.trim().lowercase()) {
                "back" -> GLOBAL_ACTION_BACK
                "home" -> GLOBAL_ACTION_HOME
                "recents" -> GLOBAL_ACTION_RECENTS
                "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
                "quick_settings" -> GLOBAL_ACTION_QUICK_SETTINGS
                "screenshot" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_TAKE_SCREENSHOT
                    else return false
                }
                "lock_screen" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_LOCK_SCREEN
                    else return false
                }
                "power_dialog" -> GLOBAL_ACTION_POWER_DIALOG
                else -> return false
            }
            return try {
                svc.performGlobalAction(globalAction)
            } catch (_: Exception) {
                false
            }
        }
    }
}
