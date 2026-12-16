package io.github.arialblack.totalrecall.ui.memory

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.CollectionItem
import io.github.arialblack.totalrecall.api.Memory
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class MemoryUi(
    val memory: Memory? = null,
    val related: List<Memory> = emptyList(),
    /** The memory's collections, by name */
    val collections: List<CollectionItem> = emptyList(),
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val error: String? = null,
    val signedOut: Boolean = false,
)

/** One memory with what is around it: related memories, its collections */
class MemoryViewModel(private val api: ApiClient, private val id: String) : ViewModel() {
    private val _ui = MutableStateFlow(MemoryUi())
    val ui: StateFlow<MemoryUi> = _ui.asStateFlow()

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
            // Related and collections are extras: the memory shows without them
            val related = async { optional { api.related(id) } }
            val collections = async { optional { api.collections() } }
            try {
                val memory = api.memory(id)
                val all = collections.await().orEmpty()
                _ui.update {
                    it.copy(
                        memory = memory,
                        related = related.await().orEmpty().filter { r -> r.id != id },
                        collections = memory.collectionIds.mapNotNull { c -> all.firstOrNull { it.id == c } },
                        loading = false,
                        refreshing = false,
                    )
                }
            } catch (e: ApiException) {
                related.cancel()
                collections.cancel()
                val message = if (e.status == 404) "This memory doesn’t exist anymore" else e.message
                _ui.update { it.copy(loading = false, refreshing = false, error = message, signedOut = e.unauthorized) }
            }
        }
    }

    private suspend fun <T> optional(block: suspend () -> T): T? = try {
        block()
    } catch (_: ApiException) {
        null
    }
}
