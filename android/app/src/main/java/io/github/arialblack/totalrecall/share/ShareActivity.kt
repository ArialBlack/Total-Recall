package io.github.arialblack.totalrecall.share

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil3.compose.AsyncImage
import io.github.arialblack.totalrecall.MainActivity
import io.github.arialblack.totalrecall.ui.Kinds
import io.github.arialblack.totalrecall.ui.TagSuggestions
import io.github.arialblack.totalrecall.ui.suggestVerb
import io.github.arialblack.totalrecall.ui.todoChoices
import io.github.arialblack.totalrecall.ui.collections.NewCollectionDialog
import io.github.arialblack.totalrecall.ui.edit.cleanTag
import io.github.arialblack.totalrecall.ui.theme.AppTheme

/**
 * "Share → Total Recall" from any app: a sheet over that app. "Save" puts the memory into the outbox
 * and closes at once; UploadWorker sends it (and tries again while offline).
 */
class ShareActivity : ComponentActivity() {
    private val vm: ShareViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        vm.start(intent)
        setContent {
            AppTheme {
                val ui by vm.ui.collectAsStateWithLifecycle()
                LaunchedEffect(ui.done) {
                    if (ui.done) {
                        val text = if (ui.session != null) "Saving to Total Recall…" else "Kept on the phone — sign in to Total Recall to send it"
                        Toast.makeText(this@ShareActivity, text, Toast.LENGTH_SHORT).show()
                        finish()
                    }
                }
                ShareSheet(ui, vm, onClose = ::finish, onOpenApp = {
                    startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                })
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun ShareSheet(ui: ShareUi, vm: ShareViewModel, onClose: () -> Unit, onOpenApp: () -> Unit) {
    val context = LocalContext.current
    var creating by rememberSaveable { mutableStateOf(false) }
    // Android 13+: ask once to show "Saved" / "Couldn't save"; saving works either way
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { vm.save() }
    val save = {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            vm.save()
        }
    }
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 20.dp).padding(bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text("Save to Total Recall", style = MaterialTheme.typography.titleLarge)
            when (val plan = ui.plan) {
                null -> CircularProgressIndicator()
                is SharePlan.Unsupported -> {
                    Text(plan.message, color = MaterialTheme.colorScheme.error)
                    OutlinedButton(onClick = onClose, modifier = Modifier.fillMaxWidth()) { Text("Close") }
                    return@Column
                }
                else -> Preview(plan, ui)
            }
            if (ui.sessionChecked && ui.session == null) {
                Text(
                    "You’re not signed in. It’ll wait on this phone and be sent once you sign in.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedButton(onClick = onOpenApp) { Text("Open Total Recall to sign in") }
            }
            OutlinedTextField(
                value = ui.note,
                onValueChange = vm::onNote,
                label = { Text("Note") },
                placeholder = { Text("Why does it matter?") },
                minLines = 2,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.fillMaxWidth().testTag("share-note"),
            )
            Text("To-do", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            val fits = when (val plan = ui.plan) {
                is SharePlan.Link -> suggestVerb("link", plan.url, ui.preview?.title ?: plan.title, ui.preview?.siteName)
                is SharePlan.Note -> suggestVerb("note", title = plan.title ?: plan.text.take(200))
                else -> "do"
            }
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                todoChoices(fits).forEach { verb ->
                    FilterChip(
                        selected = ui.todo == verb,
                        onClick = { vm.pickTodo(verb) },
                        label = { Text(Kinds.todo(verb, done = false)) },
                        modifier = Modifier.testTag("todo-$verb"),
                    )
                }
            }
            // Collections are the server's: there are none to pick while signed out
            ui.session?.let { session ->
                Text("Collections", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ui.collections.forEach { c ->
                        FilterChip(
                            selected = c.id in ui.selected,
                            onClick = { vm.toggle(c.id) },
                            label = { Text(c.label) },
                        )
                    }
                    AssistChip(
                        onClick = { creating = true },
                        label = { Text("New collection") },
                        leadingIcon = { Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(18.dp)) },
                        modifier = Modifier.testTag("new-collection"),
                    )
                }
                if (creating) {
                    NewCollectionDialog(session, onDismiss = { creating = false }, onCreated = { creating = false; vm.collectionCreated(it) })
                }
            }
            if (ui.tags.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ui.tags.forEach { tag ->
                        InputChip(
                            selected = false,
                            onClick = { vm.removeTag(tag) },
                            label = { Text("#$tag") },
                            trailingIcon = { Icon(Icons.Outlined.Close, contentDescription = "Remove #$tag", modifier = Modifier.size(16.dp)) },
                        )
                    }
                }
            }
            OutlinedTextField(
                value = ui.tagInput,
                onValueChange = vm::onTagInput,
                label = { Text("Tags") },
                placeholder = { Text("recipes, travel") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { vm.addTag(ui.tagInput) }),
                trailingIcon = {
                    if (cleanTag(ui.tagInput) != null) IconButton(onClick = { vm.addTag(ui.tagInput) }) { Icon(Icons.Outlined.Add, contentDescription = "Add tag") }
                },
                modifier = Modifier.fillMaxWidth().testTag("share-tags"),
            )
            TagSuggestions(ui.knownTags, ui.tagInput, ui.tags, onPick = vm::addTag)
            ui.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(onClick = onClose, modifier = Modifier.weight(1f).height(48.dp)) { Text("Cancel") }
                Button(onClick = save, enabled = !ui.saving && ui.plan != null, modifier = Modifier.weight(1f).height(48.dp).testTag("share-save")) {
                    if (ui.saving) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary) else Text("Save")
                }
            }
        }
    }
}

/** What is being saved: the link's page, the text, the photos, the file */
@Composable
private fun Preview(plan: SharePlan, ui: ShareUi) {
    when (plan) {
        is SharePlan.Link -> OutlinedCard(Modifier.fillMaxWidth()) {
            Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                val image = ui.preview?.image
                if (image != null) {
                    AsyncImage(model = image, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.size(56.dp).clip(RoundedCornerShape(10.dp)))
                } else {
                    Icon(Icons.Outlined.Link, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                }
                Column(Modifier.weight(1f)) {
                    Text(ui.preview?.title ?: plan.title ?: plan.url, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(
                        ui.preview?.siteName ?: android.net.Uri.parse(plan.url).host ?: plan.url,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                    )
                    plan.note?.let { Text(it, style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                }
            }
        }
        is SharePlan.Note -> OutlinedCard(Modifier.fillMaxWidth()) {
            Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Icons.Outlined.EditNote, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Column {
                    plan.title?.let { Text(it, style = MaterialTheme.typography.titleSmall) }
                    Text(plan.text, style = MaterialTheme.typography.bodyMedium, maxLines = 6, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        is SharePlan.Images -> Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            plan.files.forEach { f ->
                AsyncImage(model = f.uri, contentDescription = f.name, contentScale = ContentScale.Crop, modifier = Modifier.size(96.dp).clip(RoundedCornerShape(12.dp)))
            }
        }
        is SharePlan.File -> OutlinedCard(Modifier.fillMaxWidth()) {
            Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.Description, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Column {
                    Text(plan.file.name, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    plan.file.size?.let { Text(sizeText(it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            }
        }
        is SharePlan.Unsupported -> Unit
    }
}

private fun sizeText(bytes: Long) = when {
    bytes >= 1024 * 1024 -> "%.1f MB".format(bytes / 1024.0 / 1024.0)
    bytes >= 1024 -> "${bytes / 1024} KB"
    else -> "$bytes B"
}
