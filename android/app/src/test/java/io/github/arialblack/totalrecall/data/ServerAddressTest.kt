package io.github.arialblack.totalrecall.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerAddressTest {
    @Test
    fun addsHttpsAndDropsTheTrailingSlash() {
        assertEquals("https://recall.example.com", ServerAddress.normalize("recall.example.com"))
        assertEquals("https://recall.example.com", ServerAddress.normalize("  https://recall.example.com/  "))
        assertEquals("https://example.com/recall", ServerAddress.normalize("example.com/recall/"))
    }

    @Test
    fun keepsPlainHttpAndPorts() {
        assertEquals("http://192.168.1.5:3000", ServerAddress.normalize("http://192.168.1.5:3000/"))
        assertEquals("http://localhost:3000", ServerAddress.normalize("http://localhost:3000"))
        assertEquals("https://example.com", ServerAddress.normalize("https://example.com:443"))
        assertEquals("https://example.com:8443", ServerAddress.normalize("example.com:8443"))
    }

    @Test
    fun rejectsWhatIsNotAnAddress() {
        assertNull(ServerAddress.normalize(""))
        assertNull(ServerAddress.normalize("   "))
        assertNull(ServerAddress.normalize("ftp://example.com"))
        assertNull(ServerAddress.normalize("two words"))
        assertNull(ServerAddress.normalize("https://"))
    }

    @Test
    fun plainHttpIsInsecure() {
        assertTrue(ServerAddress.isInsecure("http://192.168.1.5:3000"))
        assertFalse(ServerAddress.isInsecure("https://recall.example.com"))
    }
}
