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
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import com.co3xmovies.app.data.local.Co3xStorage
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.ui.components.Co3xResilientImage
import com.co3xmovies.app.ui.theme.Co3xBlack
import com.co3xmovies.app.ui.theme.Co3xBorderStrong
import com.co3xmovies.app.ui.theme.Co3xBorderSubtle
import com.co3xmovies.app.ui.theme.Co3xGold
import com.co3xmovies.app.ui.theme.Co3xGreen
import com.co3xmovies.app.ui.theme.Co3xRed
import com.co3xmovies.app.ui.theme.Co3xSurface
import com.co3xmovies.app.ui.theme.Co3xSurfaceElevated
import com.co3xmovies.app.ui.theme.Co3xTextMuted
import com.co3xmovies.app.ui.theme.Co3xTextPrimary
import com.co3xmovies.app.ui.theme.Co3xTextSecondary
import com.co3xmovies.app.viewmodel.DetailsUiState

@Composable
fun DetailsScreen(
    state: DetailsUiState,
    inWatchlist: Boolean,
    apiClient: Co3xApiClient,
    storage: Co3xStorage,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    onWatchMovie: (MovieItem, Int?) -> Unit,
    onToggleWatchlist: (MovieItem) -> Unit,
    onDownloadMovie: (MovieItem) -> Unit
) {
    val movie = state.movie ?: return
    val details = state.details

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Co3xBlack)
    ) {
        // Top Navigation Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = Co3xSurfaceElevated,
                border = BorderStroke(1.dp, Co3xBorderSubtle),
                modifier = Modifier.clickable { onBack() }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Co3xTextPrimary, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Back", color = Co3xTextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }

            Surface(
                shape = RoundedCornerShape(999.dp),
                color = Co3xSurfaceElevated,
                border = BorderStroke(1.dp, Co3xBorderSubtle)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(Co3xGreen)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("HDHub4u Direct Server", color = Co3xTextSecondary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }

        if (state.isLoading && details == null) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Co3xGold)
            }
            return@Column
        }

        if (state.error != null && details == null) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                    Text("Unable to load details", color = Co3xTextPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold)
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
            return@Column
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 28.dp)
        ) {
            // Hero Backdrop + Poster + Storyline + 3 Requested Action Buttons Only
            item {
                Box(modifier = Modifier.fillMaxWidth()) {
                    Co3xResilientImage(
                        movie = movie,
                        apiClient = apiClient,
                        isBackdrop = true,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(270.dp)
                    )

                    Box(
                        modifier = Modifier
                            .matchParentSize()
                            .background(
                                Brush.verticalGradient(
                                    0.0f to Color(0x88070709),
                                    0.5f to Color(0xD9070709),
                                    1.0f to Co3xBlack
                                )
                            )
                    )

                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 14.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.Bottom
                        ) {
                            Co3xResilientImage(
                                movie = movie,
                                apiClient = apiClient,
                                modifier = Modifier
                                    .width(126.dp)
                                    .aspectRatio(2f / 3f)
                                    .clip(RoundedCornerShape(14.dp))
                                    .border(1.5.dp, Co3xBorderStrong, RoundedCornerShape(14.dp))
                            )
                            Spacer(modifier = Modifier.width(14.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = details?.title?.ifBlank { movie.title } ?: movie.title,
                                    color = Co3xTextPrimary,
                                    fontSize = 22.sp,
                                    fontWeight = FontWeight.Black,
                                    lineHeight = 27.sp
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(16.dp))

                        Text(
                            text = "STORYLINE",
                            color = Co3xGold,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.ExtraBold,
                            letterSpacing = 1.sp
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = details?.storyline?.ifBlank { "Stream directly in high quality on CO3XMOVIES." }
                                ?: "Stream directly in high quality on CO3XMOVIES.",
                            color = Co3xTextSecondary,
                            fontSize = 14.sp,
                            lineHeight = 21.sp
                        )

                        Spacer(modifier = Modifier.height(18.dp))

                        // Preserve ONLY the 3 Main Action Buttons: Watch Movie, Watch List, Download
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Button(
                                onClick = { onWatchMovie(movie, null) },
                                colors = ButtonDefaults.buttonColors(containerColor = Co3xRed, contentColor = Co3xTextPrimary),
                                shape = RoundedCornerShape(12.dp),
                                contentPadding = PaddingValues(vertical = 13.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(20.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Watch Movie", fontSize = 15.sp, fontWeight = FontWeight.ExtraBold)
                            }

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                OutlinedButton(
                                    onClick = { onToggleWatchlist(movie) },
                                    shape = RoundedCornerShape(12.dp),
                                    border = BorderStroke(1.dp, if (inWatchlist) Co3xGold else Co3xBorderSubtle),
                                    colors = ButtonDefaults.outlinedButtonColors(
                                        containerColor = if (inWatchlist) Co3xGold.copy(alpha = 0.14f) else Co3xSurfaceElevated,
                                        contentColor = if (inWatchlist) Co3xGold else Co3xTextPrimary
                                    ),
                                    contentPadding = PaddingValues(vertical = 12.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(
                                        imageVector = if (inWatchlist) Icons.Default.Check else Icons.Default.Add,
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = if (inWatchlist) "In Watch List" else "Watch List",
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }

                                Button(
                                    onClick = { onDownloadMovie(movie) },
                                    shape = RoundedCornerShape(12.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = Co3xGold, contentColor = Co3xBlack),
                                    contentPadding = PaddingValues(vertical = 12.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Default.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Download", fontSize = 14.sp, fontWeight = FontWeight.ExtraBold)
                                }
                            }
                        }
                    }
                }
            }

            // Web Series Episodes Section
            if (movie.isSeries() || details?.mediaType == "tv") {
                item {
                    Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
                        Text(
                            text = "EPISODES",
                            color = Co3xGold,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.ExtraBold,
                            letterSpacing = 1.sp
                        )
                        if (state.isStreamsLoading && state.servers.isEmpty()) {
                            Spacer(modifier = Modifier.height(10.dp))
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                CircularProgressIndicator(color = Co3xGold, modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                                Spacer(modifier = Modifier.width(10.dp))
                                Text("Loading episodes...", color = Co3xTextMuted, fontSize = 13.sp)
                            }
                        }
                    }
                }

                itemsIndexed(state.servers) { idx, srv ->
                    val saved = storage.getProgress(movie, idx)
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = Co3xSurface,
                        border = BorderStroke(1.dp, Co3xBorderSubtle),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 5.dp)
                            .clickable { onWatchMovie(movie, idx) }
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 14.dp, vertical = 13.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Surface(
                                    shape = CircleShape,
                                    color = Co3xRed.copy(alpha = 0.2f),
                                    modifier = Modifier.size(34.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(Icons.Default.PlayArrow, contentDescription = null, tint = Co3xRed, modifier = Modifier.size(18.dp))
                                    }
                                }
                                Spacer(modifier = Modifier.width(12.dp))
                                Text(
                                    text = srv.name.ifBlank { "Episode ${idx + 1}" },
                                    color = Co3xTextPrimary,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            if (saved != null && saved.positionMs > 5000L) {
                                val sec = saved.positionMs / 1000L
                                Text(
                                    text = String.format("%02d:%02d", sec / 60, sec % 60),
                                    color = Co3xGold,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
