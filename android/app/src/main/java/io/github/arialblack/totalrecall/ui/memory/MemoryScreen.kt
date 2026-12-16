package io.github.arialblack.totalrecall.ui.memory

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.remember
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import coil3.compose.AsyncImage
import io.github.arialblack.totalrecall.api.CollectionItem
import io.github.arialblack.totalrecall.api.Memory
import io.github.arialblack.totalrecall.api.MemoryImage
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.Kinds
import io.github.arialblack.totalrecall.ui.download
import io.github.arialblack.totalrecall.ui.feed.MemoryCard
import io.github.arialblack.totalrecall.ui.feed.Problem
import io.github.arialblack.totalrecall.ui.memoryIdOf
import io.github.arialblack.totalrecall.ui.openLink
import io.github.arialblack.totalrecall.ui.rememberImage
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Currency
import java.util.Locale

/** One memory: photos, title, link, note, the content, tags, collections, related */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MemoryScreen(
    session: Session,
    id: String,
    onBack: () -> Unit,
    onOpen: (String) -> Unit,
    onTag: (String) -> Unit,
    onCollection: (CollectionItem) -> Unit = {},
    onEdit: () -> Unit = {},
    onEditText: () -> Unit = {},
    onSignedOut: () -> Unit = {},
) {
    val vm: MemoryViewModel = viewModel(key = "memory:$id", factory = viewModelFactory { initializer { MemoryViewModel(session.api, id) } })
    val ui by vm.ui.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val snackbar = remember { SnackbarHostState() }
    var menu by remember { mutableStateOf(false) }
    var confirmDelete by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(ui.signedOut) { if (ui.signedOut) onSignedOut() }
    LaunchedEffect(ui.deleted) { if (ui.deleted) onBack() }
    LaunchedEffect(ui.problem) {
        ui.problem?.let {
            snackbar.showSnackbar(it)
            vm.problemShown()
        }
    }
    val openPage: (String) -> Unit = { url ->
        vm.markRead()
        openLink(context, Uri.parse(url))
    }
    val onLink: (Uri) -> Unit = { uri -> session.memoryIdOf(uri)?.let(onOpen) ?: openLink(context, uri) }
    val memory = ui.memory
    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            TopAppBar(
                title = {},
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back") } },
                actions = {
                    if (memory != null) {
                        memory.url?.let { url ->
                            IconButton(onClick = { openPage(url) }) { Icon(Icons.AutoMirrored.Outlined.OpenInNew, contentDescription = "Open the page") }
                        }
                        IconButton(onClick = vm::toggleFavorite) {
                            if (memory.favorite) Icon(Icons.Filled.Star, contentDescription = "Remove from favorites", tint = Color(0xFFF5B301))
                            else Icon(Icons.Outlined.StarOutline, contentDescription = "Add to favorites")
                        }
                        IconButton(onClick = onEdit) { Icon(Icons.Outlined.Edit, contentDescription = "Edit") }
                        Box {
                            IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.MoreVert, contentDescription = "More") }
                            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                                if (memory.answer == null) {
                                    DropdownMenuItem(
                                        text = { Text("Edit text") },
                                        leadingIcon = { Icon(Icons.Outlined.EditNote, contentDescription = null) },
                                        onClick = { menu = false; onEditText() },
                                    )
                                }
                                DropdownMenuItem(
                                    text = { Text("Delete", color = MaterialTheme.colorScheme.error) },
                                    leadingIcon = { Icon(Icons.Outlined.Delete, contentDescription = null, tint = MaterialTheme.colorScheme.error) },
                                    onClick = { menu = false; confirmDelete = true },
                                )
                            }
                        }
                    }
                },
            )
        },
    ) { padding ->
        PullToRefreshBox(isRefreshing = ui.refreshing, onRefresh = vm::refresh, modifier = Modifier.fillMaxSize().padding(padding)) {
            when {
                memory != null -> Content(session, memory, ui, onLink, openPage, onOpen, onTag, onCollection, onEditText)
                ui.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                else -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) { Problem(ui.error.orEmpty(), onRetry = vm::retry) }
            }
        }
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Delete this memory?") },
            text = { Text("It’s deleted with its photos and files, on every device. This can’t be undone.") },
            confirmButton = {
                TextButton(onClick = { confirmDelete = false; vm.delete() }, enabled = !ui.deleting, modifier = Modifier.testTag("confirm-delete")) {
                    Text("Delete", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancel") } },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Content(
    session: Session,
    memory: Memory,
    ui: MemoryUi,
    onLink: (Uri) -> Unit,
    openPage: (String) -> Unit,
    onOpen: (String) -> Unit,
    onTag: (String) -> Unit,
    onCollection: (CollectionItem) -> Unit,
    onEditText: () -> Unit,
) {
    val context = LocalContext.current
    var viewer by rememberSaveable { mutableStateOf<Int?>(null) }
    // The memory page gets the original photos; a link's cover isn't a photo of the memory
    val photos = memory.images ?: if (memory.kind == "image" || memory.kind == "product") memory.image?.let { listOf(MemoryImage(it, memory.imageAspect)) }.orEmpty() else emptyList()
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("memory")) {
        when {
            photos.isNotEmpty() -> Gallery(session, photos, onOpen = { viewer = it })
            memory.image != null -> AsyncImage(
                model = rememberImage(session, memory.image),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio((memory.imageAspect ?: 1.91).coerceIn(0.8, 2.2).toFloat()),
            )
        }
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Meta(memory)
            Text(memory.title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
            memory.url?.let { url ->
                AssistChip(
                    onClick = { openPage(url) },
                    label = { Text(memory.site ?: url, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    trailingIcon = { Icon(Icons.AutoMirrored.Outlined.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp)) },
                )
            }
            Status(memory)
            Details(memory)
            memory.note?.takeIf { it.isNotBlank() }?.let { Block("Note") { Text(it, style = MaterialTheme.typography.bodyLarge) } }
            memory.summary?.takeIf { it.isNotBlank() }?.let { Block("Summary") { Text(it, style = MaterialTheme.typography.bodyMedium) } }
            if (memory.fileName != null && memory.fileUrl != null) FileCard(memory) { download(context, session, memory.fileUrl, memory.fileName) }
            memory.answer?.let { answer ->
                Text(answer.question, style = MaterialTheme.typography.titleMedium)
                HtmlView(session, answer.fromMemory, onLink, Modifier.fillMaxWidth())
                answer.beyond?.let {
                    Text("Beyond your memory", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
                    HtmlView(session, it, onLink, Modifier.fillMaxWidth())
                }
                if (answer.sources.isNotEmpty()) {
                    Text("Sources", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    answer.sources.forEachIndexed { i, s ->
                        Text(
                            "${i + 1}. ${s.title}",
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.clickable {
                                s.memoryId?.let(onOpen) ?: s.url?.let { openLink(context, Uri.parse(it)) }
                            },
                        )
                    }
                }
            }
            if (memory.answer == null) {
                val html = memory.content?.takeIf { it.isNotBlank() }
                HorizontalDivider()
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (memory.kind == "image") "Description" else "Content",
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = onEditText) {
                        Icon(Icons.Outlined.Edit, contentDescription = null, modifier = Modifier.size(16.dp))
                        Text(if (html == null) "Write" else "Edit text", Modifier.padding(start = 6.dp))
                    }
                }
                html?.let { HtmlView(session, it, onLink, Modifier.fillMaxWidth().testTag("content")) }
            }
            if (memory.tags.isNotEmpty() || memory.suggestedTags.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    memory.tags.forEach { tag ->
                        AssistChip(onClick = { onTag(tag) }, label = { Text("#$tag") }, leadingIcon = { Icon(Icons.Outlined.Sell, contentDescription = null, modifier = Modifier.size(16.dp)) })
                    }
                    memory.suggestedTags.forEach { tag ->
                        AssistChip(
                            onClick = { onTag(tag) },
                            label = { Text("#$tag · suggested") },
                            colors = AssistChipDefaults.assistChipColors(labelColor = MaterialTheme.colorScheme.onSurfaceVariant),
                        )
                    }
                }
            }
            if (ui.collections.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ui.collections.forEach { c ->
                        AssistChip(
                            onClick = { onCollection(c) },
                            label = { Text(c.label) },
                            leadingIcon = if (c.emoji.isBlank()) {
                                { Icon(Icons.Outlined.Folder, contentDescription = null, modifier = Modifier.size(16.dp)) }
                            } else null,
                        )
                    }
                }
            }
        }
        if (ui.related.isNotEmpty()) {
            Text("Related", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 16.dp))
            LazyRow(contentPadding = PaddingValues(16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(ui.related, key = { it.id }) { r -> MemoryCard(session, r, onClick = { onOpen(r.id) }, modifier = Modifier.width(200.dp)) }
            }
        }
    }
    viewer?.let { start -> PhotoViewer(session, photos, start, onClose = { viewer = null }) }
}

