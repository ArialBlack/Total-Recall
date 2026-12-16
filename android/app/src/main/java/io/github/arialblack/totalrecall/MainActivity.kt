package io.github.arialblack.totalrecall

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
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
import io.github.arialblack.totalrecall.ui.theme.TotalRecallTheme

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // The browser's sign-in redirect may start the app afresh (Android stopped it meanwhile)
        if (savedInstanceState == null) handle(intent)
        setContent {
            TotalRecallTheme {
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
    NavHost(nav, startDestination = "feed") {
        composable("feed") {
            FeedScreen(session, onOpen = open, onSettings = { nav.navigate("settings") }, onSignedOut = vm::signedOutByServer)
        }
        composable("memory/{id}") { entry ->
            val id = entry.arguments?.getString("id").orEmpty()
            MemoryScreen(session, id, onBack = { nav.popBackStack() }, onOpen = open, onTag = openTag, onSignedOut = vm::signedOutByServer)
        }
        composable("tag/{tag}") { entry ->
            val tag = entry.arguments?.getString("tag").orEmpty()
            FeedScreen(session, onOpen = open, tag = tag, onBack = { nav.popBackStack() }, onSignedOut = vm::signedOutByServer)
        }
        composable("settings") { SettingsScreen(session, onBack = { nav.popBackStack() }, onSignOut = vm::signOut) }
    }
}
