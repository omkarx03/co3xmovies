package com.co3xmovies.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.SubcomposeAsyncImage
import coil.request.ImageRequest
import com.co3xmovies.app.data.api.Co3xApiClient
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.ui.theme.Co3xBlack
import com.co3xmovies.app.ui.theme.Co3xBorderStrong
import com.co3xmovies.app.ui.theme.Co3xBorderSubtle
import com.co3xmovies.app.ui.theme.Co3xGold
import com.co3xmovies.app.ui.theme.Co3xGoldDeep
import com.co3xmovies.app.ui.theme.Co3xGreen
import com.co3xmovies.app.ui.theme.Co3xRed
import com.co3xmovies.app.ui.theme.Co3xSurface
import com.co3xmovies.app.ui.theme.Co3xSurfaceElevated
import com.co3xmovies.app.ui.theme.Co3xTextMuted
import com.co3xmovies.app.ui.theme.Co3xTextPrimary
import com.co3xmovies.app.ui.theme.Co3xTextSecondary

@Composable
fun Co3xBrandHeader(
    isServerOnline: Boolean?,
    modifier: Modifier = Modifier,
    onServerClick: () -> Unit = {}
) {
    Surface(
        color = Color(0xD90C0A05),
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Co3xEmblem(modifier = Modifier.size(30.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = buildAnnotatedString {
                        withStyle(SpanStyle(color = Co3xTextPrimary, fontWeight = FontWeight.Black)) {
                            append("CO3")
                        }
                        withStyle(SpanStyle(color = Co3xRed, fontWeight = FontWeight.Black)) {
                            append("X")
                        }
                    },
                    fontSize = 20.sp,
                    letterSpacing = (-0.5).sp
                )
                Spacer(modifier = Modifier.width(5.dp))
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(5.dp))
                        .background(Brush.linearGradient(listOf(Color(0xFFFFE042), Co3xGoldDeep)))
                        .padding(horizontal = 5.dp, vertical = 1.dp)
                ) {
                    Text(
                        text = "HD",
                        color = Co3xBlack,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Black
                    )
                }
                Spacer(modifier = Modifier.width(5.dp))
                Text(
                    text = "MOVIES",
                    color = Co3xTextPrimary,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Black,
                    letterSpacing = 0.2.sp
                )
            }

            Surface(
                shape = RoundedCornerShape(999.dp),
                color = Co3xSurfaceElevated,
                border = BorderStroke(1.dp, Co3xBorderSubtle),
                modifier = Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .clickable { onServerClick() }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    val dotColor = when (isServerOnline) {
                        true -> Co3xGreen
                        false -> Co3xRed
                        null -> Co3xGold
                    }
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(dotColor)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "HDHub4u",
                        color = Co3xTextSecondary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }
    }
}

@Composable
fun Co3xEmblem(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        val playPath = Path().apply {
            moveTo(w * 0.20f, h * 0.19f)
            lineTo(w * 0.76f, h * 0.50f)
            lineTo(w * 0.20f, h * 0.81f)
            close()
        }
        drawPath(
            path = playPath,
            brush = Brush.linearGradient(
                colors = listOf(Color(0xFFFFE042), Co3xGoldDeep),
                start = Offset.Zero,
                end = Offset(w, h)
            )
        )
        drawArc(
            brush = Brush.linearGradient(listOf(Co3xGold, Co3xRed)),
            startAngle = -60f,
            sweepAngle = 120f,
            useCenter = false,
            style = Stroke(width = w * 0.085f, cap = StrokeCap.Round)
        )
    }
}

@Composable
fun Co3xResilientImage(
    movie: MovieItem,
    apiClient: Co3xApiClient,
    isBackdrop: Boolean = false,
    contentScale: ContentScale = ContentScale.Crop,
    modifier: Modifier = Modifier
) {
    val initialRaw = if (isBackdrop) {
        movie.backdrop.ifBlank { movie.poster.ifBlank { movie.image } }
    } else {
        movie.poster.ifBlank { movie.image }
    }
    val initialClean = remember(initialRaw, isBackdrop) {
        if (isBackdrop) Co3xApiClient.toBackdropUrl(initialRaw) else Co3xApiClient.sanitizePosterUrl(initialRaw)
    }

    var currentUrl by remember(movie.normalizedKey(), initialClean, isBackdrop) {
        mutableStateOf(initialClean)
    }
    var stage by remember(movie.normalizedKey(), initialClean, isBackdrop) {
        mutableIntStateOf(if (initialClean.isNotBlank()) 0 else 2)
    }

    LaunchedEffect(stage, movie.normalizedKey()) {
        if (stage == 2) {
            val resolved = apiClient.resolvePosterFallback(movie)
            val candidate = if (isBackdrop) {
                Co3xApiClient.toBackdropUrl(resolved?.backdrop?.ifBlank { resolved.poster })
            } else {
                Co3xApiClient.sanitizePosterUrl(resolved?.poster)
            }
            if (candidate.isNotBlank()) {
                currentUrl = candidate
                stage = 3
            } else {
                stage = 4
            }
        }
    }

    val context = LocalContext.current
    if (currentUrl.isBlank() || stage >= 4) {
        Box(
            modifier = modifier.background(
                Brush.verticalGradient(listOf(Color(0xFF211A08), Color(0xFF0B0A08)))
            ),
            contentAlignment = Alignment.Center
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(8.dp)) {
                Icon(Icons.Default.Movie, contentDescription = null, tint = Co3xGold.copy(alpha = 0.7f), modifier = Modifier.size(30.dp))
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = movie.title,
                    color = Co3xTextMuted,
                    fontSize = 11.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    } else {
        SubcomposeAsyncImage(
            model = ImageRequest.Builder(context)
                .data(currentUrl)
                .crossfade(true)
                .build(),
            contentDescription = movie.title,
            contentScale = contentScale,
            modifier = modifier,
            loading = {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Brush.verticalGradient(listOf(Co3xSurfaceElevated, Co3xSurface)))
                )
            },
            onError = {
                when (stage) {
                    0 -> {
                        if (!currentUrl.contains("/api/proxy")) {
                            currentUrl = apiClient.toAbsProxyUrl("/api/proxy?url=${java.net.URLEncoder.encode(currentUrl, "UTF-8")}")
                            stage = 1
                        } else {
                            stage = 2
                        }
                    }
                    1 -> stage = 2
                    3 -> {
                        if (!currentUrl.contains("/api/proxy")) {
                            currentUrl = apiClient.toAbsProxyUrl("/api/proxy?url=${java.net.URLEncoder.encode(currentUrl, "UTF-8")}")
                            stage = 4
                        } else {
                            stage = 4
                        }
                    }
                    else -> stage = 4
                }
            }
        )
    }
}

