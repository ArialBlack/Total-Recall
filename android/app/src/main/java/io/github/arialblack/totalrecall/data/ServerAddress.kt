package io.github.arialblack.totalrecall.data

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** The Total Recall server's address as people type it: "recall.example.com", "http://192.168.1.5:3000/" */
object ServerAddress {
    /** "https://recall.example.com" (no trailing slash), or null when it isn't an http(s) address */
    fun normalize(input: String): String? {
        val text = input.trim()
        if (text.isEmpty() || text.any { it.isWhitespace() }) return null
        val withScheme = if (Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://").containsMatchIn(text)) text else "https://$text"
        val url = withScheme.toHttpUrlOrNull() ?: return null
        if (url.host.isEmpty()) return null
        val path = url.encodedPath.trimEnd('/')
        val port = if (url.port == defaultPort(url.scheme)) "" else ":${url.port}"
        return "${url.scheme}://${url.host}$port$path"
    }

    /** Plain http: the token would travel unencrypted */
    fun isInsecure(address: String) = address.startsWith("http://")

    private fun defaultPort(scheme: String) = if (scheme == "https") 443 else 80
}
