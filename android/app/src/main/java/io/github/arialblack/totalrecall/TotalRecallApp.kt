package io.github.arialblack.totalrecall

import android.app.Application
import io.github.arialblack.totalrecall.auth.BrowserSignIn
import io.github.arialblack.totalrecall.data.SessionStore

/** The app's single instances (no DI framework: the app is small) */
class TotalRecallApp : Application() {
    val sessions by lazy { SessionStore(this) }
    val browserSignIn by lazy { BrowserSignIn(this) }
}