@Composable
fun PosterMovieCard(
    movie: MovieItem,
    apiClient: Co3xApiClient,
    inWatchlist: Boolean,
    onOpenDetails: () -> Unit,
    onQuickWatch: () -> Unit,
    onToggleWatchlist: () -> Unit,
    modifier: Modifier = Modifier
) {
    val qualityBadge = remember(movie) { movie.primaryQualityBadge() }
    val audioLine = remember(movie) { movie.audioSummary() }

    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(Co3xSurface)
            .border(1.dp, Co3xBorderSubtle, RoundedCornerShape(12.dp))
            .clickable { onOpenDetails() }
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RoundedCornerShape(topStart = 12.dp, topEnd = 12.dp))
        ) {
            Co3xResilientImage(
                movie = movie,
                apiClient = apiClient,
                modifier = Modifier.fillMaxSize()
            )

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0.55f to Color.Transparent,
                            1f to Color(0xCC070709)
                        )
                    )
            )

            if (qualityBadge.isNotBlank()) {
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = Color(0xCC070709),
                    border = BorderStroke(1.dp, Co3xBorderStrong),
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(7.dp)
                ) {
                    Text(
                        text = qualityBadge,
                        color = Co3xGold,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.ExtraBold,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                    )
                }
            }

            Surface(
                shape = CircleShape,
                color = if (inWatchlist) Co3xGold else Color(0xB3070709),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(7.dp)
                    .size(28.dp)
                    .clickable { onToggleWatchlist() }
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = if (inWatchlist) Icons.Default.Check else Icons.Default.Add,
                        contentDescription = "Watchlist",
                        tint = if (inWatchlist) Co3xBlack else Co3xTextPrimary,
                        modifier = Modifier.size(16.dp)
                    )
                }
            }

            Surface(
                shape = CircleShape,
                color = Co3xRed.copy(alpha = 0.92f),
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(7.dp)
                    .size(30.dp)
                    .clickable { onQuickWatch() }
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Default.PlayArrow,
                        contentDescription = "Watch",
                        tint = Co3xTextPrimary,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }

        Column(modifier = Modifier.padding(horizontal = 9.dp, vertical = 8.dp)) {
            Text(
                text = movie.title,
                color = Co3xTextPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(modifier = Modifier.height(3.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(
                    text = buildString {
                        if (movie.year != null) append("${movie.year} • ")
                        append(if (movie.isSeries()) "Series" else "Movie")
                    },
                    color = Co3xTextMuted,
                    fontSize = 11.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false)
                )
            }
            Text(
                text = audioLine,
                color = Co3xGold.copy(alpha = 0.85f),
                fontSize = 10.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
fun SectionHeaderRow(
    title: String,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                modifier = Modifier
                    .width(4.dp)
                    .height(18.dp)
                    .clip(RoundedCornerShape(4.dp))
                    .background(Co3xGold)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.ExtraBold
            )
        }
        if (actionLabel != null && onAction != null) {
            Text(
                text = actionLabel,
                color = Co3xGold,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .clickable { onAction() }
                    .padding(horizontal = 6.dp, vertical = 4.dp)
            )
        }
    }
}

@Composable
fun FilterChipStrip(
    items: List<Pair<String, String>>,
    selectedKey: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        items.forEach { (key, label) ->
            val selected = key == selectedKey
            Surface(
                shape = RoundedCornerShape(999.dp),
                color = if (selected) Co3xGold else Co3xSurfaceElevated,
                border = BorderStroke(1.dp, if (selected) Co3xGold else Co3xBorderSubtle),
                modifier = Modifier.clickable { onSelect(key) }
            ) {
                Text(
                    text = label,
                    color = if (selected) Co3xBlack else Co3xTextSecondary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp)
                )
            }
        }
    }
}