/** Photos side by side; a tap opens them full screen */
@Composable
private fun Gallery(session: Session, photos: List<MemoryImage>, onOpen: (Int) -> Unit) {
    val pager = rememberPagerState { photos.size }
    val aspect = (photos.first().aspect ?: 1.0).coerceIn(0.75, 1.9).toFloat()
    Box {
        HorizontalPager(pager, modifier = Modifier.fillMaxWidth().aspectRatio(aspect).background(MaterialTheme.colorScheme.surfaceContainerHighest)) { page ->
            AsyncImage(
                model = rememberImage(session, photos[page].src),
                contentDescription = photos[page].caption ?: "Photo ${page + 1}",
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize().clickable { onOpen(page) },
            )
        }
        if (photos.size > 1) {
            Text(
                "${pager.currentPage + 1} / ${photos.size}",
                color = Color.White,
                style = MaterialTheme.typography.labelMedium,
                modifier = Modifier.align(Alignment.BottomEnd).padding(10.dp).background(Color.Black.copy(alpha = 0.55f), RoundedCornerShape(10.dp)).padding(horizontal = 8.dp, vertical = 3.dp),
            )
        }
    }
}

/** "Photo · From the Android app · Dec 16, 2026" */
@Composable
private fun Meta(memory: Memory) {
    val kind = Kinds[memory.kind]
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(kind.icon, contentDescription = null, tint = kind.color, modifier = Modifier.size(18.dp))
        Text(
            listOfNotNull(kind.label, Kinds.source(memory.source), dateOf(memory.createdAt)).joinToString(" · "),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f, fill = false),
        )
        if (memory.favorite) Icon(Icons.Filled.Star, contentDescription = "Favorite", tint = Color(0xFFF5B301), modifier = Modifier.size(18.dp))
    }
}

