package io.github.arialblack.totalrecall.share

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.core.content.IntentCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import io.github.arialblack.totalrecall.TotalRecallApp
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.CollectionItem
import io.github.arialblack.totalrecall.api.LinkPreview
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.edit.cleanTag
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class ShareUi(
    val plan: SharePlan? = null,
    /** null — not signed in: the memory waits on the phone */
    val session: Session? = null,
    val sessionChecked: Boolean = false,
    val preview: LinkPreview? = null,
    val collections: List<CollectionItem> = emptyList(),
    val selected: Set<String> = emptySet(),
    val note: String = "",
    /** Tags added so far, and the one being typed */
    val tags: List<String> = emptyList(),
    val tagInput: String = "",
    /** The user's tags, most used first: offered while typing */
    val knownTags: List<String> = emptyList(),
    /** The to-do's verb ("watch", "buy"…); null — no to-do */
    val todo: String? = null,
    val saving: Boolean = false,
    val error: String? = null,
    /** Saved into the outbox: the sheet closes */
    val done: Boolean = false,
)

class ShareViewModel(app: Application) : AndroidViewModel(app) {
    private val container = app as TotalRecallApp
    private val _ui = MutableStateFlow(ShareUi())
    val ui: StateFlow<ShareUi> = _ui.asStateFlow()
    private var started = false

    /** Reads the share once (the activity may be recreated on rotation) */
    fun start(intent: Intent) {
        if (started) return
        started = true
        val plan = SharedContent.plan(
            text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
            subject = intent.getStringExtra(Intent.EXTRA_SUBJECT),
            files = streams(intent).map(::describe),
        )
        _ui.update { it.copy(plan = plan) }
        viewModelScope.launch {
            val session = container.sessions.current()
            _ui.update { it.copy(session = session, sessionChecked = true) }
            if (session == null || plan is SharePlan.Unsupported) return@launch
            launch { runCatching { session.api.collections() }.onSuccess { list -> _ui.update { it.copy(collections = list) } } }
            launch { runCatching { session.api.tags() }.onSuccess { list -> _ui.update { it.copy(knownTags = list) } } }
            if (plan is SharePlan.Link) {
                launch { runCatching { session.api.preview(plan.url) }.onSuccess { p -> _ui.update { it.copy(preview = p) } } }
            }
        }
    }

    private fun streams(intent: Intent): List<Uri> = when (intent.action) {
        Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
        Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
        else -> emptyList()
    }

    /** Name, type and size of a shared stream */
    private fun describe(uri: Uri): SharedFile {
        val resolver = getApplication<Application>().contentResolver
        var name: String? = null
        var size: Long? = null
        try {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    name = c.getString(0)
                    size = if (c.isNull(1)) null else c.getLong(1)
                }
            }
        } catch (_: Exception) {
            // Some apps share streams without names or sizes
        }
        val mime = resolver.getType(uri) ?: "application/octet-stream"
        return SharedFile(uri.toString(), name ?: uri.lastPathSegment ?: "file", mime, size)
    }

    fun onNote(text: String) = _ui.update { it.copy(note = text) }
    /** A comma ends a tag: "travel, pa" adds #travel and keeps "pa" typed */
    fun onTagInput(text: String) = _ui.update { s ->
        val parts = text.split(',')
        s.copy(tags = withTags(s.tags, parts.dropLast(1)), tagInput = parts.last())
    }

    fun addTag(raw: String) = _ui.update { it.copy(tags = withTags(it.tags, listOf(raw)), tagInput = "") }
    fun removeTag(tag: String) = _ui.update { it.copy(tags = it.tags - tag) }

    private fun withTags(tags: List<String>, raw: List<String>): List<String> =
        raw.mapNotNull(::cleanTag).fold(tags) { acc, t -> if (acc.any { it.equals(t, ignoreCase = true) }) acc else acc + t }

    fun toggle(id: String) = _ui.update { it.copy(selected = if (id in it.selected) it.selected - id else it.selected + id) }

    /** Tapping the picked one again takes the to-do off */
    fun pickTodo(verb: String) = _ui.update { it.copy(todo = if (it.todo == verb) null else verb) }

    /** Made from the sheet: listed and picked */
    fun collectionCreated(c: CollectionItem) = _ui.update { it.copy(collections = it.collections + c, selected = it.selected + c.id) }

    /** Into the outbox; UploadWorker sends it */
    fun save() {
        val state = _ui.value
        val plan = state.plan ?: return
        if (plan is SharePlan.Unsupported || state.saving) return
        _ui.update { it.copy(saving = true, error = null) }
        viewModelScope.launch {
            try {
                // A tag typed but not added yet counts too
                val tags = withTags(state.tags, listOf(state.tagInput))
                container.outbox.add(plan, state.note, state.selected.toList(), tags, state.todo)
                if (state.session != null) UploadWorker.enqueue(getApplication())
                _ui.update { it.copy(saving = false, done = true) }
            } catch (e: Exception) {
                val message = (e as? ApiException)?.message ?: e.message ?: "Couldn’t read what was shared"
                _ui.update { it.copy(saving = false, error = message) }
            }
        }
    }
}
