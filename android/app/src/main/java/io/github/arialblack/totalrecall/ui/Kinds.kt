package io.github.arialblack.totalrecall.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector

/** A kind of memory as the website shows it (ui/memory/kind.tsx, Glass Air colors) */
data class KindMeta(val label: String, val plural: String, val icon: ImageVector, private val light: Color, private val dark: Color) {
    val color: Color @Composable get() = if (isSystemInDarkTheme()) dark else light
}

object Kinds {
    val all = linkedMapOf(
        "link" to KindMeta("Link", "Links", Icons.Outlined.Language, Color(0xFF4C62F5), Color(0xFF8096FF)),
        "note" to KindMeta("Note", "Notes", Icons.Outlined.EditNote, Color(0xFFE260AA), Color(0xFFF482C8)),
        "image" to KindMeta("Photo", "Photos", Icons.Outlined.Image, Color(0xFF8C52FF), Color(0xFFB08CFF)),
        "file" to KindMeta("File", "Files", Icons.Outlined.Description, Color(0xFF24AAC8), Color(0xFF5AD2EB)),
        "product" to KindMeta("Product", "Shopping", Icons.Outlined.ShoppingBag, Color(0xFFD68610), Color(0xFFFBBF24)),
        "answer" to KindMeta("AI answer", "AI answers", Icons.Outlined.AutoAwesome, Color(0xFF6E4CFF), Color(0xFF967CFF)),
    )

    operator fun get(kind: String): KindMeta = all[kind] ?: all.getValue("note")

    /** "From the Android app" (ui/memory/kind.tsx sourceMeta) */
    fun source(source: String?): String? = when (source) {
        "web" -> "Added on the web"
        "telegram" -> "From Telegram"
        "extension" -> "From browser extension"
        "android" -> "From the Android app"
        "upload" -> "Uploaded"
        "ai" -> "Saved from AI answer"
        else -> null
    }

    /** "To watch" / "Watched" (ui/memory/todo.tsx) */
    fun todo(verb: String, done: Boolean): String = when (verb) {
        "watch" -> if (done) "Watched" else "To watch"
        "read" -> if (done) "Read" else "To read"
        "play" -> if (done) "Played" else "To play"
        "listen" -> if (done) "Listened" else "To listen"
        "buy" -> if (done) "Bought" else "To buy"
        "visit" -> if (done) "Visited" else "To visit"
        "cook" -> if (done) "Cooked" else "To cook"
        else -> if (done) "Done" else "To do"
    }
}
