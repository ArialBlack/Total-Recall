package io.github.arialblack.totalrecall

import android.content.Intent
import android.webkit.WebView
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.api.Memory
import io.github.arialblack.totalrecall.api.NewMemory
import io.github.arialblack.totalrecall.share.Notifications
import io.github.arialblack.totalrecall.ui.edit.currentEditorView
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Editing a memory's fields and text, a new note, deleting */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class EditingTest {
    @get:Rule val compose = createEmptyComposeRule()

    private val m = "edit-" + UUID.randomUUID().toString().take(8)
    private val title = "Edit me $m"
    private lateinit var id: String

    @Before fun setUp() {
        TestEnv.reset()
        TestEnv.signIn()
        id = runBlocking { TestEnv.api.createMemory(NewMemory("note", title = title, text = "First line $m", tags = listOf("old-$m"))).id }
    }

    private fun memory(): Memory = runBlocking { TestEnv.api.memory(id) }

    private fun openMemory(): ActivityScenario<MainActivity> =
        ActivityScenario.launch<MainActivity>(Intent(TestEnv.app, MainActivity::class.java).putExtra(Notifications.EXTRA_MEMORY_ID, id)).also {
            compose.waitUntilAtLeastOneExists(hasText(title), 15_000)
        }

    private fun waitFor(text: String, timeout: Long = 15_000) = compose.waitUntilAtLeastOneExists(hasText(text, substring = true), timeout)

    /**
     * The editor's WebView, once its page is ready. The editor hands it over itself: newer Compose
     * doesn't list an AndroidView's view among the children in the activity's view tree.
     */
    @Suppress("UnusedReceiverParameter")
    private fun ActivityScenario<MainActivity>.editor(): WebView {
        compose.waitUntilAtLeastOneExists(hasTestTag("editor"), 15_000)
        val until = System.currentTimeMillis() + 15_000
        while (System.currentTimeMillis() < until) {
            val view = currentEditorView?.get()
            if (view != null && js(view, "typeof tr") == "\"object\"") return view
            Thread.sleep(200)
        }
        error("The editor didn't open")
    }

    private fun js(view: WebView, script: String): String? {
        var result: String? = null
        val done = CountDownLatch(1)
        view.post { view.evaluateJavascript(script) { result = it; done.countDown() } }
        done.await(5, TimeUnit.SECONDS)
        return result
    }

    @Test fun fieldsAreSaved() {
        openMemory().use {
            compose.onNodeWithContentDescription("Edit").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("edit-title"), 10_000)
            compose.onNodeWithTag("edit-title").performTextClearance()
            compose.onNodeWithTag("edit-title").performTextInput("Edited $m")
            compose.onNodeWithTag("edit-note").performTextInput("Why: $m")
            compose.onNodeWithTag("edit-tag").performTextInput("#fresh-$m")
            compose.onNodeWithTag("edit-tag").performImeAction()
            compose.onNodeWithContentDescription("Remove #old-$m").performClick()
            compose.onNodeWithTag("edit-favorite").performClick()
            compose.onNodeWithTag("save").performClick()

            // Back on the memory, already changed
            waitFor("Why: $m")
            compose.onNodeWithText("Edited $m").assertExists()
            compose.waitUntilAtLeastOneExists(hasContentDescription("Remove from favorites"), 5_000)
        }
        val saved = memory()
        assertEquals("Edited $m", saved.title)
        assertEquals("Why: $m", saved.note)
        assertEquals(listOf("fresh-$m"), saved.tags)
        assertTrue(saved.favorite)
    }

    @Test fun leavingWithChangesAsksFirst() {
        openMemory().use {
            compose.onNodeWithContentDescription("Edit").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("edit-title"), 10_000)
            compose.onNodeWithTag("edit-title").performTextInput(" changed")
            compose.onNodeWithContentDescription("Close").performClick()
            waitFor("Discard changes?")
            compose.onNodeWithText("Discard").performClick()
            compose.waitUntilAtLeastOneExists(hasContentDescription("Add to favorites"), 10_000)
            // The star toggles right on the memory's page
            compose.onNodeWithContentDescription("Add to favorites").performClick()
            compose.waitUntilAtLeastOneExists(hasContentDescription("Remove from favorites"), 10_000)
        }
        assertEquals(title, memory().title)
        val until = System.currentTimeMillis() + 10_000
        while (!memory().favorite) {
            check(System.currentTimeMillis() < until) { "Favorite wasn't saved" }
            Thread.sleep(300)
        }
    }

    @Test fun theTextIsSavedAsHtml() {
        openMemory().use { scenario ->
            compose.onNodeWithText("Edit text").performClick()
            val view = scenario.editor()
            js(view, "document.getElementById('e').insertAdjacentHTML('beforeend', '<p>Added <b>$m</b></p>')")
            compose.onNodeWithTag("save").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("memory"), 10_000)
        }
        val content = memory().content.orEmpty()
        assertTrue(content, content.contains("First line $m"))
        assertTrue(content, Regex("Added <(b|strong)>$m</(b|strong)>").containsMatchIn(content))
    }

    @Test fun aNewNote() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            compose.waitUntilAtLeastOneExists(hasTestTag("new"), 15_000)
            compose.onNodeWithTag("new").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("new-note"), 5_000)
            compose.onNodeWithTag("new-note").performClick()
            val view = scenario.editor()
            // Nothing written: nothing saved
            compose.onNodeWithTag("save").performClick()
            waitFor("Write something first", 5_000)

            compose.onNodeWithTag("note-title").performTextInput("New note $m")
            js(view, "document.getElementById('e').innerHTML = '<p>Body $m</p>'")
            compose.onNodeWithTag("save").performClick()
            // The new note's page replaces the editor; back goes to the feed
            compose.waitUntilAtLeastOneExists(hasTestTag("memory"), 15_000)
            compose.onNodeWithText("New note $m").assertExists()
            compose.onNodeWithContentDescription("Back").performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("feed"), 10_000)
            waitFor("New note $m")
        }
        val made = TestEnv.waitForMemory { it.title == "New note $m" }
        assertEquals("note", made.kind)
        assertTrue(runBlocking { TestEnv.api.memory(made.id) }.content.orEmpty().contains("Body $m"))
    }

    @Test fun deleting() {
        ActivityScenario.launch(MainActivity::class.java).use {
            waitFor(title)
            compose.onNodeWithText(title).performClick()
            compose.waitUntilAtLeastOneExists(hasTestTag("memory"), 10_000)
            compose.onNodeWithContentDescription("More").performClick()
            compose.onNodeWithText("Delete").performClick()
            waitFor("Delete this memory?")
            compose.onNodeWithTag("confirm-delete").performClick()
            // Back on the feed, without it
            compose.waitUntilAtLeastOneExists(hasTestTag("feed"), 10_000)
            compose.waitUntil(10_000) { compose.onAllNodes(hasText(title)).fetchSemanticsNodes().isEmpty() }
        }
        try {
            memory()
            fail("The memory is still on the server")
        } catch (e: ApiException) {
            assertEquals(404, e.status)
        }
    }
}
