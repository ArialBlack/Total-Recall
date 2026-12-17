package io.github.arialblack.totalrecall.share

import android.content.Context
import android.net.Uri
import io.github.arialblack.totalrecall.api.ApiJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File
import java.util.UUID

/** A memory waiting to be sent: what POST /api/v1/memories gets, and copies of its files */
@Serializable
data class OutboxItem(
    val id: String,
    /** NewMemory: kind, title, text, url, note, collectionIds, tags, the to-do's verb */
    val kind: String,
    val title: String? = null,
    val text: String? = null,
    val url: String? = null,
    val note: String? = null,
    val collectionIds: List<String> = emptyList(),
    val tags: List<String> = emptyList(),
    val todo: String? = null,
    val files: List<OutboxFile> = emptyList(),
    val createdAt: Long = System.currentTimeMillis(),
) {
    /** What the notification says it is */
    val label: String
        get() = title?.takeIf { it.isNotBlank() } ?: url ?: files.firstOrNull()?.name?.let { if (files.size > 1) "${files.size} photos" else it }
            ?: text?.take(60) ?: "A note"
}

/** A file copied into the outbox (the sharing app's content:// access ends when the sheet closes) */
@Serializable
data class OutboxFile(val name: String, val mime: String, val path: String)

/**
 * Memories waiting to be sent, on disk: filesDir/outbox/<id>/item.json plus the files.
 * They survive the app being closed, the phone restarting and being offline; UploadWorker sends them.
 */
class Outbox(context: Context) {
    private val app = context.applicationContext
    private val root = File(app.filesDir, "outbox")

    private fun dir(id: String) = File(root, id)

    /** Copies the shared files and writes the item */
    suspend fun add(plan: SharePlan, note: String?, collectionIds: List<String>, tags: List<String>, todo: String? = null): OutboxItem = withContext(Dispatchers.IO) {
        val id = UUID.randomUUID().toString()
        val dir = dir(id).apply { mkdirs() }
        try {
            fun copy(f: SharedFile, i: Int): OutboxFile {
                val target = File(dir, "file-$i")
                val input = app.contentResolver.openInputStream(Uri.parse(f.uri)) ?: error("Can’t read ${f.name}")
                input.use { inp -> target.outputStream().use { inp.copyTo(it) } }
                return OutboxFile(f.name, f.mime, target.absolutePath)
            }
            val cleanNote = note?.trim()?.takeIf { it.isNotEmpty() }
            val item = when (plan) {
                is SharePlan.Link -> OutboxItem(id, "link", title = plan.title, url = plan.url, note = cleanNote)
                is SharePlan.Note -> OutboxItem(id, "note", title = plan.title, text = plan.text, note = cleanNote)
                is SharePlan.Images -> OutboxItem(id, "image", note = cleanNote, files = plan.files.mapIndexed { i, f -> copy(f, i) })
                is SharePlan.File -> OutboxItem(id, "file", note = cleanNote, files = listOf(copy(plan.file, 0)))
                is SharePlan.Unsupported -> error(plan.message)
            }.copy(collectionIds = collectionIds, tags = tags, todo = todo)
            File(dir, "item.json").writeText(ApiJson.encodeToString(OutboxItem.serializer(), item))
            item
        } catch (e: Exception) {
            dir.deleteRecursively()
            throw e
        }
    }

    /** Oldest first; a half-written item (no item.json) is skipped */
    fun items(): List<OutboxItem> =
        (root.listFiles() ?: emptyArray())
            .mapNotNull { d -> runCatching { ApiJson.decodeFromString(OutboxItem.serializer(), File(d, "item.json").readText()) }.getOrNull() }
            .sortedBy { it.createdAt }

    fun count() = items().size

    fun remove(id: String) {
        dir(id).deleteRecursively()
    }
}
