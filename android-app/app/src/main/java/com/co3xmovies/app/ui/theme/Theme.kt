package com.co3xmovies.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

val Co3xBlack = Color(0xFF070709)
val Co3xDarkBg = Color(0xFF151004)
val Co3xSurface = Color(0xFF131007)
val Co3xSurfaceElevated = Color(0xFF1B1506)
val Co3xSurfaceHover = Color(0xFF211A08)
val Co3xGold = Color(0xFFFACC15)
val Co3xGoldDeep = Color(0xFFF59E0B)
val Co3xRed = Color(0xFFE11D48)
val Co3xRedHover = Color(0xFFBE123C)
val Co3xGreen = Color(0xFF22C55E)
val Co3xTextPrimary = Color(0xFFFAFAFA)
val Co3xTextSecondary = Color(0xFFD4D4D8)
val Co3xTextMuted = Color(0xFF9CA3AF)
val Co3xBorderSubtle = Color(0x26FACC15)
val Co3xBorderStrong = Color(0x6BFACC15)

private val Co3xColorScheme = darkColorScheme(
    primary = Co3xGold,
    onPrimary = Co3xBlack,
    secondary = Co3xRed,
    onSecondary = Co3xTextPrimary,
    background = Co3xBlack,
    onBackground = Co3xTextPrimary,
    surface = Co3xSurface,
    onSurface = Co3xTextPrimary,
    surfaceVariant = Co3xSurfaceElevated,
    onSurfaceVariant = Co3xTextSecondary,
    error = Co3xRed,
    onError = Co3xTextPrimary
)

private val Co3xTypography = Typography(
    headlineMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 24.sp,
        lineHeight = 29.sp,
        color = Co3xTextPrimary
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 18.sp,
        lineHeight = 23.sp,
        color = Co3xTextPrimary
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 15.sp,
        lineHeight = 20.sp,
        color = Co3xTextPrimary
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp,
        color = Co3xTextSecondary
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 12.sp,
        lineHeight = 16.sp
    )
)

@Composable
fun Co3xMoviesTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = Co3xColorScheme,
        typography = Co3xTypography,
        content = content
    )
}
