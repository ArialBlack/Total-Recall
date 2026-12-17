package io.github.arialblack.totalrecall.ui.collections

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.FolderSpecial
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import coil3.compose.AsyncImage
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.CollectionItem
import io.github.arialblack.totalrecall.api.SmartCollection
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.Kinds
import io.github.arialblack.totalrecall.ui.feed.Problem
import io.github.arialblack.totalrecall.ui.rememberImage
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class CollectionsUi(
    val collections: List<CollectionItem> = emptyList(),
    val smart: List<SmartCollection> = emptyList(),
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val error: String? = null,
    val signedOut: Boolean = false,
)

class CollectionsViewModel(private val api: ApiClient) : ViewModel() {
    private val _ui = MutableStateFlow(CollectionsUi())
    val ui: StateFlow<CollectionsUi> = _ui.asStateFlow()

    init {
        load()
    }

    fun refresh() {
        _ui.update { it.copy(refreshing = true, error = null) }
        load()
    }

    fun retry() {
        _ui.update { it.copy(loading = true, error = null) }
        load()
    }

    private fun load() {
        viewModelScope.launch {
            try {
                val smart = async { api.smartCollections() }
                // Recently changed first, as the website sorts them
                val collections = api.collections(covers = true).sortedByDescending { it.updatedAt }
                _ui.update { it.copy(collections = collections, smart = smart.await(), loading = false, refreshing = false) }
            } catch (e: ApiException) {
                _ui.update { it.copy(loading = false, refreshing = false, error = e.message, signedOut = e.unauthorized) }
            }
        }
    }
}

/** Smart collections, then the user's own: covers, name, how many */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CollectionsScreen(session: Session, onCollection: (CollectionItem) -> Unit, onSmart: (SmartCollection) -> Unit, onSignedOut: () -> Unit = {}) {
    val vm: CollectionsViewModel = viewModel(key = "collections:${session.server}:${session.token.hashCode()}", factory = viewModelFactory {
        initializer { CollectionsViewModel(session.api) }
    })
    val ui by vm.ui.collectAsStateWithLifecycle()
    var creating by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(ui.signedOut) { if (ui.signedOut) onSignedOut() }
    if (creating) {
        NewCollectionDialog(session, onDismiss = { creating = false }, onCreated = { creating = false; vm.refresh() })
    }
    Scaffold(
        topBar = { TopAppBar(title = { Text("Collections") }) },
        floatingActionButton = {
            ExtendedFloatingActionButton(
                onClick = { creating = true },
                icon = { Icon(Icons.Outlined.Add, contentDescription = null) },
                text = { Text("New collection") },
                modifier = Modifier.testTag("new-collection"),
            )
        },
    ) { padding ->
        PullToRefreshBox(isRefreshing = ui.refreshing, onRefresh = vm::refresh, modifier = Modifier.fillMaxSize().padding(padding)) {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(160.dp),
                // Room at the bottom for the "New collection" button
                contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = 96.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize().testTag("collections"),
            ) {
                when {
                    ui.loading -> item(span = { GridItemSpan(maxLineSpan) }) {
                        Box(Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                    }
                    ui.error != null -> item(span = { GridItemSpan(maxLineSpan) }) { Problem(ui.error.orEmpty(), onRetry = vm::retry) }
                    else -> {
                        val smart = ui.smart.filter { it.count > 0 }
                        if (smart.isNotEmpty()) {
                            item(span = { GridItemSpan(maxLineSpan) }) { Section("Smart collections") }
                            item(span = { GridItemSpan(maxLineSpan) }) {
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    items(smart, key = { it.id }) { s -> SmartCard(s, onClick = { onSmart(s) }) }
                                }
                            }
                        }
                        if (ui.collections.isEmpty()) {
                            item(span = { GridItemSpan(maxLineSpan) }) { NoCollections() }
                        } else {
                            item(span = { GridItemSpan(maxLineSpan) }) { Section("Your collections") }
                            items(ui.collections, key = { it.id }) { c -> CollectionCard(session, c, onClick = { onCollection(c) }) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Section(text: String) {
    Text(text, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 12.dp, bottom = 2.dp))
}

fun memoriesText(n: Int) = if (n == 1) "1 memory" else "$n memories"

private fun smartIcon(id: String): Pair<ImageVector, String> = when (id) {
    "unsorted" -> Icons.Outlined.Inbox to "answer"
    "unread" -> Icons.Outlined.Language to "link"
    "photos" -> Icons.Outlined.Image to "image"
    else -> Icons.Outlined.Description to "file"
}

@Composable
private fun SmartCard(s: SmartCollection, onClick: () -> Unit) {
    val (icon, kind) = smartIcon(s.id)
    val color = Kinds[kind].color
    OutlinedCard(onClick = onClick, shape = RoundedCornerShape(16.dp)) {
        Row(Modifier.padding(start = 10.dp, end = 16.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(36.dp).background(color.copy(alpha = 0.14f), RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(20.dp))
            }
            Column {
                Text(s.title, style = MaterialTheme.typography.titleSmall)
                Text(memoriesText(s.count), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun CollectionCard(session: Session, c: CollectionItem, onClick: () -> Unit) {
    Card(
        onClick = onClick,
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    ) {
        Covers(session, c)
        Column(Modifier.padding(12.dp)) {
            Text(c.label, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(memoriesText(c.count), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            c.description?.takeIf { it.isNotBlank() }?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
            }
        }
    }
}

/** Up to four pictures in a square; the emoji (or a folder) when there are none */
@Composable
private fun Covers(session: Session, c: CollectionItem) {
    val box = Modifier.fillMaxWidth().aspectRatio(1.6f).background(MaterialTheme.colorScheme.surfaceContainerHighest)
    val covers = c.covers.take(4)
    if (covers.isEmpty()) {
        Box(box, contentAlignment = Alignment.Center) {
            if (c.emoji.isNotBlank()) Text(c.emoji, style = MaterialTheme.typography.displaySmall)
            else Icon(Icons.Outlined.FolderSpecial, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(36.dp))
        }
        return
    }
    val rows = if (covers.size <= 2) listOf(covers) else listOf(covers.take(2), covers.drop(2))
    Column(box.clip(RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        rows.forEach { row ->
            Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                row.forEach { src ->
                    AsyncImage(model = rememberImage(session, src), contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.weight(1f).fillMaxSize())
                }
            }
        }
    }
}

@Composable
private fun NoCollections() {
    Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("No collections yet", style = MaterialTheme.typography.titleMedium)
        Text(
            "Collections gather related memories: a trip, a project, recipes. Make one with “New collection” below.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 8.dp),
        )
    }
}
