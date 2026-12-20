package com.co3xmovies.app.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.co3xmovies.app.Co3xApplication
import com.co3xmovies.app.data.api.Co3xApiClient
import com.co3xmovies.app.data.local.Co3xStorage
import com.co3xmovies.app.data.model.DownloadLink
import com.co3xmovies.app.data.model.LocalDownloadItem
import com.co3xmovies.app.data.model.MovieDetails
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.data.model.StreamServer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class MainTab { HOME, MOVIES, SEARCH, SERIES, LIBRARY }

data class HomeUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val heroItems: List<MovieItem> = emptyList(),
    val featured: List<MovieItem> = emptyList(),
    val trending: List<MovieItem> = emptyList(),
    val latest: List<MovieItem> = emptyList(),
    val popular: List<MovieItem> = emptyList(),
    val recommended: List<MovieItem> = emptyList(),
    val worldwide: List<MovieItem> = emptyList(),
    val selectedWorldCat: String = "worldwide",
    val isWorldwideLoading: Boolean = false
)

data class CatalogUiState(
    val category: String = "all",
    val page: Int = 1,
    val items: List<MovieItem> = emptyList(),
    val isLoading: Boolean = false,
    val isLoadingMore: Boolean = false,
    val error: String? = null
)

data class SearchUiState(
    val query: String = "",
    val filter: String = "all",
    val rawResults: List<MovieItem> = emptyList(),
    val browsePool: List<MovieItem> = emptyList(),
    val isLoading: Boolean = false,
    val error: String? = null
)

data class DetailsUiState(
    val movie: MovieItem? = null,
    val details: MovieDetails? = null,
    val servers: List<StreamServer> = emptyList(),
    val isLoading: Boolean = false,
    val isStreamsLoading: Boolean = false,
    val error: String? = null,
    val downloadLinks: List<DownloadLink> = emptyList()
)

data class PlayerLaunchState(
    val movie: MovieItem,
    val servers: List<StreamServer>,
    val activeIdx: Int,
    val playableUrl: String,
    val backupUrl: String,
    val isSeries: Boolean,
    val resumePositionMs: Long,
    val isResolvingEpisode: Boolean = false,
    val isLoadingInitial: Boolean = false,
    val loadingMessage: String = "Connecting to HDHub4u server...",
    val errorMessage: String? = null
)

class MainViewModel(application: Application) : AndroidViewModel(application) {

    private val app = application as Co3xApplication
    val apiClient: Co3xApiClient = app.apiClient
    val storage: Co3xStorage = app.storage

    val watchlist: StateFlow<List<MovieItem>> = storage.watchlist
    val downloads: StateFlow<List<LocalDownloadItem>> = storage.downloads

    private val _selectedTab = MutableStateFlow(MainTab.HOME)
    val selectedTab: StateFlow<MainTab> = _selectedTab.asStateFlow()

    private val _isServerOnline = MutableStateFlow<Boolean?>(null)
    val isServerOnline: StateFlow<Boolean?> = _isServerOnline.asStateFlow()

    private val _serverBaseUrl = MutableStateFlow(apiClient.baseUrl)
    val serverBaseUrl: StateFlow<String> = _serverBaseUrl.asStateFlow()

    private val _homeState = MutableStateFlow(HomeUiState())
    val homeState: StateFlow<HomeUiState> = _homeState.asStateFlow()

    private val _moviesState = MutableStateFlow(CatalogUiState(category = "all"))
    val moviesState: StateFlow<CatalogUiState> = _moviesState.asStateFlow()

    private val _seriesState = MutableStateFlow(CatalogUiState(category = "web-series"))
    val seriesState: StateFlow<CatalogUiState> = _seriesState.asStateFlow()

    private val _searchState = MutableStateFlow(SearchUiState())
    val searchState: StateFlow<SearchUiState> = _searchState.asStateFlow()

    private val _detailsState = MutableStateFlow<DetailsUiState?>(null)
    val detailsState: StateFlow<DetailsUiState?> = _detailsState.asStateFlow()

    private val _playerState = MutableStateFlow<PlayerLaunchState?>(null)
    val playerState: StateFlow<PlayerLaunchState?> = _playerState.asStateFlow()

