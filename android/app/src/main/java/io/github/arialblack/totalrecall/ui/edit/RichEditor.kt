package io.github.arialblack.totalrecall.ui.edit

import android.annotation.SuppressLint
import android.graphics.Color as AndroidColor
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.annotation.VisibleForTesting
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.FormatListBulleted
import androidx.compose.material.icons.outlined.FormatBold
import androidx.compose.material.icons.outlined.FormatItalic
import androidx.compose.material.icons.outlined.FormatQuote
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.Title
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.owns
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Request
import java.io.IOException
import java.lang.ref.WeakReference
import java.security.SecureRandom
import kotlin.coroutines.resume

/** The editor's page has its own origin: nothing of the server's site runs here */
private const val ORIGIN = "https://editor.totalrecall.invalid"

/** The editor's WebView, for instrumented tests: Compose doesn't always show it in the view tree */
@VisibleForTesting
internal var currentEditorView: WeakReference<WebView>? = null

/** Talks to the editor page: formatting, the HTML out, whether anything changed */
class EditorController {
    internal var view: WebView? = null

    /** The HTML as the page first had it (after the browser's own tidying) */
    internal var baseline: String? = null

    fun command(name: String, value: String? = null) {
        view?.evaluateJavascript("tr.cmd(${Json.encodeToString(JsonPrimitive(name))}, ${Json.encodeToString(JsonPrimitive(value))})", null)
    }

    suspend fun html(): String = suspendCancellableCoroutine { cont ->
        val v = view
        if (v == null) {
            cont.resume("")
            return@suspendCancellableCoroutine
        }
        v.evaluateJavascript("tr.html()") { result ->
            // The result comes JSON-encoded ("…" or null)
            val text = try {
                Json.parseToJsonElement(result ?: "null").jsonPrimitive.contentOrNull
            } catch (_: IllegalArgumentException) {
                null
            }
            cont.resume(text.orEmpty())
        }
    }

    suspend fun changed(): Boolean = baseline != null && html() != baseline

    /** Nothing but whitespace and empty paragraphs */
    suspend fun isEmpty(): Boolean = html().replace(Regex("<br\\s*/?>|<p>\\s*</p>|<div>\\s*</div>|&nbsp;|\\s"), "").isEmpty()
}

/**
 * A memory's text, editable: the HTML stays as it is (tables, pictures), formatting goes through
 * the browser's editing commands, as on the website. The server sanitizes whatever is saved.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun RichEditor(session: Session, html: String, controller: EditorController, placeholder: String, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val page = remember(html) {
        editorPage(html, placeholder, text = colors.onSurface, muted = colors.onSurfaceVariant, accent = colors.primary, line = colors.outlineVariant, code = colors.surfaceContainerHigh)
    }
    AndroidView(
        modifier = modifier,
        factory = { context ->
            WebView(context).apply {
                layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                setBackgroundColor(AndroidColor.TRANSPARENT)
                // Only for the editor's own script: the page's Content-Security-Policy runs nothing else
                settings.javaScriptEnabled = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                webViewClient = object : WebViewClient() {
                    // Links in the text aren't followed while editing
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

                    override fun onPageFinished(view: WebView, url: String?) {
                        view.evaluateJavascript("tr.html()") { result ->
                            controller.baseline = try {
                                Json.parseToJsonElement(result ?: "null").jsonPrimitive.contentOrNull
                            } catch (_: IllegalArgumentException) {
                                null
                            }.orEmpty()
                        }
                    }

                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                        val url = request.url.toString()
                        // The server's pictures (relative paths resolve against the editor's origin)
                        val target = when {
                            url.startsWith("$ORIGIN/") -> session.server + url.removePrefix(ORIGIN)
                            session.owns(url) -> url
                            else -> return null
                        }
                        return try {
                            val res = ApiClient.defaultHttp.newCall(Request.Builder().url(target).header("Authorization", "Bearer ${session.token}").build()).execute()
                            WebResourceResponse((res.header("Content-Type") ?: "application/octet-stream").substringBefore(';').trim(), null, res.code, res.message.ifBlank { "OK" }, emptyMap(), res.body.byteStream())
                        } catch (_: IOException) {
                            null
                        }
                    }
                }
                controller.view = this
                currentEditorView = WeakReference(this)
            }
        },
        update = { view ->
            if (view.tag != page) {
                view.tag = page
                controller.baseline = null
                view.loadDataWithBaseURL("$ORIGIN/", page, "text/html", "utf-8", null)
            }
        },
        onRelease = { view ->
            controller.view = null
            if (currentEditorView?.get() === view) currentEditorView = null
        },
    )
}

private data class Tool(val label: String, val icon: ImageVector, val command: String, val value: String? = null)

/** The website's EDITOR_TOOLS */
private val TOOLS = listOf(
    Tool("Bold", Icons.Outlined.FormatBold, "bold"),
    Tool("Italic", Icons.Outlined.FormatItalic, "italic"),
    Tool("Heading", Icons.Outlined.Title, "formatBlock", "<h2>"),
    Tool("List", Icons.AutoMirrored.Outlined.FormatListBulleted, "insertUnorderedList"),
    Tool("Link", Icons.Outlined.Link, "createLink"),
    Tool("Quote", Icons.Outlined.FormatQuote, "formatBlock", "<blockquote>"),
)

