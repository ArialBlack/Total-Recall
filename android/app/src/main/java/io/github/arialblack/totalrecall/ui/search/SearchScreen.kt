package io.github.arialblack.totalrecall.ui.search

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import coil3.compose.AsyncImage
import io.github.arialblack.totalrecall.api.Memory
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.Kinds
import io.github.arialblack.totalrecall.ui.feed.Problem
import io.github.arialblack.totalrecall.ui.rememberImage

/** Search: the box, the recent searches, results best first with the matched words marked */
@Composable
fun SearchScreen(session: Session, onOpen: (String) -> Unit, onSignedOut: () -> Unit = {}) {
    val vm: SearchViewModel = viewModel(key = "search:${session.server}:${session.token.hashCode()}", factory = viewModelFactory {
        initializer { SearchViewModel(session.api) }
    })
    val ui by vm.ui.collectAsStateWithLifecycle()
    val focus = LocalFocusManager.current
    val box = remember { FocusRequester() }
    LaunchedEffect(ui.signedOut) { if (ui.signedOut) onSignedOut() }
    // A fresh search screen is for typing
    LaunchedEffect(Unit) { if (ui.submitted == null && ui.text.isEmpty()) box.requestFocus() }
    val submit = { q: String ->
        focus.clearFocus()
        vm.submit(q)
    }
    Scaffold { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            OutlinedTextField(
                value = ui.text,
                onValueChange = vm::onText,
                placeholder = { Text("Describe what you remember, or type a few words…") },
                leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                trailingIcon = {
                    if (ui.text.isNotEmpty()) IconButton(onClick = { vm.clear(); box.requestFocus() }) { Icon(Icons.Outlined.Close, contentDescription = "Clear") }
                },
                singleLine = true,
                shape = RoundedCornerShape(28.dp),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { submit(ui.text) }),
                modifier = Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp).focusRequester(box).testTag("search-field"),
            )
            when {
                ui.submitted == null -> Recent(ui.recent, onPick = submit, onClear = vm::clearRecent)
                else -> Results(session, ui, vm, onOpen)
            }
        }
    }
}

@Composable
private fun Recent(recent: List<String>, onPick: (String) -> Unit, onClear: () -> Unit) {
    if (recent.isEmpty()) {
        Text(
            "Search titles, text, notes and tags — by meaning too: “that bread recipe from autumn”. Type #tag for a tag.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(24.dp),
        )
        return
    }
    LazyColumn {
        item {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Recent searches", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                TextButton(onClick = onClear) { Text("Clear") }
            }
        }
        items(recent, key = { it }) { q ->
            ListItem(
                leadingContent = { Icon(Icons.Outlined.History, contentDescription = null) },
                colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                modifier = Modifier.clickable { onPick(q) },
            ) { Text(q, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
    }
}

@Composable
private fun Results(session: Session, ui: SearchUi, vm: SearchViewModel, onOpen: (String) -> Unit) {
    val list = rememberLazyListState()
    val nearEnd by remember { derivedStateOf { (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= list.layoutInfo.totalItemsCount - 4 } }
    LaunchedEffect(nearEnd, ui.nextOffset, ui.loadingMore) {
        if (nearEnd && ui.nextOffset != null && !ui.loadingMore && ui.error == null) vm.loadMore()
    }
    LazyColumn(state = list, contentPadding = PaddingValues(bottom = 24.dp), modifier = Modifier.fillMaxSize().testTag("results")) {
        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(horizontal = 12.dp)) {
                item { FilterChip(selected = ui.kind == null, onClick = { vm.filter(null) }, label = { Text("All") }) }
                items(Kinds.all.entries.toList(), key = { it.key }) { (kind, meta) ->
                    FilterChip(
                        selected = ui.kind == kind,
                        onClick = { vm.filter(if (ui.kind == kind) null else kind) },
                        label = { Text(meta.plural) },
                        leadingIcon = { Icon(meta.icon, contentDescription = null, tint = meta.color, modifier = Modifier.size(18.dp)) },
                    )
                }
            }
        }
        when {
            ui.searching -> item { Box(Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() } }
            ui.items.isEmpty() && ui.error != null -> item { Problem(ui.error, onRetry = vm::retry) }
            ui.items.isEmpty() -> item { NothingFound(ui) }
            else -> {
                item {
                    val total = if (ui.total == 1) "1 result" else "${ui.total} results"
                    val some = if (ui.match == "any") " · none has all the words, these have some of them" else ""
                    Text(total + some, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
                }
                items(ui.items, key = { it.id }) { m ->
                    Result(session, m, onClick = { onOpen(m.id) })
                    HorizontalDivider(Modifier.padding(start = 84.dp), color = MaterialTheme.colorScheme.outlineVariant)
                }
                if (ui.loadingMore) item { Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp)) } }
                ui.error?.let { item { Problem(it, onRetry = vm::loadMore) } }
            }
        }
    }
}

@Composable
private fun NothingFound(ui: SearchUi) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(Icons.Outlined.SearchOff, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(36.dp))
        Text("Nothing found", style = MaterialTheme.typography.titleMedium)
        Text(
            if (ui.mode == "hybrid") "Nothing close to “${ui.submitted}”. Describe it differently or clear the filters."
            else "No memories match “${ui.submitted}”. Try other words or clear the filters.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }
}

/** A result: a picture or the kind's icon, the title, the matched words in context */
@Composable
private fun Result(session: Session, m: Memory, onClick: () -> Unit) {
    val kind = Kinds[m.kind]
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp).testTag("result"), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Box(Modifier.size(54.dp).clip(RoundedCornerShape(12.dp)).background(kind.color.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) {
            if (m.image != null) {
                AsyncImage(model = rememberImage(session, m.image), contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            } else {
                Icon(kind.icon, contentDescription = null, tint = kind.color)
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(m.title, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            (m.highlight ?: m.excerpt)?.takeIf { it.isNotBlank() }?.let {
                Text(marked(it, MaterialTheme.colorScheme.primary), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            Text(
                listOfNotNull(m.site ?: kind.label, m.tags.takeIf { it.isNotEmpty() }?.take(3)?.joinToString(" ") { "#$it" }).joinToString(" · "),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** "a **word** here" → the word in bold, in the accent color */
fun marked(text: String, accent: Color): AnnotatedString = buildAnnotatedString {
    text.split("**").forEachIndexed { i, part ->
        if (i % 2 == 1) withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = accent)) { append(part) } else append(part)
    }
}
