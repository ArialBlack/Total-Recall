package io.github.arialblack.totalrecall.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class TodosTest {
    @Test fun aMovieIsToWatch() {
        assertEquals("watch", suggestVerb("link", url = "https://www.imdb.com/title/tt0100802/"))
        assertEquals("watch", suggestVerb("link", title = "Новый сериал на выходные"))
    }

    @Test fun otherKinds() {
        assertEquals("read", suggestVerb("link", siteName = "Goodreads"))
        assertEquals("listen", suggestVerb("link", url = "https://open.spotify.com/album/x"))
        assertEquals("cook", suggestVerb("link", title = "Sourdough baking at home"))
        assertEquals("buy", suggestVerb("product", title = "anything"))
    }

    @Test fun otherwiseToDo() {
        assertEquals("do", suggestVerb("image"))
        assertEquals("do", suggestVerb("link", url = "https://example.com"))
    }

    @Test fun theFittingOneComesFirst() {
        val choices = todoChoices("watch")
        assertEquals("watch", choices.first())
        assertEquals(TODO_VERBS.toSet(), choices.toSet())
        assertEquals(TODO_VERBS.size, choices.size)
    }
}
