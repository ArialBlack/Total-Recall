package io.github.arialblack.totalrecall.ui.edit

import io.github.arialblack.totalrecall.api.MemoryPatch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The edit form sends only what changed; tags and links are cleaned up */
class EditTest {
    private val before = Fields("Bread", "From grandma", favorite = false, tags = listOf("baking"), suggested = listOf("food", "recipes"), collectionIds = setOf("c1"))

    @Test fun nothingChangedNothingSent() {
        assertNull(before.patchFrom(before))
        // Whitespace around the note isn't a change
        assertNull(before.copy(note = " From grandma  ").patchFrom(before))
    }

    @Test fun onlyTheChangedFields() {
        val after = before.copy(title = " Rye bread ", favorite = true)
        assertEquals(MemoryPatch(title = "Rye bread", favorite = true), after.patchFrom(before))
        assertEquals(MemoryPatch(note = ""), before.copy(note = "").patchFrom(before))
        assertEquals(MemoryPatch(collectionIds = listOf("c1", "c2")), before.copy(collectionIds = setOf("c1", "c2")).patchFrom(before))
    }

    @Test fun anEmptyTitleIsNotSent() {
        assertNull(before.copy(title = "  ").patchFrom(before))
    }

    @Test fun tags() {
        val added = before.addTag(" #Sourdough ").addTag("baking").addTag("BAKING").addTag("#")
        assertEquals(listOf("baking", "Sourdough"), added.tags)
        val reviewed = before.accept("food").reject("recipes")
        assertEquals(MemoryPatch(tags = listOf("baking", "food"), rejectSuggestedTags = listOf("recipes")), reviewed.patchFrom(before))
        assertEquals(MemoryPatch(tags = emptyList()), before.removeTag("baking").patchFrom(before))
        // Typing a suggested tag accepts it
        assertEquals(listOf("recipes"), before.addTag("food").suggested)
    }

    @Test fun links() {
        assertEquals("https://example.com/page", linkOf(" example.com/page "))
        assertEquals("http://example.com", linkOf("http://example.com"))
        assertEquals("mailto:a@example.com", linkOf("mailto:a@example.com"))
        assertEquals("https://localhost:3000/x", linkOf("localhost:3000/x"))
        assertNull(linkOf("javascript:alert(1)"))
        assertNull(linkOf("two words"))
        assertNull(linkOf(""))
    }
}
