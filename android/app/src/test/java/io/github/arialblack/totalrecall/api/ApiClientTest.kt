package io.github.arialblack.totalrecall.api

import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

class ApiClientTest {
    private lateinit var server: MockWebServer
    private val base get() = server.url("/").toString().trimEnd('/')

    @Before
    fun start() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun stop() = server.close()

    private fun json(code: Int, body: String) =
        MockResponse.Builder().code(code).addHeader("Content-Type", "application/json").body(body).build()

    private suspend fun expectError(block: suspend () -> Unit): ApiException {
        try {
            block()
        } catch (e: ApiException) {
            return e
        }
        fail("Expected an ApiException")
        throw IllegalStateException()
    }

    @Test
    fun aTotalRecallServerPassesTheCheck() = runTest {
        server.enqueue(json(200, """{"status":"ok","timestamp":"x","services":{"database":"connected","application":"running"},"uptime":1}"""))
        ApiClient(base).checkServer()
        assertEquals("/api/health", server.takeRequest().url.encodedPath)
    }

    @Test
    fun anotherSiteDoesNot() = runTest {
        server.enqueue(MockResponse.Builder().code(200).body("<html>hello</html>").build())
        assertEquals(ApiClient.NOT_TOTAL_RECALL, expectError { ApiClient(base).checkServer() }.message)
        server.enqueue(MockResponse.Builder().code(404).body("Not found").build())
        assertEquals(ApiClient.NOT_TOTAL_RECALL, expectError { ApiClient(base).checkServer() }.message)
    }

    @Test
    fun anUnreachableServer() = runTest {
        val gone = base
        server.close()
        val e = expectError { ApiClient(gone).checkServer() }
        assertEquals(0, e.status)
        assertEquals(ApiClient.CANT_REACH, e.message)
    }

    @Test
    fun theTokenGoesInTheHeaderAndErrorsKeepTheServersWords() = runTest {
        server.enqueue(json(200, """{"email":"alex@example.com","name":"Alex"}"""))
        val me = ApiClient(base, "tr_abc").me()
        assertEquals(Me("alex@example.com", "Alex"), me)
        assertEquals("Bearer tr_abc", server.takeRequest().headers["Authorization"])

        server.enqueue(json(429, """{"error":"Too many requests — wait a minute"}"""))
        assertEquals("Too many requests — wait a minute", expectError { ApiClient(base, "tr_abc").me() }.message)

        server.enqueue(json(401, """{"error":"Invalid or revoked API token"}"""))
        val signedOut = expectError { ApiClient(base, "tr_abc").me() }
        assertEquals(true, signedOut.unauthorized)
        assertEquals("You were signed out — sign in again", signedOut.message)
    }

    @Test
    fun deviceCodeExchange() = runTest {
        server.enqueue(
            json(
                201,
                """{"token":"tr_new","item":{"id":"t1","name":"Android · Pixel 8","prefix":"tr_new","client":"android","createdAt":"2026-12-17T10:00:00Z"},"user":{"email":"alex@example.com","name":null}}""",
            ),
        )
        val made = ApiClient(base).exchangeDeviceCode("the-code", "the-verifier")
        assertEquals("tr_new", made.token)
        assertEquals("android", made.item.client)
        assertNull(made.user.name)
        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/api/v1/auth/device", request.url.encodedPath)
        assertEquals("""{"code":"the-code","verifier":"the-verifier"}""", request.body?.utf8())
        assertNull(request.headers["Authorization"])
    }

    @Test
    fun feedFilters() = runTest {
        val api = ApiClient(base, "tr_abc")
        repeat(3) { server.enqueue(json(200, """{"items":[],"nextCursor":null}""")) }
        api.memories(MemoryFilter(kind = "note", favorite = true), counts = true)
        assertEquals("kind=note&favorite=true&counts=1&limit=30", server.takeRequest().url.encodedQuery)
        api.memories(MemoryFilter(tag = "rock & roll", collectionId = "c1"), cursor = "abc")
        assertEquals("tag=rock%20%26%20roll&collectionId=c1&cursor=abc&limit=30", server.takeRequest().url.encodedQuery)
        api.memories(MemoryFilter.smart("photos", year = 2026)!!)
        assertEquals("kind=image&from=2026-01-01&limit=30", server.takeRequest().url.encodedQuery)
    }

    @Test
    fun smartCollectionsAsTheServerDefinesThem() {
        assertEquals(MemoryFilter(uncollected = true), MemoryFilter.smart("unsorted"))
        assertEquals(MemoryFilter(kind = "link", unread = true), MemoryFilter.smart("unread"))
        assertEquals(MemoryFilter(kind = "file"), MemoryFilter.smart("documents"))
        assertNull(MemoryFilter.smart("nope"))
    }

    @Test
    fun searchAndItsNextPages() = runTest {
        val api = ApiClient(base, "tr_abc")
        server.enqueue(json(200, """{"items":[{"id":"m1","kind":"note","title":"Bread","highlight":"fresh **bread**"}],"total":21,"mode":"words","match":"any","nextOffset":20}"""))
        val first = api.search("fresh bread", kind = "note")
        assertEquals("q=fresh%20bread&kind=note", server.takeRequest().url.encodedQuery)
        assertEquals("fresh **bread**", first.items[0].highlight)
        assertEquals(20, first.nextOffset)

        server.enqueue(json(200, """{"items":[],"total":21,"mode":"words","match":"any","nextOffset":null}"""))
        api.search("fresh bread", offset = 20, mode = first.mode, match = first.match)
        assertEquals("q=fresh%20bread&offset=20&mode=words&match=any", server.takeRequest().url.encodedQuery)

        server.enqueue(MockResponse.Builder().code(204).build())
        api.rememberSearch("fresh bread")
        val remember = server.takeRequest()
        assertEquals("POST", remember.method)
        assertEquals("""{"q":"fresh bread"}""", remember.body?.utf8())
    }

    @Test
    fun signingOutRevokesTheCurrentToken() = runTest {
        server.enqueue(MockResponse.Builder().code(204).build())
        ApiClient(base, "tr_abc").revokeCurrentToken()
        val request = server.takeRequest()
        assertEquals("DELETE", request.method)
        assertEquals("/api/v1/tokens/current", request.url.encodedPath)
    }
}
