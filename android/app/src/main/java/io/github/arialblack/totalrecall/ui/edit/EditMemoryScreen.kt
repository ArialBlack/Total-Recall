package io.github.arialblack.totalrecall.ui.edit

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.CollectionItem
import io.github.arialblack.totalrecall.api.Memory
import io.github.arialblack.totalrecall.api.MemoryPatch
import io.github.arialblack.totalrecall.data.MemoryEvent
import io.github.arialblack.totalrecall.data.MemoryEvents
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.TagSuggestions
import io.github.arialblack.totalrecall.ui.collections.NewCollectionDialog
import io.github.arialblack.totalrecall.ui.feed.Problem
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/** What can be changed, as a form; only what changed is sent */
data class Fields(
    val title: String,
    val note: String,
    val favorite: Boolean,
    val tags: List<String>,
    val suggested: List<String>,
    val rejected: List<String> = emptyList(),
    val collectionIds: Set<String>,
) {
    companion object {
        fun of(m: Memory) = Fields(m.title, m.note.orEmpty(), m.favorite, m.tags, m.suggestedTags, collectionIds = m.collectionIds.toSet())
    }

    /** null — nothing to save */
    fun patchFrom(before: Fields): MemoryPatch? {
        val patch = MemoryPatch(
            title = title.trim().takeIf { it.isNotEmpty() && it != before.title },
            note = note.takeIf { it.trim() != before.note.trim() },
            favorite = favorite.takeIf { it != before.favorite },
            tags = tags.takeIf { it != before.tags },
            rejectSuggestedTags = rejected.takeIf { it.isNotEmpty() },
            collectionIds = collectionIds.toList().takeIf { collectionIds != before.collectionIds },
        )
        return patch.takeIf { it != MemoryPatch() }
    }

    fun addTag(raw: String): Fields {
        val tag = cleanTag(raw) ?: return this
        if (tags.any { it.equals(tag, ignoreCase = true) }) return this
        return copy(tags = tags + tag, suggested = suggested.filterNot { it.equals(tag, ignoreCase = true) })
    }

    fun accept(tag: String) = copy(tags = tags + tag, suggested = suggested - tag)
    fun reject(tag: String) = copy(suggested = suggested - tag, rejected = rejected + tag)
    fun removeTag(tag: String) = copy(tags = tags - tag)
}

/** "#Travel " → "Travel"; tags are words, not sentences */
fun cleanTag(raw: String): String? = raw.trim().trimStart('#').trim().replace(Regex("\\s+"), " ").take(60).takeIf { it.isNotEmpty() }

