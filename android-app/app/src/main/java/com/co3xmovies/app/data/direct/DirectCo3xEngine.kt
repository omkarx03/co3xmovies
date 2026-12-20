package com.co3xmovies.app.data.direct

import android.util.Base64
import com.co3xmovies.app.data.model.DownloadLink
import com.co3xmovies.app.data.model.MovieDetails
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.data.model.PosterResponse
import com.co3xmovies.app.data.model.StreamPlayer
import com.co3xmovies.app.data.model.StreamServer
import com.co3xmovies.app.data.model.StreamsResponse
import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URI
import java.net.URL
import java.net.URLEncoder
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.math.min

/**
 * Pure Kotlin standalone catalog & stream resolver engine mirroring scraper/hdhub4u_scraper.js.
 * Runs directly on every Android device over any network (4G/5G/Wi-Fi) with zero external server.
 */
class DirectCo3xEngine(
    baseHttpClient: OkHttpClient,
    private val localProxy: LocalStreamProxy
) {
    private val gson = Gson()
    private val jsonClient: OkHttpClient = baseHttpClient.newBuilder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private val fastClient: OkHttpClient = baseHttpClient.newBuilder()
        .connectTimeout(3, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    @Volatile
    private var activeDomain: String = FALLBACK_SITE_DOMAIN
    @Volatile
    private var domainExpiresAt: Long = 0L

    private val preferHttpHosts = ConcurrentHashMap<String, Long>()

    private data class CachedPing(val json: JsonObject, val ts: Long)
    @Volatile
    private var pingCache: CachedPing? = null
    private val pingInflight = AtomicReference<CompletableDeferred<JsonObject?>?>(null)

    private val detailsCache: MutableMap<String, Pair<MovieDetails, Long>> = Collections.synchronizedMap(
        object : LinkedHashMap<String, Pair<MovieDetails, Long>>(64, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Pair<MovieDetails, Long>>?): Boolean = size > 60
        }
    )
    private val streamsCache: MutableMap<String, Pair<StreamsResponse, Long>> = Collections.synchronizedMap(
        object : LinkedHashMap<String, Pair<StreamsResponse, Long>>(64, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Pair<StreamsResponse, Long>>?): Boolean = size > 60
        }
    )
    private val detailsInflight = ConcurrentHashMap<String, CompletableDeferred<MovieDetails?>>()
    private val streamsInflight = ConcurrentHashMap<String, CompletableDeferred<StreamsResponse?>>()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    private fun enc(v: String): String = URLEncoder.encode(v, "UTF-8")

    private fun fetchText(
        url: String,
        headers: Map<String, String> = emptyMap(),
        fast: Boolean = false
    ): Pair<String, String>? {
        val client = if (fast) fastClient else jsonClient
        fun attempt(target: String, customClient: OkHttpClient = client): Pair<String, String>? {
            return try {
                val rb = Request.Builder().url(target)
                    .header("User-Agent", LocalStreamProxy.CHROME_UA)
                    .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                    .header("Accept-Language", "en-US,en;q=0.9")
                headers.forEach { (k, v) -> rb.header(k, v) }
                customClient.newCall(rb.build()).execute().use { res ->
                    if (!res.isSuccessful) return null
                    val body = res.body?.string().orEmpty()
                    if (body.isBlank()) null else body to res.request.url.toString()
                }
            } catch (_: Throwable) {
                null
            }
        }

        val host = try { URI(url).host?.lowercase().orEmpty() } catch (_: Throwable) { "" }
        val isHdhub = url.contains("hdhub4u", true)
        val prefersHttp = isHdhub && host.isNotBlank() &&
            ((preferHttpHosts[host] ?: 0L) > System.currentTimeMillis())

        if (prefersHttp && url.startsWith("https://", true)) {
            val httpUrl = "http://" + url.substring("https://".length)
            attempt(httpUrl)?.let { return it }
            // Reset preference if HTTP failed
            preferHttpHosts.remove(host)
        }

        // Tight HTTPS probe on HDHub4u domains so ISP port-443 blackholes never stall for 9 seconds
        val primaryClient = if (isHdhub && url.startsWith("https://", true)) {
            fastClient.newBuilder()
                .connectTimeout(2200, TimeUnit.MILLISECONDS)
                .readTimeout(4500, TimeUnit.MILLISECONDS)
                .build()
        } else {
            client
        }
        attempt(url, primaryClient)?.let { return it }

        // Unconditional HTTP fallback (handles both fast ECONNRESET and slow Jio port-443 blackholes)
        if (url.startsWith("https://", true) && isHdhub) {
            val httpUrl = "http://" + url.substring("https://".length)
            attempt(httpUrl)?.let {
                if (host.isNotBlank()) {
                    preferHttpHosts[host] = System.currentTimeMillis() + 1_800_000L
                }
                return it
            }
        }
        return null
    }

    private fun fetchJson(
        url: String,
        headers: Map<String, String> = emptyMap(),
        fast: Boolean = false
    ): JsonObject? {
        val client = if (fast) fastClient else jsonClient
        return try {
            val rb = Request.Builder().url(url)
                .header("User-Agent", API_UA)
                .header("Accept", "application/json")
            headers.forEach { (k, v) -> rb.header(k, v) }
            client.newCall(rb.build()).execute().use { res ->
                if (!res.isSuccessful) return null
                val raw = res.body?.string().orEmpty()
                if (raw.isBlank()) return null
                JsonParser.parseString(raw).takeIf { it.isJsonObject }?.asJsonObject
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun postJson(
        url: String,
        payload: Map<String, Any>,
        headers: Map<String, String> = emptyMap(),
        fast: Boolean = false
    ): JsonObject? {
        val client = if (fast) fastClient else jsonClient
        return try {
            val body = gson.toJson(payload).toRequestBody(jsonMedia)
            val rb = Request.Builder().url(url).post(body)
                .header("User-Agent", LocalStreamProxy.CHROME_UA)
                .header("Accept", "application/json")
            headers.forEach { (k, v) -> rb.header(k, v) }
            client.newCall(rb.build()).execute().use { res ->
                if (!res.isSuccessful) return null
                val raw = res.body?.string().orEmpty()
                if (raw.isBlank()) return null
                JsonParser.parseString(raw).takeIf { it.isJsonObject }?.asJsonObject
            }
        } catch (_: Throwable) {
            null
        }
    }

    private suspend fun fetchPingData(): JsonObject? = withContext(Dispatchers.IO) {
        val cached = pingCache
        if (cached != null && (System.currentTimeMillis() - cached.ts) < 300_000L) {
            return@withContext cached.json
        }

        // Single-flight deduplication: prevents 6 cold-start catalog calls from firing 18 ping requests
        val myDeferred = CompletableDeferred<JsonObject?>()
        val existing = pingInflight.compareAndSet(null, myDeferred)
        if (!existing) {
            return@withContext pingInflight.get()?.await()
        }

        try {
            val winner = CompletableDeferred<JsonObject?>()
            var fallbackInfo: JsonObject? = null
            val remaining = AtomicInteger(API_PING_NODES.size)

            coroutineScope {
                for (node in API_PING_NODES) {
                    launch {
                        val obj = fetchJson("$node/ping", fast = true)
                        if (obj != null && obj.has("info")) {
                            val trSize = obj.getAsJsonArray("tr")?.size() ?: 0
                            val fbSize = obj.getAsJsonArray("fb")?.size() ?: 0
                            if (trSize > 0 && fbSize > 0) {
                                winner.complete(obj)
                                return@launch
                            }
                            if (fallbackInfo == null) fallbackInfo = obj
                        }
                        if (remaining.decrementAndGet() <= 0) {
                            winner.complete(fallbackInfo)
                        }
                    }
                }
            }

            val data = winner.await()
            if (data != null && data.has("info")) {
                try {
                    val c = data.getAsJsonObject("info")?.get("c")?.asString.orEmpty()
                    if (c.isNotBlank()) {
                        val decoded = String(Base64.decode(c, Base64.DEFAULT), Charsets.UTF_8).trim().trimEnd('/')
                        if (decoded.startsWith("http")) {
                            activeDomain = decoded
                            domainExpiresAt = System.currentTimeMillis() + 900_000L
                        }
                    }
                } catch (_: Throwable) {
                }
                val trSize = data.getAsJsonArray("tr")?.size() ?: 0
                val fbSize = data.getAsJsonArray("fb")?.size() ?: 0
                if (trSize > 0 && fbSize > 0) {
                    pingCache = CachedPing(data, System.currentTimeMillis())
                }
            }
            myDeferred.complete(data)
            data
        } catch (t: Throwable) {
            myDeferred.complete(null)
            null
        } finally {
            pingInflight.compareAndSet(myDeferred, null)
        }
    }

    private suspend fun getActiveDomain(): String {
        if (activeDomain.isNotBlank() && System.currentTimeMillis() < domainExpiresAt) {
            return activeDomain
        }
        fetchPingData()
        return activeDomain.ifBlank { FALLBACK_SITE_DOMAIN }
    }

    suspend fun ping(): Boolean {
        val data = fetchPingData()
        return data != null && data.has("info")
    }

    suspend fun getTrending(limit: Int = 24): List<MovieItem> {
        val ping = fetchPingData()
        val arr = ping?.getAsJsonArray("tr")
        if (arr == null || arr.size() == 0) {
            return getCategory("all", 1).take(limit)
        }
        val dom = getActiveDomain()
        return parsePingArray(arr, dom, limit)
    }

    suspend fun getFeatured(limit: Int = 24): List<MovieItem> {
        val ping = fetchPingData()
        val arr = ping?.getAsJsonArray("fb")
        if (arr == null || arr.size() == 0) {
            return getCategory("worldwide", 1).take(limit)
        }
        val dom = getActiveDomain()
        return parsePingArray(arr, dom, limit)
    }

    private fun parsePingArray(arr: JsonArray, dom: String, limit: Int): List<MovieItem> {
        val out = ArrayList<MovieItem>(min(arr.size(), limit))
        for (i in 0 until min(arr.size(), limit)) {
            val el = arr[i]
            if (el.isJsonObject) {
                out.add(formatMediaItem(el.asJsonObject, dom))
            }
        }
        return out
    }

    private suspend fun queryPingora(params: Map<String, String>, activeDom: String): List<MovieItem> {
        return withContext(Dispatchers.IO) {
            val sb = StringBuilder(PINGORA_SEARCH_URL).append('?')
            params.entries.forEachIndexed { idx, (k, v) ->
                if (idx > 0) sb.append('&')
                sb.append(enc(k)).append('=').append(enc(v))
            }
            val data = fetchJson(
                sb.toString(),
                headers = mapOf(
                    "User-Agent" to LocalStreamProxy.CHROME_UA,
                    "Origin" to activeDom,
                    "Referer" to "$activeDom/"
                )
            ) ?: return@withContext emptyList()

            val hits = data.getAsJsonArray("hits") ?: return@withContext emptyList()
            val out = ArrayList<MovieItem>(hits.size())
            for (h in hits) {
                val doc = h.asJsonObject?.getAsJsonObject("document") ?: continue
                if (!doc.has("post_title")) continue
                out.add(formatMediaItem(doc, activeDom))
            }
            out
        }
    }

    suspend fun search(query: String, page: Int = 1): List<MovieItem> {
        val cleanQ = query.trim()
        if (cleanQ.isBlank()) return emptyList()
        val dom = getActiveDomain()

        var results = queryPingora(
            mapOf(
                "q" to cleanQ,
                "query_by" to "post_title,category,stars,director,imdb_id",
                "query_by_weights" to "4,2,2,2,4",
                "sort_by" to "sort_by_date:desc",
                "limit" to "24",
                "per_page" to "24",
                "highlight_fields" to "none",
                "use_cache" to "true",
                "page" to page.toString()
            ),
            dom
        )

        if (results.isEmpty()) {
            val stripped = cleanQ.replace(
                Regex("\\b(?:4k|uhd|ds4k|2160p|1080p|720p|480p|web-?dl|bluray|hdr|movies?|hd|full)\\b", RegexOption.IGNORE_CASE),
                " "
            ).replace(Regex("\\s+"), " ").trim()
            if (stripped.isNotBlank() && !stripped.equals(cleanQ, true)) {
                results = queryPingora(
                    mapOf(
                        "q" to stripped,
                        "query_by" to "post_title,category,stars,director,imdb_id",
                        "query_by_weights" to "4,2,2,2,4",
                        "sort_by" to "sort_by_date:desc",
                        "limit" to "24",
                        "per_page" to "24",
                        "highlight_fields" to "none",
                        "use_cache" to "true",
                        "page" to page.toString()
                    ),
                    dom
                )
            }
        }
        return results
    }

    suspend fun getCategory(category: String, page: Int = 1): List<MovieItem> {
        val cleanCat = category.trim().lowercase().ifBlank { "web-series" }
        val dom = getActiveDomain()

        val compound = COMPOUND_QUERIES[cleanCat]
        if (compound != null) {
            return queryPingora(
                compound + mapOf(
                    "sort_by" to "sort_by_date:desc",
                    "limit" to "24",
                    "per_page" to "24",
                    "highlight_fields" to "none",
                    "use_cache" to "true",
                    "page" to page.toString()
                ),
                dom
            )
        }

        val facet = PINGORA_FACET_MAP[cleanCat]
        if (facet != null) {
            return queryPingora(
                mapOf(
                    "q" to "*",
                    "query_by" to "category",
                    "filter_by" to "category:=`$facet`",
                    "sort_by" to "sort_by_date:desc",
                    "limit" to "24",
                    "per_page" to "24",
                    "highlight_fields" to "none",
                    "use_cache" to "true",
                    "page" to page.toString()
                ),
                dom
            )
        }

        val kw = KEYWORD_CAT_QUERIES[cleanCat]
        if (kw != null) {
            return queryPingora(
                mapOf(
                    "q" to kw,
                    "query_by" to "post_title,category",
                    "sort_by" to "sort_by_date:desc",
                    "limit" to "24",
                    "per_page" to "24",
                    "highlight_fields" to "none",
                    "use_cache" to "true",
                    "page" to page.toString()
                ),
                dom
            )
        }

        val list = queryPingora(
            mapOf(
                "q" to "*",
                "query_by" to "post_title",
                "sort_by" to "sort_by_date:desc",
                "limit" to "24",
                "per_page" to "24",
                "highlight_fields" to "none",
                "use_cache" to "true",
                "page" to page.toString()
            ),
            dom
        )
        if (list.isEmpty()) {
            throw IOException("Unable to reach catalog API on current network")
        }
        return list
    }

    suspend fun getDetails(
        slugOrUrl: String,
        fallbackTitle: String = "",
        fast: Boolean = false,
        retried: Boolean = false
    ): MovieDetails? = withContext(Dispatchers.IO) {
        if (slugOrUrl.isBlank() && fallbackTitle.isBlank()) return@withContext null
        val dom = getActiveDomain()
        val norm = normalizeDetailTarget(slugOrUrl, dom)

        if (norm.first || norm.second.isBlank()) {
            val q = fallbackTitle.ifBlank { slugOrUrl.removePrefix("search:").trim() }
            if (q.isNotBlank() && !retried) {
                val matches = search(q, 1)
                val target = matches.firstOrNull { !it.effectiveSlug().startsWith("search:") }
                if (target != null) {
                    return@withContext getDetails(target.effectiveSlug(), fallbackTitle, fast = fast, retried = true)
                }
            }
            return@withContext null
        }

        val itemUrl = norm.second
        val cached = detailsCache[itemUrl]
        if (cached != null && (System.currentTimeMillis() - cached.second) < 600_000L) {
            return@withContext cached.first
        }

        // Single-flight deduplication prevents duplicate 390KB HTML fetches
        val myDeferred = CompletableDeferred<MovieDetails?>()
        val raced = detailsInflight.putIfAbsent(itemUrl, myDeferred)
        if (raced != null) {
            return@withContext raced.await()
        }

        try {
            val fetched = fetchText(itemUrl, fast = fast)
        if (fetched == null) {
            if (!retried) {
                val q = fallbackTitle.ifBlank {
                    slugOrUrl.replace(Regex("^https?://[^/]+/"), "").replace('-', ' ').trim('/')
                }
                if (q.isNotBlank()) {
                    val matches = search(q, 1)
                    val topUrl = matches.firstOrNull()?.effectiveSlug().orEmpty()
                    val topNorm = normalizeDetailTarget(topUrl, dom).second
                    if (topUrl.isNotBlank() && !topUrl.startsWith("search:") && topNorm.isNotBlank() && topNorm != itemUrl) {
                        val retriedDet = getDetails(topUrl, fallbackTitle, fast = fast, retried = true)
                        myDeferred.complete(retriedDet)
                        return@withContext retriedDet
                    }
                }
            }
            myDeferred.complete(null)
            return@withContext null
        }

        val html = fetched.first
        val titleMatch = Regex("<h1[^>]*>([\\s\\S]*?)</h1>", RegexOption.IGNORE_CASE).find(html)
        var fullTitle = if (titleMatch != null) {
            decodeHtmlEntities(titleMatch.groupValues[1].replace(Regex("<[^>]+>"), " "))
        } else {
            val mt = Regex("<title>([\\s\\S]*?)</title>", RegexOption.IGNORE_CASE).find(html)
            if (mt != null) decodeHtmlEntities(mt.groupValues[1].split("– HDHub4u")[0].replace(Regex("<[^>]+>"), " ")) else "Movie Stream"
        }
        fullTitle = fullTitle.trim()
        val titleClean = fullTitle.split('[')[0].trim()
        val year = Regex("\\b(19\\d\\d|20\\d\\d)\\b").find(fullTitle)?.groupValues?.get(1)?.toIntOrNull()

        var imdbRating = "N/A"
        var imdbUrl = ""
        Regex("<a[^>]+href=[\"'](https?://(?:www\\.)?imdb\\.com/title/tt\\d+/?)[\"'][^>]*>([\\s\\S]*?)</a>", RegexOption.IGNORE_CASE)
            .find(html)?.let { m ->
                imdbUrl = m.groupValues[1]
                Regex("([\\d.]+)\\s*/\\s*10").find(m.groupValues[2])?.let { imdbRating = it.groupValues[1] }
            }

        val trailerUrl = Regex("(?:youtube\\.com/embed/|youtu\\.be/)([a-zA-Z0-9_\\-]+)", RegexOption.IGNORE_CASE)
            .find(html)?.let { "https://www.youtube.com/embed/${it.groupValues[1]}" }.orEmpty()

        val ogMatch = Regex("<meta[^>]+(?:property=[\"']og:image[\"']|name=[\"']twitter:image[\"'])[^>]+content=[\"']([^\"']+)[\"']", RegexOption.IGNORE_CASE).find(html)
            ?: Regex("<meta[^>]+content=[\"']([^\"']+)[\"'][^>]+(?:property=[\"']og:image[\"']|name=[\"']twitter:image[\"'])", RegexOption.IGNORE_CASE).find(html)
        val metaPoster = ogMatch?.groupValues?.get(1)?.let { resolvePoster(it, dom) }.orEmpty()

        val articleMatch = Regex("<(?:main|article)[\\s\\S]*$", RegexOption.IGNORE_CASE).find(html)
            ?: Regex("<div[^>]+class=[\"'][^\"']*entry-content[^\"']*[\"'][\\s\\S]*$", RegexOption.IGNORE_CASE).find(html)
        val scanHtml = articleMatch?.value ?: html

        var poster = ""
        val screenshots = mutableListOf<String>()
        for (m in Regex("<img\\b[^>]*>", RegexOption.IGNORE_CASE).findAll(scanHtml)) {
            val rawSrc = extractImgUrl(m.value, dom)
            if (rawSrc.isBlank()) continue
            if (poster.isBlank()) {
                poster = rawSrc
                continue
            }
            if (isOfficialArtwork(rawSrc) && !isOfficialArtwork(poster)) {
                screenshots.add(poster)
                poster = rawSrc
                continue
            }
            if (rawSrc != poster && screenshots.size < 6 && !screenshots.contains(rawSrc)) {
                screenshots.add(rawSrc)
            }
        }
        if (poster.isBlank() || (!isOfficialArtwork(poster) && isOfficialArtwork(metaPoster))) {
            if (metaPoster.isNotBlank()) poster = metaPoster
        }

        val storyline = Regex("Storyline:?([\\s\\S]*?)(?:<h[1-6]|Screenshots|Download|<hr|$)", RegexOption.IGNORE_CASE)
            .find(html)?.groupValues?.get(1)
            ?.replace(Regex("<[^>]+>"), " ")
            ?.let { decodeHtmlEntities(it).trim() }
            .orEmpty()

        val activeHost = try { URI(dom).host?.lowercase().orEmpty() } catch (_: Throwable) { "" }
        val streamPlayers = mutableListOf<StreamPlayer>()
        val downloadLinks = mutableListOf<DownloadLink>()

        for (a in Regex("<a[^>]+href=[\"'](https?://[^\"']+)[\"'][^>]*>([\\s\\S]*?)</a>", RegexOption.IGNORE_CASE).findAll(html)) {
            val href = a.groupValues[1]
            val cleanText = decodeHtmlEntities(a.groupValues[2].replace(Regex("<[^>]+>"), " ")).trim()
            if (cleanText.isBlank()) continue
            val parsed = try { URI(href) } catch (_: Throwable) { continue }
            val linkHost = parsed.host?.lowercase().orEmpty()
            val lowerHref = href.lowercase()
            val lowerText = cleanText.lowercase()
            val isBareHome = (parsed.path.isNullOrBlank() || parsed.path == "/") && parsed.fragment.isNullOrBlank() && parsed.query.isNullOrBlank()

            if (!isBareHome && (
                    Regex("watch|player|stream", RegexOption.IGNORE_CASE).containsMatchIn(lowerText) ||
                        Regex("hdstream4u|hubstream|turboembed|turbovio|vidhide|play4u|playdrive|vidaraa|oafsuwb", RegexOption.IGNORE_CASE).containsMatchIn(lowerHref)
                    )
            ) {
                val playerName = when {
                    Regex("play4u|playdrive", RegexOption.IGNORE_CASE).containsMatchIn(lowerHref) -> "Play4u (Primary)"
                    Regex("vidaraa|oafsuwb", RegexOption.IGNORE_CASE).containsMatchIn(lowerHref) -> "Vidaraa (Mirror)"
                    Regex("hubstream|turboembed|turbovio", RegexOption.IGNORE_CASE).containsMatchIn(lowerHref) -> "HubStream (Server 2)"
                    else -> "HDStream4u (Primary)"
                }
                val embedUrl = if (href.contains("hdstream4u.com/file/")) href.replace("/file/", "/embed/") else href
                if (streamPlayers.none { it.fileUrl == href }) {
                    streamPlayers.add(StreamPlayer(name = playerName, label = cleanText, fileUrl = href, embedUrl = embedUrl))
                }
                continue
            }

            if (linkHost == activeHost || Regex("hdhub4u|hdforu|imdb\\.com|youtube\\.com|t\\.me", RegexOption.IGNORE_CASE).containsMatchIn(linkHost)) {
                continue
            }

            var isDl = false
            var quality = "Unknown"
            var size = ""
            for (q in listOf("4K", "2160p", "1080p", "720p", "480p")) {
                if (lowerText.contains(q.lowercase()) || lowerHref.contains(q.lowercase())) {
                    quality = q
                    isDl = true
                }
            }
            Regex("\\[([\\d.]+\\s*(?:GB|MB))]", RegexOption.IGNORE_CASE).find(cleanText)?.let {
                size = it.groupValues[1]
                isDl = true
            }
            if (isDl || Regex("hubdrive|hubcloud|hubcdn|gdtot|drive|file|gofile|buzz|download", RegexOption.IGNORE_CASE).containsMatchIn(lowerHref)) {
                val provider = when {
                    lowerHref.contains("hubcloud") -> "HubCloud"
                    lowerHref.contains("hubcdn") -> "HubCDN"
                    lowerHref.contains("gdtot") -> "GDToT"
                    lowerHref.contains("gofile") -> "GoFile"
                    lowerHref.contains("drive.google") -> "Google Drive"
                    else -> "HubDrive"
                }
                if (downloadLinks.none { it.url == href }) {
                    downloadLinks.add(DownloadLink(label = cleanText, quality = quality, size = size, url = href, provider = provider))
                }
            }
        }

        val isSeries = Regex("season|series|episode", RegexOption.IGNORE_CASE).containsMatchIn(fullTitle)
        val finalPlayers = if (isSeries && streamPlayers.size > 1) {
            streamPlayers.mapIndexed { idx, sp ->
                sp.copy(
                    episode = idx + 1,
                    name = if (sp.label.contains("player", true)) sp.name else "Episode ${idx + 1}"
                )
            }
        } else streamPlayers

        val details = MovieDetails(
            title = titleClean,
            fullTitle = fullTitle,
            year = year,
            rating = imdbRating,
            imdbUrl = imdbUrl,
            trailerUrl = trailerUrl,
            mediaType = if (isSeries) "tv" else "movie",
            slug = itemUrl,
            poster = poster,
            backdrop = if (poster.isNotBlank()) toBackdropUrl(poster) else "",
            storyline = storyline,
            screenshots = screenshots,
            streamPlayers = finalPlayers,
            downloadLinks = downloadLinks
        )
        detailsCache[itemUrl] = details to System.currentTimeMillis()
        myDeferred.complete(details)
        details
        } catch (t: Throwable) {
            myDeferred.complete(null)
            null
        } finally {
            detailsInflight.remove(itemUrl, myDeferred)
        }
    }

    private data class ResolvedStream(
        val m3u8: String,
        val backupM3u8: String = "",
        val referer: String = "",
        val title: String = "",
        val streamType: String = "hls",
        val nameOverride: String = ""
    )

    suspend fun getStreams(
        slugOrUrl: String,
        fallbackTitle: String = "",
        epIdx: Int? = null,
        forceRefresh: Boolean = false
    ): StreamsResponse? = withContext(Dispatchers.IO) {
        val cacheKey = "${slugOrUrl.ifBlank { fallbackTitle }.lowercase()}${if (epIdx != null && epIdx >= 0) "_ep$epIdx" else ""}"
        if (!forceRefresh) {
            val cached = streamsCache[cacheKey]
            if (cached != null && (System.currentTimeMillis() - cached.second) < 600_000L) {
                return@withContext cached.first
            }
            streamsInflight[cacheKey]?.let { return@withContext it.await() }
        }

        val myDeferred = CompletableDeferred<StreamsResponse?>()
        if (!forceRefresh) {
            val raced = streamsInflight.putIfAbsent(cacheKey, myDeferred)
            if (raced != null) return@withContext raced.await()
        }

        try {
        val details = getDetails(slugOrUrl, fallbackTitle, fast = true) ?: run {
            myDeferred.complete(null)
            return@withContext null
        }
        val dom = getActiveDomain()
        val players = details.streamPlayers
        val isSeries = details.mediaType.equals("tv", true)

        val orderedPlayers = if (isSeries) players else players.sortedByDescending { p ->
            val u = "${p.embedUrl} ${p.fileUrl}".lowercase()
            when {
                Regex("hubstream|turboembed|turbovio").containsMatchIn(u) -> 4
                Regex("vidaraa|oafsuwb").containsMatchIn(u) -> 3
                Regex("play4u|playdrive").containsMatchIn(u) -> 2
                u.contains("hdstream4u") -> 1
                else -> 0
            }
        }

        val servers = mutableListOf<StreamServer>()
        if (isSeries && orderedPlayers.isNotEmpty()) {
            val targetIdx = (epIdx ?: 0).coerceIn(0, orderedPlayers.lastIndex)
            orderedPlayers.forEachIndexed { idx, p ->
                if (idx == targetIdx) {
                    val res = resolvePlayerStream(p.embedUrl, p.fileUrl, dom)
                    if (res != null && res.m3u8.isNotBlank()) {
                        servers.add(toStreamServer(p, idx, true, res))
                    } else {
                        servers.add(
                            StreamServer(
                                name = p.name.ifBlank { "Episode ${idx + 1}" },
                                episode = idx + 1,
                                embedUrl = p.embedUrl,
                                lazyResolve = true
                            )
                        )
                    }
                } else {
                    servers.add(
                        StreamServer(
                            name = p.name.ifBlank { "Episode ${idx + 1}" },
                            episode = idx + 1,
                            embedUrl = p.embedUrl,
                            lazyResolve = true
                        )
                    )
                }
            }
        } else {
            // Early-exit race: return the first healthy verified Direct stream immediately
            // without blocking on slower or dead player hosts.
            val candidates = orderedPlayers.take(4)
            if (candidates.isNotEmpty()) {
                val winner = CompletableDeferred<StreamServer?>()
                val remaining = AtomicInteger(candidates.size)
                coroutineScope {
                    candidates.forEachIndexed { idx, p ->
                        launch {
                            try {
                                val r = resolvePlayerStream(p.embedUrl, p.fileUrl, dom)
                                if (r != null && r.m3u8.isNotBlank()) {
                                    val srv = toStreamServer(p, idx, false, r)
                                    if (verifyPlayableCandidate(srv)) {
                                        winner.complete(srv)
                                        return@launch
                                    }
                                }
                            } catch (_: Throwable) {
                            }
                            if (remaining.decrementAndGet() <= 0) {
                                winner.complete(null)
                            }
                        }
                    }
                }
                winner.await()?.let { servers.add(it) }
            }
            if (servers.isEmpty()) {
                resolveHubcloudFallback(details.downloadLinks)?.let { hc ->
                    servers.add(
                        StreamServer(
                            name = hc.nameOverride.ifBlank { "CO3XMOVIES Direct" },
                            directM3u8 = hc.m3u8,
                            proxyM3u8 = hc.m3u8,
                            referer = hc.referer,
                            streamType = "mp4"
                        )
                    )
                }
            }
        }

        val firstPlayable = servers.firstOrNull { it.directM3u8.isNotBlank() }

        val resp = StreamsResponse(
            status = "success",
            source = "Direct",
            mediaType = details.mediaType,
            title = details.title,
            fullTitle = details.fullTitle,
            poster = details.poster,
            backdrop = details.backdrop,
            primaryM3u8 = firstPlayable?.directM3u8.orEmpty(),
            primaryProxyM3u8 = firstPlayable?.proxyM3u8.orEmpty(),
            backupProxyM3u8 = "",
            primaryReferer = firstPlayable?.referer.orEmpty(),
            servers = if (isSeries) servers else listOfNotNull(firstPlayable),
            downloadLinks = details.downloadLinks
        )
        if (firstPlayable != null) {
            streamsCache[cacheKey] = resp to System.currentTimeMillis()
        }
        myDeferred.complete(resp)
        resp
        } catch (t: Throwable) {
            myDeferred.complete(null)
            null
        } finally {
            streamsInflight.remove(cacheKey, myDeferred)
        }
    }

    private fun toStreamServer(p: StreamPlayer, idx: Int, isSeries: Boolean, res: ResolvedStream): StreamServer {
        val label = when {
            isSeries -> "Episode ${idx + 1} (${res.title.ifBlank { p.label.ifBlank { "Stream" } }})"
            p.name.isNotBlank() -> p.name
            else -> "Server ${idx + 1}"
        }
        val isDirectMp4 = res.streamType.equals("mp4", true) && res.m3u8.contains("pixeldrain.", true)
        val proxyUrl = if (isDirectMp4) res.m3u8 else localProxy.toProxyUrl(res.m3u8, res.referer)
        val backupUrl = if (res.backupM3u8.isNotBlank()) localProxy.toProxyUrl(res.backupM3u8, res.referer) else ""
        return StreamServer(
            name = label,
            episode = if (isSeries) idx + 1 else null,
            embedUrl = p.embedUrl,
            directM3u8 = res.m3u8,
            proxyM3u8 = proxyUrl,
            backupProxyM3u8 = backupUrl,
            referer = res.referer,
            streamType = res.streamType
        )
    }

    private fun verifyPlayableCandidate(srv: StreamServer): Boolean {
        if (srv.directM3u8.isBlank()) return false
        if (srv.streamType.equals("mp4", true)) return true
        return try {
            val rb = Request.Builder().url(srv.directM3u8)
                .header("User-Agent", LocalStreamProxy.CHROME_UA)
                .header("Accept", "*/*")
            if (srv.referer.isNotBlank()) {
                rb.header("Referer", srv.referer)
                rb.header("Origin", srv.referer.trimEnd('/'))
            }
            fastClient.newCall(rb.build()).execute().use { res ->
                if (!res.isSuccessful) return false
                val stream = res.body?.byteStream() ?: return false
                val buf = ByteArray(512)
                var total = 0
                while (total < buf.size) {
                    val r = stream.read(buf, total, buf.size - total)
                    if (r <= 0) break
                    total += r
                    if (total >= 64) break
                }
                val snippet = String(buf, 0, total, Charsets.UTF_8)
                snippet.contains("#EXTM3U") || snippet.contains("#EXT-X-")
            }
        } catch (_: Throwable) {
            false
        }
    }

    private suspend fun resolvePlayerStream(embedUrl: String, fileUrl: String, activeDom: String): ResolvedStream? {
        var target = embedUrl.ifBlank { fileUrl }
        if (target.isBlank()) return null

        if (Regex("greenmotors|gadgetsweb|techyboy", RegexOption.IGNORE_CASE).containsMatchIn(target) ||
            Regex("[?&]id=[A-Za-z0-9+/=]{24,}", RegexOption.IGNORE_CASE).containsMatchIn(target)
        ) {
            val unwrapped = resolveGadgetWebUrl(target)
            if (unwrapped.isNotBlank()) target = unwrapped
        }

        return when {
            Regex("play4u|playdrive", RegexOption.IGNORE_CASE).containsMatchIn(target) -> extractPlay4u(target, activeDom)
            Regex("vidaraa|oafsuwb", RegexOption.IGNORE_CASE).containsMatchIn(target) -> extractVidaraa(target)
            Regex("multicloudlinks", RegexOption.IGNORE_CASE).containsMatchIn(target) -> extractMulticloud(target)
            Regex("hubstream|turboembed|turbovio", RegexOption.IGNORE_CASE).containsMatchIn(target) || target.contains('#') -> extractHubstream(target)
            target.contains("hdstream4u", true) -> extractHdstream4u(target, fileUrl)
            Regex("streamtape|dood|mixdrop|filelions|lulustream", RegexOption.IGNORE_CASE).containsMatchIn(target) -> null
            else -> {
                val resp = fetchText(target, fast = true) ?: return null
                val body = resp.first
                val finalUrl = resp.second
                val origin = originOf(finalUrl)
                when {
                    Regex("vidaraa|oafsuwb", RegexOption.IGNORE_CASE).containsMatchIn(finalUrl) -> extractVidaraa(finalUrl)
                    Regex("turboembed|turbovio|hubstream", RegexOption.IGNORE_CASE).containsMatchIn(finalUrl) -> extractHubstream(finalUrl)
                    finalUrl.contains("multicloudlinks", true) -> extractMulticloud(finalUrl)
                    body.contains("__PA_PLAY__") -> extractPlay4uFromHtml(body, finalUrl)
                    else -> extractHdstream4uFromHtml(body, origin)
                }
            }
        }
    }

    private fun extractHubstream(targetUrl: String): ResolvedStream? {
        if (Regex("turboembed|turbovio", RegexOption.IGNORE_CASE).containsMatchIn(targetUrl)) {
            return resolveTurboEmbed(targetUrl)
        }
        val videoId = when {
            targetUrl.contains('#') -> targetUrl.substringAfter('#').substringBefore('&').trim()
            Regex("/(?:v|e|file|d)/").containsMatchIn(targetUrl) -> targetUrl.substringAfterLast('/').substringBefore('?').trim()
            else -> try {
                val q = URI(targetUrl).query.orEmpty()
                Regex("(?:^|&)(?:id|file1)=([^&]+)").find(q)?.groupValues?.get(1).orEmpty()
            } catch (_: Throwable) { "" }
        }
        if (videoId.isBlank()) return null

        val resolveJson = fetchJson(
            "https://hubstream.art/api/public/resolve?file1=${enc(videoId)}",
            headers = mapOf(
                "User-Agent" to LocalStreamProxy.CHROME_UA,
                "Referer" to "https://hubstream.art/#$videoId",
                "Origin" to "https://hubstream.art"
            ),
            fast = true
        )
        if (resolveJson != null && resolveJson.get("ok")?.asBoolean == true) {
            val turboUrl = resolveJson.get("url")?.asString?.takeIf { it.isNotBlank() }
                ?: resolveJson.get("link2")?.asString.orEmpty()
            if (turboUrl.isNotBlank()) {
                resolveTurboEmbed(turboUrl)?.let { return it }
            }
        }

        // Legacy HubStream fallback API
        val hexResp = fetchText(
            "https://hubstream.art/api/v1/video?id=${enc(videoId)}",
            headers = mapOf(
                "Accept" to "*/*",
                "Referer" to "https://hubstream.art/#$videoId",
                "Origin" to "https://hubstream.art"
            ),
            fast = true
        )?.first.orEmpty()
        if (hexResp.length >= 32) {
            decryptLegacyHubstream(hexResp)?.let { dec ->
                val m3u8 = dec.get("cfNative")?.asString?.takeIf { it.isNotBlank() }
                    ?: dec.get("source")?.asString.orEmpty()
                if (m3u8.isNotBlank()) {
                    return ResolvedStream(m3u8 = m3u8, referer = "https://hubstream.art/", title = dec.get("title")?.asString.orEmpty())
                }
            }
        }
        return null
    }

    private fun resolveTurboEmbed(embedUrl: String): ResolvedStream? {
        return try {
            val uri = URI(embedUrl)
            val slug = uri.path.split('/').filter { it.isNotBlank() }.lastOrNull() ?: return null
            val origin = originOf(embedUrl)
            val (key, iv) = buildTurboEmbedCipherParams(uri.host.orEmpty())

            val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
            cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(iv))
            val encSlug = bytesToHex(cipher.doFinal(slug.toByteArray(Charsets.UTF_8)))

            val req = Request.Builder()
                .url("$origin/api/stream/tracking?c=$encSlug")
                .header("User-Agent", LocalStreamProxy.CHROME_UA)
                .header("Accept", "application/json, text/plain, */*")
                .header("Referer", embedUrl)
                .header("Origin", origin)
                .build()

            val encryptedPayload = fastClient.newCall(req).execute().use { res ->
                res.header("x-tracking").orEmpty()
            }
            if (encryptedPayload.isBlank()) return null

            val decipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
            decipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(iv))
            val plain = String(decipher.doFinal(hexToBytes(encryptedPayload.trim())), Charsets.UTF_8)
            val json = JsonParser.parseString(plain).asJsonObject
            val streamObj = json.getAsJsonObject("stream") ?: return null
            val m3u8 = streamObj.get("hls")?.asString?.takeIf { it.isNotBlank() }
                ?: streamObj.get("tiktok")?.asString.orEmpty()
            if (m3u8.isBlank()) return null
            ResolvedStream(m3u8 = m3u8, referer = "$origin/")
        } catch (_: Throwable) {
            null
        }
    }

    private fun extractPlay4u(targetUrl: String, activeDom: String): ResolvedStream? {
        val resp = fetchText(targetUrl, headers = mapOf("Referer" to "$activeDom/"), fast = true) ?: return null
        return extractPlay4uFromHtml(resp.first, resp.second)
    }

    private fun extractPlay4uFromHtml(html: String, targetUrl: String): ResolvedStream? {
        return try {
            val origin = originOf(targetUrl)
            val sealKey = Regex("""window\.__PA_SEAL_KEY__\s*=\s*"([^"]+)"""").find(html)?.groupValues?.get(1).orEmpty()
            val playMatch = Regex("""window\.__PA_PLAY__\s*=\s*(\{[\s\S]*?\});\s*(?:window\.|</script>)""").find(html) ?: return null
            val playJson = JsonParser.parseString(playMatch.groupValues[1]).asJsonObject

            val candidates = mutableListOf<String>()
            playJson.getAsJsonArray("streams")?.forEach { el ->
                val raw = el.asJsonObject?.get("m3u8_url")?.asString.orEmpty()
                if (raw.isNotBlank()) candidates.add(raw)
            }
            playJson.getAsJsonObject("item")?.get("video_url")?.asString?.takeIf { it.isNotBlank() }?.let { candidates.add(it) }

            for (raw in candidates) {
                var m3u8 = unsealPlay4uValue(raw, sealKey)
                if (m3u8.startsWith("/")) m3u8 = "$origin$m3u8"
                if (m3u8.startsWith("http")) {
                    val title = playJson.getAsJsonObject("movie")?.get("title")?.asString
                        ?: playJson.getAsJsonObject("item")?.get("title")?.asString.orEmpty()
                    return ResolvedStream(m3u8 = m3u8, referer = "$origin/", title = title)
                }
            }
            null
        } catch (_: Throwable) {
            null
        }
    }

    private fun unsealPlay4uValue(enc: String, sealKey: String): String {
        if (!enc.startsWith("pa!~") || sealKey.isBlank()) return enc
        return try {
            val b64 = enc.substring(4).replace('-', '+').replace('_', '/')
            val buf = Base64.decode(b64, Base64.DEFAULT)
            val sb = StringBuilder(buf.size)
            for (i in buf.indices) {
                val b = buf[i].toInt() and 0xFF
                sb.append((b xor sealKey[i % sealKey.length].code).toChar())
            }
            sb.toString()
        } catch (_: Throwable) {
            ""
        }
    }

    private fun extractVidaraa(embedUrl: String): ResolvedStream? {
        return try {
            val filecode = URI(embedUrl).path.split('/').filter { it.isNotBlank() }.lastOrNull() ?: return null
            val origin = originOf(embedUrl)

            fun query(org: String): ResolvedStream? {
                val resp = postJson(
                    "$org/api/stream",
                    mapOf("filecode" to filecode, "device" to "web", "codecs" to listOf("h264")),
                    headers = mapOf("Referer" to "$org/e/$filecode", "Origin" to org),
                    fast = true
                ) ?: return null
                val streamUrl = resp.get("streaming_url")?.asString.orEmpty()
                return if (streamUrl.startsWith("http")) {
                    ResolvedStream(m3u8 = streamUrl, referer = "$org/", title = resp.get("title")?.asString.orEmpty())
                } else null
            }

            query(origin)?.let { return it }
            val html = fetchText(embedUrl, fast = true)?.first.orEmpty()
            val mirror = Regex("""MIRROR_ORIGIN\s*=\s*['"](https?://[^'"]+)['"]""", RegexOption.IGNORE_CASE)
                .find(html)?.groupValues?.get(1).orEmpty()
            if (mirror.isNotBlank() && mirror != origin) return query(mirror)
            null
        } catch (_: Throwable) {
            null
        }
    }

    private fun resolveGadgetWebUrl(wrappedUrl: String): String {
        val html = fetchText(wrappedUrl, fast = true)?.first ?: return ""
        val token = Regex("""s\(['"]o['"]\s*,\s*['"]([^'"]+)['"]""").find(html)?.groupValues?.get(1) ?: return ""
        return try {
            val b1 = String(Base64.decode(token, Base64.DEFAULT), Charsets.UTF_8)
            val b2 = String(Base64.decode(b1, Base64.DEFAULT), Charsets.UTF_8)
            val rot13 = b2.map { ch ->
                when (ch) {
                    in 'a'..'z' -> ('a'.code + (ch.code - 'a'.code + 13) % 26).toChar()
                    in 'A'..'Z' -> ('A'.code + (ch.code - 'A'.code + 13) % 26).toChar()
                    else -> ch
                }
            }.joinToString("")
            val b3 = String(Base64.decode(rot13, Base64.DEFAULT), Charsets.UTF_8)
            val o = JsonParser.parseString(b3).asJsonObject.get("o")?.asString.orEmpty()
            val decoded = String(Base64.decode(o, Base64.DEFAULT), Charsets.UTF_8).trim()
            if (decoded.startsWith("http")) decoded else ""
        } catch (_: Throwable) {
            ""
        }
    }

    private fun extractMulticloud(watchUrl: String): ResolvedStream? {
        val html = fetchText(watchUrl, fast = true)?.first ?: return null
        val m1 = Regex("""(?:const|var|let)\s+streamSrc1\s*=\s*["']([^"']+)["']""").find(html)?.groupValues?.get(1)
        val m2 = Regex("""(?:const|var|let)\s+streamSrc2\s*=\s*["']([^"']+)["']""").find(html)?.groupValues?.get(1)
        for (candidate in listOfNotNull(m1, m2)) {
            val ok = try {
                val req = Request.Builder().url(candidate)
                    .header("User-Agent", LocalStreamProxy.CHROME_UA)
                    .header("Referer", watchUrl)
                    .header("Range", "bytes=0-1023")
                    .build()
                fastClient.newCall(req).execute().use { it.isSuccessful }
            } catch (_: Throwable) { false }
            if (ok) return ResolvedStream(m3u8 = candidate, referer = "${originOf(watchUrl)}/", streamType = "mp4")
        }
        return null
    }

    private suspend fun extractHdstream4u(embedUrl: String, fileUrl: String): ResolvedStream? {
        val target = if (embedUrl.contains("/embed/")) embedUrl else fileUrl.replace("/file/", "/embed/")
        val resp = fetchText(target, headers = mapOf("Referer" to fileUrl.ifBlank { "${originOf(target)}/" }), fast = true)
            ?: return null
        val body = resp.first
        val finalUrl = resp.second
        return when {
            Regex("turboembed|turbovio|hubstream", RegexOption.IGNORE_CASE).containsMatchIn(finalUrl) -> extractHubstream(finalUrl)
            Regex("vidaraa|oafsuwb", RegexOption.IGNORE_CASE).containsMatchIn(finalUrl) -> extractVidaraa(finalUrl)
            Regex("play4u|playdrive", RegexOption.IGNORE_CASE).containsMatchIn(finalUrl) || body.contains("__PA_PLAY__") -> extractPlay4uFromHtml(body, finalUrl)
            else -> extractHdstream4uFromHtml(body, originOf(finalUrl))
        }
    }

    private fun extractHdstream4uFromHtml(scanTarget: String, origin: String): ResolvedStream? {
        val body = unpackDeanEdwards(scanTarget).ifBlank { scanTarget }
        val linksMatch = Regex("""var\s+links\s*=\s*(\{[\s\S]*?\})\s*;""", RegexOption.IGNORE_CASE).find(body)
        if (linksMatch != null) {
            try {
                val obj = JsonParser.parseString(linksMatch.groupValues[1]).asJsonObject
                fun norm(k: String): String {
                    val v = obj.get(k)?.asString.orEmpty()
                    return if (v.startsWith("/")) "$origin$v" else v
                }
                val hls2 = norm("hls2")
                val hls3 = norm("hls3")
                val hls4 = norm("hls4")
                val chosen = hls2.ifBlank { hls3 }.ifBlank { hls4 }
                val backup = if (hls2.isNotBlank() && hls3.isNotBlank() && hls3 != hls2) hls3 else ""
                if (chosen.isNotBlank()) return ResolvedStream(m3u8 = chosen, backupM3u8 = backup, referer = "$origin/")
            } catch (_: Throwable) {
            }
        }
        val rawM3u8 = Regex("""https?://[^\s"'<>]+(?:\.m3u8|master\.txt)[^\s"'<>]*""", RegexOption.IGNORE_CASE).find(body)?.value
        return if (!rawM3u8.isNullOrBlank()) ResolvedStream(m3u8 = rawM3u8, referer = "$origin/") else null
    }

    private suspend fun resolveHubcloudFallback(downloadLinks: List<DownloadLink>): ResolvedStream? {
        val candidates = downloadLinks
            .filter { Regex("hubdrive|hubcloud|hblinks|greenmotors|gadgetsweb|techyboy", RegexOption.IGNORE_CASE).containsMatchIn("${it.url} ${it.provider}") }
            .sortedByDescending { d ->
                val s = "${d.quality} ${d.label}".lowercase()
                when {
                    s.contains("720p") -> 3
                    s.contains("480p") -> 2
                    s.contains("1080p") -> 1
                    else -> 0
                }
            }
            .take(3)
        if (candidates.isEmpty()) return null

        val results = coroutineScope {
            candidates.map { item -> async { resolveSingleHubcloud(item) } }.awaitAll()
        }
        return results.firstOrNull { it != null }
    }

    private fun resolveSingleHubcloud(item: DownloadLink): ResolvedStream? {
        var target = item.url
        if (Regex("greenmotors|gadgetsweb|techyboy", RegexOption.IGNORE_CASE).containsMatchIn(target) ||
            Regex("[?&]id=[A-Za-z0-9+/=]{24,}", RegexOption.IGNORE_CASE).containsMatchIn(target)
        ) {
            val unwrapped = resolveGadgetWebUrl(target)
            if (unwrapped.isNotBlank()) target = unwrapped
        }
        var hubcloudUrl = if (target.contains("hubcloud", true)) target else ""
        if (hubcloudUrl.isBlank()) {
            val html = fetchText(target, fast = true)?.first.orEmpty()
            hubcloudUrl = Regex("""https?://[^"'<>\s]*hubcloud[^"'<>\s]+""", RegexOption.IGNORE_CASE).find(html)?.value.orEmpty()
        }
        if (hubcloudUrl.isBlank()) return null

        val hcHtml = fetchText(hubcloudUrl, fast = true)?.first ?: return null
        val gen = Regex("""var\s+url\s*=\s*['"]([^'"]+)['"]""", RegexOption.IGNORE_CASE).find(hcHtml)?.groupValues?.get(1)
            ?: Regex("""href=['"]([^'"]*hubcloud\.php[^'"]*)['"]""", RegexOption.IGNORE_CASE).find(hcHtml)?.groupValues?.get(1)
        val step2Url = if (!gen.isNullOrBlank()) {
            try { URL(URL(hubcloudUrl), gen).toString() } catch (_: Throwable) { hubcloudUrl }
        } else hubcloudUrl

        val step2Html = fetchText(step2Url, headers = mapOf("Referer" to hubcloudUrl), fast = true)?.first ?: return null
        val pdMatches = Regex("""https?://pixeldrain\.(?:dev|com|net)/u/([a-zA-Z0-9]+)""", RegexOption.IGNORE_CASE)
            .findAll(step2Html).take(2).toList()
        for (m in pdMatches) {
            val apiUrl = "https://pixeldrain.dev/api/file/${m.groupValues[1]}"
            val ok = try {
                val req = Request.Builder().url(apiUrl).head().build()
                fastClient.newCall(req).execute().use { res ->
                    val ct = res.header("Content-Type").orEmpty()
                    res.isSuccessful && Regex("video|matroska|mp4|octet-stream", RegexOption.IGNORE_CASE).containsMatchIn(ct)
                }
            } catch (_: Throwable) { false }
            if (ok) {
                return ResolvedStream(
                    m3u8 = apiUrl,
                    referer = "https://pixeldrain.dev/",
                    streamType = "mp4",
                    nameOverride = "HubCloud Direct (${item.quality.ifBlank { "HD" }})"
                )
            }
        }
        return null
    }

    suspend fun resolvePosterFallback(title: String, year: Int?): PosterResponse? = withContext(Dispatchers.IO) {
        val clean = title.trim()
        if (clean.isBlank()) return@withContext null
        try {
            val q = if (year != null) "$clean $year" else clean
            val firstChar = q.lowercase().firstOrNull { it.isLetterOrDigit() } ?: 'a'
            val url = "https://v3.sg.media-imdb.com/suggestion/$firstChar/${enc(q.lowercase())}.json"
            val json = fetchJson(url, headers = mapOf("User-Agent" to LocalStreamProxy.CHROME_UA), fast = true) ?: return@withContext null
            val arr = json.getAsJsonArray("d") ?: return@withContext null
            for (el in arr) {
                val obj = el.asJsonObject ?: continue
                val imgUrl = obj.getAsJsonObject("i")?.get("imageUrl")?.asString.orEmpty()
                if (imgUrl.startsWith("http")) {
                    val upgraded = imgUrl.replace(Regex("\\._V1_[^.]*\\.jpg$", RegexOption.IGNORE_CASE), "._V1_SX780.jpg")
                    return@withContext PosterResponse(status = "success", poster = upgraded, backdrop = upgraded)
                }
            }
            null
        } catch (_: Throwable) {
            null
        }
    }

    private fun unpackDeanEdwards(packedJs: String): String {
        val m = Regex("""eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\)""").find(packedJs)
            ?: return ""
        val p = m.groupValues[1]
        val base = m.groupValues[2].toIntOrNull() ?: return ""
        val tokens = m.groupValues[4].split('|')
        val chars = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
        fun encodeBase(num: Int): String {
            if (num == 0) return "0"
            var n = num
            val sb = StringBuilder()
            while (n > 0) {
                sb.insert(0, chars[n % base])
                n /= base
            }
            return sb.toString()
        }
        val lookup = HashMap<String, String>(tokens.size)
        tokens.forEachIndexed { idx, tok ->
            if (tok.isNotEmpty()) lookup[encodeBase(idx)] = tok
        }
        return Regex("\\b\\w+\\b").replace(p) { lookup[it.value] ?: it.value }
    }

    private fun decryptLegacyHubstream(hexStr: String): JsonObject? {
        return try {
            val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
            cipher.init(
                Cipher.DECRYPT_MODE,
                SecretKeySpec("kiemtienmua911ca".toByteArray(Charsets.UTF_8), "AES"),
                IvParameterSpec("1234567890oiuytr".toByteArray(Charsets.UTF_8))
            )
            val plain = String(cipher.doFinal(hexToBytes(hexStr.trim())), Charsets.UTF_8)
            JsonParser.parseString(plain).asJsonObject
        } catch (_: Throwable) {
            null
        }
    }

    private fun buildTurboEmbedCipherParams(hostname: String): Pair<ByteArray, ByteArray> {
        val dayHex = (System.currentTimeMillis() / 86_400_000L).toString(16)
        val keyHex = (TURBO_KEY_HEX_PREFIX + dayHex).take(32).padEnd(32, '0')
        val ivHex = (TURBO_SALT_HEX_PREFIX + bytesToHex(hostname.toByteArray(Charsets.UTF_8))).take(32).padEnd(32, '0')
        return hexToBytes(keyHex) to hexToBytes(ivHex)
    }

    private fun formatMediaItem(doc: JsonObject, currentDom: String): MovieItem {
        fun str(k: String): String = try {
            val el = doc.get(k)
            if (el == null || el.isJsonNull) "" else el.asString
        } catch (_: Throwable) { "" }

        val rawName = decodeHtmlEntities(
            str("name").ifBlank { str("title") }.ifBlank { str("post_title") }.ifBlank { "Untitled" }
        )
        var slug = str("slug").ifBlank { str("url") }.ifBlank { str("permalink") }
        if (slug.isNotBlank()) {
            slug = try {
                val u = URL(URL(currentDom), slug)
                if (u.path.contains("search.html") && u.query?.contains("q=") == true) {
                    val q = Regex("(?:^|&)q=([^&]+)").find(u.query.orEmpty())?.groupValues?.get(1).orEmpty()
                    "search:${java.net.URLDecoder.decode(q, "UTF-8")}"
                } else {
                    "$currentDom/${u.path.trim('/')}/"
                }
            } catch (_: Throwable) {
                "$currentDom/${slug.trim('/')}/"
            }
        }

        val titleMatch = Regex("^(.*?)\\s*\\((\\d{4})\\)").find(rawName)
        val displayTitle = titleMatch?.groupValues?.get(1)?.trim() ?: rawName.split('[')[0].trim()
        val year = try {
            doc.get("year")?.takeIf { !it.isJsonNull }?.asInt
        } catch (_: Throwable) { null }
            ?: Regex("\\b(19\\d\\d|20\\d\\d)\\b").find(rawName)?.groupValues?.get(1)?.toIntOrNull()

        val catList = mutableListOf<String>()
        doc.get("category")?.takeIf { it.isJsonArray }?.asJsonArray?.forEach {
            if (!it.isJsonNull) catList.add(it.asString)
        }
        val caption = str("caption").ifBlank { catList.joinToString(" • ") }
        val lowerName = rawName.lowercase()
        val catsLower = catList.joinToString(" ").lowercase()
        val isShow = lowerName.contains("season") ||
            caption.lowercase().contains("s0") ||
            lowerName.contains("series") ||
            lowerName.contains("episodes") ||
            catsLower.contains("web-series") ||
            catsLower.contains("tv-shows")

        val qualities = listOf("4K", "2160p", "1080p", "720p", "480p", "WEB-DL", "BluRay", "HDR", "HEVC", "10Bit", "DS4K", "HDTC")
            .filter { lowerName.contains(it.lowercase()) }
            .ifEmpty { listOf("1080p", "720p", "480p") }

        val audio = listOf(
            "Hindi", "English", "Korean", "Japanese", "Spanish", "French", "Turkish",
            "Chinese", "Tamil", "Telugu", "Malayalam", "Kannada", "Punjabi", "Bengali",
            "Marathi", "Gujarati", "Urdu", "Dual Audio", "Multi Audio"
        ).filter { lowerName.contains(it.lowercase()) }
            .ifEmpty { listOf("Global / Multi Audio") }

        val rawImg = str("image").ifBlank { str("poster") }.ifBlank { str("post_thumbnail") }
        val poster = resolvePoster(rawImg, currentDom)
        return MovieItem(
            title = displayTitle,
            fullTitle = rawName,
            slug = slug,
            detailUrl = slug,
            poster = poster,
            image = poster,
            backdrop = if (poster.isNotBlank()) toBackdropUrl(poster) else "",
            year = year,
            caption = caption,
            mediaType = if (isShow) "tv" else "movie",
            qualities = qualities,
            audio = audio
        )
    }

    private fun extractImgUrl(tag: String, activeDom: String): String {
        val attrs = listOf("data-src", "data-lazy-src", "data-original", "src")
        for (a in attrs) {
            val v = Regex("""$a\s*=\s*["']([^"']+)["']""", RegexOption.IGNORE_CASE).find(tag)?.groupValues?.get(1).orEmpty()
            val cleaned = resolvePoster(v, activeDom)
            if (cleaned.isNotBlank()) return cleaned
        }
        return ""
    }

    private fun resolvePoster(raw: String, activeDom: String): String {
        val s = raw.trim()
        if (s.isBlank() || s.startsWith("data:image/", true)) return ""
        val abs = try {
            if (s.startsWith("//")) "https:$s" else URL(URL(activeDom), s).toString()
        } catch (_: Throwable) { s }
        if (BLOCKED_IMG_REGEX.containsMatchIn(abs) || BAD_FILENAME_REGEX.containsMatchIn(abs)) return ""
        if (Regex("vlcsnap|\\.th\\.(?:jpg|jpeg|png|webp)(?:[?#]|$)|[-_]frame\\d+", RegexOption.IGNORE_CASE).containsMatchIn(abs)) return ""
        return abs.replace(
            Regex("^https?://(?:www\\.|media\\.)?themoviedb\\.org/t/p/[^/]+/(.*)$", RegexOption.IGNORE_CASE),
            "https://image.tmdb.org/t/p/w500/$1"
        ).replace(
            Regex("^https://image\\.tmdb\\.org/t/p/(?:w92|w154|w185|w188_and_h282_face|w200|w220|w300|w342)/(.*)$", RegexOption.IGNORE_CASE),
            "https://image.tmdb.org/t/p/w500/$1"
        )
    }

    private fun toBackdropUrl(poster: String): String {
        if (poster.contains("image.tmdb.org/t/p/", true)) {
            return poster.replace(Regex("/t/p/[^/]+/", RegexOption.IGNORE_CASE), "/t/p/w780/")
        }
        if (poster.contains("m.media-amazon.com/images/", true)) {
            return poster.replace(Regex("\\._V1_[^.]*\\.jpg$", RegexOption.IGNORE_CASE), "._V1_SX1000.jpg")
        }
        return poster
    }

    private fun isOfficialArtwork(u: String): Boolean =
        u.contains("image.tmdb.org", true) || u.contains("m.media-amazon.com", true)

    private fun normalizeDetailTarget(raw: String, activeDom: String): Pair<Boolean, String> {
        val s = raw.trim()
        if (s.isBlank()) return false to ""
        if (s.startsWith("search:", true)) return true to s.substring(7).trim()
        return try {
            val u = URL(URL(activeDom), s)
            if (u.path.contains("search.html")) {
                val q = Regex("(?:^|&)q=([^&]+)").find(u.query.orEmpty())?.groupValues?.get(1).orEmpty()
                true to java.net.URLDecoder.decode(q, "UTF-8")
            } else {
                val domOrigin = originOf(activeDom)
                val targetOrigin = if (u.host.contains("hdhub4u", true)) domOrigin else "${u.protocol}://${u.host}"
                false to "$targetOrigin/${u.path.trim('/')}/"
            }
        } catch (_: Throwable) {
            false to "$activeDom/${s.trim('/')}/"
        }
    }

    private fun originOf(rawUrl: String): String {
        return try {
            val u = URL(rawUrl)
            val portPart = if (u.port != -1 && u.port != u.defaultPort) ":${u.port}" else ""
            "${u.protocol}://${u.host}$portPart"
        } catch (_: Throwable) {
            rawUrl
        }
    }

    private fun decodeHtmlEntities(str: String): String {
        var s = str
        s = Regex("&#x([0-9a-fA-F]+);").replace(s) {
            val cp = it.groupValues[1].toIntOrNull(16) ?: 0
            if (cp in 0xE000..0xF8FF) "" else String(Character.toChars(cp))
        }
        s = Regex("&#(\\d+);").replace(s) {
            val cp = it.groupValues[1].toIntOrNull(10) ?: 0
            if (cp in 0xE000..0xF8FF) "" else String(Character.toChars(cp))
        }
        return s.replace("&amp;", "&")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .replace("&#039;", "'")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&nbsp;", " ")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    private fun bytesToHex(bytes: ByteArray): String {
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            sb.append(String.format("%02x", b.toInt() and 0xFF))
        }
        return sb.toString()
    }

    private fun hexToBytes(hex: String): ByteArray {
        val clean = if (hex.length % 2 == 0) hex else "0$hex"
        val out = ByteArray(clean.length / 2)
        var i = 0
        while (i < clean.length) {
            out[i / 2] = clean.substring(i, i + 2).toInt(16).toByte()
            i += 2
        }
        return out
    }

    companion object {
        private val API_PING_NODES = listOf(
            "https://cdn.hub4u.cloud/v2",
            "https://dns.pingora.fyi/v2",
            "https://srv-1.cdndot.fans/v2"
        )
        private const val PINGORA_SEARCH_URL = "https://search.pingora.fyi/collections/post/documents/search"
        private const val FALLBACK_SITE_DOMAIN = "https://new17.hdhub4u.cl"
        private const val API_UA = "okhttp/4.12.0"

        // Exact codepoint hex prefixes matching scraper/hdhub4u_scraper.js buildTurboEmbedCipherParams()
        private const val TURBO_KEY_HEX_PREFIX =
            "1d54a1d53c1d56e1d6811d53c1d6831d4da1d4d41d4e81d7d91d7da1d7db"
        private const val TURBO_SALT_HEX_PREFIX =
            "1f5101f5dd1f5111f6aa1f6e126a1"

        private val BLOCKED_IMG_REGEX = Regex(
            "(wp-content/themes/|/assets/nav-|hdhub4ulogo|joinwhatsapp|join-?tg|telegram|whatsapp|download\\.gif|emoji|sharethis|histats|favicon|avatar|placeholder|loading\\.gif)",
            RegexOption.IGNORE_CASE
        )
        private val BAD_FILENAME_REGEX = Regex(
            "(?:^|/)(?:logo|icon|button|banner|badge|spacer|nav-[^/]*)[^/]*\\.(?:png|jpg|jpeg|gif|webp|svg)(?:[?#]|$)",
            RegexOption.IGNORE_CASE
        )

        private val PINGORA_FACET_MAP = mapOf(
            "web-series" to "WEB-Series",
            "series" to "WEB-Series",
            "shows" to "TV-Shows",
            "tv" to "TV-Shows",
            "bollywood" to "BollyWood",
            "hindi" to "BollyWood",
            "hollywood" to "HollyWood",
            "dual-audio" to "Dual Audio",
            "hindi-dubbed" to "Hindi Dubbed",
            "south" to "South Hindi Movies",
            "south-hindi" to "South Hindi Movies",
            "punjabi" to "Punjabi",
            "gujarati" to "Gujarati",
            "marathi" to "Marathi",
            "netflix" to "Netflix",
            "amazon-prime" to "Amazon Prime Video",
            "prime" to "Amazon Prime Video",
            "hotstar" to "JioHotstar",
            "jiohotstar" to "JioHotstar",
            "zee5" to "ZEE5",
            "sonyliv" to "SonyLIV",
            "apple-tv" to "Apple TV+",
            "disney" to "Disney+",
            "hbo" to "HBO Max",
            "4k" to "TRUE WEB-DL",
            "bluray" to "BluRay",
            "hd-movies" to "HD Movies",
            "action" to "Action",
            "adventure" to "Adventure",
            "animation" to "Animated",
            "animated" to "Animated",
            "anime" to "Animated",
            "biography" to "Biography",
            "comedy" to "Comedy",
            "crime" to "Crime",
            "documentary" to "Documentary",
            "drama" to "Drama",
            "family" to "Family",
            "fantasy" to "Fantasy",
            "history" to "History",
            "horror" to "Horror",
            "music" to "Music",
            "mystery" to "Mystery",
            "romance" to "Romance",
            "scifi" to "Sci-Fi",
            "sci-fi" to "Sci-Fi",
            "science fiction" to "Sci-Fi",
            "sport" to "Sport",
            "thriller" to "Thriller",
            "war" to "War",
            "top_rated" to "HD Movies",
            "recommended" to "Dual Audio"
        )

        private val COMPOUND_QUERIES = mapOf(
            "worldwide" to mapOf("q" to "*", "query_by" to "post_title", "filter_by" to "category:=`Dual Audio` || category:=`HollyWood` || category:=`Hindi Dubbed`"),
            "netflix-series" to mapOf("q" to "*", "query_by" to "category", "filter_by" to "category:=`Netflix` && category:=`WEB-Series`"),
            "prime-series" to mapOf("q" to "*", "query_by" to "category", "filter_by" to "category:=`Amazon Prime Video` && category:=`WEB-Series`"),
            "kdrama" to mapOf("q" to "Korean", "query_by" to "post_title,category", "filter_by" to "category:=`WEB-Series`"),
            "anime-series" to mapOf("q" to "*", "query_by" to "post_title,category", "filter_by" to "category:=`Animated` && category:=`WEB-Series`"),
            "hindi-series" to mapOf("q" to "Hindi", "query_by" to "post_title,category", "filter_by" to "category:=`WEB-Series`"),
            "english-series" to mapOf("q" to "English", "query_by" to "post_title,category", "filter_by" to "category:=`WEB-Series`")
        )

        private val KEYWORD_CAT_QUERIES = mapOf(
            "korean" to "Korean",
            "japanese" to "Japanese",
            "spanish" to "Spanish",
            "french" to "French",
            "turkish" to "Turkish",
            "chinese" to "Chinese",
            "tamil" to "Tamil",
            "telugu" to "Telugu",
            "malayalam" to "Malayalam",
            "kannada" to "Kannada",
            "english" to "English",
            "urdu" to "Urdu"
        )
    }
}
