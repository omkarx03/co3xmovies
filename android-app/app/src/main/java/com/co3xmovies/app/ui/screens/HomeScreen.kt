package com.co3xmovies.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.co3xmovies.app.data.api.Co3xApiClient
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.ui.components.Co3xResilientImage
import com.co3xmovies.app.ui.components.FilterChipStrip
import com.co3xmovies.app.ui.components.PosterMovieCard
import com.co3xmovies.app.ui.components.SectionHeaderRow
import com.co3xmovies.app.ui.theme.Co3xBlack
import com.co3xmovies.app.ui.theme.Co3xBorderStrong
import com.co3xmovies.app.ui.theme.Co3xBorderSubtle
import com.co3xmovies.app.ui.theme.Co3xGold
import com.co3xmovies.app.ui.theme.Co3xRed
import com.co3xmovies.app.ui.theme.Co3xSurface
import com.co3xmovies.app.ui.theme.Co3xSurfaceElevated
import com.co3xmovies.app.ui.theme.Co3xTextMuted
import com.co3xmovies.app.ui.theme.Co3xTextPrimary
import com.co3xmovies.app.ui.theme.Co3xTextSecondary
import com.co3xmovies.app.viewmodel.HomeUiState
import kotlinx.coroutines.delay

private val WORLDWIDE_TABS = listOf(
    "worldwide" to "All Worldwide",
    "hollywood" to "Hollywood",
    "bollywood" to "Bollywood",
    "south" to "South Indian",
    "korean" to "Korean",
    "anime" to "Anime",
    "spanish" to "Spanish",
    "punjabi" to "Punjabi",
    "netflix" to "Netflix",
    "amazon-prime" to "Prime Video",
    "dual-audio" to "Dual Audio"
)

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun HomeScreen(
    state: HomeUiState,
    watchlist: List<MovieItem>,
    apiClient: Co3xApiClient,
    onRetry: () -> Unit,
    onOpenDetails: (MovieItem) -> Unit,
    onWatchNow: (MovieItem) -> Unit,
    onToggleWatchlist: (MovieItem) -> Unit,
    onSeeAllMovies: (String) -> Unit,
    onSelectWorldCat: (String) -> Unit,
    onChangeServer: () -> Unit = {},
    onAutoDiscover: () -> Unit = {}
) {
    val hasAnyContent = state.featured.isNotEmpty() || state.trending.isNotEmpty() || state.latest.isNotEmpty()
    if (state.isLoading && !hasAnyContent) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                CircularProgressIndicator(color = Co3xGold)
                Spacer(modifier = Modifier.height(12.dp))
                Text("Loading CO3XMOVIES catalog...", color = Co3xTextSecondary, fontSize = 14.sp)
            }
        }
        return
    }

    if (state.error != null && !hasAnyContent) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier.padding(24.dp)
            ) {
                Text("Unable to load catalog", color = Co3xTextPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Spacer(modifier = Modifier.height(8.dp))
                Text(state.error, color = Co3xTextMuted, fontSize = 13.sp)
                Spacer(modifier = Modifier.height(16.dp))
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(
                            onClick = onRetry,
                            colors = ButtonDefaults.buttonColors(containerColor = Co3xGold, contentColor = Co3xBlack)
                        ) {
                            Text("Retry", fontWeight = FontWeight.Bold)
                        }
                        OutlinedButton(
                            onClick = onAutoDiscover,
                            border = BorderStroke(1.dp, Co3xGold.copy(alpha = 0.7f))
                        ) {
                            Text("Auto-Find PC", color = Co3xGold, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    OutlinedButton(
                        onClick = onChangeServer,
                        border = BorderStroke(1.dp, Co3xBorderStrong)
                    ) {
                        Text("Server URL", color = Co3xTextPrimary, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
        return
    }

    val isInWatchlist: (MovieItem) -> Boolean = { m ->
        val k = m.normalizedKey()
        watchlist.any { it.normalizedKey() == k }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp)
    ) {
        if (state.heroItems.isNotEmpty()) {
            item {
                val pagerState = rememberPagerState(pageCount = { state.heroItems.size })
                LaunchedEffect(state.heroItems.size) {
                    while (true) {
                        delay(6000L)
                        if (state.heroItems.size > 1) {
                            val next = (pagerState.currentPage + 1) % state.heroItems.size
                            pagerState.animateScrollToPage(next)
                        }
                    }
                }

                Column(modifier = Modifier.fillMaxWidth()) {
                    HorizontalPager(
                        state = pagerState,
                        modifier = Modifier.fillMaxWidth()
                    ) { page ->
                        val heroMovie = state.heroItems[page]
                        HeroSpotlightCard(
                            movie = heroMovie,
                            apiClient = apiClient,
                            inWatchlist = isInWatchlist(heroMovie),
                            onWatchNow = { onWatchNow(heroMovie) },
                            onViewDetails = { onOpenDetails(heroMovie) },
                            onToggleWatchlist = { onToggleWatchlist(heroMovie) }
                        )
                    }

                    if (state.heroItems.size > 1) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 10.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            repeat(state.heroItems.size) { idx ->
                                val active = idx == pagerState.currentPage
                                Box(
                                    modifier = Modifier
                                        .padding(horizontal = 4.dp)
                                        .height(6.dp)
                                        .width(if (active) 22.dp else 6.dp)
                                        .clip(CircleShape)
                                        .background(if (active) Co3xGold else Co3xTextMuted.copy(alpha = 0.4f))
                                )
                            }
                        }
                    }
                }
            }
        }

        if (state.featured.isNotEmpty()) {
            item {
                MovieShelfSection(
                    title = "Featured Movies",
                    items = state.featured,
                    apiClient = apiClient,
                    isInWatchlist = isInWatchlist,
                    onSeeAll = { onSeeAllMovies("featured") },
                    onOpenDetails = onOpenDetails,
                    onQuickWatch = onWatchNow,
                    onToggleWatchlist = onToggleWatchlist
                )
            }
        }

        if (state.trending.isNotEmpty()) {
            item {
                MovieShelfSection(
                    title = "Trending Movies",
                    items = state.trending,
                    apiClient = apiClient,
                    isInWatchlist = isInWatchlist,
                    onSeeAll = { onSeeAllMovies("trending") },
                    onOpenDetails = onOpenDetails,
                    onQuickWatch = onWatchNow,
                    onToggleWatchlist = onToggleWatchlist
                )
            }
        }

        if (state.latest.isNotEmpty()) {
            item {
                MovieShelfSection(
                    title = "New Releases",
                    items = state.latest,
                    apiClient = apiClient,
                    isInWatchlist = isInWatchlist,
                    onSeeAll = { onSeeAllMovies("all") },
                    onOpenDetails = onOpenDetails,
                    onQuickWatch = onWatchNow,
                    onToggleWatchlist = onToggleWatchlist
                )
            }
        }

        if (state.popular.isNotEmpty()) {
            item {
                MovieShelfSection(
                    title = "Popular Movies",
                    items = state.popular,
                    apiClient = apiClient,
                    isInWatchlist = isInWatchlist,
                    onSeeAll = { onSeeAllMovies("top_rated") },
                    onOpenDetails = onOpenDetails,
                    onQuickWatch = onWatchNow,
                    onToggleWatchlist = onToggleWatchlist
                )
            }
        }

        if (state.recommended.isNotEmpty()) {
            item {
                MovieShelfSection(
                    title = "Recommended Movies",
                    items = state.recommended,
                    apiClient = apiClient,
                    isInWatchlist = isInWatchlist,
                    onSeeAll = { onSeeAllMovies("hollywood") },
                    onOpenDetails = onOpenDetails,
                    onQuickWatch = onWatchNow,
                    onToggleWatchlist = onToggleWatchlist
                )
            }
        }

        item {
            Column(modifier = Modifier.fillMaxWidth()) {
                SectionHeaderRow(
                    title = "Worldwide Cinema & Global Shows",
                    actionLabel = "See All →",
                    onAction = { onSeeAllMovies(state.selectedWorldCat) }
                )
                FilterChipStrip(
                    items = WORLDWIDE_TABS,
                    selectedKey = state.selectedWorldCat,
                    onSelect = onSelectWorldCat
                )
                Spacer(modifier = Modifier.height(6.dp))
                if (state.isWorldwideLoading) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(210.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(color = Co3xGold, modifier = Modifier.size(28.dp))
                    }
                } else {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        items(state.worldwide, key = { it.normalizedKey() }) { movie ->
                            PosterMovieCard(
                                movie = movie,
                                apiClient = apiClient,
                                inWatchlist = isInWatchlist(movie),
                                onOpenDetails = { onOpenDetails(movie) },
                                onQuickWatch = { onWatchNow(movie) },
                                onToggleWatchlist = { onToggleWatchlist(movie) },
                                modifier = Modifier.width(138.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HeroSpotlightCard(
    movie: MovieItem,
    apiClient: Co3xApiClient,
    inWatchlist: Boolean,
    onWatchNow: () -> Unit,
    onViewDetails: () -> Unit,
    onToggleWatchlist: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 6.dp)
            .clip(RoundedCornerShape(18.dp))
            .background(Co3xSurface)
            .border(1.dp, Co3xBorderStrong, RoundedCornerShape(18.dp))
            .clickable { onViewDetails() }
    ) {
        Co3xResilientImage(
            movie = movie,
            apiClient = apiClient,
            isBackdrop = true,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .fillMaxWidth()
                .height(315.dp)
        )

        Box(
            modifier = Modifier
                .matchParentSize()
                .background(
                    Brush.verticalGradient(
                        0.0f to Color(0x66070709),
                        0.45f to Color(0xCC070709),
                        1.0f to Color(0xF7070709)
                    )
                )
        )

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.BottomCenter)
                .padding(16.dp),
            verticalAlignment = Alignment.Bottom
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = Color(0x4D7C3AED),
                        border = BorderStroke(1.dp, Color(0x99A855F7))
                    ) {
                        Text(
                            text = if (movie.isSeries()) "New Series" else "New Movie",
                            color = Color(0xFFF3E8FF),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                        )
                    }
                    val q = movie.primaryQualityBadge()
                    if (q.isNotBlank()) {
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = Co3xGold.copy(alpha = 0.16f),
                            border = BorderStroke(1.dp, Co3xGold.copy(alpha = 0.55f))
                        ) {
                            Text(
                                text = q,
                                color = Co3xGold,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.ExtraBold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = movie.title,
                    color = Co3xTextPrimary,
                    fontSize = 21.sp,
                    fontWeight = FontWeight.Black,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = listOfNotNull(
                        movie.year?.toString(),
                        movie.audioSummary(),
                        if (movie.isSeries()) "Web Series" else "Full HD"
                    ).joinToString(" • "),
                    color = Co3xTextSecondary,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(modifier = Modifier.height(12.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Button(
                        onClick = onWatchNow,
                        colors = ButtonDefaults.buttonColors(containerColor = Co3xRed, contentColor = Co3xTextPrimary),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(17.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("Watch Now", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    }

                    OutlinedButton(
                        onClick = onViewDetails,
                        border = BorderStroke(1.dp, Co3xGold.copy(alpha = 0.7f)),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Co3xGold),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text("Details", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }

                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = if (inWatchlist) Co3xGold else Co3xSurfaceElevated,
                        border = BorderStroke(1.dp, if (inWatchlist) Co3xGold else Co3xBorderSubtle),
                        modifier = Modifier
                            .size(38.dp)
                            .clickable { onToggleWatchlist() }
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = if (inWatchlist) Icons.Default.Check else Icons.Default.Add,
                                contentDescription = "Watchlist",
                                tint = if (inWatchlist) Co3xBlack else Co3xTextPrimary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.width(12.dp))
            Co3xResilientImage(
                movie = movie,
                apiClient = apiClient,
                modifier = Modifier
                    .width(92.dp)
                    .aspectRatio(2f / 3f)
                    .clip(RoundedCornerShape(10.dp))
                    .border(1.dp, Co3xBorderStrong, RoundedCornerShape(10.dp))
            )
        }
    }
}

@Composable
private fun MovieShelfSection(
    title: String,
    items: List<MovieItem>,
    apiClient: Co3xApiClient,
    isInWatchlist: (MovieItem) -> Boolean,
    onSeeAll: () -> Unit,
    onOpenDetails: (MovieItem) -> Unit,
    onQuickWatch: (MovieItem) -> Unit,
    onToggleWatchlist: (MovieItem) -> Unit
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeaderRow(
            title = title,
            actionLabel = "See All →",
            onAction = onSeeAll
        )
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            items(items, key = { it.normalizedKey() }) { movie ->
                PosterMovieCard(
                    movie = movie,
                    apiClient = apiClient,
                    inWatchlist = isInWatchlist(movie),
                    onOpenDetails = { onOpenDetails(movie) },
                    onQuickWatch = { onQuickWatch(movie) },
                    onToggleWatchlist = { onToggleWatchlist(movie) },
                    modifier = Modifier.width(138.dp)
                )
            }
        }
    }
}
