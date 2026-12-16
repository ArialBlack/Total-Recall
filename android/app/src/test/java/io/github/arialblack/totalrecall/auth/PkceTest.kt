package io.github.arialblack.totalrecall.auth

import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PkceTest {
    @Test
    fun challengeIsBase64urlOfSha256() {
        // RFC 7636, appendix B
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", Pkce.challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
    }

    @Test
    fun valuesTheServerAccepts() {
        val a = Pkce.create()
        val b = Pkce.create()
        // server/services/device-auth.ts: verifier 43–128, challenge 43, state 8–200 of [A-Za-z0-9._~-]
        assertTrue(a.verifier.matches(Regex("^[A-Za-z0-9._~-]{43,128}$")))
        assertTrue(a.challenge.matches(Regex("^[A-Za-z0-9_-]{43}$")))
        assertTrue(a.state.matches(Regex("^[A-Za-z0-9._~-]{8,200}$")))
        assertEquals(Pkce.challengeOf(a.verifier), a.challenge)
        assertNotEquals(a.verifier, b.verifier)
        assertNotEquals(a.state, b.state)
    }

    @Test
    fun connectUrlCarriesTheRequest() {
        val pkce = Pkce.create()
        val url = BrowserSignIn.connectUrl("http://192.168.1.5:3000", pkce, "Pixel 8").toHttpUrl()
        assertEquals("/connect", url.encodedPath)
        assertEquals(3000, url.port)
        assertEquals("android", url.queryParameter("client"))
        assertEquals("Pixel 8", url.queryParameter("device"))
        assertEquals(pkce.state, url.queryParameter("state"))
        assertEquals(pkce.challenge, url.queryParameter("challenge"))
        // The verifier never leaves the phone before the exchange
        assertTrue(!url.toString().contains(pkce.verifier))
    }
}
