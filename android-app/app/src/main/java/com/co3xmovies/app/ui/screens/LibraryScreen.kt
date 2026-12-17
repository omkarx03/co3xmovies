package com.co3xmovies.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.co3xmovies.app.data.api.Co3xApiClient
import com.co3xmovies.app.data.model.LocalDownloadItem
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.ui.components.PosterMovieCard
import com.co3xmovies.app.ui.theme.Co3xBlack
import com.co3xmovies.app.ui.theme.Co3xBorderSubtle
import com.co3xmovies.app.ui.theme.Co3xGold
import com.co3xmovies.app.ui.theme.Co3xGreen
import com.co3xmovies.app.ui.theme.Co3xRed
import com.co3xmovies.app.ui.theme.Co3xSurface
import com.co3xmovies.app.ui.theme.Co3xSurfaceElevated
import com.co3xmovies.app.ui.theme.Co3xTextMuted
import com.co3xmovies.app.ui.theme.Co3xTextPrimary
import com.co3xmovies.app.ui.theme.Co3xTextSecondary

@Composable
fun LibraryScreen(
    watchlist: List<MovieItem>,
    downloads: List<LocalDownloadItem>,
    apiClient: Co3xApiClient,
    onOpenDetails: (MovieItem) -> Unit,
    onWatchNow: (MovieItem) -> Unit,
    onToggleWatchlist: (MovieItem) -> Unit,
    onClearWatchlist: () -> Unit,
    onPlayDownload: (LocalDownloadItem) -> Unit,
    onRemoveDownload: (String) -> Unit,
    onClearCompletedDownloads: () -> Unit
) {
    var activeSubTab by remember { mutableIntStateOf(0) } // 0 = Watchlist, 1 = Downloads

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            listOf(
                0 to "Watchlist (${watchlist.size})",
                1 to "Downloads (${downloads.size})"
            ).forEach { (idx, label) ->
                val active = activeSubTab == idx
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = if (active) Co3xGold else Co3xSurfaceElevated,
                    border = BorderStroke(1.dp, if (active) Co3xGold else Co3xBorderSubtle),
                    modifier = Modifier
                        .weight(1f)
                        .clickable { activeSubTab = idx }
                ) {
                    Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 10.dp)) {
                        Text(
                            text = label,
                            color = if (active) Co3xBlack else Co3xTextSecondary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.ExtraBold
                        )
                    }
                }
            }
        }

        if (activeSubTab == 0) {
            if (watchlist.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                        Text("Your Watchlist is Empty", color = Co3xTextPrimary, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        Spacer(modifier = Modifier.height(6.dp))
                        Text("Tap + on any movie or Watch List on Details to save it here.", color = Co3xTextMuted, fontSize = 13.sp)
                    }
                }
            } else {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Saved Movies & Series", color = Co3xTextSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        text = "Clear All",
                        color = Co3xRed,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .clickable { onClearWatchlist() }
                            .padding(6.dp)
                    )
                }

                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 148.dp),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.fillMaxSize()
                ) {
                    items(watchlist, key = { it.normalizedKey() }) { movie ->
                        PosterMovieCard(
                            movie = movie,
                            apiClient = apiClient,
                            inWatchlist = true,
                            onOpenDetails = { onOpenDetails(movie) },
                            onQuickWatch = { onWatchNow(movie) },
                            onToggleWatchlist = { onToggleWatchlist(movie) }
                        )
                    }
                }
            }
        } else {
            if (downloads.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                        Text("No Offline Downloads", color = Co3xTextPrimary, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        Spacer(modifier = Modifier.height(6.dp))
                        Text("Tap Download on any movie Details page with direct MP4/MKV support.", color = Co3xTextMuted, fontSize = 13.sp)
                    }
                }
            } else {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("App Downloads", color = Co3xTextSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        text = "Clear Completed",
                        color = Co3xGold,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .clickable { onClearCompletedDownloads() }
                            .padding(6.dp)
                    )
                }

                LazyColumn(
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxSize()
                ) {
                    items(downloads, key = { it.id }) { item ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = Co3xSurface,
                            border = BorderStroke(1.dp, Co3xBorderSubtle),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = item.title,
                                            color = Co3xTextPrimary,
                                            fontSize = 15.sp,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            text = "${item.quality} • ${item.status.replaceFirstChar { it.uppercase() }}",
                                            color = when (item.status) {
                                                "completed" -> Co3xGreen
                                                "failed" -> Co3xRed
                                                else -> Co3xGold
                                            },
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    }
                                    Row {
                                        if (item.status == "completed") {
                                            IconButton(onClick = { onPlayDownload(item) }) {
                                                Icon(Icons.Default.PlayArrow, contentDescription = "Play", tint = Co3xGold)
                                            }
                                        }
                                        IconButton(onClick = { onRemoveDownload(item.id) }) {
                                            Icon(Icons.Default.Delete, contentDescription = "Delete", tint = Co3xTextMuted)
                                        }
                                    }
                                }
                                if (item.status == "downloading") {
                                    Spacer(modifier = Modifier.height(8.dp))
                                    LinearProgressIndicator(
                                        progress = { (item.progressPercent / 100f).coerceIn(0f, 1f) },
                                        color = Co3xGold,
                                        trackColor = Co3xSurfaceElevated,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(4.dp)
                                            .clip(RoundedCornerShape(4.dp))
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
