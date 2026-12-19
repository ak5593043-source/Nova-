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
 * Fires high-priority local notifications for reminders scheduled by Xenosh voice/chat commands,
 * working reliably even when the app is minimized or closed.
 */
class NovaReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val title = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }
            ?: "Xenosh Reminder"
        val reminderId = intent.getStringExtra(EXTRA_ID) ?: System.currentTimeMillis().toString()

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Xenosh Reminders",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Voice and chat reminders scheduled with Xenosh"
                enableVibration(true)
            }
            nm.createNotificationChannel(channel)
        }

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pendingOpen = PendingIntent.getActivity(
            context,
            reminderId.hashCode(),
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Xenosh Reminder")
            .setContentText(title)
            .setStyle(NotificationCompat.BigTextStyle().bigText(title))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingOpen)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .build()

        nm.notify(reminderId.hashCode(), notification)
    }

    companion object {
        const val CHANNEL_ID = "xenosh_reminders_channel"
        const val EXTRA_TITLE = "extra_title"
        const val EXTRA_ID = "extra_id"
    }
}
