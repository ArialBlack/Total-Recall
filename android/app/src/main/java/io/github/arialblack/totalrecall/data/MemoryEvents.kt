package io.github.arialblack.totalrecall.data

import io.github.arialblack.totalrecall.api.Memory
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow

/** What happened to a memory here, so every open list shows it without a refresh */
sealed interface MemoryEvent {
    data class Changed(val memory: Memory) : MemoryEvent
    data class Deleted(val id: String) : MemoryEvent
    data class Created(val id: String) : MemoryEvent
}

object MemoryEvents {
    private val events = MutableSharedFlow<MemoryEvent>(extraBufferCapacity = 16)
    val flow: SharedFlow<MemoryEvent> = events.asSharedFlow()
    fun emit(event: MemoryEvent) {
        events.tryEmit(event)
    }
}
