package io.github.arialblack.totalrecall

import org.junit.Assert.assertEquals
import org.junit.Test

class BuildInfoTest {
    @Test
    fun versionParts() {
        assertEquals(listOf(0, 1, 0), BuildInfo.parts("0.1.0"))
        assertEquals(listOf(1, 0), BuildInfo.parts("1.x"))
    }
}
