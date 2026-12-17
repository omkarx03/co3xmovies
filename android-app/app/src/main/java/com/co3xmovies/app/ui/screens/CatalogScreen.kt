package com.co3xmovies.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.co3xmovies.app.data.api.Co3xApiClient
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.ui.components.FilterChipStrip
import com.co3xmovies.app.ui.components.PosterMovieCard
import com.co3xmovies.app.ui.theme.Co3xBlack
import com.co3xmovies.app.ui.theme.Co3xBorderSubtle
import com.co3xmovies.app.ui.theme.Co3xGold
import com.co3xmovies.app.ui.theme.Co3xSurfaceElevated
import com.co3xmovies.app.ui.theme.Co3xTextMuted
import com.co3xmovies.app.ui.theme.Co3xTextPrimary
import com.co3xmovies.app.ui.theme.Co3xTextSecondary
import com.co3xmovies.app.viewmodel.CatalogUiState

val MOVIE_CATEGORIES = listOf(
    "all" to "All Releases",
    "worldwide" to "Worldwide Mix",
    "hollywood" to "Hollywood",
    "bollywood" to "Bollywood",
    "south" to "South Indian",
    "dual-audio" to "Dual Audio",
    "hindi-dubbed" to "Hindi Dubbed",
    "korean" to "Korean",
    "japanese" to "Japanese",
    "spanish" to "Spanish",
    "french" to "French",
    "punjabi" to "Punjabi",
    "anime" to "Anime",
    "netflix" to "Netflix",
    "amazon-prime" to "Prime Video",
    "4k" to "4K / WEB-DL",
    "action" to "Action",
    "thriller" to "Thriller",
    "comedy" to "Comedy",
    "sci-fi" to "Sci-Fi",
    "horror" to "Horror",
    "drama" to "Drama",
    "crime" to "Crime",
    "romance" to "Romance"
)

val SERIES_CATEGORIES = listOf(
    "web-series" to "All Web Series",
    "shows" to "TV Shows",
    "netflix-series" to "Netflix Series",
    "prime-series" to "Prime Video Series",
    "kdrama" to "K-Drama",
    "anime-series" to "Anime Series",
    "english-series" to "English Series",
    "hindi-series" to "Hindi Series"
)

@Composable
fun CatalogScreen(
    title: String,
    subtitle: String,
    categories: List<Pair<String, String>>,
    state: CatalogUiState,
    watchlist: List<MovieItem>,
    apiClient: Co3xApiClient,
    onSelectCategory: (String) -> Unit,
    onLoadMore: () -> Unit,
    onRetry: () -> Unit,
    onOpenDetails: (MovieItem) -> Unit,
    onWatchNow: (MovieItem) -> Unit,
    onToggleWatchlist: (MovieItem) -> Unit
) {
    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(title, color = Co3xTextPrimary, fontSize = 21.sp, fontWeight = FontWeight.Black)
                Text(subtitle, color = Co3xTextMuted, fontSize = 12.sp)
            }
            if (state.items.isNotEmpty()) {
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = Co3xSurfaceElevated,
                    border = BorderStroke(1.dp, Co3xBorderSubtle)
                ) {
                    Text(
                        text = "${state.items.size} titles",
                        color = Co3xGold,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }
        }

        FilterChipStrip(
            items = categories,
            selectedKey = state.category,
            onSelect = onSelectCategory
        )

        when {
            state.isLoading && state.items.isEmpty() -> {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = Co3xGold)
                }
            }
            state.error != null && state.items.isEmpty() -> {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                        Text("Unable to load titles", color = Co3xTextPrimary, fontWeight = FontWeight.Bold)
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(state.error, color = Co3xTextMuted, fontSize = 13.sp)
                        Spacer(modifier = Modifier.height(14.dp))
                        Button(
                            onClick = onRetry,
                            colors = ButtonDefaults.buttonColors(containerColor = Co3xGold, contentColor = Co3xBlack)
                        ) {
                            Text("Retry", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
            state.items.isEmpty() -> {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("No titles found in this category.", color = Co3xTextSecondary)
                }
            }
            else -> {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 148.dp),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.fillMaxSize()
                ) {
                    items(state.items, key = { it.normalizedKey() }) { movie ->
                        val inWl = watchlist.any { it.normalizedKey() == movie.normalizedKey() }
                        PosterMovieCard(
                            movie = movie,
                            apiClient = apiClient,
                            inWatchlist = inWl,
                            onOpenDetails = { onOpenDetails(movie) },
                            onQuickWatch = { onWatchNow(movie) },
                            onToggleWatchlist = { onToggleWatchlist(movie) }
                        )
                    }

                    if (state.category != "featured" && state.category != "trending") {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 10.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Button(
                                    onClick = onLoadMore,
                                    enabled = !state.isLoadingMore,
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = Co3xSurfaceElevated,
                                        contentColor = Co3xGold
                                    ),
                                    border = BorderStroke(1.dp, Co3xBorderSubtle),
                                    shape = RoundedCornerShape(10.dp)
                                ) {
                                    if (state.isLoadingMore) {
                                        CircularProgressIndicator(color = Co3xGold, modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                                    } else {
                                        Text("Load More Titles", fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
