package io.github.arialblack.totalrecall.ui.collections

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.CollectionItem
import io.github.arialblack.totalrecall.data.Session
import kotlinx.coroutines.launch

/** The website's emoji picker (ui/features/EmojiPicker.tsx), all its groups in one list */
private val EMOJIS = listOf(
    "📁", "✨", "⭐", "❤️", "🔥", "💡", "📌", "🎯", "🧠", "🗂️",
    "🧭", "✈️", "🏔️", "🏖️", "🗺️", "🏡", "🏙️", "🚗", "⛺", "🌍",
    "⚙️", "💻", "📚", "📝", "💼", "📈", "🧾", "🔧", "🎓", "🧪",
    "🍋", "☕", "🍳", "🎵", "🎬", "📷", "🎨", "🌱", "🐾", "🎁",
    "👨‍👩‍👧", "👶", "💑", "🤝", "🎉", "🥂", "🏃", "🧘", "💪", "🙏",
)

/** A name and an emoji; [onCreated] gets the new collection from the server */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun NewCollectionDialog(session: Session, onDismiss: () -> Unit, onCreated: (CollectionItem) -> Unit) {
    var name by remember { mutableStateOf("") }
    var emoji by remember { mutableStateOf(EMOJIS.first()) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val create = create@{
        if (name.isBlank() || saving) return@create
        saving = true
        error = null
        scope.launch {
            try {
                onCreated(session.api.createCollection(name.trim(), emoji))
            } catch (e: ApiException) {
                error = e.message ?: "Couldn’t make the collection"
                saving = false
            }
        }
    }
    AlertDialog(
        onDismissRequest = { if (!saving) onDismiss() },
        title = { Text("New collection") },
        text = {
            Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(80); error = null },
                    label = { Text("Name") },
                    placeholder = { Text("Trip to Lisbon") },
                    singleLine = true,
                    isError = error != null,
                    supportingText = error?.let { { Text(it) } },
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { create() }),
                    modifier = Modifier.fillMaxWidth().testTag("collection-name"),
                )
                Text("Emoji", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    EMOJIS.forEach { e ->
                        val on = e == emoji
                        Box(
                            Modifier
                                .size(40.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (on) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
                                .clickable { emoji = e }
                                .semantics { contentDescription = "Emoji $e"; selected = on },
                            contentAlignment = Alignment.Center,
                        ) { Text(e, fontSize = 20.sp) }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { create() }, enabled = name.isNotBlank() && !saving, modifier = Modifier.testTag("create-collection")) {
                Text(if (saving) "Creating…" else "Create")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !saving) { Text("Cancel") } },
    )
}
