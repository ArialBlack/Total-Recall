package io.github.arialblack.totalrecall.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import io.github.arialblack.totalrecall.BuildConfig
import io.github.arialblack.totalrecall.data.ServerAddress
import io.github.arialblack.totalrecall.data.Session

/** The server, the account, signing out */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(session: Session, onBack: () -> Unit, onSignOut: () -> Unit) {
    var confirm by rememberSaveable { mutableStateOf(false) }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Settings") },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back") }
                },
            )
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState())) {
            ListItem(
                overlineContent = { Text("Server") },
                supportingContent = if (ServerAddress.isInsecure(session.server)) {
                    { Text("Not encrypted (http)") }
                } else {
                    null
                },
                leadingContent = { Icon(Icons.Outlined.Dns, contentDescription = null) },
            ) { Text(session.server) }
            ListItem(
                overlineContent = { Text("Signed in as") },
                supportingContent = session.name?.takeIf { session.email != null }?.let { { Text(it) } },
                leadingContent = { Icon(Icons.Outlined.AccountCircle, contentDescription = null) },
            ) { Text(session.account) }
            ListItem(
                overlineContent = { Text("Version") },
                leadingContent = { Icon(Icons.Outlined.Info, contentDescription = null) },
            ) { Text(BuildConfig.VERSION_NAME) }
            HorizontalDivider(Modifier.padding(vertical = 8.dp))
            Text(
                "To use another server, sign out and enter its address.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            )
            OutlinedButton(
                onClick = { confirm = true },
                colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                modifier = Modifier.fillMaxWidth().padding(16.dp),
            ) {
                Icon(Icons.AutoMirrored.Outlined.Logout, contentDescription = null)
                Text("Sign out", Modifier.padding(start = 8.dp))
            }
        }
    }
    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Sign out?") },
            text = { Text("This phone stops using your account, and its token is revoked. You can sign in again any time.") },
            confirmButton = {
                TextButton(onClick = { confirm = false; onSignOut() }, modifier = Modifier.testTag("confirm-sign-out")) {
                    Text("Sign out", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Cancel") } },
        )
    }
}
