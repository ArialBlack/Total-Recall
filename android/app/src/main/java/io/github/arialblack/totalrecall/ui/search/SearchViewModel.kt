package io.github.arialblack.totalrecall.ui.search

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.Memory
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class SearchUi(
    val text: String = "",
    /** The search that ran (results below are for it) */
    val submitted: String? = null,
    val kind: String? = null,
    val items: List<Memory> = emptyList(),
    val total: Int = 0,
    val mode: String = "hybrid",
    val match: String = "all",
    val nextOffset: Int? = null,
    val searching: Boolean = false,
    val loadingMore: Boolean = false,
    val error: String? = null,
    val recent: List<String> = emptyList(),
    val signedOut: Boolean = false,
)

/** Search by meaning and words, `#tag`, a kind filter, the recent searches */
class SearchViewModel(private val api: ApiClient) : ViewModel() {
    private val _ui = MutableStateFlow(SearchUi())
    val ui: StateFlow<SearchUi> = _ui.asStateFlow()
    private var job: Job? = null

    init {
        loadRecent()
    }

    private fun loadRecent() {
        viewModelScope.launch {
            try {
                val recent = api.recentSearches()
                _ui.update { it.copy(recent = recent) }
            } catch (e: ApiException) {
                if (e.unauthorized) _ui.update { it.copy(signedOut = true) }
            }
        }
    }

    fun onText(text: String) = _ui.update { it.copy(text = text) }

    /** Back to the recent searches */
    fun clear() {
        job?.cancel()
        _ui.update { SearchUi(recent = it.recent) }
    }

    fun submit(q: String = _ui.value.text) {
        val query = q.trim()
        if (query.isEmpty()) return
        _ui.update { it.copy(text = query, submitted = query, kind = null) }
        run(remember = true)
    }

    fun filter(kind: String?) {
        if (_ui.value.kind == kind || _ui.value.submitted == null) return
        _ui.update { it.copy(kind = kind) }
        run(remember = false)
    }

    fun retry() = run(remember = false)

    private fun run(remember: Boolean) {
        job?.cancel()
        val state = _ui.value
        val q = state.submitted ?: return
        _ui.update { it.copy(searching = true, error = null, items = emptyList(), nextOffset = null) }
        job = viewModelScope.launch {
            try {
                val r = api.search(q, state.kind)
                _ui.update { it.copy(items = r.items, total = r.total, mode = r.mode, match = r.match, nextOffset = r.nextOffset, searching = false) }
                if (remember) remember(q)
            } catch (e: ApiException) {
                _ui.update { it.copy(searching = false, error = e.message, signedOut = e.unauthorized) }
            }
        }
    }

    /** On top of the recent searches, here and on the server (best effort) */
    private suspend fun remember(q: String) {
        _ui.update { s -> s.copy(recent = (listOf(q) + s.recent.filterNot { it.equals(q, ignoreCase = true) }).take(8)) }
        try {
            api.rememberSearch(q)
        } catch (_: ApiException) {
        }
    }

    fun loadMore() {
        val state = _ui.value
        val q = state.submitted ?: return
        val offset = state.nextOffset ?: return
        if (state.loadingMore || state.searching) return
        _ui.update { it.copy(loadingMore = true) }
        job = viewModelScope.launch {
            try {
                // The next pages keep the first page's way of searching
                val r = api.search(q, state.kind, offset, mode = state.mode, match = if (state.mode == "words") state.match else null)
                _ui.update { s ->
                    val seen = s.items.mapTo(HashSet()) { it.id }
                    s.copy(items = s.items + r.items.filter { it.id !in seen }, nextOffset = r.nextOffset, loadingMore = false)
                }
            } catch (e: ApiException) {
                _ui.update { it.copy(loadingMore = false, error = e.message, signedOut = e.unauthorized) }
            }
        }
    }

    fun clearRecent() {
        _ui.update { it.copy(recent = emptyList()) }
        viewModelScope.launch {
            try {
                api.clearSearches()
            } catch (_: ApiException) {
            }
        }
    }
}
