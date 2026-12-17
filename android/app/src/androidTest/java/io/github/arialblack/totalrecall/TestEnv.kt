package io.github.arialblack.totalrecall

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import androidx.core.content.FileProvider
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.WorkManager
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.api.ApiException
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import java.io.File

/**
 * What android/scripts/device-test.sh passes in: the server (through adb reverse), a throwaway
 * user's email and two tokens (one gets revoked by the sign-out test).
 */
object TestEnv {
    private val args get() = InstrumentationRegistry.getArguments()
    val server: String get() = args.getString("server") ?: "http://localhost:3000"
    val token: String get() = args.getString("token") ?: error("Run through android/scripts/device-test.sh: no token")
    val signOutToken: String get() = args.getString("signOutToken") ?: error("No signOutToken")
    val email: String get() = args.getString("email") ?: error("No email")

    val app get() = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as TotalRecallApp
    val api get() = ApiClient(server, token)

    /** Signed out, no outbox, no queued uploads: every test starts the same */
    fun reset() = runBlocking {
        WorkManager.getInstance(app).cancelAllWork().result.get()
        app.outbox.items().forEach { app.outbox.remove(it.id) }
        app.sessions.clear()
        app.sessions.rememberServer(server)
        // Android 13+ asks for notifications on the first share: answer it here, not in a system dialog
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            InstrumentationRegistry.getInstrumentation().uiAutomation.grantRuntimePermission(app.packageName, android.Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    /** No server remembered either: the app starts at the address field */
    fun forgetServer() = runBlocking { app.sessions.forgetServer() }

    fun signIn(tokenValue: String = token) = runBlocking { app.sessions.save(server, tokenValue, email, "Android Tester") }

    @Serializable
    data class Item(
        val id: String,
        val title: String = "",
        val excerpt: String? = null,
        val kind: String,
        val source: String? = null,
        val note: String? = null,
        val url: String? = null,
        val fileName: String? = null,
        val tags: List<String> = emptyList(),
        val images: List<Image> = emptyList(),
        val collectionIds: List<String> = emptyList(),
        val todo: Todo? = null,
    )

    @Serializable
    data class Image(val src: String = "")

    @Serializable
    data class Todo(val verb: String)

    @Serializable
    private data class Page(val items: List<Item>)

    /**
     * The user's memories. The app and the tests share one token, and the server allows a token
     * 120 requests a minute: on "too many" this waits and asks again.
     */
    fun memories(): List<Item> = runBlocking {
        var attempt = 0
        var items: List<Item>? = null
        while (items == null) {
            try {
                items = api.get("/api/v1/memories?limit=100", Page.serializer()).items
            } catch (e: ApiException) {
                if (e.status != 429 || ++attempt > 6) throw e
                delay(10_000)
            }
        }
        items
    }

    /** Waits until the server has a memory that matches (the upload runs in the background) */
    fun waitForMemory(timeoutMs: Long = 30_000, match: (Item) -> Boolean): Item = runBlocking {
        val until = System.currentTimeMillis() + timeoutMs
        var found = memories().firstOrNull(match)
        while (found == null) {
            if (System.currentTimeMillis() > until) error("No such memory on the server after ${timeoutMs / 1000}s")
            // Not too often: each look is a request against the token's limit
            delay(1_500)
            found = memories().firstOrNull(match)
        }
        found
    }

    /** A file in the cache, shared as content:// (FileProvider of the debug build) */
    fun shareFile(name: String, bytes: ByteArray): Uri {
        val dir = File(app.cacheDir, "test-share").apply { mkdirs() }
        val file = File(dir, name).apply { writeBytes(bytes) }
        return FileProvider.getUriForFile(app, "${app.packageName}.testfiles", file)
    }

    fun png(color: Int = Color.rgb(34, 170, 102), width: Int = 64, height: Int = 48): ByteArray {
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        Canvas(bitmap).drawColor(color)
        return java.io.ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
    }

    /** A real one-page PDF with a line of text (as e2e/helpers.ts pdfFile) */
    fun pdf(text: String): ByteArray {
        val content = "BT /F1 24 Tf 72 700 Td ($text) Tj ET"
        val objects = listOf(
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            "<< /Length ${content.length} >>\nstream\n$content\nendstream",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        )
        val pdf = StringBuilder("%PDF-1.4\n")
        val offsets = objects.mapIndexed { i, o -> pdf.length.also { pdf.append("${i + 1} 0 obj\n$o\nendobj\n") } }
        val xref = pdf.length
        pdf.append("xref\n0 ${objects.size + 1}\n0000000000 65535 f \n")
        offsets.forEach { pdf.append(String.format("%010d 00000 n \n", it)) }
        pdf.append("trailer\n<< /Size ${objects.size + 1} /Root 1 0 R >>\nstartxref\n$xref\n%%EOF\n")
        return pdf.toString().toByteArray(Charsets.ISO_8859_1)
    }
}
