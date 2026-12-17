package io.github.arialblack.totalrecall.api

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.SerializationStrategy
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/** What went wrong, in words for the person; `status` 0 — the server wasn't reached */
class ApiException(val status: Int, message: String) : Exception(message) {
    val unauthorized get() = status == 401
}

val ApiJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    encodeDefaults = true
}

/**
 * Total Recall's REST API at one server, with or without a personal API token.
 * Errors come back as [ApiException] with the server's own message.
 */
class ApiClient(
    val server: String,
    private val token: String? = null,
    private val http: OkHttpClient = defaultHttp,
) {
    companion object {
        private val JSON = "application/json; charset=utf-8".toMediaType()

        val defaultHttp: OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .writeTimeout(120, TimeUnit.SECONDS)
            .build()

        const val CANT_REACH = "Can’t reach the server — check the address and your connection"
        const val NOT_TOTAL_RECALL = "There’s no Total Recall server at this address"
    }

    fun withToken(token: String) = ApiClient(server, token, http)

    suspend fun <T> request(method: String, path: String, body: RequestBody?, out: DeserializationStrategy<T>?): T? =
        withContext(Dispatchers.IO) {
            val builder = Request.Builder().url(server + path).method(method, body).header("Accept", "application/json")
            token?.let { builder.header("Authorization", "Bearer $it") }
            val response = try {
                http.newCall(builder.build()).execute()
            } catch (e: IOException) {
                throw ApiException(0, CANT_REACH)
            }
            response.use { res ->
                val text = res.body.string()
                if (!res.isSuccessful) throw ApiException(res.code, errorMessage(res.code, text))
                if (out == null || text.isEmpty()) return@withContext null
                try {
                    ApiJson.decodeFromString(out, text)
                } catch (e: SerializationException) {
                    throw ApiException(res.code, NOT_TOTAL_RECALL)
                } catch (e: IllegalArgumentException) {
                    throw ApiException(res.code, NOT_TOTAL_RECALL)
                }
            }
        }

    private fun errorMessage(code: Int, text: String): String {
        val fromServer = runCatching { ApiJson.decodeFromString(ApiErrorBody.serializer(), text).error }.getOrNull()
        return when {
            code == 401 && token != null -> "You were signed out — sign in again"
            !fromServer.isNullOrBlank() -> fromServer
            code == 404 -> NOT_TOTAL_RECALL
            else -> "The server answered $code"
        }
    }

    suspend fun <T> get(path: String, out: DeserializationStrategy<T>): T = request("GET", path, null, out)!!

    suspend fun <B, T> post(path: String, body: B, inp: SerializationStrategy<B>, out: DeserializationStrategy<T>): T =
        request("POST", path, ApiJson.encodeToString(inp, body).toRequestBody(JSON), out)!!

    suspend fun delete(path: String) {
        request<Unit>("DELETE", path, null, null)
    }

    /* ───────── Endpoints ───────── */

    /** Is this a Total Recall server that is up? */
    suspend fun checkServer() {
        val health = try {
            get("/api/health", Health.serializer())
        } catch (e: ApiException) {
            throw if (e.status == 0) e else ApiException(e.status, NOT_TOTAL_RECALL)
        }
        if (health.status != "ok" || health.services["application"] != "running") throw ApiException(200, NOT_TOTAL_RECALL)
    }

    suspend fun me(): Me = get("/api/v1/me", Me.serializer())

    suspend fun exchangeDeviceCode(code: String, verifier: String): DeviceToken =
        post("/api/v1/auth/device", DeviceExchange(code, verifier), DeviceExchange.serializer(), DeviceToken.serializer())

    /** The token signs itself out */
    suspend fun revokeCurrentToken() = delete("/api/v1/tokens/current")

    /** A new memory: JSON, or multipart (`data` + `files`) when there are files */
    suspend fun createMemory(memory: NewMemory, files: List<UploadFile> = emptyList()): CreatedMemory {
        val data = ApiJson.encodeToString(NewMemory.serializer(), memory)
        if (files.isEmpty()) return request("POST", "/api/v1/memories", data.toRequestBody(JSON), CreatedMemory.serializer())!!
        val body = MultipartBody.Builder().setType(MultipartBody.FORM).addFormDataPart("data", data).apply {
            files.forEach { f -> addFormDataPart("files", f.name, f.file.asRequestBody(f.mime.toMediaTypeOrNull())) }
        }.build()
        return request("POST", "/api/v1/memories", body, CreatedMemory.serializer())!!
    }

    suspend fun collections(covers: Boolean = false): List<CollectionItem> =
        get("/api/v1/collections" + if (covers) "?covers=1" else "", ListSerializer(CollectionItem.serializer()))

    suspend fun createCollection(name: String, emoji: String?): CollectionItem =
        post("/api/v1/collections", NewCollection(name, emoji), NewCollection.serializer(), CollectionItem.serializer())

    suspend fun smartCollections(): List<SmartCollection> = get("/api/v1/smart-collections", ListSerializer(SmartCollection.serializer()))

    /** The user's tag names, most used first */
    suspend fun tags(): List<String> = get("/api/v1/tags", ListSerializer(TagStat.serializer())).map { it.name }

    /**
     * Search by meaning and words (or `#tag`). The next pages pass back the first page's `mode` and
     * `match` with its `nextOffset`.
     */
    suspend fun search(q: String, kind: String? = null, offset: Int = 0, mode: String? = null, match: String? = null): SearchResults {
        val query = buildList {
            add("q=" + encode(q))
            kind?.let { add("kind=" + encode(it)) }
            if (offset > 0) add("offset=$offset")
            mode?.let { add("mode=$it") }
            match?.let { add("match=$it") }
        }
        return get("/api/v1/search?" + query.joinToString("&"), SearchResults.serializer())
    }

    suspend fun recentSearches(): List<String> = get("/api/v1/search/recent", ListSerializer(String.serializer()))

    suspend fun rememberSearch(q: String) {
        request<Unit>("POST", "/api/v1/search/recent", ApiJson.encodeToString(RecentSearch.serializer(), RecentSearch(q)).toRequestBody(JSON), null)
    }

    suspend fun clearSearches() = delete("/api/v1/search/recent")

    suspend fun preview(url: String): LinkPreview =
        get("/api/v1/preview?url=" + encode(url), LinkPreview.serializer())

    /** The feed: newest first, by pages; [MemoryFilter.counts] adds the chips' counters */
    suspend fun memories(filter: MemoryFilter, cursor: String? = null, counts: Boolean = false, limit: Int = 30): MemoryPage {
        val query = buildList {
            filter.kind?.let { add("kind=" + encode(it)) }
            if (filter.favorite) add("favorite=true")
            filter.tag?.let { add("tag=" + encode(it)) }
            filter.collectionId?.let { add("collectionId=" + encode(it)) }
            if (filter.uncollected) add("uncollected=true")
            if (filter.unread) add("unread=true")
            filter.from?.let { add("from=" + encode(it)) }
            cursor?.let { add("cursor=" + encode(it)) }
            if (counts) add("counts=1")
            add("limit=$limit")
        }
        return get("/api/v1/memories?" + query.joinToString("&"), MemoryPage.serializer())
    }

    suspend fun memory(id: String): Memory = get("/api/v1/memories/" + encode(id), Memory.serializer())

    suspend fun updateMemory(id: String, patch: MemoryPatch): Memory =
        request("PATCH", "/api/v1/memories/" + encode(id), ApiJson.encodeToString(MemoryPatch.serializer(), patch).toRequestBody(JSON), Memory.serializer())!!

    /** Gone with its files */
    suspend fun deleteMemory(id: String) = delete("/api/v1/memories/" + encode(id))

    /** Up to 4, closest in meaning first; empty until the memory is indexed */
    suspend fun related(id: String): List<Memory> = get("/api/v1/memories/${encode(id)}/related", ListSerializer(Memory.serializer()))

    private fun encode(s: String) = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")
}

/** Which memories a list shows */
data class MemoryFilter(
    val kind: String? = null,
    val favorite: Boolean = false,
    val tag: String? = null,
    val collectionId: String? = null,
    /** In no collection ("Unsorted") */
    val uncollected: Boolean = false,
    /** Links never opened ("Unread links") */
    val unread: Boolean = false,
    /** Created on or after (ISO date) */
    val from: String? = null,
) {
    companion object {
        /** A smart collection's filter (server/services/collections.ts smartQuery) */
        fun smart(id: String, year: Int = java.time.LocalDate.now().year): MemoryFilter? = when (id) {
            "unsorted" -> MemoryFilter(uncollected = true)
            "unread" -> MemoryFilter(kind = "link", unread = true)
            "photos" -> MemoryFilter(kind = "image", from = "$year-01-01")
            "documents" -> MemoryFilter(kind = "file")
            else -> null
        }
    }
}

@kotlinx.serialization.Serializable
private data class RecentSearch(val q: String)

/** A file to send with a new memory */
data class UploadFile(val name: String, val mime: String, val file: File)
