package io.github.arialblack.totalrecall.ui.edit

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.Memory
import io.github.arialblack.totalrecall.api.MemoryPatch
import io.github.arialblack.totalrecall.api.NewMemory
import io.github.arialblack.totalrecall.data.MemoryEvent
import io.github.arialblack.totalrecall.data.MemoryEvents
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.feed.Problem
import kotlinx.coroutines.launch

/** A memory's text, full screen, with the formatting bar above the keyboard */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditTextScreen(session: Session, id: String, onDone: () -> Unit, onSignedOut: () -> Unit = {}) {
    var memory by remember { mutableStateOf<Memory?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableStateOf(0) }
    LaunchedEffect(attempt) {
        try {
            memory = session.api.memory(id)
        } catch (e: ApiException) {
            if (e.unauthorized) onSignedOut()
            error = e.message
        }
    }
    val m = memory
    when {
        m != null -> TextEditorScreen(
            session = session,
            title = if (m.kind == "image") "Edit description" else "Edit text",
            html = m.content.orEmpty(),
            onClose = onDone,
            save = { _, html ->
                val saved = session.api.updateMemory(id, MemoryPatch(content = html))
                MemoryEvents.emit(MemoryEvent.Changed(saved))
                onDone()
            },
        )
        error != null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Problem(error.orEmpty(), onRetry = { error = null; attempt++ })
        }
        else -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
    }
}

/** "+": a new note — a title and the text */
@Composable
fun NewNoteScreen(session: Session, onCreated: (String) -> Unit, onClose: () -> Unit) {
    TextEditorScreen(
        session = session,
        title = "New note",
        html = "",
        withTitle = true,
        onClose = onClose,
        save = { title, html ->
            val made = session.api.createMemory(NewMemory("note", title = title.takeIf { it.isNotBlank() }, content = html))
            MemoryEvents.emit(MemoryEvent.Created(made.id))
            onCreated(made.id)
        },
    )
}

/**
 * The editor screen both use. Leaving with changes asks first; saving errors stay on screen with the
 * text kept.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TextEditorScreen(
    session: Session,
    title: String,
    html: String,
    onClose: () -> Unit,
    save: suspend (title: String, html: String) -> Unit,
    withTitle: Boolean = false,
) {
    val controller = remember { EditorController() }
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    var noteTitle by rememberSaveable { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var confirmLeave by remember { mutableStateOf(false) }

    val leave: () -> Unit = {
        scope.launch {
            if (noteTitle.isNotBlank() || controller.changed()) confirmLeave = true else onClose()
        }
    }
    BackHandler(onBack = leave)
    val onSave: () -> Unit = {
        scope.launch {
            val body = controller.html()
            if (withTitle && noteTitle.isBlank() && controller.isEmpty()) {
                snackbar.showSnackbar("Write something first")
                return@launch
            }
            saving = true
            try {
                save(noteTitle.trim(), body)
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
                title = { Text(title) },
                navigationIcon = { IconButton(onClick = leave) { Icon(Icons.Outlined.Close, contentDescription = "Close") } },
                actions = {
                    Button(onClick = onSave, enabled = !saving, modifier = Modifier.padding(end = 8.dp).testTag("save")) {
                        if (saving) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary) else Text("Save")
                    }
                },
            )
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
            if (withTitle) {
                TextField(
                    value = noteTitle,
                    onValueChange = { noteTitle = it },
                    placeholder = { Text("Title", style = MaterialTheme.typography.titleLarge) },
                    textStyle = MaterialTheme.typography.titleLarge,
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    colors = TextFieldDefaults.colors(
                        focusedContainerColor = Color.Transparent,
                        unfocusedContainerColor = Color.Transparent,
                        focusedIndicatorColor = Color.Transparent,
                        unfocusedIndicatorColor = Color.Transparent,
                    ),
                    modifier = Modifier.fillMaxWidth().testTag("note-title"),
                )
                HorizontalDivider()
            }
            RichEditor(session, html, controller, placeholder = if (withTitle) "Write your note…" else "Write here…", modifier = Modifier.weight(1f).fillMaxWidth().testTag("editor"))
            HorizontalDivider()
            EditorToolbar(controller)
        }
    }
    if (confirmLeave) {
        AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text("Discard changes?") },
            text = { Text("What you wrote here isn’t saved yet.") },
            confirmButton = { TextButton(onClick = { confirmLeave = false; onClose() }) { Text("Discard", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { confirmLeave = false }) { Text("Keep editing") } },
        )
    }
}
