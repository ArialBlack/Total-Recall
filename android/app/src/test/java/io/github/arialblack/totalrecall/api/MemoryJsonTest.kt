package io.github.arialblack.totalrecall.api

import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.memory.dateOf
import io.github.arialblack.totalrecall.ui.memory.priceOf
import io.github.arialblack.totalrecall.ui.owns
import io.github.arialblack.totalrecall.ui.resolve
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A page of the feed as the server sends it (server/services/memory-view.ts) */
class MemoryJsonTest {
    private val page = """
        {"items":[
          {"id":"m1","kind":"link","title":"How to bake bread","excerpt":"Flour, water, salt","url":"https://www.example.com/bread",
           "image":"https://cdn.example.com/og.jpg","createdAt":"2026-12-16T10:00:00.000Z","tags":["baking"],"suggestedTags":["food"],
           "collectionIds":["c1"],"status":"ready","favorite":true,"source":"android","todo":{"verb":"cook","done":false,"due":"2026-12-20"}},
          {"id":"m2","kind":"image","title":"Receipt","image":"/api/v1/assets/a1?thumb","imageAspect":0.75,
           "images":[{"src":"/api/v1/assets/a1?thumb","aspect":0.75},{"src":"/api/v1/assets/a2?thumb","caption":"Back side"}],
           "createdAt":"2026-12-15T09:00:00.000Z","tags":[],"collectionIds":[],"status":"processing","favorite":false,
           "product":{"price":12.5,"currency":"EUR","store":"Lidl"},"somethingNew":{"x":1}},
          {"id":"m3","kind":"file","title":"report.pdf","fileName":"report.pdf","fileUrl":"/api/v1/assets/a3","fileSize":"312 KB",
           "createdAt":"2026-12-14T09:00:00.000Z","tags":[],"collectionIds":[],"status":"failed","error":"Couldn't read the PDF","favorite":false}
        ],"nextCursor":"abc","counts":{"all":3,"link":1,"image":1,"file":1,"favorites":1}}
    """.trimIndent()

    @Test fun readsAPageWithCounts() {
        val p = ApiJson.decodeFromString(MemoryPage.serializer(), page)
        assertEquals(listOf("m1", "m2", "m3"), p.items.map { it.id })
        assertEquals("abc", p.nextCursor)
        assertEquals(3, p.counts?.get("all"))

        val link = p.items[0]
        assertEquals("example.com", link.site)
        assertEquals(listOf("baking"), link.tags)
        assertEquals(listOf("food"), link.suggestedTags)
        assertEquals("cook", link.todo?.verb)
        assertTrue(link.favorite)

        val photos = p.items[1]
        assertTrue(photos.processing)
        assertEquals(2, photos.images?.size)
        assertEquals("Back side", photos.images?.get(1)?.caption)
        assertEquals(12.5, photos.product?.price)
        assertNull(photos.site)

        val file = p.items[2]
        assertTrue(file.failed)
        assertEquals("312 KB", file.fileSize)
    }

    @Test fun theLastPageHasNoCursor() {
        val p = ApiJson.decodeFromString(MemoryPage.serializer(), """{"items":[],"nextCursor":null}""")
        assertNull(p.nextCursor)
        assertNull(p.counts)
    }

    @Test fun onlyTheServerGetsTheToken() {
        val s = Session("https://recall.example.com", "tr_x", null, null)
        assertEquals("https://recall.example.com/api/v1/assets/a1?thumb", s.resolve("/api/v1/assets/a1?thumb"))
        assertEquals("https://cdn.example.com/og.jpg", s.resolve("https://cdn.example.com/og.jpg"))
        assertTrue(s.owns("https://recall.example.com/api/v1/assets/a1"))
        assertFalse(s.owns("https://cdn.example.com/og.jpg"))
        // A look-alike host is not ours
        assertFalse(s.owns("https://recall.example.com.evil.net/x"))
    }

    @Test fun datesAndPrices() {
        assertEquals("Dec 20, 2026", dateOf("2026-12-20"))
        assertEquals("Dec 20, 2026, 18:30", dateOf("2026-12-20T18:30"))
        assertNull(dateOf("soon"))
        assertEquals("€12.50", priceOf(12.5, "EUR"))
        assertEquals("$8", priceOf(8.0, "USD"))
        assertEquals("5 XYZ1", priceOf(5.0, "XYZ1"))
    }
}
