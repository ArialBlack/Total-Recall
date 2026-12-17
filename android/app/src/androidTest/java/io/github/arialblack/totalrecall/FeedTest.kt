package io.github.arialblack.totalrecall

import android.content.Intent
import android.graphics.Color
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import io.github.arialblack.totalrecall.api.NewMemory
import io.github.arialblack.totalrecall.api.UploadFile
import io.github.arialblack.totalrecall.share.Notifications
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID

/** The feed, its chips, a memory's page, a tag's feed, photos full screen, a file */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class FeedTest {
    @get:Rule val compose = createEmptyComposeRule()

    private val m = "feed-" + UUID.randomUUID().toString().take(8)
    private val noteTitle = "Feed note $m"
    private val photosTitle = "Feed photos $m"
    private val fileTitle = "Feed file $m"
    private lateinit var noteId: String

    @Before fun setUp() {
        TestEnv.reset()
        TestEnv.signIn()
        runBlocking {
            val dir = File(TestEnv.app.cacheDir, "feed-test").apply { mkdirs() }
            fun file(name: String, bytes: ByteArray) = File(dir, name).apply { writeBytes(bytes) }
            TestEnv.api.createMemory(
                NewMemory("file", title = fileTitle),
                listOf(UploadFile("report-$m.pdf", "application/pdf", file("report-$m.pdf", TestEnv.pdf("Report $m")))),
            )
            TestEnv.api.createMemory(
                NewMemory("image", title = photosTitle),
                listOf(Color.RED, Color.BLUE).mapIndexed { i, c -> UploadFile("p$i.png", "image/png", file("p$i.png", TestEnv.png(c, 80, 60))) },
            )
            noteId = TestEnv.api.createMemory(
                NewMemory("note", title = noteTitle, text = "Bread needs time. $m", note = "Why: $m", tags = listOf(m)),
            ).id
        }
    }

    private fun waitFor(text: String, timeout: Long = 15_000) = compose.waitUntilAtLeastOneExists(hasText(text, substring = true), timeout)

    /** Scrolls the feed to the card, trying again while the feed is still loading (an empty list has nothing to scroll to) */
    private fun card(title: String) =
        compose.waitUntil(15_000) { runCatching { compose.onNodeWithTag("feed").performScrollToNode(hasText(title)) }.isSuccess }

    @Test fun feedChipsMemoryAndTag() {
        ActivityScenario.launch(MainActivity::class.java).use {
            waitFor(noteTitle)
            card(photosTitle)
            card(fileTitle)

            // Notes only: the photos are gone
            compose.onNodeWithText("Notes ", substring = true).performClick()
            waitFor(noteTitle)
            compose.onNodeWithText(photosTitle).assertDoesNotExist()
            compose.onNodeWithText("All ", substring = true).performClick()
            card(photosTitle)

            // The note's page: its text fields, the tag
            card(noteTitle)
            compose.onNodeWithText(noteTitle).performClick()
            waitFor("Why: $m")
            compose.onNodeWithText("From the Android app", substring = true).assertExists()
            compose.onNodeWithText("#$m").performClick()

            // The tag's feed has the note and nothing else of ours
            compose.waitUntilAtLeastOneExists(hasTestTag("feed"), 10_000)
            waitFor(noteTitle)
            compose.onNodeWithText(photosTitle).assertDoesNotExist()
            compose.onNodeWithContentDescription("Back").performClick()
            waitFor("Why: $m")
            compose.onNodeWithContentDescription("Back").performClick()
            waitFor(photosTitle)
        }
    }

    @Test fun photosAndAFile() {
        ActivityScenario.launch(MainActivity::class.java).use {
            waitFor(photosTitle)
            card(photosTitle)
            compose.onNodeWithText(photosTitle).performClick()
            waitFor("1 / 2")
            // Full screen, swipe-able, closes
            compose.onNodeWithContentDescription("Photo 1").performClick()
            compose.waitUntilAtLeastOneExists(hasContentDescription("Close"), 5_000)
            compose.onNodeWithContentDescription("Close").performClick()
            compose.onNodeWithContentDescription("Back").performClick()

            card(fileTitle)
            compose.onNodeWithText(fileTitle).performClick()
            waitFor("report-$m.pdf")
            compose.onNodeWithText("Download").assertExists()
        }
    }

    @Test fun theSavedNotificationOpensTheMemory() {
        val intent = Intent(TestEnv.app, MainActivity::class.java).putExtra(Notifications.EXTRA_MEMORY_ID, noteId)
        ActivityScenario.launch<MainActivity>(intent).use {
            waitFor("Why: $m")
            compose.onNodeWithText(noteTitle).assertExists()
        }
    }

    @Test fun aRevokedTokenGoesBackToSignIn() {
        TestEnv.signIn("tr_" + "0".repeat(40))
        ActivityScenario.launch(MainActivity::class.java).use {
            waitFor("You were signed out — sign in again")
            compose.onNodeWithText("Use an API token").assertExists()
        }
    }
}
