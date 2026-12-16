package io.github.arialblack.totalrecall.ui

import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.widget.Toast
import androidx.browser.customtabs.CustomTabsIntent
import io.github.arialblack.totalrecall.data.Session

/** A web page in a Custom Tab (the browser's own, with its sign-ins); any other link to its app */
fun openLink(context: Context, uri: Uri) {
    try {
        if (uri.scheme == "http" || uri.scheme == "https") {
            CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(context, uri)
        } else {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(context, "No app on this phone can open this link", Toast.LENGTH_SHORT).show()
    }
}

/** A link inside the archive (the website's /m/:id) → that memory's id */
fun Session.memoryIdOf(uri: Uri): String? {
    if (!owns(uri.toString())) return null
    val segments = uri.pathSegments
    return if (segments.size == 2 && segments[0] == "m") segments[1] else null
}

/**
 * A memory's file into Downloads, with the token (Android's download manager: progress in the
 * notifications, a tap there opens it).
 */
fun download(context: Context, session: Session, fileUrl: String, name: String) {
    val request = DownloadManager.Request(Uri.parse(session.resolve(fileUrl) + "?download"))
        .addRequestHeader("Authorization", "Bearer ${session.token}")
        .setTitle(name)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
    // Android 10+ writes to Downloads without a permission; before that, into the app's own folder
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
    } else {
        request.setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, name)
    }
    try {
        context.getSystemService(DownloadManager::class.java).enqueue(request)
        Toast.makeText(context, "Downloading $name…", Toast.LENGTH_SHORT).show()
    } catch (e: IllegalArgumentException) {
        Toast.makeText(context, "Couldn’t download: ${e.message}", Toast.LENGTH_SHORT).show()
    }
}
