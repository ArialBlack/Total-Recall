package io.github.arialblack.totalrecall

import android.app.Application
import android.content.Context
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import io.github.arialblack.totalrecall.api.ApiClient
import io.github.arialblack.totalrecall.api.ApiException
import io.github.arialblack.totalrecall.auth.BrowserSignIn
import io.github.arialblack.totalrecall.data.ServerAddress
import io.github.arialblack.totalrecall.data.Session
import io.github.arialblack.totalrecall.share.UploadWorker
import io.github.arialblack.totalrecall.ui.clearImageCaches
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Signed in or not */
sealed interface SessionState {
    data object Loading : SessionState
    data object SignedOut : SessionState
    data class SignedIn(val session: Session) : SessionState
}

/** The sign-in screen: the address typed, the server checked, what's going on */
data class SignInUi(
    val address: String = "",
    /** The address of a server that answered as Total Recall */
    val server: String? = null,
    val checking: Boolean = false,
    val busy: Boolean = false,
    val error: String? = null,
    val tokenDialog: Boolean = false,
) {
    val insecure get() = server?.let(ServerAddress::isInsecure) == true
}

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val container = app as TotalRecallApp
    private val sessions = container.sessions

    val session: StateFlow<SessionState> = sessions.session
        .map { s -> if (s == null) SessionState.SignedOut else SessionState.SignedIn(s) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, SessionState.Loading)

    private val _signIn = MutableStateFlow(SignInUi())
    val signIn: StateFlow<SignInUi> = _signIn.asStateFlow()

    init {
        viewModelScope.launch {
            sessions.lastServer.first()?.let { last -> _signIn.update { it.copy(address = last, server = last) } }
        }
    }

    fun onAddressChange(text: String) = _signIn.update { it.copy(address = text, error = null) }

    /** "Continue": is there a Total Recall server at this address? */
    fun checkServer() {
        val server = ServerAddress.normalize(_signIn.value.address)
        if (server == null) {
            _signIn.update { it.copy(error = "Enter the server’s address, e.g. recall.example.com") }
            return
        }
        _signIn.update { it.copy(checking = true, error = null) }
        viewModelScope.launch {
            try {
                ApiClient(server).checkServer()
                sessions.rememberServer(server)
                _signIn.update { it.copy(address = server, server = server, checking = false) }
            } catch (e: ApiException) {
                _signIn.update { it.copy(checking = false, error = e.message) }
            }
        }
    }

    /** "Change" next to the server: back to typing the address */
    fun changeServer() = _signIn.update { it.copy(server = null, error = null) }

    fun signInWithBrowser(context: Context) {
        val server = _signIn.value.server ?: return
        _signIn.update { it.copy(error = null) }
        runCatching { container.browserSignIn.start(context, server) }
            .onFailure { _signIn.update { it.copy(error = "No browser to sign in with — install one, or use an API token") } }
    }

    /** totalrecall://auth?… came back from the browser */
    fun onRedirect(uri: Uri) {
        when (val result = container.browserSignIn.finish(uri)) {
            BrowserSignIn.Result.Cancelled -> _signIn.update { it.copy(error = null) }
            is BrowserSignIn.Result.Failed -> _signIn.update { it.copy(error = result.message) }
            is BrowserSignIn.Result.Code -> {
                _signIn.update { it.copy(busy = true, error = null) }
                viewModelScope.launch {
                    try {
                        val made = ApiClient(result.pending.server).exchangeDeviceCode(result.code, result.pending.verifier)
                        sessions.save(result.pending.server, made.token, made.user.email, made.user.name)
                        afterSignIn()
                        _signIn.update { it.copy(busy = false) }
                    } catch (e: ApiException) {
                        _signIn.update { it.copy(busy = false, error = e.message) }
                    }
                }
            }
        }
    }

    fun showTokenDialog(show: Boolean) = _signIn.update { it.copy(tokenDialog = show, error = null) }

    /** "Use an API token": one made in Settings → Integrations */
    fun signInWithToken(token: String) {
        val server = _signIn.value.server ?: return
        val clean = token.trim()
        if (!clean.startsWith("tr_")) {
            _signIn.update { it.copy(error = "A token starts with tr_ — copy it from Settings → Integrations") }
            return
        }
        _signIn.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                val me = ApiClient(server, clean).me()
                sessions.save(server, clean, me.email, me.name)
                afterSignIn()
                _signIn.update { it.copy(busy = false, tokenDialog = false) }
            } catch (e: ApiException) {
                val message = if (e.unauthorized) "This token is wrong or revoked" else e.message
                _signIn.update { it.copy(busy = false, error = message) }
            }
        }
    }

    /** Memories shared while signed out are sent now */
    private fun afterSignIn() {
        if (container.outbox.count() > 0) UploadWorker.enqueue(getApplication())
    }

    /** Signing out revokes the token on the server too (when it's reachable) */
    fun signOut() {
        val current = (session.value as? SessionState.SignedIn)?.session ?: return
        viewModelScope.launch {
            try {
                current.api.revokeCurrentToken()
            } catch (_: ApiException) {
                // Offline or already revoked: the phone forgets the token anyway
            }
            sessions.clear()
            clearImageCaches(getApplication())
            _signIn.update { SignInUi(address = current.server, server = current.server) }
        }
    }

    /** The server no longer takes the token (revoked on the website): forget it here too */
    fun signedOutByServer() {
        val current = (session.value as? SessionState.SignedIn)?.session ?: return
        viewModelScope.launch {
            sessions.clear()
            clearImageCaches(getApplication())
            _signIn.update { SignInUi(address = current.server, server = current.server, error = "You were signed out — sign in again") }
        }
    }

    /** A notification's "Saved" opens that memory (once signed in) */
    private val _openMemory = MutableStateFlow<String?>(null)
    val openMemory: StateFlow<String?> = _openMemory.asStateFlow()
    fun openMemory(id: String) = _openMemory.update { id }
    fun memoryOpened() = _openMemory.update { null }
}
