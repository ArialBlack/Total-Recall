package io.github.arialblack.totalrecall

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.api.ApiException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** The server's address, an API token, settings, signing out (the browser sign-in is checked by hand) */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class SignInTest {
    @get:Rule val compose = createEmptyComposeRule()

    @Before fun setUp() = TestEnv.reset()

    @Test fun addressThenTokenThenSignOut() {
        TestEnv.forgetServer()
        ActivityScenario.launch(MainActivity::class.java).use {
            // A wrong address says so and stays on the address step
            compose.onNodeWithTag("address-field").performTextInput("localhost:1")
            compose.onNodeWithText("Continue").performClick()
            compose.waitUntilAtLeastOneExists(hasText("reach the server", substring = true), 15_000)

            compose.onNodeWithTag("address-field").performTextClearance()
            compose.onNodeWithTag("address-field").performTextInput(TestEnv.server)
            compose.onNodeWithText("Continue").performClick()
            compose.waitUntilAtLeastOneExists(hasText("Use an API token"), 15_000)
            compose.onNodeWithText(TestEnv.server).assertExists()

            // Not a token at all, then the real one
            compose.onNodeWithText("Use an API token").performClick()
            compose.onNodeWithTag("token-field").performTextInput("nope")
            compose.onNodeWithTag("token-sign-in").performClick()
            compose.waitUntilAtLeastOneExists(hasText("A token starts with tr_", substring = true), 5_000)
            compose.onNodeWithTag("token-field").performTextClearance()
            compose.onNodeWithTag("token-field").performTextInput(TestEnv.signOutToken)
            compose.onNodeWithTag("token-sign-in").performClick()
            compose.waitUntilAtLeastOneExists(hasContentDescription("Settings"), 15_000)
        }

        // Still signed in after the app is closed and opened again
        ActivityScenario.launch(MainActivity::class.java).use {
            compose.waitUntilAtLeastOneExists(hasContentDescription("Settings"), 10_000)
            compose.onNodeWithContentDescription("Settings").performClick()
            compose.onNodeWithText(TestEnv.server).assertExists()
            compose.onNodeWithText(TestEnv.email).assertExists()
            compose.onNodeWithText("Sign out").performClick()
            compose.onNodeWithTag("confirm-sign-out").performClick()
            // Back at sign-in, the server is remembered
            compose.waitUntilAtLeastOneExists(hasText("Use an API token"), 15_000)
            compose.onNodeWithText(TestEnv.server).assertExists()
        }

        assertNull(runBlocking { TestEnv.app.sessions.current() })
        // The phone's token is revoked on the server
        try {
            runBlocking { ApiClient(TestEnv.server, TestEnv.signOutToken).me() }
            fail("The token still works after signing out")
        } catch (e: ApiException) {
            assertEquals(401, e.status)
        }
    }

    @Test fun aRevokedTokenIsRefused() {
        ActivityScenario.launch(MainActivity::class.java).use {
            compose.waitUntilAtLeastOneExists(hasText("Use an API token"), 10_000)
            compose.onNodeWithText("Use an API token").performClick()
            compose.onNodeWithTag("token-field").performTextInput("tr_" + "0".repeat(40))
            compose.onNodeWithTag("token-sign-in").performClick()
            compose.waitUntilAtLeastOneExists(hasText("This token is wrong or revoked"), 15_000)
            compose.onNodeWithContentDescription("Settings").assertDoesNotExist()
        }
    }
}
