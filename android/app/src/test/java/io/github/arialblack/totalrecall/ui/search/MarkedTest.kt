package io.github.arialblack.totalrecall.ui.search

import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Test

/** The server marks matched words as **word**: they become bold, the stars go */
class MarkedTest {
    @Test fun marksTheMatchedWords() {
        val s = marked("a fresh **bread** recipe with **rye**", Color.Red)
        assertEquals("a fresh bread recipe with rye", s.text)
        assertEquals(listOf("bread", "rye"), s.spanStyles.map { s.text.substring(it.start, it.end) })
    }

    @Test fun plainTextStaysPlain() {
        val s = marked("nothing marked", Color.Red)
        assertEquals("nothing marked", s.text)
        assertEquals(0, s.spanStyles.size)
    }
}
