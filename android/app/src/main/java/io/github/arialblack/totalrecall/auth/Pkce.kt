package io.github.arialblack.totalrecall.auth

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/** PKCE (S256) and the state of one browser sign-in */
data class Pkce(val verifier: String, val challenge: String, val state: String) {
    companion object {
        private val random = SecureRandom()
        private val encoder = Base64.getUrlEncoder().withoutPadding()

        private fun randomString(bytes: Int) = encoder.encodeToString(ByteArray(bytes).also(random::nextBytes))

        /** base64url(sha256(verifier)), as the server checks it */
        fun challengeOf(verifier: String): String =
            encoder.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)))

        fun create(): Pkce {
            val verifier = randomString(32)
            return Pkce(verifier = verifier, challenge = challengeOf(verifier), state = randomString(16))
        }
    }
}
