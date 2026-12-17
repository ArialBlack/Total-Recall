package io.github.arialblack.totalrecall

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import io.github.arialblack.totalrecall.api.CollectionItem
import io.github.arialblack.totalrecall.api.NewMemory
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Collections (own and smart), a collection's feed, search with its filters and history */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class BrowseTest {
    @get:Rule val compose = createEmptyComposeRule()

    /** Letters only, so search takes it as one word */
    private val word = "quokka" + (1..6).map { ('a'..'z').random() }.joinToString("")
    private val inside = "Packing list $word"
    private val outside = "Loose thought $word"
    private val trip = "Trip $word"

    @Serializable
    private data class NewCollection(val name: String, val emoji: String)

    @Before fun setUp() {
        TestEnv.reset()
        TestEnv.signIn()
        runBlocking {
            val c = TestEnv.api.post("/api/v1/collections", NewCollection(trip, "🧳"), NewCollection.serializer(), CollectionItem.serializer())
            TestEnv.api.createMemory(NewMemory("note", title = outside, text = "Nothing to do with travel. $word"))
            TestEnv.api.createMemory(NewMemory("note", title = inside, text = "Socks, charger, passport. $word", collectionIds = listOf(c.id), tags = listOf(word)))
        }
    }

    private fun waitFor(text: String, timeout: Long = 15_000) = compose.waitUntilAtLeastOneExists(hasText(text, substring = true), timeout)

    /** Scrolls a list to the text, trying again while the list is still loading (an empty list has nothing to scroll to) */
    private fun scrollTo(list: String, text: String) =
        compose.waitUntil(15_000) { runCatching { compose.onNodeWithTag(list).performScrollToNode(hasText(text)) }.isSuccess }

    @Test fun collectionsAndSmartCollections() {
        ActivityScenario.launch(MainActivity::class.java).use {
            waitFor(inside)
            compose.onNodeWithText("Collections").performClick()
            scrollTo("collections", "🧳 $trip")
            compose.onNodeWithText("🧳 $trip").performClick()

            // The collection's feed: only what is in it
            compose.waitUntilAtLeastOneExists(hasTestTag("feed"), 10_000)
            waitFor(inside)
            compose.onNodeWithText(outside).assertDoesNotExist()

            // The memory's page lists the collection
            compose.onNodeWithText(inside).performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("memory"), 10_000)
            compose.onNodeWithTag("memory").performScrollToNode(hasText("🧳 $trip"))
        }
    }

    @Test fun unsortedHasWhatIsInNoCollection() {
        ActivityScenario.launch(MainActivity::class.java).use {
            waitFor(inside)
            compose.onNodeWithText("Collections").performClick()
            waitFor("Unsorted")
            compose.onNodeWithText("Unsorted").performClick()
            scrollTo("feed", outside)
            compose.onNodeWithText(inside).assertDoesNotExist()
            compose.onNodeWithContentDescription("Back").performClick()
            waitFor("Your collections")
        }
    }

    @Test fun searchFiltersHistoryAndTags() {
        ActivityScenario.launch(MainActivity::class.java).use {
            waitFor(inside)
            compose.onNodeWithText("Search").performClick()
            compose.onNodeWithTag("search-field").performTextInput(word)
            compose.onNodeWithTag("search-field").performImeAction()
            compose.waitUntilAtLeastOneExists(hasText(inside), 20_000)
            compose.onNodeWithText(outside).assertExists()
            compose.onNodeWithText("2 results", substring = true).assertExists()

            // A kind with none of them
            compose.onNodeWithText("Photos").performClick()
            waitFor("Nothing found")
            compose.onNodeWithText("All").performClick()
            compose.waitUntilAtLeastOneExists(hasText(inside), 20_000)

            // The search is remembered
            compose.onNodeWithContentDescription("Clear").performClick()
            waitFor("Recent searches")
            compose.onNodeWithText(word).assertExists()

            // #tag: only the tagged one
            compose.onNodeWithTag("search-field").performTextInput("#$word")
            compose.onNodeWithTag("search-field").performImeAction()
            compose.waitUntilAtLeastOneExists(hasText(inside), 20_000)
            compose.onNodeWithText(outside).assertDoesNotExist()

            // A result opens its memory
            compose.onAllNodesWithTag("result").onFirst().performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("memory"), 10_000)
            compose.onNodeWithText(inside).assertExists()
            compose.onNodeWithText("🧳 $trip").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("feed"), 10_000)
            compose.onNodeWithText(outside).assertDoesNotExist()
        }
    }
}