@Composable
private fun Status(memory: Memory) {
    when {
        memory.processing -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
            Text("Still processing — pull down to refresh", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        memory.failed -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = MaterialTheme.colorScheme.error)
            Text(memory.error ?: "Couldn’t process this memory", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
        }
    }
}

/** To-do and the product: what to do, by when, the price and the store */
@Composable
private fun Details(memory: Memory) {
    val lines = buildList {
        memory.todo?.let { t ->
            add(listOfNotNull(Kinds.todo(t.verb, t.done), t.due?.let { "by " + (dateOf(it) ?: it) }).joinToString(" · "))
        }
        memory.product?.let { p ->
            listOfNotNull(
                p.price?.let { priceOf(it, p.currency) },
                p.quantity?.takeIf { it > 1 }?.let { "× $it" },
                p.store,
            ).takeIf { it.isNotEmpty() }?.let { add(it.joinToString(" · ")) }
        }
    }
    lines.forEach { line ->
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Outlined.TaskAlt, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
            Text(line, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun Block(label: String, content: @Composable () -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            content()
        }
    }
}

@Composable
private fun FileCard(memory: Memory, onDownload: () -> Unit) {
    OutlinedCard(Modifier.fillMaxWidth()) {
        Row(Modifier.padding(start = 14.dp, end = 4.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Description, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text(memory.fileName.orEmpty(), style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                memory.fileSize?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            TextButton(onClick = onDownload) {
                Icon(Icons.Outlined.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                Text("Download", Modifier.padding(start = 6.dp))
            }
        }
    }
}

private val DATE = DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.ENGLISH)

/** "Dec 16, 2026" from an ISO date or date-time */
fun dateOf(iso: String): String? = try {
    when {
        iso.length == 10 -> LocalDate.parse(iso).format(DATE)
        iso.length == 16 -> java.time.LocalDateTime.parse(iso).format(DateTimeFormatter.ofPattern("MMM d, yyyy, HH:mm", Locale.ENGLISH))
        else -> Instant.parse(iso).atZone(ZoneId.systemDefault()).format(DATE)
    }
} catch (_: java.time.format.DateTimeParseException) {
    null
}

/** "$12.50", "€8", "RUB 1,200": written the English way, as on the website */
fun priceOf(price: Double, currency: String?): String {
    val format = NumberFormat.getCurrencyInstance(Locale.US)
    try {
        currency?.let { format.currency = Currency.getInstance(it.uppercase()) }
    } catch (_: IllegalArgumentException) {
        return "${NumberFormat.getNumberInstance(Locale.US).format(price)} ${currency.orEmpty()}".trim()
    }
    if (price % 1.0 == 0.0) format.maximumFractionDigits = 0
    return format.format(price)
}
