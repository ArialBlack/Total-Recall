package io.github.arialblack.totalrecall.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The web app's logo: a dark "R" square with an accent dot, and the name */
@Composable
fun Logo(modifier: Modifier = Modifier, size: Dp = 40.dp, withName: Boolean = true) {
    val colors = MaterialTheme.colorScheme
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            Modifier.size(size).background(colors.onBackground, RoundedCornerShape(size * 0.3f)),
            contentAlignment = Alignment.Center,
        ) {
            Text("R", color = colors.background, fontWeight = FontWeight.Bold, fontSize = (size.value * 0.52f).sp)
            Box(
                Modifier.align(Alignment.TopEnd).offset(x = size * 0.08f, y = -size * 0.08f).size(size * 0.32f)
                    .background(colors.primary, CircleShape).border(2.dp, colors.background, CircleShape),
            )
        }
        if (withName) Text("Total Recall", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
    }
}
