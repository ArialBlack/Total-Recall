package io.github.arialblack.totalrecall.share

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SharedContentTest {
    private fun file(name: String, mime: String, size: Long? = 1000) = SharedFile("content://x/$name", name, mime, size)

    @Test
    fun aBareLinkFromTheBrowser() {
        assertEquals(
            SharePlan.Link("https://example.com/article", "An article", null),
            SharedContent.plan("https://example.com/article", "An article", emptyList()),
        )
    }

    @Test
    fun aLinkWithWordsAroundIt() {
        // YouTube, news apps: "Title https://…"
        assertEquals(
            SharePlan.Link("https://youtu.be/abc", null, "Great talk on memory"),
            SharedContent.plan("Great talk on memory https://youtu.be/abc", null, emptyList()),
        )
        // A subject that only repeats the text isn't a note too
        assertEquals(
            SharePlan.Link("https://example.com/a", "Same words", null),
            SharedContent.plan("Same words — https://example.com/a", "Same words", emptyList()),
        )
        // A sentence's punctuation isn't part of the address
        assertEquals("https://example.com/a?b=1", SharedContent.firstUrl("Look (https://example.com/a?b=1)."))
    }

    @Test
    fun aSubjectThatIsTheAddressIsNoTitle() {
        assertEquals(
            SharePlan.Link("https://example.com", null, null),
            SharedContent.plan("https://example.com", "https://example.com", emptyList()),
        )
    }

    @Test
    fun plainTextIsANote() {
        assertEquals(SharePlan.Note("Groceries", "milk, bread"), SharedContent.plan("  milk, bread ", "Groceries", emptyList()))
        // Long text that mentions a link stays a note
        val long = "word ".repeat(80) + "https://example.com"
        assertEquals(SharePlan.Note(null, long.trim()), SharedContent.plan(long, null, emptyList()))
    }

    @Test
    fun photosGoTogetherWithTheTextAsANote() {
        val photos = listOf(file("a.jpg", "image/jpeg"), file("b.heic", "image/heic"))
        assertEquals(SharePlan.Images(photos, "Trip"), SharedContent.plan("Trip", null, photos))
    }

    @Test
    fun oneDocumentIsAFile() {
        val pdf = file("report.pdf", "application/pdf")
        assertEquals(SharePlan.File(pdf, null), SharedContent.plan(null, "report.pdf", listOf(pdf)))
    }

    @Test
    fun whatTheServerWouldRefuse() {
        fun message(plan: SharePlan) = (plan as SharePlan.Unsupported).message
        assertTrue(message(SharedContent.plan("", null, emptyList())).startsWith("Nothing to save"))
        val many = (1..21).map { file("$it.jpg", "image/jpeg") }
        assertEquals("Up to 20 photos at a time — you shared 21", message(SharedContent.plan(null, null, many)))
        assertEquals("big.jpg is larger than 20 MB", message(SharedContent.plan(null, null, listOf(file("big.jpg", "image/jpeg", 21L * 1024 * 1024)))))
        assertEquals(
            "Share one file at a time (photos can go together)",
            message(SharedContent.plan(null, null, listOf(file("a.jpg", "image/jpeg"), file("b.pdf", "application/pdf")))),
        )
        assertEquals("film.mp4 is larger than 50 MB", message(SharedContent.plan(null, null, listOf(file("film.mp4", "video/mp4", 60L * 1024 * 1024)))))
        assertEquals("empty.txt is empty", message(SharedContent.plan(null, null, listOf(file("empty.txt", "text/plain", 0)))))
    }
}