/** Title, note, tags (AI's suggestions to accept or dismiss), collections, favorite */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun EditMemoryScreen(session: Session, id: String, onDone: () -> Unit, onSignedOut: () -> Unit = {}) {
    var before by remember { mutableStateOf<Fields?>(null) }
    var fields by remember { mutableStateOf<Fields?>(null) }
    var collections by remember { mutableStateOf<List<CollectionItem>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableStateOf(0) }
    var saving by remember { mutableStateOf(false) }
    var confirmLeave by remember { mutableStateOf(false) }
    var newTag by remember { mutableStateOf("") }
    var knownTags by remember { mutableStateOf<List<String>>(emptyList()) }
    var creatingCollection by remember { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()

    // Only for suggestions: editing works without them
    LaunchedEffect(Unit) { runCatching { session.api.tags() }.onSuccess { knownTags = it } }
    LaunchedEffect(attempt) {
        try {
            coroutineScope {
                val all = async { session.api.collections() }
                val m = session.api.memory(id)
                collections = all.await()
                before = Fields.of(m)
                fields = Fields.of(m)
            }
        } catch (e: ApiException) {
            if (e.unauthorized) onSignedOut()
            error = e.message
        }
    }

    val current = fields
    // A tag typed but not added yet counts too
    val pending = current?.let { f -> if (newTag.isNotBlank()) f.addTag(newTag) else f }
    val changed = pending != null && before != null && pending.patchFrom(before!!) != null
    val leave = { if (changed) confirmLeave = true else onDone() }
    BackHandler(onBack = leave)

    val save: () -> Unit = save@{
        val f = pending ?: return@save
        val patch = f.patchFrom(before ?: return@save)
        if (patch == null) {
            onDone()
            return@save
        }
        saving = true
        scope.launch {
            try {
                val saved = session.api.updateMemory(id, patch)
                MemoryEvents.emit(MemoryEvent.Changed(saved))
                onDone()
            } catch (e: ApiException) {
                saving = false
                snackbar.showSnackbar(e.message ?: "Couldn’t save")
            }
        }
    }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            TopAppBar(
                title = { Text("Edit") },
                navigationIcon = { IconButton(onClick = leave) { Icon(Icons.Outlined.Close, contentDescription = "Close") } },
                actions = {
                    Button(onClick = save, enabled = !saving && current != null && current.title.isNotBlank(), modifier = Modifier.padding(end = 8.dp).testTag("save")) {
                        if (saving) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary) else Text("Save")
                    }
                },
            )
        },
    ) { padding ->
        when {
            current != null -> Column(
                Modifier.fillMaxSize().padding(padding).imePadding().verticalScroll(rememberScrollState()).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                OutlinedTextField(
                    value = current.title,
                    onValueChange = { fields = current.copy(title = it) },
                    label = { Text("Title") },
                    isError = current.title.isBlank(),
                    supportingText = if (current.title.isBlank()) {
                        { Text("A memory needs a title") }
                    } else null,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth().testTag("edit-title"),
                )
                OutlinedTextField(
                    value = current.note,
                    onValueChange = { fields = current.copy(note = it) },
                    label = { Text("Note") },
                    placeholder = { Text("Why does it matter?") },
                    minLines = 2,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth().testTag("edit-note"),
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Favorite", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    Switch(checked = current.favorite, onCheckedChange = { fields = current.copy(favorite = it) }, modifier = Modifier.testTag("edit-favorite"))
                }

                Text("Tags", style = MaterialTheme.typography.titleSmall)
                if (current.tags.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        current.tags.forEach { tag ->
                            InputChip(
                                selected = false,
                                onClick = { fields = current.removeTag(tag) },
                                label = { Text("#$tag") },
                                trailingIcon = { Icon(Icons.Outlined.Close, contentDescription = "Remove #$tag", modifier = Modifier.size(16.dp)) },
                            )
                        }
                    }
                }
                OutlinedTextField(
                    value = newTag,
                    onValueChange = { newTag = it },
                    label = { Text("Add a tag") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = {
                        fields = current.addTag(newTag)
                        newTag = ""
                    }),
                    trailingIcon = {
                        if (cleanTag(newTag) != null) IconButton(onClick = { fields = current.addTag(newTag); newTag = "" }) { Icon(Icons.Outlined.Add, contentDescription = "Add tag") }
                    },
                    modifier = Modifier.fillMaxWidth().testTag("edit-tag"),
                )
                TagSuggestions(knownTags, newTag, current.tags, onPick = { fields = current.addTag(it); newTag = "" })
                if (current.suggested.isNotEmpty()) {
                    Text("Suggested by AI", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        current.suggested.forEach { tag ->
                            AssistChip(
                                onClick = { fields = current.accept(tag) },
                                label = { Text("#$tag") },
                                leadingIcon = { Icon(Icons.Outlined.Check, contentDescription = "Accept #$tag", modifier = Modifier.size(16.dp)) },
                                trailingIcon = {
                                    IconButton(onClick = { fields = current.reject(tag) }, modifier = Modifier.size(24.dp)) {
                                        Icon(Icons.Outlined.Close, contentDescription = "Dismiss #$tag", modifier = Modifier.size(16.dp))
                                    }
                                },
                            )
                        }
                    }
                }

                Text("Collections", style = MaterialTheme.typography.titleSmall)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    collections.forEach { c ->
                        val on = c.id in current.collectionIds
                        FilterChip(
                            selected = on,
                            onClick = { fields = current.copy(collectionIds = if (on) current.collectionIds - c.id else current.collectionIds + c.id) },
                            label = { Text(c.label) },
                            leadingIcon = if (on) {
                                { Icon(Icons.Outlined.Check, contentDescription = null, modifier = Modifier.size(16.dp)) }
                            } else null,
                        )
                    }
                    AssistChip(
                        onClick = { creatingCollection = true },
                        label = { Text("New collection") },
                        leadingIcon = { Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(18.dp)) },
                        modifier = Modifier.testTag("new-collection"),
                    )
                }
                if (creatingCollection) {
                    NewCollectionDialog(session, onDismiss = { creatingCollection = false }, onCreated = { c ->
                        creatingCollection = false
                        collections = collections + c
                        // Made here: this memory goes into it
                        fields = fields?.let { f -> f.copy(collectionIds = f.collectionIds + c.id) }
                    })
                }
            }
            error != null -> Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                Problem(error.orEmpty(), onRetry = { error = null; attempt++ })
            }
            else -> Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        }
    }
    if (confirmLeave) {
        AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text("Discard changes?") },
            text = { Text("Your changes to this memory aren’t saved yet.") },
            confirmButton = { TextButton(onClick = { confirmLeave = false; onDone() }) { Text("Discard", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { confirmLeave = false }) { Text("Keep editing") } },
        )
    }
}
