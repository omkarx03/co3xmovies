package com.co3xmovies.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.LiveTv
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.co3xmovies.app.ui.components.Co3xBrandHeader
import com.co3xmovies.app.ui.components.Co3xEmblem
import com.co3xmovies.app.ui.player.PlayerOverlay
import com.co3xmovies.app.ui.screens.CatalogScreen
import com.co3xmovies.app.ui.screens.DetailsScreen
import com.co3xmovies.app.ui.screens.HomeScreen
import com.co3xmovies.app.ui.screens.LibraryScreen
import com.co3xmovies.app.ui.screens.MOVIE_CATEGORIES
import com.co3xmovies.app.ui.screens.SERIES_CATEGORIES
import com.co3xmovies.app.ui.screens.SearchScreen
import com.co3xmovies.app.ui.theme.Co3xBlack
import com.co3xmovies.app.ui.theme.Co3xBorderSubtle
import com.co3xmovies.app.ui.theme.Co3xGold
import com.co3xmovies.app.ui.theme.Co3xMoviesTheme
import com.co3xmovies.app.ui.theme.Co3xRed
import com.co3xmovies.app.ui.theme.Co3xSurface
import com.co3xmovies.app.ui.theme.Co3xSurfaceElevated
import com.co3xmovies.app.ui.theme.Co3xTextMuted
import com.co3xmovies.app.ui.theme.Co3xTextPrimary
import com.co3xmovies.app.viewmodel.MainTab
import com.co3xmovies.app.viewmodel.MainViewModel
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {

    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        )

        setContent {
            Co3xMoviesTheme {
                Co3xAppRoot(viewModel = viewModel)
            }
        }
    }
}

