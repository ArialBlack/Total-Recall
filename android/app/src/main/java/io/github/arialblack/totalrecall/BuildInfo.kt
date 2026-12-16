package io.github.arialblack.totalrecall

/** The app's version as people see it */
object BuildInfo {
    const val VERSION = "0.1.0"

    /** "0.1.0" → [0, 1, 0]; anything that isn't a number counts as 0 */
    fun parts(version: String = VERSION): List<Int> = version.split('.').map { it.toIntOrNull() ?: 0 }
}
