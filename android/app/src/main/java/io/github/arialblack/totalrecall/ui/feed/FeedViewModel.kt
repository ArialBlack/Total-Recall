package io.github.arialblack.totalrecall.ui.feed

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.Memory
import io.github.arialblack.totalrecall.api.MemoryFilter
import io.github.arialblack.totalrecall.data.MemoryEvent
import io.github.arialblack.totalrecall.data.MemoryEvents
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class FeedUi(
    val filter: MemoryFilter = MemoryFilter(),
    val items: List<Memory> = emptyList(),
    val counts: Map<String, Int> = emptyMap(),
    val nextCursor: String? = null,
    /** The first page is loading (nothing to show yet) */
    val loading: Boolean = true,
    /** Pull to refresh */
    val refreshing: Boolean = false,
    val loadingMore: Boolean = false,
    val error: String? = null,
    /** The token was revoked (on the website): back to signing in */
    val signedOut: Boolean = false,
) {
    val canLoadMore get() = nextCursor != null && !loadingMore && error == null
}

/**
 * A list of memories, newest first, page by page. The base filter (a tag, a collection) is fixed;
 * the chips change the kind or favorites on top of it.
 */
class FeedViewModel(private val api: ApiClient, private val base: MemoryFilter = MemoryFilter()) : ViewModel() {
    private val _ui = MutableStateFlow(FeedUi(filter = base))
    val ui: StateFlow<FeedUi> = _ui.asStateFlow()
    private var job: Job? = null

    init {
        load()
        // Edited, deleted or new here: at once on screen, then the list and counters from the server
        viewModelScope.launch {
            MemoryEvents.flow.collect { event ->
                when (event) {
                    is MemoryEvent.Changed -> _ui.update { s -> s.copy(items = s.items.map { if (it.id == event.memory.id) event.memory else it }) }
                    is MemoryEvent.Deleted -> _ui.update { s -> s.copy(items = s.items.filter { it.id != event.id }) }
                    is MemoryEvent.Created -> Unit
                }
                load()
            }
        }
    }

    /** A chip: a kind, "favorites", or null for everything */
    fun select(chip: String?) {
        val filter = base.copy(kind = chip?.takeIf { it != FAVORITES }, favorite = chip == FAVORITES)
        if (filter == _ui.value.filter) return
        _ui.update { it.copy(filter = filter, items = emptyList(), nextCursor = null, loading = true, error = null) }
        load()
    }

    fun refresh() {
        _ui.update { it.copy(refreshing = true, error = null) }
        load()
    }

    fun retry() {
        _ui.update { it.copy(loading = it.items.isEmpty(), error = null) }
        if (_ui.value.items.isEmpty()) load() else loadMore()
    }

    private fun load() {
        job?.cancel()
        val filter = _ui.value.filter
        job = viewModelScope.launch {
            try {
                val page = api.memories(filter, counts = true)
                _ui.update {
                    it.copy(items = page.items, nextCursor = page.nextCursor, counts = page.counts ?: it.counts, loading = false, refreshing = false, loadingMore = false)
                }
            } catch (e: ApiException) {
                _ui.update { it.copy(loading = false, refreshing = false, loadingMore = false, error = e.message, signedOut = e.unauthorized) }
            }
        }
    }

    /** Near the end of the list: the next page */
    fun loadMore() {
        val state = _ui.value
        val cursor = state.nextCursor ?: return
        if (state.loadingMore) return
        _ui.update { it.copy(loadingMore = true) }
        job = viewModelScope.launch {
            try {
                val page = api.memories(state.filter, cursor)
                _ui.update { s ->
                    val seen = s.items.mapTo(HashSet()) { it.id }
                    s.copy(items = s.items + page.items.filter { it.id !in seen }, nextCursor = page.nextCursor, loadingMore = false)
                }
            } catch (e: ApiException) {
                _ui.update { it.copy(loadingMore = false, error = e.message, signedOut = e.unauthorized) }
            }
        }
    }

    companion object {
        const val FAVORITES = "favorites"
    }
}
