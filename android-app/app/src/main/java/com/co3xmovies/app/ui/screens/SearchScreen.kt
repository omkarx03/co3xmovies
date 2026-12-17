package com.co3xmovies.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.co3xmovies.app.data.api.Co3xApiClient
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.ui.components.PosterMovieCard
import com.co3xmovies.app.ui.theme.Co3xBlack
import com.co3xmovies.app.ui.theme.Co3xBorderStrong
import com.co3xmovies.app.ui.theme.Co3xBorderSubtle
import com.co3xmovies.app.ui.theme.Co3xGold
import com.co3xmovies.app.ui.theme.Co3xSurfaceElevated
import com.co3xmovies.app.ui.theme.Co3xTextMuted
import com.co3xmovies.app.ui.theme.Co3xTextPrimary
import com.co3xmovies.app.ui.theme.Co3xTextSecondary
import com.co3xmovies.app.viewmodel.SearchUiState

private val SEARCH_FILTERS = listOf(
    "all" to "All",
    "movies" to "Movies",
    "series" to "Series",
    "anime" to "Anime"
)

@Composable
fun SearchScreen(
    state: SearchUiState,
    watchlist: List<MovieItem>,
    apiClient: Co3xApiClient,
    onQueryChange: (String) -> Unit,
    onSubmitSearch: () -> Unit,
    onSelectFilter: (String) -> Unit,
    onCloseSearch: () -> Unit,
    onOpenDetails: (MovieItem) -> Unit,
    onWatchNow: (MovieItem) -> Unit,
    onToggleWatchlist: (MovieItem) -> Unit
) {
    val sourceList = if (state.query.isNotBlank()) state.rawResults else state.browsePool
    val filtered = remember(sourceList, state.filter) {
        sourceList.filter { item ->
            when (state.filter) {
                "movies" -> !item.isSeries()
                "series" -> item.isSeries()
                "anime" -> item.isAnime()
                else -> true
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Co3xBlack)
    ) {
        // Sticky Search Header matching screenshot
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Co3xBlack)
                .padding(horizontal = 14.dp, vertical = 10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                IconButton(onClick = onCloseSearch) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Back",
                        tint = Co3xGold
                    )
                }
                Text(
                    text = "Search Movies",
                    color = Co3xTextPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.ExtraBold
                )
                IconButton(onClick = onCloseSearch) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = "Close Search",
                        tint = Co3xGold
                    )
                }
            }

            Spacer(modifier = Modifier.height(6.dp))

            // Gold-bordered full-width search bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(Co3xSurfaceElevated)
                    .border(1.3.dp, Co3xGold.copy(alpha = 0.78f), RoundedCornerShape(14.dp))
                    .padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Default.Search,
                    contentDescription = null,
                    tint = Co3xGold,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(modifier = Modifier.width(10.dp))
                Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (state.query.isEmpty()) {
                        Text(
                            text = "Search movies...",
                            color = Co3xTextMuted,
                            fontSize = 15.sp
                        )
                    }
                    BasicTextField(
                        value = state.query,
                        onValueChange = onQueryChange,
                        singleLine = true,
                        textStyle = TextStyle(color = Co3xTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium),
                        cursorBrush = SolidColor(Co3xGold),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(onSearch = { onSubmitSearch() }),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                if (state.query.isNotEmpty()) {
                    IconButton(onClick = { onQueryChange("") }, modifier = Modifier.size(28.dp)) {
                        Icon(
                            imageVector = Icons.Default.Close,
                            contentDescription = "Clear",
                            tint = Co3xTextSecondary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Filter Pills: All / Movies / Series / Anime
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                SEARCH_FILTERS.forEach { (key, label) ->
                    val selected = state.filter == key
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = if (selected) Co3xGold else Co3xSurfaceElevated,
                        border = BorderStroke(1.dp, if (selected) Co3xGold else Co3xBorderSubtle),
                        modifier = Modifier
                            .weight(1f)
                            .clickable { onSelectFilter(key) }
                    ) {
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 8.dp)) {
                            Text(
                                text = label,
                                color = if (selected) Co3xBlack else Co3xTextSecondary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = if (state.query.isNotBlank()) "Search Results" else "Popular & Trending",
                        color = Co3xTextPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.ExtraBold
                    )
                    if (state.isLoading) {
                        Spacer(modifier = Modifier.width(8.dp))
                        CircularProgressIndicator(color = Co3xGold, modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    }
                }
                Text(
                    text = if (state.isLoading && state.query.isNotBlank()) "Searching..." else "Found: ${filtered.size}",
                    color = Co3xTextMuted,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }

        if (filtered.isEmpty() && !state.isLoading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                    Text(
                        text = if (state.query.isNotBlank()) "No matching titles found" else "Type a title to search",
                        color = Co3xTextPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "Search movies, web series, 4K WEB-DL, or anime across CO3XMOVIES.",
                        color = Co3xTextMuted,
                        fontSize = 13.sp
                    )
                }
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 148.dp),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                items(filtered, key = { it.normalizedKey() }) { movie ->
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
            }
        }
    }
}
