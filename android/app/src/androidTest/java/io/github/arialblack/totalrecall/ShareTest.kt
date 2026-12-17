package io.github.arialblack.totalrecall

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import io.github.arialblack.totalrecall.share.ShareActivity
import io.github.arialblack.totalrecall.share.UploadWorker
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

/** "Share → Total Recall" from another app: the sheet, the outbox, the upload in the background */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class ShareTest {
    @get:Rule val compose = createEmptyComposeRule()

    @Before fun setUp() = TestEnv.reset()

    private fun marker() = "android-" + UUID.randomUUID().toString().take(8)

    private fun share(intent: Intent): ActivityScenario<ShareActivity> =
        ActivityScenario.launch(intent.setClass(TestEnv.app, ShareActivity::class.java))

    private fun text(text: String, subject: String? = null) = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
        subject?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
    }

    private fun files(mime: String, uris: List<Uri>) =
        (if (uris.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
        else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))).apply {
            type = mime
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

    /** Back closes the keyboard when it is up (and only then: otherwise it would close the sheet) */
    private fun hideKeyboard() {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        repeat(3) {
            if (!device.executeShellCommand("dumpsys input_method").contains("mInputShown=true")) return
            device.pressBack()
            Thread.sleep(300)
            compose.waitForIdle()
        }
    }

    /** Types a note and tags, taps Save, and waits for the sheet to close */
    private fun ActivityScenario<ShareActivity>.saveWith(note: String? = null, tags: String? = null) {
        compose.waitUntilAtLeastOneExists(hasText("Save to Total Recall"), 10_000)
        note?.let { compose.onNodeWithTag("share-note").performTextInput(it) }
        tags?.let { compose.onNodeWithTag("share-tags").performTextInput(it) }
        // Save is off until what was shared has been read (a link's page, the files)
        compose.waitUntilAtLeastOneExists(hasTestTag("share-save") and isEnabled(), 15_000)
        // The keyboard would cover Save, and the tap would land on the keyboard
        hideKeyboard()
        compose.onNodeWithTag("share-save").performScrollTo().performClick()
        // Lets the composition's effects run: one of them closes the sheet once the memory is in the outbox
        compose.waitForIdle()
        val until = System.currentTimeMillis() + 10_000
        while (state != Lifecycle.State.DESTROYED) {
            check(System.currentTimeMillis() < until) { "The sheet didn't close after Save" }
            compose.waitForIdle()
            Thread.sleep(100)
        }
    }

    @Test fun aNoteWithANoteAndTags() {
        TestEnv.signIn()
        val m = marker()
        share(text("Shopping thoughts $m: the blue one was better")).use { it.saveWith(note = "Why: $m", tags = "android, $m") }
        val memory = TestEnv.waitForMemory { it.note?.contains("Why: $m") == true }
        assertEquals("note", memory.kind)
        assertEquals("android", memory.source)
        assertTrue(memory.tags.toString(), memory.tags.containsAll(listOf("android", m)))
    }

    @Test fun aLinkFromTheBrowser() {
        TestEnv.signIn()
        val m = marker()
        val url = "https://example.com/?from=$m"
        share(text(url, subject = "Example page $m")).use {
            compose.waitUntilAtLeastOneExists(hasText("example.com", substring = true), 10_000)
            it.saveWith()
        }
        val memory = TestEnv.waitForMemory { it.url == url }
        assertEquals("link", memory.kind)
        assertEquals("android", memory.source)
    }

    @Test fun threePhotosAreOneMemory() {
        TestEnv.signIn()
        val m = marker()
        val uris = listOf(Color.RED, Color.GREEN, Color.BLUE).mapIndexed { i, c -> TestEnv.shareFile("$m-$i.png", TestEnv.png(c)) }
        share(files("image/png", uris)).use { it.saveWith(note = "Photos $m") }
        val memory = TestEnv.waitForMemory(60_000) { it.note == "Photos $m" }
        assertEquals("image", memory.kind)
        assertEquals("android", memory.source)
        assertEquals(3, memory.images.size)
    }

    @Test fun aPdf() {
        TestEnv.signIn()
        val m = marker()
        val uri = TestEnv.shareFile("report-$m.pdf", TestEnv.pdf("Quarterly report $m"))
        share(files("application/pdf", listOf(uri))).use {
            compose.waitUntilAtLeastOneExists(hasText("report-$m.pdf"), 10_000)
            it.saveWith()
        }
        val memory = TestEnv.waitForMemory(60_000) { it.fileName == "report-$m.pdf" }
        assertEquals("file", memory.kind)
        assertEquals("android", memory.source)
    }

    @Test fun tooManyPhotosSaySo() {
        TestEnv.signIn()
        val uris = (1..21).map { TestEnv.shareFile("many-$it.png", TestEnv.png()) }
        share(files("image/png", uris)).use {
            compose.waitUntilAtLeastOneExists(hasText("Up to 20 photos at a time", substring = true), 10_000)
            compose.onNodeWithTag("share-save").assertDoesNotExist()
            compose.onNodeWithText("Close").performClick()
        }
        assertEquals(0, TestEnv.app.outbox.count())
    }

    @Test fun signedOutItWaitsForSignIn() {
        val m = marker()
        share(text("Offline idea $m")).use {
            compose.waitUntilAtLeastOneExists(hasText("Open Total Recall to sign in"), 10_000)
            it.saveWith()
        }
        assertEquals(1, TestEnv.app.outbox.count())
        // Signing in sends what was waiting
        TestEnv.signIn()
        UploadWorker.enqueue(TestEnv.app)
        val memory = TestEnv.waitForMemory { it.title.contains(m) || it.excerpt?.contains(m) == true }
        assertEquals("android", memory.source)
        val until = System.currentTimeMillis() + 10_000
        while (TestEnv.app.outbox.count() > 0) {
            check(System.currentTimeMillis() < until) { "The outbox wasn't emptied" }
            Thread.sleep(200)
        }
    }
}
