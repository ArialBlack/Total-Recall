package io.github.arialblack.totalrecall.auth

import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.edit
import androidx.core.net.toUri
import okhttp3.HttpUrl.Companion.toHttpUrl

/**
 * Sign-in through the browser: the app opens the server's /connect page in a Custom Tab, the person
 * signs in there (Google, email and password) and confirms; the server sends the browser to
 * totalrecall://auth?code=…&state=… and the app trades the code for its token.
 * The request waits in SharedPreferences: Android may stop the app while the browser is open.
 */
class BrowserSignIn(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("browser-sign-in", Context.MODE_PRIVATE)

    data class Pending(val server: String, val verifier: String, val state: String)

    /** What came back from the browser */
    sealed interface Result {
        data class Code(val pending: Pending, val code: String) : Result
        data object Cancelled : Result
        data class Failed(val message: String) : Result
    }

    companion object {
        const val SCHEME = "totalrecall"
        const val HOST = "auth"
        private const val MAX_AGE_MS = 15 * 60_000L

        /** The /connect address for a request */
        fun connectUrl(server: String, pkce: Pkce, device: String): String =
            "$server/connect".toHttpUrl().newBuilder()
                .addQueryParameter("client", "android")
                .addQueryParameter("device", device)
                .addQueryParameter("state", pkce.state)
                .addQueryParameter("challenge", pkce.challenge)
                .build()
                .toString()

        fun isRedirect(uri: Uri?) = uri?.scheme == SCHEME && uri.host == HOST

        /** The phone's name as its owner set it ("Pixel 8"), or the model */
        fun deviceName(context: Context): String {
            val own = runCatching { Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME) }.getOrNull()
            return own?.takeIf { it.isNotBlank() } ?: Build.MODEL ?: "phone"
        }
    }

    /** Remembers the request and opens the browser */
    fun start(context: Context, server: String) {
        val pkce = Pkce.create()
        prefs.edit {
            putString("server", server)
            putString("verifier", pkce.verifier)
            putString("state", pkce.state)
            putLong("at", System.currentTimeMillis())
        }
        CustomTabsIntent.Builder().setShowTitle(true).build()
            .launchUrl(context, connectUrl(server, pkce, deviceName(context)).toUri())
    }

    /** The browser's redirect, checked against the waiting request (which is used up) */
    fun finish(uri: Uri): Result {
        val pending = prefs.getString("state", null)?.let { state ->
            Pending(prefs.getString("server", null) ?: return@let null, prefs.getString("verifier", null) ?: return@let null, state)
        }
        val fresh = System.currentTimeMillis() - prefs.getLong("at", 0) < MAX_AGE_MS
        prefs.edit { clear() }
        if (pending == null || !fresh || uri.getQueryParameter("state") != pending.state) {
            return Result.Failed("This sign-in is out of date — press “Sign in” again")
        }
        if (uri.getQueryParameter("error") == "access_denied") return Result.Cancelled
        val code = uri.getQueryParameter("code") ?: return Result.Failed("The server didn’t send a sign-in code — try again")
        return Result.Code(pending, code)
    }
}
