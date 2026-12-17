package io.github.arialblack.totalrecall

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.FolderSpecial
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.navArgument
import io.github.arialblack.totalrecall.api.CollectionItem
import io.github.arialblack.totalrecall.api.MemoryFilter
import io.github.arialblack.totalrecall.ui.collections.CollectionsScreen
import io.github.arialblack.totalrecall.ui.edit.EditMemoryScreen
import io.github.arialblack.totalrecall.ui.edit.EditTextScreen
import io.github.arialblack.totalrecall.ui.edit.NewNoteScreen
import io.github.arialblack.totalrecall.ui.search.SearchScreen
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import io.github.arialblack.totalrecall.auth.BrowserSignIn
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.share.Notifications
import io.github.arialblack.totalrecall.ui.SettingsScreen
import io.github.arialblack.totalrecall.ui.feed.FeedScreen
import io.github.arialblack.totalrecall.ui.memory.MemoryScreen
import io.github.arialblack.totalrecall.ui.SignInScreen
import io.github.arialblack.totalrecall.ui.theme.AppTheme

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // The browser's sign-in redirect may start the app afresh (Android stopped it meanwhile)
        if (savedInstanceState == null) handle(intent)
        setContent {
            AppTheme(edgeToEdge = true) {
                Surface(Modifier.fillMaxSize()) { Root(vm) }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent?) {
        val uri = intent?.data
        if (intent?.action == Intent.ACTION_VIEW && BrowserSignIn.isRedirect(uri)) vm.onRedirect(uri!!)
        // "Saved to Total Recall" → that memory
        intent?.getStringExtra(Notifications.EXTRA_MEMORY_ID)?.let(vm::openMemory)
    }
}

@Composable
private fun Root(vm: AppViewModel) {
    val session by vm.session.collectAsStateWithLifecycle()
    val signIn by vm.signIn.collectAsStateWithLifecycle()
    when (val s = session) {
        SessionState.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        SessionState.SignedOut -> SignInScreen(vm, signIn)
        is SessionState.SignedIn -> SignedIn(s.session, vm)
    }
}

/** The three places at the bottom; everything else opens over them with a back button */
private data class Tab(val route: String, val label: String, val icon: ImageVector)

private val optionalTitle = navArgument("title") {
    type = NavType.StringType
    nullable = true
    defaultValue = null
}

private val TABS = listOf(
    Tab("feed", "Feed", Icons.Outlined.Home),
    Tab("collections", "Collections", Icons.Outlined.FolderSpecial),
    Tab("search", "Search", Icons.Outlined.Search),
)

@Composable
private fun SignedIn(session: Session, vm: AppViewModel) {
    val nav = rememberNavController()
    val pending by vm.openMemory.collectAsStateWithLifecycle()
    LaunchedEffect(pending) {
        pending?.let { id ->
            nav.navigate("memory/" + Uri.encode(id)) { launchSingleTop = true }
            vm.memoryOpened()
        }
    }
    val open: (String) -> Unit = { id -> nav.navigate("memory/" + Uri.encode(id)) }
    val openTag: (String) -> Unit = { tag -> nav.navigate("tag/" + Uri.encode(tag)) }
    val openCollection: (CollectionItem) -> Unit = { c -> nav.navigate("collection/" + Uri.encode(c.id) + "?title=" + Uri.encode(c.label)) }
    val back: () -> Unit = { nav.popBackStack() }
    val signedOut = vm::signedOutByServer
    val current = nav.currentBackStackEntryAsState().value?.destination?.route
    Scaffold(
        bottomBar = {
            if (TABS.any { it.route == current }) {
                NavigationBar {
                    TABS.forEach { tab ->
                        NavigationBarItem(
                            selected = current == tab.route,
                            onClick = {
                                nav.navigate(tab.route) {
                                    popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, contentDescription = null) },
                            label = { Text(tab.label) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        // Only the bottom is taken here: each screen's own top bar keeps the status bar's inset
        val bottom = PaddingValues(bottom = padding.calculateBottomPadding())
        NavHost(nav, startDestination = "feed", modifier = Modifier.padding(bottom).consumeWindowInsets(bottom)) {
            composable("feed") {
                FeedScreen(session, onOpen = open, onSettings = { nav.navigate("settings") }, onNew = { nav.navigate("new-note") }, onSignedOut = signedOut)
            }
            composable("collections") {
                CollectionsScreen(session, onCollection = openCollection, onSmart = { s -> nav.navigate("smart/" + Uri.encode(s.id) + "?title=" + Uri.encode(s.title)) }, onSignedOut = signedOut)
            }
            composable("search") { SearchScreen(session, onOpen = open, onSignedOut = signedOut) }
            composable("memory/{id}") { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                MemoryScreen(
                    session,
                    id,
                    onBack = back,
                    onOpen = open,
                    onTag = openTag,
                    onCollection = openCollection,
                    onEdit = { nav.navigate("memory/" + Uri.encode(id) + "/edit") },
                    onEditText = { nav.navigate("memory/" + Uri.encode(id) + "/text") },
                    onSignedOut = signedOut,
                )
            }
            composable("memory/{id}/edit") { entry ->
                EditMemoryScreen(session, entry.arguments?.getString("id").orEmpty(), onDone = back, onSignedOut = signedOut)
            }
            composable("memory/{id}/text") { entry ->
                EditTextScreen(session, entry.arguments?.getString("id").orEmpty(), onDone = back, onSignedOut = signedOut)
            }
            composable("new-note") {
                NewNoteScreen(
                    session,
                    // The new note's page takes the editor's place
                    onCreated = { id -> nav.navigate("memory/" + Uri.encode(id)) { popUpTo("new-note") { inclusive = true } } },
                    onClose = back,
                )
            }
            composable("tag/{tag}") { entry ->
                val tag = entry.arguments?.getString("tag").orEmpty()
                FeedScreen(session, onOpen = open, base = MemoryFilter(tag = tag), title = "#$tag", emptyText = "No memories with #$tag", onBack = back, onSignedOut = signedOut)
            }
            composable("collection/{id}?title={title}", arguments = listOf(optionalTitle)) { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                FeedScreen(
                    session,
                    onOpen = open,
                    base = MemoryFilter(collectionId = id),
                    title = entry.arguments?.getString("title") ?: "Collection",
                    emptyText = "Nothing in this collection yet",
                    onBack = back,
                    onSignedOut = signedOut,
                )
            }
            composable("smart/{id}?title={title}", arguments = listOf(optionalTitle)) { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                FeedScreen(
                    session,
                    onOpen = open,
                    base = MemoryFilter.smart(id) ?: MemoryFilter(),
                    title = entry.arguments?.getString("title") ?: "Collection",
                    emptyText = "Nothing here right now",
                    onBack = back,
                    onSignedOut = signedOut,
                )
            }
            composable("settings") { SettingsScreen(session, onBack = back, onSignOut = vm::signOut) }
        }
    }
}