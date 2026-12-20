package com.co3xmovies.app.data.api

import android.content.Context
import com.co3xmovies.app.BuildConfig
import com.co3xmovies.app.data.direct.DirectCo3xEngine
import com.co3xmovies.app.data.direct.LocalStreamProxy
import com.co3xmovies.app.data.model.CatalogResponse
import com.co3xmovies.app.data.model.DetailsResponse
import com.co3xmovies.app.data.model.MovieDetails
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.data.model.PingResponse
import com.co3xmovies.app.data.model.PosterResponse
import com.co3xmovies.app.data.model.StreamServer
import com.co3xmovies.app.data.model.StreamsResponse
import com.google.gson.Gson
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import okhttp3.Cache
import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.URLEncoder
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class Co3xApiClient(context: Context) {

    private val prefs = context.getSharedPreferences("co3x_prefs", Context.MODE_PRIVATE)

    @Volatile
    var baseUrl: String = run {
        if (prefs.getInt("prefs_schema_ver", 0) < 2) {
            prefs.edit()
                .putString("api_base_url", STANDALONE_URL)
                .putInt("prefs_schema_ver", 2)
                .apply()
            STANDALONE_URL
        } else {
            normalizeBaseUrl(prefs.getString("api_base_url", null) ?: BuildConfig.API_BASE_URL)
        }
    }
        private set

    private val gson = Gson()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val apiCacheDir = File(context.cacheDir, "co3x_http_cache")

    val apiHttpClient: OkHttpClient = OkHttpClient.Builder()
        .cache(Cache(apiCacheDir, 32L * 1024L * 1024L))
        .connectionPool(ConnectionPool(8, 5, TimeUnit.MINUTES))
        .connectTimeout(7, TimeUnit.SECONDS)
        .readTimeout(24, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    private val probeHttpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(750, TimeUnit.MILLISECONDS)
        .readTimeout(1200, TimeUnit.MILLISECONDS)
        .followRedirects(true)
        .build()

    val mediaHttpClient: OkHttpClient = OkHttpClient.Builder()
        .connectionPool(ConnectionPool(8, 5, TimeUnit.MINUTES))
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(18, TimeUnit.SECONDS)
        .followRedirects(true)
        .addInterceptor { chain ->
            val orig = chain.request()
            val req = if (orig.header("User-Agent").isNullOrBlank()) {
                orig.newBuilder()
                    .header(
                        "User-Agent",
                        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"
                    )
                    .build()
            } else {
                orig
            }
            chain.proceed(req)
        }
        .build()

    val localProxy: LocalStreamProxy = LocalStreamProxy(mediaHttpClient)
    val directEngine: DirectCo3xEngine = DirectCo3xEngine(apiHttpClient, localProxy)

    fun defaultLanUrl(): String = STANDALONE_URL

    fun isStandaloneMode(url: String = baseUrl): Boolean {
        return url.equals(STANDALONE_URL, ignoreCase = true)
    }

    fun updateBaseUrl(rawUrl: String): String {
        val clean = normalizeBaseUrl(rawUrl.ifBlank { STANDALONE_URL })
        baseUrl = clean
        prefs.edit()
            .putString("api_base_url", clean)
            .putInt("prefs_schema_ver", 2)
            .apply()
        memCache.clear()
        posterCache.clear()
        try {
            apiHttpClient.cache?.evictAll()
        } catch (_: Throwable) {
        }
        return clean
    }

    private fun normalizeBaseUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isBlank() || trimmed.equals(STANDALONE_URL, ignoreCase = true) || trimmed.equals("standalone", ignoreCase = true)) {
            return STANDALONE_URL
        }
        var s = trimmed
        if (!s.startsWith("http://", ignoreCase = true) && !s.startsWith("https://", ignoreCase = true)) {
            s = "http://$s"
        }
        return s.trimEnd('/')
    }

    fun isLocalLanUrl(url: String = baseUrl): Boolean {
        return url.startsWith("http://", ignoreCase = true)
    }

    suspend fun probeHealth(candidateBaseUrl: String, timeoutMs: Long = 1500L): Boolean = withContext(Dispatchers.IO) {
        val clean = normalizeBaseUrl(candidateBaseUrl)
        val client = if (timeoutMs <= 1200L) {
            probeHttpClient
        } else {
            probeHttpClient.newBuilder()
                .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .build()
        }
        try {
            val req = Request.Builder()
                .url("$clean/api/health")
                .header("Accept", "application/json")
                .build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@withContext false
                val body = res.body?.string().orEmpty()
                body.contains("CineStream", ignoreCase = true) || body.contains("\"online\"")
            }
        } catch (_: Throwable) {
            false
        }
    }

    private fun collectLocalSubnetPrefixes(): List<Pair<String, Int>> {
        val out = LinkedHashMap<String, Int>()
        val ignoredIface = Regex("^(rmnet|ccmni|pdp|ppp|tun|tap|v4-|dummy|lo)", RegexOption.IGNORE_CASE)
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces() ?: return emptyList()
            while (ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                val name = iface.name.orEmpty()
                if (!iface.isUp || iface.isLoopback || ignoredIface.containsMatchIn(name)) continue
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress && addr.isSiteLocalAddress) {
                        val ip = addr.hostAddress ?: continue
                        val parts = ip.split('.')
                        if (parts.size == 4) {
                            val prefix = "${parts[0]}.${parts[1]}.${parts[2]}"
                            val lastOctet = parts[3].toIntOrNull() ?: -1
                            out.putIfAbsent(prefix, lastOctet)
                        }
                    }
                }
            }
        } catch (_: Throwable) {
        }
        return out.entries.map { it.key to it.value }
    }

    suspend fun discoverLanServer(): String? = withContext(Dispatchers.IO) {
        val directCandidates = listOf(baseUrl, defaultLanUrl(), "http://10.0.2.2:3000")
            .map { normalizeBaseUrl(it) }
            .distinct()

        for (candidate in directCandidates) {
            if (isLocalLanUrl(candidate) && probeHealth(candidate, timeoutMs = 1300L)) {
                return@withContext updateBaseUrl(candidate)
            }
        }

        val subnets = collectLocalSubnetPrefixes()
        if (subnets.isEmpty()) return@withContext null

        val found = AtomicReference<String?>(null)
        val sem = Semaphore(48)
        coroutineScope {
            for ((prefix, selfOctet) in subnets) {
                val octets = (1..254).filter { it != selfOctet }
                for (host in octets) {
                    if (found.get() != null) break
                    launch {
                        sem.withPermit {
                            if (found.get() != null) return@withPermit
                            val candidate = "http://$prefix.$host:3000"
                            if (probeHealth(candidate, timeoutMs = 950L)) {
                                found.compareAndSet(null, candidate)
                            }
                        }
                    }
                }
            }
        }

        val matched = found.get() ?: return@withContext null
        updateBaseUrl(matched)
    }

    private data class CachedEntry<T>(val data: T, val ts: Long)
    private val memCache: MutableMap<String, CachedEntry<Any>> = Collections.synchronizedMap(
        object : LinkedHashMap<String, CachedEntry<Any>>(128, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CachedEntry<Any>>?): Boolean = size > 120
        }
    )
    private val inflight = ConcurrentHashMap<String, CompletableDeferred<Any?>>()
    private val posterCache: MutableMap<String, PosterResponse> = Collections.synchronizedMap(
        object : LinkedHashMap<String, PosterResponse>(128, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, PosterResponse>?): Boolean = size > 300
        }
    )

    private val ttlMs = 300_000L

    private fun enc(v: String): String = URLEncoder.encode(v, "UTF-8")

    @Suppress("UNCHECKED_CAST")
    private suspend fun <T : Any> getCached(
        cacheKey: String?,
        forceRefresh: Boolean = false,
        loader: suspend () -> T?
    ): T? {
        if (!forceRefresh && cacheKey != null) {
            val cached = memCache[cacheKey]
            if (cached != null && (System.currentTimeMillis() - cached.ts) < ttlMs) {
                return cached.data as? T
            }
            memCache.remove(cacheKey)
            inflight[cacheKey]?.let { existing ->
                return existing.await() as? T
            }
        }

        val deferred = CompletableDeferred<Any?>()
        if (cacheKey != null && !forceRefresh) {
            val raced = inflight.putIfAbsent(cacheKey, deferred)
            if (raced != null) {
                return raced.await() as? T
            }
        }

        return try {
            val result = withContext(Dispatchers.IO) { loader() }
            if (cacheKey != null && result != null) {
                memCache[cacheKey] = CachedEntry(result, System.currentTimeMillis())
            }
            deferred.complete(result)
            result
        } catch (t: Throwable) {
            deferred.complete(null)
            throw t
        } finally {
            if (cacheKey != null) {
                inflight.remove(cacheKey, deferred)
            }
        }
    }

    private fun fetchJsonString(path: String): String {
        val req = Request.Builder()
            .url("$baseUrl$path")
            .header("Accept", "application/json")
            .build()
        apiHttpClient.newCall(req).execute().use { res ->
            val bodyStr = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                val hint = if (res.code == 402) " (Vercel billing/fair-use blocked)" else ""
                throw IOException("HTTP ${res.code} from $baseUrl$hint")
            }
            if (bodyStr.isBlank()) {
                throw IOException("Empty response from $baseUrl")
            }
            return bodyStr
        }
    }

    suspend fun ping(): Boolean = withContext(Dispatchers.IO) {
        if (isStandaloneMode()) {
            return@withContext directEngine.ping()
        }
        try {
            val raw = fetchJsonString("/api/ping")
            val res = gson.fromJson(raw, PingResponse::class.java)
            res?.status == "success"
        } catch (_: Throwable) {
            false
        }
    }

    suspend fun getFeatured(limit: Int = 24): List<MovieItem> {
        return getCached("featured_$limit") {
            if (isStandaloneMode()) {
                directEngine.getFeatured(limit).dedupeClean()
            } else {
                val raw = fetchJsonString("/api/featured?limit=$limit")
                gson.fromJson(raw, CatalogResponse::class.java)?.results?.dedupeClean().orEmpty()
            }
        }.orEmpty()
    }

    suspend fun getTrending(limit: Int = 24): List<MovieItem> {
        return getCached("trending_$limit") {
            if (isStandaloneMode()) {
                directEngine.getTrending(limit).dedupeClean()
            } else {
                val raw = fetchJsonString("/api/trending?limit=$limit")
                gson.fromJson(raw, CatalogResponse::class.java)?.results?.dedupeClean().orEmpty()
            }
        }.orEmpty()
    }

    suspend fun getCategory(cat: String, page: Int = 1): List<MovieItem> {
        return getCached("cat_${cat}_$page") {
            if (isStandaloneMode()) {
                when (cat) {
                    "featured" -> directEngine.getFeatured(40).dedupeClean()
                    "trending" -> directEngine.getTrending(30).dedupeClean()
                    else -> directEngine.getCategory(cat, page).dedupeClean()
                }
            } else {
                val path = when (cat) {
                    "featured" -> "/api/featured?limit=40"
                    "trending" -> "/api/trending?limit=30"
                    else -> "/api/category?cat=${enc(cat)}&page=$page"
                }
                val raw = fetchJsonString(path)
                gson.fromJson(raw, CatalogResponse::class.java)?.results?.dedupeClean().orEmpty()
            }
        }.orEmpty()
    }

    suspend fun search(query: String, page: Int = 1): List<MovieItem> {
        val clean = query.trim()
        if (clean.isBlank()) return emptyList()
        return getCached("search_${clean.lowercase()}_$page") {
            if (isStandaloneMode()) {
                return@getCached directEngine.search(clean, page).dedupeClean()
            }
            val raw = fetchJsonString("/api/search?q=${enc(clean)}&page=$page")
            val list = gson.fromJson(raw, CatalogResponse::class.java)?.results.orEmpty()
            val rawTokens = clean.lowercase().split(Regex("\\s+")).filter { it.length >= 2 }
            val filteredTokens = rawTokens.filterNot {
                Regex("^(4k|2160p|ds4k|uhd|hd|movie|movies)$").matches(it)
            }.ifEmpty { rawTokens }

            list.filter { item ->
                if (!item.isDatabase) return@filter true
                val hay = "${item.title} ${item.fullTitle} ${item.caption} ${item.slug}".lowercase()
                if (filteredTokens.isEmpty()) hay.contains(clean.lowercase())
                else filteredTokens.any { hay.contains(it) }
            }.dedupeClean()
        }.orEmpty()
    }

    suspend fun getDetails(slugOrUrl: String, title: String = ""): MovieDetails? {
        val key = "details_${slugOrUrl.lowercase().trim()}"
        return getCached(key) {
            if (isStandaloneMode()) {
                directEngine.getDetails(slugOrUrl, title)
            } else {
                val raw = fetchJsonString("/api/details?url=${enc(slugOrUrl)}&title=${enc(title)}")
                val parsed = gson.fromJson(raw, DetailsResponse::class.java)
                parsed?.details ?: parsed?.data
            }
        }
    }

    suspend fun getStreams(
        slugOrUrl: String,
        title: String = "",
        epIdx: Int? = null,
        forceRefresh: Boolean = false
    ): StreamsResponse? {
        val key = "streams_${slugOrUrl.ifBlank { title }.lowercase()}${if (epIdx != null && epIdx >= 0) "_ep$epIdx" else ""}"
        return getCached(key, forceRefresh = forceRefresh) {
            if (isStandaloneMode()) {
                return@getCached directEngine.getStreams(slugOrUrl, title, epIdx = epIdx, forceRefresh = forceRefresh)
            }
            val epPart = if (epIdx != null && epIdx >= 0) "&ep=$epIdx" else ""
            val raw = fetchJsonString("/api/streams?url=${enc(slugOrUrl)}&title=${enc(title)}$epPart")
            val parsed = gson.fromJson(raw, StreamsResponse::class.java) ?: return@getCached null
            val filteredServers = parsed.servers.filter { srv ->
                (srv.directM3u8.isNotBlank() && !srv.directM3u8.contains("/api/downloads/stream")) ||
                    (srv.lazyResolve && srv.embedUrl.isNotBlank())
            }.toMutableList()

            if (filteredServers.isEmpty() && parsed.primaryM3u8.isNotBlank()) {
                filteredServers.add(
                    StreamServer(
                        name = "CO3XMOVIES Server",
                        directM3u8 = parsed.primaryM3u8,
                        proxyM3u8 = parsed.primaryProxyM3u8.ifBlank {
                            "/api/proxy?url=${enc(parsed.primaryM3u8)}${
                                if (parsed.primaryReferer.isNotBlank()) "&ref=${enc(parsed.primaryReferer)}" else ""
                            }"
                        },
                        backupProxyM3u8 = parsed.backupProxyM3u8,
                        referer = parsed.primaryReferer
                    )
                )
            } else if (filteredServers.isNotEmpty() && filteredServers[0].directM3u8.isNotBlank() &&
                parsed.backupProxyM3u8.isNotBlank() && filteredServers[0].backupProxyM3u8.isBlank()
            ) {
                filteredServers[0] = filteredServers[0].copy(backupProxyM3u8 = parsed.backupProxyM3u8)
            }

            parsed.copy(servers = filteredServers)
        }
    }

    suspend fun resolvePosterFallback(movie: MovieItem): PosterResponse? {
        val key = movie.normalizedKey()
        posterCache[key]?.let { return it }
        return withContext(Dispatchers.IO) {
            try {
                if (isStandaloneMode()) {
                    val direct = directEngine.resolvePosterFallback(movie.title, movie.year)
                    if (direct != null) posterCache[key] = direct
                    return@withContext direct
                }
                val sb = StringBuilder("/api/poster?")
                sb.append("title=").append(enc(movie.title))
                movie.year?.let { sb.append("&year=").append(it) }
                if (movie.mediaType.isNotBlank()) sb.append("&type=").append(enc(movie.mediaType))
                val s = movie.effectiveSlug()
                if (s.isNotBlank() && !s.startsWith("search:")) sb.append("&url=").append(enc(s))
                val raw = fetchJsonString(sb.toString())
                val parsed = gson.fromJson(raw, PosterResponse::class.java)
                if (parsed != null) posterCache[key] = parsed
                parsed
            } catch (_: Throwable) {
                null
            }
        }
    }

    fun resolvePlayableUrl(server: StreamServer): String {
        val direct = server.directM3u8
        if (server.streamType.equals("mp4", ignoreCase = true) && direct.contains("pixeldrain.", ignoreCase = true)) {
            return direct
        }
        val proxy = server.proxyM3u8
        if (proxy.startsWith("http://") || proxy.startsWith("https://")) return proxy
        if (isStandaloneMode() && direct.isNotBlank()) {
            return localProxy.toProxyUrl(direct, server.referer)
        }
        if (proxy.startsWith("/")) return "$baseUrl$proxy"
        if (direct.isNotBlank()) {
            val refPart = if (server.referer.isNotBlank()) "&ref=${enc(server.referer)}" else ""
            return "$baseUrl/api/proxy?url=${enc(direct)}$refPart"
        }
        return ""
    }

    fun toAbsProxyUrl(relOrAbs: String): String {
        if (relOrAbs.isBlank()) return ""
        if (relOrAbs.startsWith("http://") || relOrAbs.startsWith("https://")) return relOrAbs
        if (isStandaloneMode()) return relOrAbs
        return "$baseUrl${if (relOrAbs.startsWith("/")) "" else "/"}$relOrAbs"
    }

    fun prewarmStreamsAsync(movie: MovieItem) {
        val slug = movie.effectiveSlug()
        if (slug.isBlank()) return
        scope.async {
            try {
                getStreams(slug, movie.title)
            } catch (_: Throwable) {
            }
        }
    }

    companion object {
        const val STANDALONE_URL = "standalone://local"

        private val BLOCKED_IMAGE_PATTERN = Regex(
            "(wp-content/themes/|/assets/nav-|hdhub4ulogo|joinwhatsapp|join-?tg|telegram|whatsapp|download\\.gif|emoji|sharethis|histats|favicon|avatar|placeholder|loading\\.gif)",
            RegexOption.IGNORE_CASE
        )
        private val BAD_FILENAME_PATTERN = Regex(
            "(?:^|/)(?:logo|icon|button|banner|badge|spacer|nav-[^/]*)[^/]*\\.(?:png|jpg|jpeg|gif|webp|svg)(?:[?#]|$)",
            RegexOption.IGNORE_CASE
        )

        fun sanitizePosterUrl(raw: String?): String {
            var s = raw?.trim().orEmpty()
            if (s.isBlank() || s.startsWith("data:image/", ignoreCase = true)) return ""
            if (BLOCKED_IMAGE_PATTERN.containsMatchIn(s) || BAD_FILENAME_PATTERN.containsMatchIn(s)) return ""
            if (Regex("vlcsnap|\\.th\\.(?:jpg|jpeg|png|webp)(?:[?#]|$)|[-_]frame\\d+", RegexOption.IGNORE_CASE).containsMatchIn(s)) {
                return ""
            }
            if (s.startsWith("//")) s = "https:$s"
            s = s.replace(
                Regex("^https?://(?:www\\.|media\\.)?themoviedb\\.org/t/p/[^/]+/(.*)$", RegexOption.IGNORE_CASE),
                "https://image.tmdb.org/t/p/w500/$1"
            )
            s = s.replace(
                Regex("^http://image\\.tmdb\\.org/t/p/(.*)$", RegexOption.IGNORE_CASE),
                "https://image.tmdb.org/t/p/$1"
            )
            s = s.replace(
                Regex("^https://image\\.tmdb\\.org/t/p/(?:w92|w154|w185|w188_and_h282_face|w200|w220|w300|w342)/(.*)$", RegexOption.IGNORE_CASE),
                "https://image.tmdb.org/t/p/w500/$1"
            )
            return s
        }

        fun toBackdropUrl(raw: String?): String {
            val clean = sanitizePosterUrl(raw)
            if (clean.isBlank()) return ""
            if (clean.contains("image.tmdb.org/t/p/", ignoreCase = true)) {
                return clean.replace(Regex("/t/p/[^/]+/", RegexOption.IGNORE_CASE), "/t/p/w780/")
            }
            if (clean.contains("m.media-amazon.com/images/", ignoreCase = true)) {
                return clean.replace(Regex("\\._V1_[^.]*\\.jpg$", RegexOption.IGNORE_CASE), "._V1_SX1000.jpg")
            }
            return clean
        }

        private fun List<MovieItem>.dedupeClean(): List<MovieItem> {
            val seen = HashSet<String>()
            val out = ArrayList<MovieItem>(size)
            for (item in this) {
                if (item.title.isBlank() || item.effectiveSlug().isBlank()) continue
                val key = item.normalizedKey()
                if (seen.add(key)) {
                    val cleanPoster = sanitizePosterUrl(item.poster.ifBlank { item.image })
                    val cleanBackdrop = toBackdropUrl(item.backdrop.ifBlank { cleanPoster })
                    out.add(item.copy(poster = cleanPoster, backdrop = cleanBackdrop))
                }
            }
            return out
        }
    }
}
