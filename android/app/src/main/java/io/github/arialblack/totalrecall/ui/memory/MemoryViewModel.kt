package io.github.arialblack.totalrecall.ui.memory

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.CollectionItem
import io.github.arialblack.totalrecall.api.Memory
import io.github.arialblack.totalrecall.api.MemoryPatch
import io.github.arialblack.totalrecall.data.MemoryEvent
import io.github.arialblack.totalrecall.data.MemoryEvents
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
    /** Deleted here: the screen closes */
    val deleted: Boolean = false,
    val deleting: Boolean = false,
    /** A change that didn't save (favorite, delete) */
    val problem: String? = null,
)

/** One memory with what is around it: related memories, its collections */
class MemoryViewModel(private val api: ApiClient, private val id: String) : ViewModel() {
    private val _ui = MutableStateFlow(MemoryUi())
    val ui: StateFlow<MemoryUi> = _ui.asStateFlow()

    private var all: List<CollectionItem> = emptyList()

    init {
        load()
        viewModelScope.launch {
            MemoryEvents.flow.collect { event ->
                if (event is MemoryEvent.Changed && event.memory.id == id) show(event.memory)
            }
        }
    }

    private fun show(memory: Memory) = _ui.update {
        it.copy(memory = memory, collections = memory.collectionIds.mapNotNull { c -> all.firstOrNull { it.id == c } })
    }

    fun toggleFavorite() {
        val memory = _ui.value.memory ?: return
        _ui.update { it.copy(memory = memory.copy(favorite = !memory.favorite), problem = null) }
        change(MemoryPatch(favorite = !memory.favorite), undo = memory)
    }

    /** Opening a link takes it out of "Unread links" */
    fun markRead() {
        if (_ui.value.memory?.kind != "link") return
        viewModelScope.launch {
            try {
                api.updateMemory(id, MemoryPatch(read = true))
            } catch (_: ApiException) {
            }
        }
    }

    private fun change(patch: MemoryPatch, undo: Memory) {
        viewModelScope.launch {
            try {
                val saved = api.updateMemory(id, patch)
                MemoryEvents.emit(MemoryEvent.Changed(saved))
            } catch (e: ApiException) {
                _ui.update { it.copy(memory = undo, problem = e.message, signedOut = e.unauthorized) }
            }
        }
    }

    fun delete() {
        _ui.update { it.copy(deleting = true, problem = null) }
        viewModelScope.launch {
            try {
                api.deleteMemory(id)
                MemoryEvents.emit(MemoryEvent.Deleted(id))
                _ui.update { it.copy(deleting = false, deleted = true) }
            } catch (e: ApiException) {
                _ui.update { it.copy(deleting = false, problem = e.message, signedOut = e.unauthorized) }
            }
        }
    }

    fun problemShown() = _ui.update { it.copy(problem = null) }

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
                all = collections.await().orEmpty()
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
