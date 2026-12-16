package io.github.arialblack.totalrecall.share

/** A file another app shared (a content:// stream), as far as the app could learn about it */
data class SharedFile(val uri: String, val name: String, val mime: String, val size: Long?)

/** What the shared content becomes: the memory the server will make */
sealed interface SharePlan {
    data class Link(val url: String, val title: String?, val note: String?) : SharePlan
    data class Note(val title: String?, val text: String) : SharePlan
    data class Images(val files: List<SharedFile>, val note: String?) : SharePlan
    data class File(val file: SharedFile, val note: String?) : SharePlan
    data class Unsupported(val message: String) : SharePlan
}

/**
 * Turns an ACTION_SEND / SEND_MULTIPLE into a [SharePlan] (server/services/capture.ts decides the rest).
 * Limits are the server's: up to 20 photos of 20 MB, one file of 50 MB.
 */
object SharedContent {
    const val MAX_IMAGES = 20
    const val MAX_IMAGE_BYTES = 20L * 1024 * 1024
    const val MAX_FILE_BYTES = 50L * 1024 * 1024

    /** Longer text with a link in it is a note that mentions a link, not a link */
    private const val LINK_TEXT_LIMIT = 280

    private val urlPattern = Regex("""https?://[^\s<>"'`]+""", RegexOption.IGNORE_CASE)

    /** The first web address in a text, without the punctuation a sentence puts after it */
    fun firstUrl(text: String): String? = urlPattern.find(text)?.value?.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '»', '"', '\'')

    fun plan(text: String?, subject: String?, files: List<SharedFile>): SharePlan {
        val body = text?.trim().orEmpty()
        val title = subject?.trim()?.takeIf { it.isNotEmpty() && firstUrl(it) != it }
        if (files.isNotEmpty()) return planFiles(files, note = body.ifEmpty { null })
        if (body.isEmpty()) return SharePlan.Unsupported("Nothing to save — the app shared no text, link or file")

        val url = firstUrl(body)
        if (url != null && body.length <= LINK_TEXT_LIMIT) {
            val rest = body.replace(url, "").trim().trim('-', '—', '|', ':').trim()
            val note = rest.takeIf { it.isNotEmpty() && it != title }
            return SharePlan.Link(url, title, note)
        }
        return SharePlan.Note(title, body)
    }

    private fun planFiles(files: List<SharedFile>, note: String?): SharePlan {
        val images = files.filter { it.mime.startsWith("image/") }
        if (images.size == files.size) {
            if (images.size > MAX_IMAGES) return SharePlan.Unsupported("Up to $MAX_IMAGES photos at a time — you shared ${images.size}")
            images.firstOrNull { (it.size ?: 0) > MAX_IMAGE_BYTES }?.let { return SharePlan.Unsupported("${it.name} is larger than 20 MB") }
            return SharePlan.Images(images, note)
        }
        if (files.size > 1) return SharePlan.Unsupported("Share one file at a time (photos can go together)")
        val file = files.single()
        if ((file.size ?: 0) > MAX_FILE_BYTES) return SharePlan.Unsupported("${file.name} is larger than 50 MB")
        if (file.size == 0L) return SharePlan.Unsupported("${file.name} is empty")
        return SharePlan.File(file, note)
    }
}
