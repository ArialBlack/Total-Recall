package io.github.arialblack.totalrecall.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class TagsTest {
    // Most used first, as GET /api/v1/tags gives them
    private val known = listOf("travel", "recipes", "paris-trip", "work", "bread", "trip-ideas")

    @Test fun nothingTypedOffersTheMostUsed() {
        assertEquals(listOf("travel", "recipes", "paris-trip"), tagMatches(known, "", emptyList(), limit = 3))
    }

    @Test fun thoseThatStartWithItComeFirst() {
        assertEquals(listOf("trip-ideas", "paris-trip"), tagMatches(known, "trip", emptyList()))
    }

    @Test fun caseAndHashDontMatter() {
        assertEquals(listOf("bread"), tagMatches(known, "#BRE", emptyList()))
    }

    @Test fun chosenTagsArentOfferedAgain() {
        assertEquals(listOf("paris-trip"), tagMatches(known, "trip", listOf("Trip-Ideas")))
        assertEquals(listOf("recipes", "paris-trip"), tagMatches(known, "", listOf("travel"), limit = 2))
    }

    @Test fun nothingFits() {
        assertEquals(emptyList<String>(), tagMatches(known, "zzz", emptyList()))
    }
}