    private val _toastMessage = MutableStateFlow<String?>(null)
    val toastMessage: StateFlow<String?> = _toastMessage.asStateFlow()

    private var searchJob: Job? = null
    private var detailsJob: Job? = null
    private var playJob: Job? = null

    init {
        checkServerPing()
        loadHome()
        startDownloadMonitor()
    }

    fun clearToast() {
        _toastMessage.value = null
    }

    fun showToast(msg: String) {
        _toastMessage.value = msg
    }

    fun updateServerBaseUrl(newUrl: String) {
        val updated = apiClient.updateBaseUrl(newUrl)
        _serverBaseUrl.value = updated
        _isServerOnline.value = null
        _moviesState.value = CatalogUiState(category = _moviesState.value.category)
        _seriesState.value = CatalogUiState(category = _seriesState.value.category)
        _detailsState.value = null
        checkServerPing()
        loadHome()
        if (_selectedTab.value == MainTab.MOVIES) {
            loadMoviesCategory(_moviesState.value.category)
        } else if (_selectedTab.value == MainTab.SERIES) {
            loadSeriesCategory(_seriesState.value.category)
        }
        showToast("Server set to $updated")
    }

    fun autoDiscoverServer() {
        viewModelScope.launch {
            _homeState.update { it.copy(isLoading = true, error = null) }
            showToast("Scanning Wi-Fi for CO3XMOVIES PC server...")
            val found = apiClient.discoverLanServer()
            if (found != null) {
                _serverBaseUrl.value = found
                _isServerOnline.value = true
                showToast("Connected to $found")
                loadHome(allowAutoDiscover = false)
            } else {
                _isServerOnline.value = false
                _homeState.update {
                    it.copy(
                        isLoading = false,
                        error = "No CO3XMOVIES server found on Wi-Fi. Make sure PC server is running on port 3000."
                    )
                }
            }
        }
    }

    private fun checkServerPing() {
        viewModelScope.launch {
            _isServerOnline.value = apiClient.ping()
        }
    }

    private fun startDownloadMonitor() {
        viewModelScope.launch {
            while (true) {
                storage.refreshDownloadStatuses()
                delay(2500L)
            }
        }
    }

    fun selectTab(tab: MainTab, categoryOverride: String? = null) {
        _detailsState.value = null
        _selectedTab.value = tab
        when (tab) {
            MainTab.HOME -> {
                if (_homeState.value.featured.isEmpty() && !_homeState.value.isLoading) loadHome()
            }
            MainTab.MOVIES -> {
                val targetCat = categoryOverride ?: _moviesState.value.category
                if (categoryOverride != null || _moviesState.value.items.isEmpty()) {
                    loadMoviesCategory(targetCat)
                }
            }
            MainTab.SERIES -> {
                val targetCat = categoryOverride ?: _seriesState.value.category
                if (categoryOverride != null || _seriesState.value.items.isEmpty()) {
                    loadSeriesCategory(targetCat)
                }
            }
            MainTab.SEARCH -> {
                if (_searchState.value.query.isBlank() && _searchState.value.browsePool.isEmpty()) {
                    loadDefaultSearchBrowse()
                }
            }
            MainTab.LIBRARY -> {
                storage.refreshDownloadStatuses()
            }
        }
    }

