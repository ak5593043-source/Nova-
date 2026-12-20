package com.nova.pro.assistant

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * Transparent live status notification shown ONLY while an explicit user-requested
 * Accessibility automation task is running, paused, or awaiting confirmation.
 * Provides a 1-tap Emergency Stop action accessible from any app/screen.
 */
object AgentNotificationHelper {

    const val CHANNEL_ID = "xenosh_agent_active"
    const val NOTIFICATION_ID = 4097
    const val ACTION_EMERGENCY_STOP = "com.nova.pro.assistant.ACTION_AGENT_STOP"

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "Xenosh Active Phone Task",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Shown only while Xenosh is actively observing or interacting with the screen for a task you started."
                    setShowBadge(false)
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    fun showActiveTask(context: Context, title: String, detail: String) {
        try {
            ensureChannel(context)
            val nm = context.getSystemService(NotificationManager::class.java) ?: return

            val stopIntent = Intent(context, AgentStopReceiver::class.java).apply {
                action = ACTION_EMERGENCY_STOP
            }
            val stopPending = PendingIntent.getBroadcast(
                context,
                NOTIFICATION_ID,
                stopIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val openIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            val openPending = PendingIntent.getActivity(
                context,
                NOTIFICATION_ID + 1,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .setContentTitle(title)
                .setContentText(detail.take(120))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(openPending)
                .addAction(
                    android.R.drawable.ic_menu_close_clear_cancel,
                    "Emergency Stop",
                    stopPending
                )
                .build()

            nm.notify(NOTIFICATION_ID, notification)
        } catch (_: Exception) {
            // Non-fatal if POST_NOTIFICATIONS is denied
        }
    }

    fun cancel(context: Context) {
        try {
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            nm.cancel(NOTIFICATION_ID)
        } catch (_: Exception) {
        }
    }
}

class AgentStopReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == AgentNotificationHelper.ACTION_EMERGENCY_STOP) {
            DeviceAgentController.emergencyStop(context.applicationContext)
        }
    }
}
