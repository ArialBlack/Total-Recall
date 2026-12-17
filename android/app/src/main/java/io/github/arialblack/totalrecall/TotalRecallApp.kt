package io.github.arialblack.totalrecall

import android.app.Application
import io.github.arialblack.totalrecall.auth.BrowserSignIn
import io.github.arialblack.totalrecall.data.SessionStore
import io.github.arialblack.totalrecall.data.ThemePrefs
import io.github.arialblack.totalrecall.share.Notifications
import io.github.arialblack.totalrecall.share.Outbox

/** The app's single instances (no DI framework: the app is small) */
class TotalRecallApp : Application() {
    val sessions by lazy { SessionStore(this) }
    val browserSignIn by lazy { BrowserSignIn(this) }
    val outbox by lazy { Outbox(this) }
    val theme by lazy { ThemePrefs(this) }

    override fun onCreate() {
        super.onCreate()
        Notifications.createChannels(this)
    }
}
