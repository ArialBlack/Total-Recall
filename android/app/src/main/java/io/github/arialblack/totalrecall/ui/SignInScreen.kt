package io.github.arialblack.totalrecall.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.LockOpen
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.arialblack.totalrecall.AppViewModel
import io.github.arialblack.totalrecall.SignInUi
import io.github.arialblack.totalrecall.ui.theme.Brand

/** Not signed in: the server's address, then "Sign in" (the browser) or an API token */
@Composable
fun SignInScreen(vm: AppViewModel, ui: SignInUi) {
    val context = LocalContext.current
    Scaffold { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).imePadding().verticalScroll(rememberScrollState()).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Spacer(Modifier.height(48.dp))
            Logo(size = 48.dp, withName = false)
            Spacer(Modifier.height(20.dp))
            Text("Total Recall", style = MaterialTheme.typography.headlineMedium)
            Text(
                "Everything that matters, in one place.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(36.dp))
            Column(Modifier.widthIn(max = 420.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (ui.server == null) AddressStep(vm, ui) else SignInStep(ui, onChange = vm::changeServer, onBrowser = { vm.signInWithBrowser(context) }, onToken = { vm.showTokenDialog(true) })
                ui.error?.takeIf { !ui.tokenDialog }?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
            }
        }
    }
    if (ui.tokenDialog) TokenDialog(ui, onDismiss = { vm.showTokenDialog(false) }, onSubmit = vm::signInWithToken)
}

@Composable
private fun AddressStep(vm: AppViewModel, ui: SignInUi) {
    Text("Your server", style = MaterialTheme.typography.titleMedium)
    Text(
        "The address you open Total Recall at in the browser.",
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    OutlinedTextField(
        value = ui.address,
        onValueChange = vm::onAddressChange,
        label = { Text("Server address") },
        placeholder = { Text("recall.example.com") },
        leadingIcon = { Icon(Icons.Outlined.Dns, contentDescription = null) },
        singleLine = true,
        isError = ui.error != null,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false),
        keyboardActions = KeyboardActions(onGo = { vm.checkServer() }),
        modifier = Modifier.fillMaxWidth().testTag("address-field"),
    )
    Button(onClick = vm::checkServer, enabled = !ui.checking, modifier = Modifier.fillMaxWidth().height(48.dp)) {
        if (ui.checking) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Continue")
    }
}

@Composable
private fun SignInStep(ui: SignInUi, onChange: () -> Unit, onBrowser: () -> Unit, onToken: () -> Unit) {
    OutlinedCard(Modifier.fillMaxWidth()) {
        Row(Modifier.padding(start = 16.dp, end = 4.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Dns, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text("Server", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(ui.server.orEmpty(), style = MaterialTheme.typography.bodyLarge)
            }
            TextButton(onClick = onChange, enabled = !ui.busy) { Text("Change") }
        }
    }
    if (ui.insecure) {
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Outlined.LockOpen, contentDescription = null, tint = Brand.warning, modifier = Modifier.size(18.dp))
            Text(
                "Not encrypted (http): use it only on your home network.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
    Button(onClick = onBrowser, enabled = !ui.busy, modifier = Modifier.fillMaxWidth().height(48.dp)) {
        if (ui.busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary) else Text("Sign in")
    }
    Text(
        "Opens the sign-in page in your browser — Google or email, as on the website.",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth(),
    )
    TextButton(onClick = onToken, enabled = !ui.busy, modifier = Modifier.fillMaxWidth()) {
        Icon(Icons.Outlined.Key, contentDescription = null, modifier = Modifier.size(18.dp))
        Text("Use an API token", Modifier.padding(start = 8.dp))
    }
}

@Composable
private fun TokenDialog(ui: SignInUi, onDismiss: () -> Unit, onSubmit: (String) -> Unit) {
    var token by rememberSaveable { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Use an API token") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Make one on the website: Settings → Integrations → API tokens → New token.")
                OutlinedTextField(
                    value = token,
                    onValueChange = { token = it },
                    label = { Text("API token") },
                    placeholder = { Text("tr_…") },
                    singleLine = true,
                    isError = ui.error != null,
                    supportingText = ui.error?.let { { Text(it) } },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                    modifier = Modifier.fillMaxWidth().testTag("token-field"),
                )
            }
        },
        confirmButton = {
            Button(onClick = { onSubmit(token) }, enabled = token.isNotBlank() && !ui.busy, modifier = Modifier.testTag("token-sign-in")) {
                if (ui.busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Sign in")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
