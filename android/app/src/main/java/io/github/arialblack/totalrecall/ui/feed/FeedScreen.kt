package io.github.arialblack.totalrecall.ui.feed

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.staggeredgrid.LazyVerticalStaggeredGrid
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridCells
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridItemSpan
import androidx.compose.foundation.lazy.staggeredgrid.items
import androidx.compose.foundation.lazy.staggeredgrid.rememberLazyStaggeredGridState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import io.github.arialblack.totalrecall.api.MemoryFilter
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.Kinds
import io.github.arialblack.totalrecall.ui.Logo

/**
 * The feed: chips for kinds and favorites, cards in columns, pull to refresh, more on scroll.
 * With a [base] filter it is a tag's, a collection's or a smart collection's feed: a [title] and a
 * back button instead of the logo; no chips when the filter already picks the kind.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeedScreen(
    session: Session,
    onOpen: (String) -> Unit,
    base: MemoryFilter = MemoryFilter(),
    title: String? = null,
    subtitle: String? = null,
    emptyText: String? = null,
    onSettings: (() -> Unit)? = null,
    onNew: (() -> Unit)? = null,
    onBack: (() -> Unit)? = null,
    onSignedOut: () -> Unit = {},
) {
    val vm: FeedViewModel = viewModel(key = "feed:${session.server}:${session.token.hashCode()}:$base", factory = viewModelFactory {
        initializer { FeedViewModel(session.api, base) }
    })
    val ui by vm.ui.collectAsStateWithLifecycle()
    LaunchedEffect(ui.signedOut) { if (ui.signedOut) onSignedOut() }
    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    if (title == null) {
                        Logo(size = 30.dp)
                    } else {
                        Column {
                            Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            subtitle?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                    }
                },
                navigationIcon = {
                    onBack?.let { IconButton(onClick = it) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back") } }
                },
                actions = {
                    onSettings?.let { IconButton(onClick = it) { Icon(Icons.Outlined.Settings, contentDescription = "Settings") } }
                },
            )
        },
        floatingActionButton = {
            onNew?.let {
                FloatingActionButton(onClick = it) { Icon(Icons.Outlined.Add, contentDescription = "New note") }
            }
        },
    ) { padding ->
        PullToRefreshBox(isRefreshing = ui.refreshing, onRefresh = vm::refresh, modifier = Modifier.fillMaxSize().padding(padding)) {
            Feed(session, ui, vm, onOpen, emptyText = emptyText, chips = base.kind == null)
        }
    }
}

@Composable
private fun Feed(session: Session, ui: FeedUi, vm: FeedViewModel, onOpen: (String) -> Unit, emptyText: String?, chips: Boolean) {
    val grid = rememberLazyStaggeredGridState()
    // Five cards from the end: the next page
    val nearEnd by remember {
        derivedStateOf {
            val last = grid.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0
            last >= grid.layoutInfo.totalItemsCount - 5
        }
    }
    LaunchedEffect(nearEnd, ui.canLoadMore) {
        if (nearEnd && ui.canLoadMore) vm.loadMore()
    }
    LazyVerticalStaggeredGrid(
        columns = StaggeredGridCells.Adaptive(160.dp),
        state = grid,
        contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = 24.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalItemSpacing = 10.dp,
        modifier = Modifier.fillMaxSize().testTag("feed"),
    ) {
        if (chips) item(span = StaggeredGridItemSpan.FullLine, key = "chips") { Chips(ui, vm::select) }
        when {
            ui.loading -> item(span = StaggeredGridItemSpan.FullLine, key = "loading") {
                Box(Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            }
            ui.items.isEmpty() && ui.error != null -> item(span = StaggeredGridItemSpan.FullLine, key = "error") {
                Problem(ui.error, onRetry = vm::retry)
            }
            ui.items.isEmpty() -> item(span = StaggeredGridItemSpan.FullLine, key = "empty") {
                Empty(emptyText ?: if (ui.filter.kind != null || ui.filter.favorite) "Nothing of this kind yet" else null)
            }
            else -> {
                items(ui.items, key = { it.id }) { m -> MemoryCard(session, m, onClick = { onOpen(m.id) }) }
                if (ui.loadingMore) item(span = StaggeredGridItemSpan.FullLine, key = "more") {
                    Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp)) }
                }
                ui.error?.let { error -> item(span = StaggeredGridItemSpan.FullLine, key = "error-more") { Problem(error, onRetry = vm::retry) } }
            }
        }
    }
}

/** All · Favorites · Links · Notes · … with counters; kinds the account has none of are left out */
@Composable
private fun Chips(ui: FeedUi, onSelect: (String?) -> Unit) {
    val selected = when {
        ui.filter.favorite -> FeedViewModel.FAVORITES
        else -> ui.filter.kind
    }
    fun label(text: String, key: String) = ui.counts[key]?.let { "$text $it" } ?: text
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 4.dp)) {
        item { FilterChip(selected = selected == null, onClick = { onSelect(null) }, label = { Text(label("All", "all")) }) }
        if ((ui.counts["favorites"] ?: 0) > 0 || selected == FeedViewModel.FAVORITES) item {
            FilterChip(
                selected = selected == FeedViewModel.FAVORITES,
                onClick = { onSelect(FeedViewModel.FAVORITES) },
                label = { Text(label("Favorites", "favorites")) },
                leadingIcon = { Icon(Icons.Outlined.StarOutline, contentDescription = null, modifier = Modifier.size(18.dp)) },
            )
        }
        items(Kinds.all.entries.filter { (ui.counts[it.key] ?: 0) > 0 || selected == it.key }.toList(), key = { it.key }) { (kind, meta) ->
            FilterChip(
                selected = selected == kind,
                onClick = { onSelect(if (selected == kind) null else kind) },
                label = { Text(label(meta.plural, kind)) },
                leadingIcon = { Icon(meta.icon, contentDescription = null, tint = meta.color, modifier = Modifier.size(18.dp)) },
            )
        }
    }
}

@Composable
private fun Empty(text: String?) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(text ?: "Nothing here yet", style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        if (text == null) {
            Text(
                "Share a link, a photo or a file to Total Recall from any app.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
    }
}

@Composable
fun Problem(message: String, onRetry: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(message, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
        OutlinedButton(onClick = onRetry) { Text("Try again") }
    }
}
