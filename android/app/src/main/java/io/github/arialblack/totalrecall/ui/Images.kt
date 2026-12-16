package io.github.arialblack.totalrecall.ui

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import coil3.SingletonImageLoader
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import coil3.request.crossfade
import io.github.arialblack.totalrecall.data.Session

/** A path on the server (/api/v1/assets/…) becomes a full address; other addresses stay as they are */
fun Session.resolve(src: String): String = if (src.startsWith("/")) server + src else src

/** Only our own server gets the token, never a page's image on another site */
fun Session.owns(url: String): Boolean = url.startsWith("$server/")

/** What Coil loads: the server's files with the token, others without */
@Composable
fun rememberImage(session: Session, src: String?): ImageRequest? {
    val context = LocalContext.current
    return remember(session, src) { src?.let { imageRequest(context, session, it) } }
}

fun imageRequest(context: Context, session: Session, src: String): ImageRequest {
    val url = session.resolve(src)
    return ImageRequest.Builder(context).data(url).crossfade(true).apply {
        if (session.owns(url)) httpHeaders(NetworkHeaders.Builder().set("Authorization", "Bearer ${session.token}").build())
    }.build()
}

/** After signing out nothing of the account stays in the image caches */
fun clearImageCaches(context: Context) {
    val loader = SingletonImageLoader.get(context)
    loader.memoryCache?.clear()
    loader.diskCache?.clear()
}
