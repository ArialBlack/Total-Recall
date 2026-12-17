package io.github.arialblack.totalrecall.ui.feed

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import io.github.arialblack.totalrecall.share.ShareActivity
import io.github.arialblack.totalrecall.ui.edit.linkOf

/** The server takes up to 20 photos in one memory */
private const val MAX_PHOTOS = 20

/**
 * "+": a note in the app's editor; a link, photos or a file through the same sheet as
 * "Share → Total Recall" (preview, note, tags, collections, to-do, the outbox).
 */
@Composable
fun NewMemoryButton(onNote: () -> Unit) {
    val context = LocalContext.current
    var menu by remember { mutableStateOf(false) }
    var askLink by rememberSaveable { mutableStateOf(false) }
    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(MAX_PHOTOS)) { uris ->
        if (uris.isNotEmpty()) context.startActivity(shareFiles(context, uris, "image/*"))
    }
    val file = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri?.let { context.startActivity(shareFiles(context, listOf(it), context.contentResolver.getType(it) ?: "application/octet-stream")) }
    }
    Box {
        FloatingActionButton(onClick = { menu = true }, modifier = Modifier.testTag("new")) { Icon(Icons.Outlined.Add, contentDescription = "New") }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(
                text = { Text("Note") },
                modifier = Modifier.testTag("new-note"),
                leadingIcon = { Icon(Icons.Outlined.EditNote, contentDescription = null) },
                onClick = { menu = false; onNote() },
            )
            DropdownMenuItem(
                text = { Text("Link") },
                modifier = Modifier.testTag("new-link"),
                leadingIcon = { Icon(Icons.Outlined.Link, contentDescription = null) },
                onClick = { menu = false; askLink = true },
            )
            DropdownMenuItem(
                text = { Text("Photos") },
                modifier = Modifier.testTag("new-photos"),
                leadingIcon = { Icon(Icons.Outlined.Image, contentDescription = null) },
                onClick = { menu = false; photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
            )
            DropdownMenuItem(
                text = { Text("File") },
                modifier = Modifier.testTag("new-file"),
                leadingIcon = { Icon(Icons.Outlined.Description, contentDescription = null) },
                onClick = { menu = false; file.launch(arrayOf("*/*")) },
            )
        }
    }
    if (askLink) {
        NewLinkDialog(onDismiss = { askLink = false }, onLink = { url ->
            askLink = false
            context.startActivity(Intent(context, ShareActivity::class.java).setAction(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url))
        })
    }
}

/** As another app would share them: one stream, or several */
private fun shareFiles(context: Context, uris: List<Uri>, mime: String): Intent =
    (if (uris.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
    else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris)))
        .setClass(context, ShareActivity::class.java)
        .setType(mime)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

@Composable
private fun NewLinkDialog(onDismiss: () -> Unit, onLink: (String) -> Unit) {
    var address by rememberSaveable { mutableStateOf("") }
    // A web address: "example.com", "https://…", "localhost:3000" — not a lone word
    val url = linkOf(address)?.takeIf { it.startsWith("http") && (address.contains('.') || address.contains(':')) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Save a link") },
        text = {
            OutlinedTextField(
                value = address,
                onValueChange = { address = it },
                placeholder = { Text("example.com/page") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { url?.let(onLink) }),
                modifier = Modifier.testTag("link-address"),
            )
        },
        confirmButton = { TextButton(onClick = { url?.let(onLink) }, enabled = url != null, modifier = Modifier.testTag("link-next")) { Text("Next") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
