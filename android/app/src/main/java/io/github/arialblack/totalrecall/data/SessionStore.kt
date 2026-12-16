package io.github.arialblack.totalrecall.data

import android.content.Context
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import io.github.arialblack.totalrecall.api.ApiClient
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

/** Signed in: the server, the token and whose it is */
data class Session(val server: String, val token: String, val email: String?, val name: String?) {
    val api get() = ApiClient(server, token)
    val account get() = email ?: name ?: "your account"
}

private val Context.sessionData by preferencesDataStore("session")

/**
 * The server address and the session, on the device. The token is kept encrypted ([TokenVault]);
 * the address stays after signing out, so signing in again needs no typing.
 */
class SessionStore(context: Context, private val vault: TokenVault = TokenVault()) {
    private val data = context.applicationContext.sessionData

    private object Keys {
        val server = stringPreferencesKey("server")
        val token = stringPreferencesKey("token")
        val email = stringPreferencesKey("email")
        val name = stringPreferencesKey("name")
    }

    private fun sessionOf(p: Preferences): Session? {
        val server = p[Keys.server] ?: return null
        val token = p[Keys.token]?.let(vault::decrypt) ?: return null
        return Session(server, token, p[Keys.email], p[Keys.name])
    }

    val session: Flow<Session?> = data.data.map(::sessionOf)

    /** The last server used: prefills the address field */
    val lastServer: Flow<String?> = data.data.map { it[Keys.server] }

    suspend fun current(): Session? = session.first()

    suspend fun save(server: String, token: String, email: String?, name: String?) {
        val encrypted = vault.encrypt(token)
        data.edit {
            it[Keys.server] = server
            it[Keys.token] = encrypted
            if (email != null) it[Keys.email] = email else it.remove(Keys.email)
            if (name != null) it[Keys.name] = name else it.remove(Keys.name)
        }
    }

    suspend fun rememberServer(server: String) {
        data.edit { it[Keys.server] = server }
    }

    /** Signed out and no address remembered (tests) */
    suspend fun forgetServer() {
        clear()
        data.edit { it.remove(Keys.server) }
    }

    /** Forgets the token; the address stays */
    suspend fun clear() {
        data.edit {
            it.remove(Keys.token)
            it.remove(Keys.email)
            it.remove(Keys.name)
        }
    }
}
