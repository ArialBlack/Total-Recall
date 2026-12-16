package io.github.arialblack.totalrecall

import android.content.Intent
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
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import io.github.arialblack.totalrecall.auth.BrowserSignIn
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.ui.HomeScreen
import io.github.arialblack.totalrecall.ui.SettingsScreen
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
    }
}

@Composable
private fun Root(vm: AppViewModel) {
    val session by vm.session.collectAsStateWithLifecycle()
    val signIn by vm.signIn.collectAsStateWithLifecycle()
    when (val s = session) {
        SessionState.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        SessionState.SignedOut -> SignInScreen(vm, signIn)
        is SessionState.SignedIn -> SignedIn(s.session, onSignOut = vm::signOut)
    }
}

@Composable
private fun SignedIn(session: Session, onSignOut: () -> Unit) {
    val nav = rememberNavController()
    NavHost(nav, startDestination = "home") {
        composable("home") { HomeScreen(session, onSettings = { nav.navigate("settings") }) }
        composable("settings") { SettingsScreen(session, onBack = { nav.popBackStack() }, onSignOut = onSignOut) }
    }
}
