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
)

/** GET /api/v1/collections */
@Serializable
data class CollectionItem(val id: String, val name: String, val emoji: String = "", val count: Int = 0)

/** GET /api/v1/preview?url= */
@Serializable
data class LinkPreview(val url: String, val title: String? = null, val description: String? = null, val siteName: String? = null, val image: String? = null)

/** Every /api/v1 error */
@Serializable
data class ApiErrorBody(val error: String? = null)
