package io.github.arialblack.totalrecall.share

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import io.github.arialblack.totalrecall.TotalRecallApp
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.NewMemory
import io.github.arialblack.totalrecall.api.NewTodo
import io.github.arialblack.totalrecall.api.UploadFile
import io.github.arialblack.totalrecall.data.MemoryEvent
import io.github.arialblack.totalrecall.data.MemoryEvents
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Sends the outbox, oldest first. Offline, a busy server or a timeout — WorkManager tries again later
 * (with growing pauses); a memory the server refuses (too large, not a photo) is dropped with a
 * notification saying why; signed out — the memories wait for the next sign-in.
 */
class UploadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    companion object {
        private const val NAME = "outbox"

        /** Sends what's waiting (after a share, after signing in) */
        fun enqueue(context: Context) {
            val request = OneTimeWorkRequestBuilder<UploadWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            // Appended: a run in progress finishes its upload, then the next one picks up new items
            WorkManager.getInstance(context).enqueueUniqueWork(NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }

        /** Server errors worth trying again: unreachable, timeout, too many requests, its own failure */
        fun isTemporary(e: ApiException) = e.status == 0 || e.status == 408 || e.status == 429 || e.status >= 500
    }

    override suspend fun doWork(): Result {
        val app = applicationContext as TotalRecallApp
        val outbox = app.outbox
        val session = app.sessions.current()
        if (session == null) {
            outbox.count().takeIf { it > 0 }?.let { Notifications.waitingForSignIn(applicationContext, it) }
            return Result.success()
        }
        val api = session.api
        val tried = mutableSetOf<String>()
        var again = false
        while (true) {
            // Read anew each time: the sheet may add items while this runs
            val item = outbox.items().firstOrNull { it.id !in tried } ?: break
            tried += item.id
            try {
                val made = api.createMemory(
                    NewMemory(
                        kind = item.kind,
                        title = item.title,
                        text = item.text,
                        url = item.url,
                        note = item.note,
                        collectionIds = item.collectionIds.ifEmpty { null },
                        tags = item.tags.ifEmpty { null },
                        todo = item.todo?.let { NewTodo(it) },
                    ),
                    item.files.map { UploadFile(it.name, it.mime, File(it.path)) },
                )
                outbox.remove(item.id)
                // An open feed shows it right away
                MemoryEvents.emit(MemoryEvent.Created(made.id))
                Notifications.saved(applicationContext, item, made.id)
            } catch (e: ApiException) {
                when {
                    e.unauthorized -> {
                        Notifications.waitingForSignIn(applicationContext, outbox.count())
                        return Result.success()
                    }
                    isTemporary(e) -> again = true
                    else -> {
                        outbox.remove(item.id)
                        Notifications.failed(applicationContext, item, e.message ?: "the server refused it")
                    }
                }
            }
        }
        return if (again) Result.retry() else Result.success()
    }
}