@Composable
private fun Co3xAppRoot(viewModel: MainViewModel) {
    val selectedTab by viewModel.selectedTab.collectAsState()
    val isServerOnline by viewModel.isServerOnline.collectAsState()
    val homeState by viewModel.homeState.collectAsState()
    val moviesState by viewModel.moviesState.collectAsState()
    val seriesState by viewModel.seriesState.collectAsState()
    val searchState by viewModel.searchState.collectAsState()
    val detailsState by viewModel.detailsState.collectAsState()
    val playerState by viewModel.playerState.collectAsState()
    val watchlist by viewModel.watchlist.collectAsState()
    val downloads by viewModel.downloads.collectAsState()
    val toastMsg by viewModel.toastMessage.collectAsState()
    val serverBaseUrl by viewModel.serverBaseUrl.collectAsState()

    var showIntroSplash by remember { mutableStateOf(true) }
    var showServerDialog by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        delay(850L)
        showIntroSplash = false
    }

    LaunchedEffect(toastMsg) {
        if (toastMsg != null) {
            delay(2800L)
            viewModel.clearToast()
        }
    }

    val toggleWatchlistWithToast: (com.co3xmovies.app.data.model.MovieItem) -> Unit = { movie ->
        val added = viewModel.storage.toggleWatchlist(movie)
        viewModel.showToast(if (added) "Added \"${movie.title}\" to Watch List" else "Removed from Watch List")
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF070709), Color(0xFF151004), Color(0xFF070709))
                )
            )
    ) {
        val showChrome = detailsState == null && playerState == null && selectedTab != MainTab.SEARCH

        Scaffold(
            containerColor = Color.Transparent,
            contentWindowInsets = WindowInsets(0, 0, 0, 0),
            topBar = {
                if (showChrome) {
                    Co3xBrandHeader(
                        isServerOnline = isServerOnline,
                        modifier = Modifier.statusBarsPadding(),
                        onServerClick = { showServerDialog = true }
                    )
                }
            },
            bottomBar = {
                if (detailsState == null && playerState == null) {
                    Co3xBottomNav(
                        selectedTab = selectedTab,
                        onSelectTab = { tab -> viewModel.selectTab(tab) }
                    )
                }
            }
        ) { innerPadding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                when (selectedTab) {
                    MainTab.HOME -> {
                        HomeScreen(
                            state = homeState,
                            watchlist = watchlist,
                            apiClient = viewModel.apiClient,
                            onRetry = { viewModel.loadHome() },
                            onOpenDetails = { viewModel.openDetails(it) },
                            onWatchNow = { viewModel.watchMovie(it) },
                            onToggleWatchlist = toggleWatchlistWithToast,
                            onSeeAllMovies = { cat -> viewModel.selectTab(MainTab.MOVIES, cat) },
                            onSelectWorldCat = { viewModel.selectWorldwideCategory(it) },
                            onChangeServer = { showServerDialog = true },
                            onAutoDiscover = { viewModel.autoDiscoverServer() }
                        )
                    }

                    MainTab.MOVIES -> {
                        CatalogScreen(
                            title = "Worldwide Movies",
                            subtitle = "Explore global releases directly on CO3XMOVIES",
                            categories = MOVIE_CATEGORIES,
                            state = moviesState,
                            watchlist = watchlist,
                            apiClient = viewModel.apiClient,
                            onSelectCategory = { viewModel.loadMoviesCategory(it) },
                            onLoadMore = { viewModel.loadMoreMovies() },
                            onRetry = { viewModel.loadMoviesCategory(moviesState.category) },
                            onOpenDetails = { viewModel.openDetails(it) },
                            onWatchNow = { viewModel.watchMovie(it) },
                            onToggleWatchlist = toggleWatchlistWithToast
                        )
                    }

                    MainTab.SERIES -> {
                        CatalogScreen(
                            title = "Web Series & Global Shows",
                            subtitle = "Stream complete seasons and episodes",
                            categories = SERIES_CATEGORIES,
                            state = seriesState,
                            watchlist = watchlist,
                            apiClient = viewModel.apiClient,
                            onSelectCategory = { viewModel.loadSeriesCategory(it) },
                            onLoadMore = { viewModel.loadMoreSeries() },
                            onRetry = { viewModel.loadSeriesCategory(seriesState.category) },
                            onOpenDetails = { viewModel.openDetails(it) },
                            onWatchNow = { viewModel.watchMovie(it) },
                            onToggleWatchlist = toggleWatchlistWithToast
                        )
                    }

                    MainTab.SEARCH -> {
                        BackHandler(enabled = detailsState == null && playerState == null) {
                            viewModel.selectTab(MainTab.HOME)
                        }
                        Box(modifier = Modifier.statusBarsPadding()) {
                            SearchScreen(
                                state = searchState,
                                watchlist = watchlist,
                                apiClient = viewModel.apiClient,
                                onQueryChange = { viewModel.onSearchQueryChanged(it) },
                                onSubmitSearch = { viewModel.submitSearch() },
                                onSelectFilter = { viewModel.selectSearchFilter(it) },
                                onCloseSearch = { viewModel.selectTab(MainTab.HOME) },
                                onOpenDetails = { viewModel.openDetails(it) },
                                onWatchNow = { viewModel.watchMovie(it) },
                                onToggleWatchlist = toggleWatchlistWithToast
                            )
                        }
                    }

                    MainTab.LIBRARY -> {
                        LibraryScreen(
                            watchlist = watchlist,
                            downloads = downloads,
                            apiClient = viewModel.apiClient,
                            onOpenDetails = { viewModel.openDetails(it) },
                            onWatchNow = { viewModel.watchMovie(it) },
                            onToggleWatchlist = toggleWatchlistWithToast,
                            onClearWatchlist = { viewModel.storage.clearWatchlist() },
                            onPlayDownload = { viewModel.playLocalFile(it) },
                            onRemoveDownload = { viewModel.storage.removeDownload(it) },
                            onClearCompletedDownloads = { viewModel.storage.clearCompletedDownloads() }
                        )
                    }
                }
            }
        }

        // Fullscreen Movie / Series Details Overlay
        detailsState?.let { det ->
            BackHandler(enabled = playerState == null) {
                viewModel.closeDetails()
            }
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Co3xBlack)
                    .statusBarsPadding()
                    .navigationBarsPadding()
            ) {
                val m = det.movie
                val inWl = m != null && watchlist.any { it.normalizedKey() == m.normalizedKey() }
                DetailsScreen(
                    state = det,
                    inWatchlist = inWl,
                    apiClient = viewModel.apiClient,
                    storage = viewModel.storage,
                    onBack = { viewModel.closeDetails() },
                    onRetry = { m?.let { viewModel.openDetails(it) } },
                    onWatchMovie = { movie, epIdx -> viewModel.watchMovie(movie, epIdx) },
                    onToggleWatchlist = toggleWatchlistWithToast,
                    onDownloadMovie = { viewModel.initiateMovieDownload(it) }
                )
            }
        }

        // Native Media3 Video Player Overlay (keyed by movie so previous player releases cleanly)
        playerState?.let { pState ->
            key(pState.movie.normalizedKey()) {
                PlayerOverlay(
                    state = pState,
                    apiClient = viewModel.apiClient,
                    storage = viewModel.storage,
                    onSelectEpisode = { idx -> viewModel.selectPlayerEpisode(idx) },
                    onSwitchToBackup = { viewModel.switchToBackupMirror() },
                    onRetryStream = { viewModel.watchMovie(pState.movie, pState.activeIdx, forceRefresh = true) },
                    onClose = { viewModel.closePlayer() }
                )
            }
        }

        // Toast Banner
        if (toastMsg != null) {
            Surface(
                shape = RoundedCornerShape(999.dp),
                color = Co3xSurfaceElevated,
                border = BorderStroke(1.dp, Co3xGold),
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .navigationBarsPadding()
                    .padding(bottom = 80.dp, start = 20.dp, end = 20.dp)
            ) {
                Text(
                    text = toastMsg.orEmpty(),
                    color = Co3xTextPrimary,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)
                )
            }
        }

        // Branded Launch Splash Overlay
        AnimatedVisibility(
            visible = showIntroSplash,
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Co3xBlack),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Co3xEmblem(modifier = Modifier.size(72.dp))
                    Spacer(modifier = Modifier.height(14.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("CO3", color = Co3xTextPrimary, fontSize = 26.sp, fontWeight = FontWeight.Black)
                        Text("X", color = Co3xRed, fontSize = 26.sp, fontWeight = FontWeight.Black)
                        Text(" MOVIES", color = Co3xGold, fontSize = 26.sp, fontWeight = FontWeight.Black)
                    }
                    Spacer(modifier = Modifier.height(6.dp))
                    Text("HD STREAMING CINEMA", color = Co3xTextMuted, fontSize = 11.sp, letterSpacing = 2.sp)
                }
            }
        }

        if (showServerDialog) {
            ServerSettingsDialog(
                currentUrl = serverBaseUrl,
                defaultLanUrl = viewModel.apiClient.defaultLanUrl(),
                onDismiss = { showServerDialog = false },
                onAutoDiscover = {
                    showServerDialog = false
                    viewModel.autoDiscoverServer()
                },
                onSave = { newUrl ->
                    showServerDialog = false
                    viewModel.updateServerBaseUrl(newUrl)
                }
            )
        }
    }
}

