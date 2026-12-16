package io.github.arialblack.totalrecall.ui.memory

import android.graphics.Color as AndroidColor
import android.net.Uri
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.viewinterop.AndroidView
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.owns
import okhttp3.Request
import java.io.IOException

/**
 * A memory's HTML (already sanitized by the server) in a WebView: no JavaScript, colors of the
 * app's theme, links open outside. The server's own files (photos in a note) go with the token.
 */
@Composable
fun HtmlView(session: Session, html: String, onLink: (Uri) -> Unit, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val page = page(html, text = colors.onSurface, muted = colors.onSurfaceVariant, accent = colors.primary, line = colors.outlineVariant, code = colors.surfaceContainerHigh)
    val link = rememberUpdatedState(onLink)
    AndroidView(
        modifier = modifier,
        factory = { context ->
            WebView(context).apply {
                layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                setBackgroundColor(AndroidColor.TRANSPARENT)
                isVerticalScrollBarEnabled = false
                settings.javaScriptEnabled = false
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.setSupportZoom(false)
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                        link.value(request.url)
                        return true
                    }

                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                        val url = request.url.toString()
                        if (!session.owns(url) || request.method != "GET") return null
                        return try {
                            val res = ApiClient.defaultHttp.newCall(
                                Request.Builder().url(url).header("Authorization", "Bearer ${session.token}").build(),
                            ).execute()
                            val type = res.header("Content-Type") ?: "application/octet-stream"
                            WebResourceResponse(
                                type.substringBefore(';').trim(),
                                null,
                                res.code,
                                res.message.ifBlank { "OK" },
                                emptyMap(),
                                res.body.byteStream(),
                            )
                        } catch (_: IOException) {
                            null
                        }
                    }
                }
            }
        },
        update = { view ->
            // Only a new page reloads (not every recomposition)
            if (view.tag != page) {
                view.tag = page
                view.loadDataWithBaseURL(session.server + "/", page, "text/html", "utf-8", null)
            }
        },
    )
}

private fun Color.css() = String.format("#%06X", 0xFFFFFF and toArgb())

private fun page(body: String, text: Color, muted: Color, accent: Color, line: Color, code: Color) = """
<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html,body{margin:0;padding:0;background:transparent;color:${text.css()};font:16px/1.6 sans-serif;overflow-wrap:anywhere}
a{color:${accent.css()}}
img,video{max-width:100%;height:auto;border-radius:12px}
h1,h2,h3,h4{line-height:1.3;margin:1.2em 0 .5em}
h1{font-size:1.4em}h2{font-size:1.25em}h3{font-size:1.1em}
p,ul,ol,blockquote,pre,table{margin:0 0 .9em}
blockquote{margin-left:0;padding-left:12px;border-left:3px solid ${line.css()};color:${muted.css()}}
pre,code{background:${code.css()};border-radius:6px;font-family:monospace;font-size:.9em}
pre{padding:10px;white-space:pre-wrap}
code{padding:1px 4px}
table{border-collapse:collapse;display:block;overflow-x:auto;max-width:100%}
td,th{border:1px solid ${line.css()};padding:4px 8px}
hr{border:0;border-top:1px solid ${line.css()}}
body>:first-child{margin-top:0}body>:last-child{margin-bottom:0}
</style></head><body>$body</body></html>
""".trimIndent()