@Composable
fun EditorToolbar(controller: EditorController, modifier: Modifier = Modifier) {
    var linkDialog by remember { mutableStateOf(false) }
    Row(modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 4.dp)) {
        TOOLS.forEach { tool ->
            IconButton(onClick = { if (tool.command == "createLink") linkDialog = true else controller.command(tool.command, tool.value) }) {
                Icon(tool.icon, contentDescription = tool.label)
            }
        }
    }
    if (linkDialog) LinkDialog(onDismiss = { linkDialog = false }, onLink = { url ->
        linkDialog = false
        controller.command("createLink", url)
    })
}

@Composable
private fun LinkDialog(onDismiss: () -> Unit, onLink: (String) -> Unit) {
    var address by remember { mutableStateOf("") }
    val url = linkOf(address)
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Link address") },
        text = {
            OutlinedTextField(
                value = address,
                onValueChange = { address = it },
                placeholder = { Text("example.com/page") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false),
            )
        },
        confirmButton = { TextButton(onClick = { url?.let(onLink) }, enabled = url != null) { Text("Add link") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

/** "example.com" → "https://example.com"; only web and mail links */
fun linkOf(text: String): String? {
    val t = text.trim()
    if (t.isEmpty() || t.any { it.isWhitespace() }) return null
    val scheme = Regex("^([a-zA-Z][a-zA-Z0-9+.-]*):").find(t)?.groupValues?.get(1)?.lowercase()
    // "localhost:3000" has no scheme: a word before ":" followed by digits is a port
    if (scheme == null || Regex("^[^:/]+:\\d").containsMatchIn(t)) return "https://$t"
    return t.takeIf { scheme == "http" || scheme == "https" || scheme == "mailto" }
}

private fun Color.css() = String.format("#%06X", 0xFFFFFF and toArgb())

private fun nonce(): String = ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }

private fun editorPage(body: String, placeholder: String, text: Color, muted: Color, accent: Color, line: Color, code: Color): String {
    val n = nonce()
    val hint = Json.encodeToString(JsonPrimitive(placeholder))
    return """
<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src * data: blob:; style-src 'unsafe-inline'; script-src 'nonce-$n'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html,body{margin:0;padding:0;background:transparent;color:${text.css()};font:17px/1.6 sans-serif;overflow-wrap:anywhere}
#e{min-height:60vh;padding:16px;outline:none}
#e:empty:before{content:attr(data-hint);color:${muted.css()}}
a{color:${accent.css()}}
img,video{max-width:100%;height:auto;border-radius:12px}
h1,h2,h3{line-height:1.3;margin:1em 0 .4em}h2{font-size:1.25em}
p,ul,ol,blockquote,pre,table{margin:0 0 .8em}
blockquote{margin-left:0;padding-left:12px;border-left:3px solid ${line.css()};color:${muted.css()}}
pre,code{background:${code.css()};border-radius:6px;font-family:monospace;font-size:.9em}
pre{padding:10px;white-space:pre-wrap}
table{border-collapse:collapse;display:block;overflow-x:auto}td,th{border:1px solid ${line.css()};padding:4px 8px}
</style></head><body><div id="e" contenteditable="true"></div>
<template id="initial">$body</template>
<script nonce="$n">
(function(){
  var e=document.getElementById('e'), saved=null;
  e.setAttribute('data-hint', $hint);
  e.innerHTML=document.getElementById('initial').innerHTML;
  document.execCommand('defaultParagraphSeparator', false, 'p');
  document.addEventListener('selectionchange', function(){
    var s=getSelection();
    if(s.rangeCount && e.contains(s.anchorNode)) saved=s.getRangeAt(0).cloneRange();
  });
  window.tr={
    cmd:function(c,v){
      e.focus();
      if(saved){var s=getSelection(); s.removeAllRanges(); s.addRange(saved);}
      document.execCommand(c,false,v);
    },
    html:function(){return e.innerHTML;}
  };
})();
</script></body></html>
""".trimIndent()
}
