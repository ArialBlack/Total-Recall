package io.github.arialblack.totalrecall.api

import kotlinx.serialization.Serializable

/** GET /api/health */
@Serializable
data class Health(val status: String? = null, val services: Map<String, String> = emptyMap())

/** GET /api/v1/me */
@Serializable
data class Me(val email: String? = null, val name: String? = null)

/** A personal API token as Settings → Integrations lists it */
@Serializable
data class ApiTokenItem(val id: String, val name: String, val prefix: String, val client: String? = null)

/** POST /api/v1/auth/device */
@Serializable
data class DeviceExchange(val code: String, val verifier: String)

@Serializable
data class DeviceToken(val token: String, val item: ApiTokenItem, val user: Me)

/** POST /api/v1/memories: the new memory (the app needs little of it yet) */
@Serializable
data class CreatedMemory(val id: String, val title: String = "", val status: String? = null)

/** NewMemory without files (JSON, or the `data` field of a multipart request) */
@Serializable
data class NewMemory(
    val kind: String,
    val title: String? = null,
    val text: String? = null,
    val url: String? = null,
    val note: String? = null,
    val collectionIds: List<String>? = null,
    val tags: List<String>? = null,
    /** A note's body as HTML (instead of `text`) */
    val content: String? = null,
    val todo: NewTodo? = null,
)

/** A to-do on a new memory: "watch", "buy"… (ui/types.ts TodoVerb) */
@Serializable
data class NewTodo(val verb: String, val due: String? = null)

/**
 * PATCH /api/v1/memories/:id — only the fields set are changed. Lists replace the whole set:
 * `tags` are the accepted ones (a suggested tag listed here is accepted).
 */
@Serializable
data class MemoryPatch(
    val title: String? = null,
    val content: String? = null,
    val note: String? = null,
    val favorite: Boolean? = null,
    val tags: List<String>? = null,
    val rejectSuggestedTags: List<String>? = null,
    val collectionIds: List<String>? = null,
    /** The link was opened ("Unread links") */
    val read: Boolean? = null,
)

/** GET /api/v1/collections[?covers=1] (covers — up to 4 pictures) */
@Serializable
data class CollectionItem(
    val id: String,
    val name: String,
    val emoji: String = "",
    val count: Int = 0,
    val description: String? = null,
    val covers: List<String> = emptyList(),
    val updatedAt: String = "",
) {
    val label get() = listOf(emoji, name).filter { it.isNotBlank() }.joinToString(" ")
}

/** POST /api/v1/collections */
@Serializable
data class NewCollection(val name: String, val emoji: String? = null)

/** GET /api/v1/tags: the user's tags, most used first */
@Serializable
data class TagStat(val name: String, val count: Int = 0)

/** GET /api/v1/smart-collections: Unsorted, Unread links, Photos this year, Documents */
@Serializable
data class SmartCollection(val id: String, val title: String, val count: Int = 0)

/** GET /api/v1/search: best first; `highlight` has the matched words **marked** */
@Serializable
data class SearchResults(
    val items: List<Memory>,
    val total: Int = 0,
    val mode: String = "hybrid",
    val match: String = "all",
    val nextOffset: Int? = null,
)

/** GET /api/v1/preview?url= */
@Serializable
data class LinkPreview(val url: String, val title: String? = null, val description: String? = null, val siteName: String? = null, val image: String? = null)

/** One photo of a memory; `src` is a path on the server (/api/v1/assets/…) */
@Serializable
data class MemoryImage(val src: String, val aspect: Double? = null, val caption: String? = null)

/** What to do with a memory: "To watch", "Bought" */
@Serializable
data class Todo(val verb: String, val done: Boolean = false, val due: String? = null, val doneAt: String? = null)

@Serializable
data class Product(val price: Double? = null, val currency: String? = null, val store: String? = null, val quantity: Int? = null)

@Serializable
data class AnswerSource(val title: String, val url: String? = null, val memoryId: String? = null)

/** A saved AI answer */
@Serializable
data class AnswerView(val question: String, val fromMemory: String, val beyond: String? = null, val sources: List<AnswerSource> = emptyList())

/** A memory as ui/types.ts `Memory` (lists leave out `content`) */
@Serializable
data class Memory(
    val id: String,
    val kind: String,
    val title: String = "",
    val excerpt: String? = null,
    val content: String? = null,
    val summary: String? = null,
    val url: String? = null,
    /** Cover: a path on the server, or the page's own image (https://…) */
    val image: String? = null,
    val imageAspect: Double? = null,
    val images: List<MemoryImage>? = null,
    val fileName: String? = null,
    val fileUrl: String? = null,
    val fileSize: String? = null,
    val createdAt: String = "",
    val category: String? = null,
    val tags: List<String> = emptyList(),
    val suggestedTags: List<String> = emptyList(),
    val collectionIds: List<String> = emptyList(),
    val note: String? = null,
    val status: String = "ready",
    val error: String? = null,
    val favorite: Boolean = false,
    val source: String? = null,
    val todo: Todo? = null,
    val product: Product? = null,
    val answer: AnswerView? = null,
    /** Search: the matched words in context, **marked** */
    val highlight: String? = null,
) {
    val processing get() = status == "processing"
    val failed get() = status == "failed"

    /** "example.com" for a link */
    val site: String?
        get() = url?.let { runCatching { java.net.URI(it).host?.removePrefix("www.") }.getOrNull() }
}

/** GET /api/v1/memories: a page, and with counts=1 the chips' counters (kinds, all, favorites) */
@Serializable
data class MemoryPage(val items: List<Memory>, val nextCursor: String? = null, val counts: Map<String, Int>? = null)

/** Every /api/v1 error */
@Serializable
data class ApiErrorBody(val error: String? = null)
