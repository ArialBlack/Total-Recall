package io.github.arialblack.totalrecall.share

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import io.github.arialblack.totalrecall.MainActivity
import io.github.arialblack.totalrecall.R

/** What happened to shared memories: saved, couldn't be saved, waiting for a sign-in */
object Notifications {
    private const val SAVED = "saved"
    private const val PROBLEMS = "problems"
    private const val WAITING_ID = 1

    /** MainActivity opens this memory */
    const val EXTRA_MEMORY_ID = "memoryId"

    fun createChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(SAVED, "Saved memories", NotificationManager.IMPORTANCE_LOW))
        manager.createNotificationChannel(NotificationChannel(PROBLEMS, "Couldn’t save", NotificationManager.IMPORTANCE_DEFAULT))
    }

    private fun allowed(context: Context) =
        Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun openApp(context: Context, memoryId: String? = null): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            memoryId?.let { putExtra(EXTRA_MEMORY_ID, it) }
        }
        return PendingIntent.getActivity(context, memoryId.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun show(context: Context, id: Int, channel: String, title: String, text: String, tap: PendingIntent) {
        if (!allowed(context)) return
        val n = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_saved)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build()
        @Suppress("MissingPermission")
        NotificationManagerCompat.from(context).notify(id, n)
    }

    fun saved(context: Context, item: OutboxItem, memoryId: String) =
        show(context, item.id.hashCode(), SAVED, "Saved to Total Recall", item.label, openApp(context, memoryId))

    fun failed(context: Context, item: OutboxItem, reason: String) =
        show(context, item.id.hashCode(), PROBLEMS, "Couldn’t save", "${item.label}: $reason", openApp(context))

    /** Shared while signed out, or the token was revoked: the memories wait on the phone */
    fun waitingForSignIn(context: Context, count: Int) {
        val what = if (count == 1) "1 memory is" else "$count memories are"
        show(context, WAITING_ID, PROBLEMS, "Sign in to Total Recall", "$what waiting on this phone. Sign in and they’ll be sent.", openApp(context))
    }
}
