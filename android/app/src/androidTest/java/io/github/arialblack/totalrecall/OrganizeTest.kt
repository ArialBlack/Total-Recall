package io.github.arialblack.totalrecall

import android.content.Intent
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import io.github.arialblack.totalrecall.api.NewMemory
import io.github.arialblack.totalrecall.data.ThemeMode
import io.github.arialblack.totalrecall.share.ShareActivity
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

/** Tags you already have, to-dos and new collections while sharing; "+" for a link; the theme */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class OrganizeTest {
    @get:Rule val compose = createEmptyComposeRule()

    private val m = "org-" + UUID.randomUUID().toString().take(8)

    @Before fun setUp() {
        TestEnv.reset()
        TestEnv.signIn()
    }

    @After fun tearDown() = TestEnv.app.theme.set(ThemeMode.System)

    private fun shareText(text: String): ActivityScenario<ShareActivity> = ActivityScenario.launch(
        Intent(TestEnv.app, ShareActivity::class.java).setAction(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text),
    )

    private fun hideKeyboard() {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        repeat(3) {
            if (!device.executeShellCommand("dumpsys input_method").contains("mInputShown=true")) return
            device.pressBack()
            Thread.sleep(300)
            compose.waitForIdle()
        }
    }

    /** Taps Save on the open sheet and waits for it to go */
    private fun saveSheet() {
        compose.waitUntilAtLeastOneExists(hasTestTag("share-save") and isEnabled(), 15_000)
        hideKeyboard()
        compose.onNodeWithTag("share-save").performScrollTo().performClick()
        // Gone: no such node, or no screen at all when the sheet was the only one
        compose.waitUntil(10_000) {
            runCatching { compose.onAllNodes(hasText("Save to Total Recall")).fetchSemanticsNodes().isEmpty() }.getOrDefault(true)
        }
    }

    private fun tap(tag: String) {
        hideKeyboard()
        compose.onNodeWithTag(tag).performScrollTo().performClick()
    }

    @Test fun shareSuggestsYourTagsAndTakesATodo() {
        // A tag the user already has
        runBlocking { TestEnv.api.createMemory(NewMemory("note", title = "Tagged $m", text = "x", tags = listOf("lisbon-$m"))) }
        shareText("A film to see $m").use {
            compose.waitUntilAtLeastOneExists(hasText("Save to Total Recall"), 10_000)
            compose.onNodeWithTag("share-tags").performTextInput("lisb")
            val suggestion = hasTestTag("tag-suggestion") and hasText("#lisbon-$m")
            compose.waitUntilAtLeastOneExists(suggestion, 10_000)
            hideKeyboard()
            compose.onNode(suggestion).performScrollTo().performClick()
            // Picked: a chip, and the field is empty again
            compose.waitUntilAtLeastOneExists(hasContentDescription("Remove #lisbon-$m"), 5_000)
            tap("todo-watch")
            saveSheet()
        }
        val memory = TestEnv.waitForMemory { it.title.contains(m) && it.title != "Tagged $m" }
        assertEquals(listOf("lisbon-$m"), memory.tags)
        assertEquals("watch", memory.todo?.verb)
    }

    @Test fun shareMakesANewCollection() {
        shareText("Hotel idea $m").use {
            compose.waitUntilAtLeastOneExists(hasTestTag("new-collection"), 10_000)
            tap("new-collection")
            compose.waitUntilAtLeastOneExists(hasTestTag("collection-name"), 5_000)
            compose.onNodeWithTag("collection-name").performTextInput("Trip $m")
            compose.onNodeWithContentDescription("Emoji ✈️").performScrollTo().performClick()
            compose.onNodeWithTag("create-collection").performClick()
            // Listed on the sheet, already picked
            compose.waitUntilAtLeastOneExists(hasText("✈️ Trip $m"), 10_000)
            saveSheet()
        }
        val made = runBlocking { TestEnv.api.collections() }.single { it.name == "Trip $m" }
        assertEquals("✈️", made.emoji)
        val memory = TestEnv.waitForMemory { it.title.contains("Hotel idea $m") || it.excerpt?.contains("Hotel idea $m") == true }
        assertEquals(listOf(made.id), memory.collectionIds)
    }

    @Test fun theCollectionsTabMakesOne() {
        ActivityScenario.launch(MainActivity::class.java).use {
            compose.waitUntilAtLeastOneExists(hasText("Collections"), 15_000)
            compose.onNodeWithText("Collections").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("new-collection"), 10_000)
            compose.onNodeWithTag("new-collection").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("collection-name"), 5_000)
            compose.onNodeWithTag("collection-name").performTextInput("Recipes $m")
            compose.onNodeWithContentDescription("Emoji 🍳").performScrollTo().performClick()
            compose.onNodeWithTag("create-collection").performClick()
            compose.waitUntil(15_000) {
                runCatching { compose.onNodeWithTag("collections").performScrollToNode(hasText("Recipes $m", substring = true)) }.isSuccess
            }
        }
        assertEquals("🍳", runBlocking { TestEnv.api.collections() }.single { it.name == "Recipes $m" }.emoji)
    }

    @Test fun plusSavesALink() {
        ActivityScenario.launch(MainActivity::class.java).use {
            compose.waitUntilAtLeastOneExists(hasTestTag("new"), 15_000)
            compose.onNodeWithTag("new").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("new-link"), 5_000)
            compose.onNodeWithTag("new-link").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("link-address"), 5_000)
            compose.onNodeWithTag("link-address").performTextInput("example.com/?from=$m")
            compose.onNodeWithTag("link-next").performClick()
            // The share sheet, as from a browser
            compose.waitUntilAtLeastOneExists(hasText("Save to Total Recall"), 10_000)
            compose.waitUntilAtLeastOneExists(hasText("example.com", substring = true), 10_000)
            saveSheet()
        }
        val memory = TestEnv.waitForMemory { it.url == "https://example.com/?from=$m" }
        assertEquals("link", memory.kind)
    }

    /** The middle of the screen's right edge: the background, whatever the screen shows */
    private fun backgroundLuminance(): Float {
        compose.waitForIdle()
        val image = compose.onRoot().captureToImage().toPixelMap()
        return image[image.width - 3, image.height * 3 / 5].luminance()
    }

    @Test fun theThemeSwitches() {
        ActivityScenario.launch(MainActivity::class.java).use {
            compose.waitUntilAtLeastOneExists(hasContentDescription("Settings"), 15_000)
            compose.onNodeWithContentDescription("Settings").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("theme-dark"), 10_000)
            compose.onNodeWithTag("theme-dark").performScrollTo().performClick()
            compose.waitUntil(5_000) { backgroundLuminance() < 0.2f }
            assertEquals(ThemeMode.Dark, TestEnv.app.theme.mode.value)
            compose.onNodeWithTag("theme-light").performClick()
            compose.waitUntil(5_000) { backgroundLuminance() > 0.8f }
        }
        // Kept for the next start
        ActivityScenario.launch(MainActivity::class.java).use {
            compose.waitUntilAtLeastOneExists(hasContentDescription("Settings"), 15_000)
            assertTrue(backgroundLuminance() > 0.8f)
            assertEquals(ThemeMode.Light, TestEnv.app.theme.mode.value)
        }
    }
}