@Composable
private fun ServerSettingsDialog(
    currentUrl: String,
    defaultLanUrl: String,
    onDismiss: () -> Unit,
    onAutoDiscover: () -> Unit,
    onSave: (String) -> Unit
) {
    var draft by remember(currentUrl) { mutableStateOf(currentUrl) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Co3xSurface,
        title = { Text("Server Connection", color = Co3xTextPrimary, fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "Default mode works directly on ANY device & network (4G/5G/Wi-Fi, no PC needed). Optionally enter a remote URL:",
                    color = Co3xTextMuted,
                    fontSize = 12.sp
                )
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    singleLine = true,
                    label = { Text("Backend URL", color = Co3xTextMuted) },
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedTextColor = Co3xTextPrimary,
                        unfocusedTextColor = Co3xTextPrimary,
                        focusedBorderColor = Co3xGold,
                        unfocusedBorderColor = Co3xBorderSubtle,
                        cursorColor = Co3xGold
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = { draft = defaultLanUrl },
                        border = BorderStroke(1.dp, Co3xGold)
                    ) {
                        Text("Direct (Any Net)", color = Co3xGold, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = onAutoDiscover,
                        border = BorderStroke(1.dp, Co3xBorderSubtle)
                    ) {
                        Text("Auto-Find PC", color = Co3xTextPrimary, fontSize = 11.sp)
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave(draft) },
                colors = ButtonDefaults.buttonColors(containerColor = Co3xGold, contentColor = Co3xBlack)
            ) {
                Text("Save & Connect", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = Co3xTextMuted)
            }
        }
    )
}

private data class BottomNavItem(
    val tab: MainTab,
    val label: String,
    val icon: ImageVector
)

private val NAV_ITEMS = listOf(
    BottomNavItem(MainTab.HOME, "Home", Icons.Default.Home),
    BottomNavItem(MainTab.MOVIES, "Movies", Icons.Default.GridView),
    BottomNavItem(MainTab.SEARCH, "Search", Icons.Default.Search),
    BottomNavItem(MainTab.SERIES, "Series", Icons.Default.LiveTv),
    BottomNavItem(MainTab.LIBRARY, "Library", Icons.Default.Bookmark)
)

@Composable
private fun Co3xBottomNav(
    selectedTab: MainTab,
    onSelectTab: (MainTab) -> Unit
) {
    Surface(
        color = Color(0xEB0B0905),
        border = BorderStroke(1.dp, Co3xBorderSubtle),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 6.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically
        ) {
            NAV_ITEMS.forEach { item ->
                val active = selectedTab == item.tab
                val isSearchBtn = item.tab == MainTab.SEARCH
                val tint = when {
                    active -> Co3xGold
                    isSearchBtn -> Co3xGold.copy(alpha = 0.85f)
                    else -> Co3xTextMuted
                }

                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(10.dp))
                        .then(
                            if (active) Modifier.background(Co3xGold.copy(alpha = 0.12f)) else Modifier
                        )
                        .clickable { onSelectTab(item.tab) }
                        .padding(vertical = 6.dp)
                ) {
                    Icon(
                        imageVector = item.icon,
                        contentDescription = item.label,
                        tint = tint,
                        modifier = Modifier.size(if (isSearchBtn) 22.dp else 20.dp)
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = item.label,
                        color = tint,
                        fontSize = 10.sp,
                        fontWeight = if (active) FontWeight.ExtraBold else FontWeight.SemiBold
                    )
                }
            }
        }
    }
}