    fun loadHome(allowAutoDiscover: Boolean = true) {
        viewModelScope.launch {
            _homeState.update { it.copy(isLoading = true, error = null) }
            try {
                if (allowAutoDiscover && apiClient.isLocalLanUrl() && !apiClient.probeHealth(apiClient.baseUrl, timeoutMs = 2000L)) {
                    val discovered = apiClient.discoverLanServer()
                    if (discovered != null) {
                        _serverBaseUrl.value = discovered
                        showToast("Auto-connected to $discovered")
                    }
                }

                val bundle = coroutineScope {
                    val featDef = async { apiClient.getFeatured(24) }
                    val trendDef = async { apiClient.getTrending(24) }
                    val latestDef = async { apiClient.getCategory("all", 1) }
                    val popDef = async { apiClient.getCategory("top_rated", 1) }
                    val recDef = async { apiClient.getCategory("hollywood", 1) }
                    val worldDef = async { apiClient.getCategory(_homeState.value.selectedWorldCat, 1) }

                    val featured = featDef.await()
                    val trending = trendDef.await()
                    val latest = latestDef.await()
                    val popular = popDef.await()
                    val recommended = recDef.await()
                    val worldwide = worldDef.await()
                    listOf(featured, trending, latest, popular, recommended, worldwide)
                }

                val featured = bundle[0]
                val trending = bundle[1]
                val latest = bundle[2]
                val popular = bundle[3]
                val recommended = bundle[4]
                val worldwide = bundle[5]
                val hero = (featured + trending).distinctBy { it.normalizedKey() }.take(5)
                val allEmpty = featured.isEmpty() && trending.isEmpty() && latest.isEmpty()

                _isServerOnline.value = !allEmpty || apiClient.ping()
                _homeState.update {
                    it.copy(
                        isLoading = false,
                        error = if (allEmpty) "No movies returned from ${apiClient.baseUrl}. Check PC server & Wi-Fi." else null,
                        heroItems = hero,
                        featured = featured,
                        trending = trending,
                        latest = latest,
                        popular = popular,
                        recommended = recommended,
                        worldwide = worldwide
                    )
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Throwable) {
                if (allowAutoDiscover && apiClient.isLocalLanUrl()) {
                    val discovered = apiClient.discoverLanServer()
                    if (discovered != null && discovered != apiClient.baseUrl) {
                        _serverBaseUrl.value = discovered
                        loadHome(allowAutoDiscover = false)
                        return@launch
                    }
                }
                _isServerOnline.value = false
                _homeState.update {
                    val hint = if (apiClient.isStandaloneMode()) {
                        "Unable to reach movie catalog on your current internet connection (${e.message ?: "Check data/Wi-Fi"})"
                    } else {
                        "Cannot reach ${apiClient.baseUrl} — make sure phone & PC are on same Wi-Fi (${e.message ?: "Connection failed"})"
                    }
                    it.copy(
                        isLoading = false,
                        error = hint
                    )
                }
            }
        }
    }

    fun selectWorldwideCategory(cat: String) {
        viewModelScope.launch {
            _homeState.update { it.copy(selectedWorldCat = cat, isWorldwideLoading = true) }
            try {
                val items = apiClient.getCategory(cat, 1)
                _homeState.update { it.copy(worldwide = items, isWorldwideLoading = false) }
            } catch (_: Throwable) {
                _homeState.update { it.copy(isWorldwideLoading = false) }
            }
        }
    }

    fun loadMoviesCategory(cat: String) {
        viewModelScope.launch {
            _moviesState.update { it.copy(category = cat, page = 1, isLoading = true, error = null) }
            try {
                val list = apiClient.getCategory(cat, 1)
                _moviesState.update { it.copy(items = list, isLoading = false) }
            } catch (e: Throwable) {
                _moviesState.update { it.copy(isLoading = false, error = e.message ?: "Failed to load movies") }
            }
        }
    }

    fun loadMoreMovies() {
        val cur = _moviesState.value
        if (cur.isLoadingMore || cur.category == "featured" || cur.category == "trending") return
        val nextPage = cur.page + 1
        viewModelScope.launch {
            _moviesState.update { it.copy(isLoadingMore = true) }
            try {
                val more = apiClient.getCategory(cur.category, nextPage)
                val merged = (cur.items + more).distinctBy { it.normalizedKey() }
                _moviesState.update { it.copy(items = merged, page = nextPage, isLoadingMore = false) }
            } catch (_: Throwable) {
                _moviesState.update { it.copy(isLoadingMore = false) }
            }
        }
    }

    fun loadSeriesCategory(cat: String) {
        viewModelScope.launch {
            _seriesState.update { it.copy(category = cat, page = 1, isLoading = true, error = null) }
            try {
                val list = apiClient.getCategory(cat, 1)
                _seriesState.update { it.copy(items = list, isLoading = false) }
            } catch (e: Throwable) {
                _seriesState.update { it.copy(isLoading = false, error = e.message ?: "Failed to load web series") }
            }
        }
    }

    fun loadMoreSeries() {
        val cur = _seriesState.value
        if (cur.isLoadingMore) return
        val nextPage = cur.page + 1
        viewModelScope.launch {
            _seriesState.update { it.copy(isLoadingMore = true) }
            try {
                val more = apiClient.getCategory(cur.category, nextPage)
                val merged = (cur.items + more).distinctBy { it.normalizedKey() }
                _seriesState.update { it.copy(items = merged, page = nextPage, isLoadingMore = false) }
            } catch (_: Throwable) {
                _seriesState.update { it.copy(isLoadingMore = false) }
            }
        }
    }

    // ---------------- Search ----------------

    fun onSearchQueryChanged(newQuery: String) {
        _searchState.update { it.copy(query = newQuery, error = null) }
        searchJob?.cancel()
        val trimmed = newQuery.trim()
        if (trimmed.isBlank()) {
            _searchState.update { it.copy(rawResults = emptyList(), isLoading = false) }
            loadDefaultSearchBrowse()
            return
        }
        if (trimmed.length < 2) return
        searchJob = viewModelScope.launch {
            delay(320L)
            executeSearch(trimmed)
        }
    }

    fun submitSearch() {
        val trimmed = _searchState.value.query.trim()
        if (trimmed.isNotBlank()) {
            searchJob?.cancel()
            searchJob = viewModelScope.launch { executeSearch(trimmed) }
        }
    }

    fun selectSearchFilter(filter: String) {
        _searchState.update { it.copy(filter = filter) }
        if (_searchState.value.query.isBlank()) {
            loadDefaultSearchBrowse()
        }
    }

    private fun loadDefaultSearchBrowse() {
        val filter = _searchState.value.filter
        viewModelScope.launch {
            _searchState.update { it.copy(isLoading = true, error = null) }
            try {
                val list = when (filter) {
                    "series" -> apiClient.getCategory("web-series", 1)
                    "anime" -> apiClient.getCategory("anime", 1)
                    else -> apiClient.getFeatured(24)
                }
                _searchState.update { it.copy(browsePool = list, isLoading = false) }
            } catch (e: Throwable) {
                _searchState.update { it.copy(isLoading = false, error = e.message) }
            }
        }
    }

    private suspend fun executeSearch(query: String) {
        _searchState.update { it.copy(isLoading = true, error = null) }
        try {
            val res = apiClient.search(query, 1)
            _searchState.update { it.copy(rawResults = res, isLoading = false) }
        } catch (e: Throwable) {
            _searchState.update { it.copy(isLoading = false, error = e.message ?: "Search failed") }
        }
    }

    // ---------------- Details ----------------

    fun openDetails(movie: MovieItem) {
        detailsJob?.cancel()
        _detailsState.value = DetailsUiState(movie = movie, isLoading = true)
        apiClient.prewarmStreamsAsync(movie)

        detailsJob = viewModelScope.launch {
            try {
                val det = apiClient.getDetails(movie.effectiveSlug(), movie.title)
                if (det == null) {
                    _detailsState.update { it?.copy(isLoading = false, error = "Unable to retrieve details for this title.") }
                    return@launch
                }
                val updatedMovie = movie.copy(
                    poster = Co3xApiClient.sanitizePosterUrl(det.poster).ifBlank { movie.poster },
                    backdrop = Co3xApiClient.toBackdropUrl(det.poster).ifBlank { movie.backdrop },
                    mediaType = det.mediaType.ifBlank { movie.mediaType }
                )
                _detailsState.update {
                    it?.copy(
                        movie = updatedMovie,
                        details = det,
                        isLoading = false,
                        isStreamsLoading = det.mediaType == "tv",
                        downloadLinks = det.downloadLinks
                    )
                }

                if (det.mediaType == "tv" || det.streamPlayers.size > 1) {
                    val streams = apiClient.getStreams(movie.effectiveSlug(), movie.title)
                    _detailsState.update {
                        it?.copy(
                            servers = streams?.servers.orEmpty(),
                            isStreamsLoading = false,
                            downloadLinks = streams?.downloadLinks?.ifEmpty { det.downloadLinks } ?: det.downloadLinks
                        )
                    }
                }
            } catch (e: Throwable) {
                _detailsState.update { it?.copy(isLoading = false, error = e.message ?: "Network error") }
            }
        }
    }

    fun closeDetails() {
        detailsJob?.cancel()
        _detailsState.value = null
    }

    // ---------------- Playback ----------------

    fun watchMovie(movie: MovieItem, preferredEpIdx: Int? = null, forceRefresh: Boolean = false) {
        playJob?.cancel()
        val seriesHint = movie.isSeries()
        val hintedIdx = preferredEpIdx ?: if (seriesHint) storage.getLatestEpisodeIdx(movie) else null

        _playerState.value = PlayerLaunchState(
            movie = movie,
            servers = emptyList(),
            activeIdx = hintedIdx ?: 0,
            playableUrl = "",
            backupUrl = "",
            isSeries = seriesHint,
            resumePositionMs = 0L,
            isLoadingInitial = true,
            loadingMessage = "Connecting to HDHub4u server for \"${movie.title}\"..."
        )

        playJob = viewModelScope.launch {
            try {
                val res = apiClient.getStreams(
                    slugOrUrl = movie.effectiveSlug(),
                    title = movie.title,
                    epIdx = hintedIdx,
                    forceRefresh = forceRefresh
                )
                val resolvedServers = res?.servers.orEmpty()
                if (resolvedServers.isEmpty()) {
                    _playerState.update {
                        it?.copy(
                            isLoadingInitial = false,
                            errorMessage = "No direct playable stream is currently available for this title."
                        )
                    }
                    return@launch
                }

                val isSeries = res?.mediaType.equals("tv", ignoreCase = true) || seriesHint
                val displayServers = if (isSeries) resolvedServers else listOf(resolvedServers.first())
                val startIdx = (hintedIdx ?: 0).coerceIn(0, displayServers.lastIndex)
                val targetSrv = displayServers[startIdx]
                val playableUrl = apiClient.resolvePlayableUrl(targetSrv)
                val backupUrl = apiClient.toAbsProxyUrl(targetSrv.backupProxyM3u8)
                val savedPos = storage.getProgress(movie, startIdx)?.positionMs ?: 0L

                if (playableUrl.isBlank()) {
                    _playerState.update {
                        it?.copy(
                            servers = displayServers,
                            activeIdx = startIdx,
                            isLoadingInitial = false,
                            errorMessage = "Stream link unavailable for Episode ${startIdx + 1}."
                        )
                    }
                    return@launch
                }

                _playerState.update {
                    it?.copy(
                        servers = displayServers,
                        activeIdx = startIdx,
                        playableUrl = playableUrl,
                        backupUrl = backupUrl,
                        isSeries = isSeries,
                        resumePositionMs = savedPos,
                        isLoadingInitial = false,
                        errorMessage = null
                    )
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Throwable) {
                _playerState.update {
                    it?.copy(
                        isLoadingInitial = false,
                        errorMessage = "Could not connect to ${apiClient.baseUrl}: ${e.message ?: "Timeout"}"
                    )
                }
            }
        }
    }

    fun selectPlayerEpisode(epIdx: Int) {
        val current = _playerState.value ?: return
        if (epIdx !in current.servers.indices) return
        val srv = current.servers[epIdx]
        val savedPos = storage.getProgress(current.movie, epIdx)?.positionMs ?: 0L

        if (!srv.lazyResolve && srv.directM3u8.isNotBlank()) {
            val url = apiClient.resolvePlayableUrl(srv)
            val backup = apiClient.toAbsProxyUrl(srv.backupProxyM3u8)
            _playerState.value = current.copy(
                activeIdx = epIdx,
                playableUrl = url,
                backupUrl = backup,
                resumePositionMs = savedPos,
                isResolvingEpisode = false,
                errorMessage = null
            )
            return
        }

        // Lazy-resolve episode on demand (?ep=)
        playJob?.cancel()
        _playerState.value = current.copy(
            activeIdx = epIdx,
            playableUrl = "",
            isResolvingEpisode = true,
            loadingMessage = "Resolving ${srv.name.ifBlank { "Episode ${epIdx + 1}" }}...",
            errorMessage = null
        )

        playJob = viewModelScope.launch {
            try {
                val res = apiClient.getStreams(current.movie.effectiveSlug(), current.movie.title, epIdx = epIdx)
                val hydratedList = res?.servers.orEmpty()
                val merged = current.servers.mapIndexed { idx, old ->
                    val fresh = hydratedList.getOrNull(idx)
                    if (fresh != null && fresh.directM3u8.isNotBlank()) fresh else old
                }
                val resolved = merged.getOrNull(epIdx)
                val playUrl = resolved?.let { apiClient.resolvePlayableUrl(it) }.orEmpty()
                if (playUrl.isBlank()) {
                    _playerState.update {
                        it?.copy(
                            servers = merged,
                            isResolvingEpisode = false,
                            errorMessage = "Could not load stream for ${srv.name.ifBlank { "Episode ${epIdx + 1}" }}."
                        )
                    }
                    return@launch
                }
                _playerState.update {
                    it?.copy(
                        servers = merged,
                        activeIdx = epIdx,
                        playableUrl = playUrl,
                        backupUrl = apiClient.toAbsProxyUrl(resolved?.backupProxyM3u8.orEmpty()),
                        resumePositionMs = savedPos,
                        isResolvingEpisode = false,
                        errorMessage = null
                    )
                }
            } catch (e: Throwable) {
                _playerState.update {
                    it?.copy(
                        isResolvingEpisode = false,
                        errorMessage = "Episode resolution failed: ${e.message ?: "Network error"}"
                    )
                }
            }
        }
    }

    fun switchToBackupMirror(): Boolean {
        val current = _playerState.value ?: return false
        if (current.backupUrl.isBlank() || current.backupUrl == current.playableUrl) return false
        _playerState.value = current.copy(
            playableUrl = current.backupUrl,
            backupUrl = "",
            errorMessage = null
        )
        return true
    }

    fun closePlayer() {
        playJob?.cancel()
        _playerState.value = null
    }

    fun playLocalFile(downloadItem: LocalDownloadItem) {
        val file = java.io.File(downloadItem.filePath)
        if (!file.exists()) {
            showToast("Downloaded file not found on storage.")
            return
        }
        val movie = MovieItem(title = downloadItem.title, poster = downloadItem.poster)
        _playerState.value = PlayerLaunchState(
            movie = movie,
            servers = listOf(StreamServer(name = "Offline (${downloadItem.quality})", directM3u8 = file.toURI().toString(), streamType = "mp4")),
            activeIdx = 0,
            playableUrl = file.toURI().toString(),
            backupUrl = "",
            isSeries = false,
            resumePositionMs = 0L,
            isLoadingInitial = false
        )
    }

    // ---------------- Downloads ----------------

    fun initiateMovieDownload(movie: MovieItem) {
        viewModelScope.launch {
            showToast("Checking downloadable stream for \"${movie.title}\"...")
            try {
                val streams = apiClient.getStreams(movie.effectiveSlug(), movie.title)
                val dlSrv = streams?.servers?.firstOrNull { srv ->
                    srv.directM3u8.isNotBlank() && srv.streamType.equals("mp4", ignoreCase = true)
                }
                if (dlSrv != null) {
                    val fileUrl = apiClient.resolvePlayableUrl(dlSrv)
                    storage.enqueueFileDownload(movie, "", dlSrv.name, fileUrl)
                    showToast("Download started! Check Downloads tab.")
                    return@launch
                }
                val directLink = streams?.downloadLinks?.firstOrNull {
                    Regex("\\.(mp4|mkv|webm)(\\?|$)", RegexOption.IGNORE_CASE).containsMatchIn(it.url)
                }
                if (directLink != null) {
                    storage.enqueueFileDownload(
                        movie,
                        "",
                        directLink.quality.ifBlank { "HD" },
                        directLink.url
                    )
                    showToast("Download started! Check Downloads tab.")
                    return@launch
                }
                showToast("Direct offline file not available for this title; stream directly via Watch Movie.")
            } catch (_: Throwable) {
                showToast("Could not resolve downloadable file right now.")
            }
        }
    }
}
