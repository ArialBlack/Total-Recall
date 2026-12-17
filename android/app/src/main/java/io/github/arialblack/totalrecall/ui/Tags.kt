package io.github.arialblack.totalrecall.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

/**
 * The user's tags that fit what is being typed: those that start with it first, then those that
 * contain it; with nothing typed, the most used. Tags already on the memory aren't offered again.
 */
fun tagMatches(known: List<String>, typed: String, chosen: Collection<String>, limit: Int = 8): List<String> {
    val q = typed.trim().trimStart('#').trim().lowercase()
    val taken = chosen.map { it.lowercase() }.toSet()
    val free = known.filter { it.lowercase() !in taken }
    if (q.isEmpty()) return free.take(limit)
    val (starts, rest) = free.partition { it.lowercase().startsWith(q) }
    return (starts + rest.filter { q in it.lowercase() }).take(limit)
}

/** The user's tags to pick from, under a tag field */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TagSuggestions(known: List<String>, typed: String, chosen: Collection<String>, onPick: (String) -> Unit, modifier: Modifier = Modifier) {
    val matches = tagMatches(known, typed, chosen)
    if (matches.isEmpty()) return
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        matches.forEach { tag ->
            SuggestionChip(onClick = { onPick(tag) }, label = { Text("#$tag") }, modifier = Modifier.testTag("tag-suggestion"))
        }
    }
}
