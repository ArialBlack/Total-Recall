package io.github.arialblack.totalrecall.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/** The web app's "Glass Air" colors (ui/styles/styles.css) */
object Brand {
    val accent = Color(0xFF6E4CFF)
    val accentDark = Color(0xFF967CFF)
    val ink = Color(0xFF161428)
    val warning = Color(0xFFB45309)
    val warningDark = Color(0xFFFBBF24)
}

private val Light = lightColorScheme(
    primary = Brand.accent,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFECE7FF),
    onPrimaryContainer = Color(0xFF5C3AF0),
    secondary = Color(0xFF524E70),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE8E5FA),
    onSecondaryContainer = Color(0xFF161428),
    background = Color(0xFFF5F4FB),
    onBackground = Color(0xFF161428),
    surface = Color(0xFFF5F4FB),
    onSurface = Color(0xFF161428),
    surfaceVariant = Color(0xFFF4F2FD),
    onSurfaceVariant = Color(0xFF524E70),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFFBFAFF),
    surfaceContainer = Color.White,
    surfaceContainerHigh = Color(0xFFF4F2FD),
    surfaceContainerHighest = Color(0xFFE8E5FA),
    outline = Color(0xFFCEC8EC),
    outlineVariant = Color(0xFFE6E3F6),
)

private val Dark = darkColorScheme(
    primary = Brand.accentDark,
    onPrimary = Color.White,
    primaryContainer = Color(0xFF2C2264),
    onPrimaryContainer = Color(0xFFB4A0FF),
    secondary = Color(0xFFC2BCE8),
    onSecondary = Color(0xFF161428),
    secondaryContainer = Color(0xFF322C60),
    onSecondaryContainer = Color(0xFFF4F2FF),
    background = Color(0xFF0E0C1D),
    onBackground = Color(0xFFF4F2FF),
    surface = Color(0xFF0E0C1D),
    onSurface = Color(0xFFF4F2FF),
    surfaceVariant = Color(0xFF26214C),
    onSurfaceVariant = Color(0xFFC2BCE8),
    surfaceContainerLowest = Color(0xFF0B0A18),
    surfaceContainerLow = Color(0xFF16132F),
    surfaceContainer = Color(0xFF1E1A3E),
    surfaceContainerHigh = Color(0xFF26214C),
    surfaceContainerHighest = Color(0xFF322C60),
    outline = Color(0xFF564E8C),
    outlineVariant = Color(0xFF3A3468),
)

@Composable
fun TotalRecallTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (dark) Dark else Light, content = content)
}
