package io.github.arialblack.totalrecall.ui

/** The to-do verbs (ui/types.ts TodoVerb): "To watch", "To buy"… */
val TODO_VERBS = listOf("do", "watch", "read", "play", "listen", "buy", "visit", "cook")

/**
 * Which to-do fits: a movie → watch, a book → read, a product → buy (ui/lib/todo.ts, the website's
 * rules over what is known before AI).
 */
fun suggestVerb(kind: String, url: String? = null, title: String? = null, siteName: String? = null): String {
    if (kind == "product") return "buy"
    val text = listOfNotNull(url, siteName, title).joinToString(" ").lowercase()
    fun has(pattern: String) = Regex(pattern).containsMatchIn(text)
    return when {
        has("movie|film|series|trailer|imdb|letterboxd|kinopoisk|кино|фильм|сериал") -> "watch"
        has("\\bbooks?\\b|goodreads|reading|livelib|книг") -> "read"
        has("\\bgames?\\b|steam|nintendo|playstation|xbox|\\bигр") -> "play"
        has("podcast|album|music|spotify|soundcloud|bandcamp|музык|подкаст") -> "listen"
        has("recipe|cooking|pasta|baking|рецепт") -> "cook"
        has("travel|museum|restaurant|\\bplace|booking\\.com|tripadvisor|maps\\.google|музей|ресторан") -> "visit"
        else -> "do"
    }
}

/** The verbs to offer, the one that fits first */
fun todoChoices(suggested: String): List<String> = listOf(suggested) + TODO_VERBS.filter { it != suggested }
