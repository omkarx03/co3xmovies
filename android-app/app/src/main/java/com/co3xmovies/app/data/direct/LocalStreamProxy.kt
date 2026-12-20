package com.co3xmovies.app.data.direct

import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.Collections
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Lightweight in-app loopback HTTP proxy bound strictly to 127.0.0.1.
 * Injects required CDN Referer/Origin/User-Agent headers, sniffs disguised
 * #EXTM3U playlists (e.g. /range/xyz.png), rewrites variant/segment/key URIs,
 * and streams byte-range media directly from the remote CDN to Media3 ExoPlayer.
 */
class LocalStreamProxy(baseMediaClient: OkHttpClient) {

    private val proxyClient: OkHttpClient = baseMediaClient.newBuilder()
        .connectionPool(ConnectionPool(8, 5, TimeUnit.MINUTES))
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private val started = AtomicBoolean(false)
    private val lock = Any()
    private var serverSocket: ServerSocket? = null
    @Volatile
    private var port: Int = 0

    private val executor = Executors.newCachedThreadPool { r ->
        Thread(r, "co3x-local-proxy").apply { isDaemon = true }
    }

    private data class CachedPlaylist(val body: ByteArray, val ts: Long)
    private val playlistCache: MutableMap<String, CachedPlaylist> = Collections.synchronizedMap(
        object : LinkedHashMap<String, CachedPlaylist>(64, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CachedPlaylist>?): Boolean = size > 80
        }
    )

    fun ensureStarted(): Int {
        if (started.get() && port > 0) return port
        synchronized(lock) {
            if (started.get() && port > 0) return port
            val ss = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
            serverSocket = ss
            port = ss.localPort
            started.set(true)
            val acceptThread = Thread({ acceptLoop(ss) }, "co3x-proxy-accept")
            acceptThread.isDaemon = true
            acceptThread.start()
            return port
        }
    }

    fun toProxyUrl(targetUrl: String, referer: String = ""): String {
        if (targetUrl.isBlank()) return ""
        val p = ensureStarted()
        val encUrl = URLEncoder.encode(targetUrl, "UTF-8")
        val ref = resolveAutoReferer(targetUrl, referer)
        val refPart = if (ref.isNotBlank()) "&ref=${URLEncoder.encode(ref, "UTF-8")}" else ""
        return "http://127.0.0.1:$p/proxy?url=$encUrl$refPart"
    }

    private fun acceptLoop(ss: ServerSocket) {
        while (!ss.isClosed) {
            try {
                val client = ss.accept()
                client.soTimeout = 45_000
                executor.execute { handleClient(client) }
            } catch (_: Throwable) {
                if (ss.isClosed) break
            }
        }
    }

    private fun handleClient(socket: Socket) {
        socket.use { s ->
            val input = BufferedInputStream(s.getInputStream(), 16 * 1024)
            val output = BufferedOutputStream(s.getOutputStream(), 64 * 1024)
            var headersWritten = false
            try {
                val requestLine = readHeaderLine(input) ?: return
                val parts = requestLine.split(' ')
                if (parts.size < 2) return
                val method = parts[0].uppercase()
                val rawTarget = parts[1]

                val reqHeaders = LinkedHashMap<String, String>()
                while (true) {
                    val line = readHeaderLine(input) ?: break
                    if (line.isEmpty()) break
                    val colon = line.indexOf(':')
                    if (colon > 0) {
                        reqHeaders[line.substring(0, colon).trim().lowercase()] =
                            line.substring(colon + 1).trim()
                    }
                }

                if (method == "OPTIONS") {
                    writeSimpleResponse(output, 204, "No Content", "text/plain", ByteArray(0))
                    return
                }

                val qIdx = rawTarget.indexOf('?')
                val path = if (qIdx >= 0) rawTarget.substring(0, qIdx) else rawTarget
                if (path != "/proxy" || qIdx < 0) {
                    writeSimpleResponse(output, 404, "Not Found", "text/plain", "Not Found".toByteArray())
                    return
                }

                val params = parseQueryParams(rawTarget.substring(qIdx + 1))
                val target = params["url"].orEmpty()
                if (!target.startsWith("http://", true) && !target.startsWith("https://", true)) {
                    writeSimpleResponse(output, 400, "Bad Request", "text/plain", "Invalid target".toByteArray())
                    return
                }

                val ref = resolveAutoReferer(target, params["ref"].orEmpty())
                val rangeHeader = reqHeaders["range"]

                // Fast RAM cache for playlists
                val cached = playlistCache[target]
                if (cached != null && (System.currentTimeMillis() - cached.ts) < 240_000L) {
                    writeSimpleResponse(
                        output,
                        200,
                        "OK",
                        "application/vnd.apple.mpegurl; charset=utf-8",
                        if (method == "HEAD") ByteArray(0) else cached.body,
                        extraHeaders = mapOf("Accept-Ranges" to "bytes"),
                        explicitLength = cached.body.size.toLong()
                    )
                    return
                }

                val isLikelyPlaylist = isLikelyPlaylistUrl(target)
                val upReqBuilder = Request.Builder()
                    .url(target)
                    .method(if (method == "HEAD") "HEAD" else "GET", null)
                    .header("User-Agent", CHROME_UA)
                    .header("Accept", "*/*")
                    .header("Accept-Encoding", "identity")
                    .header("Accept-Language", "en-US,en;q=0.9")

                if (ref.isNotBlank()) {
                    upReqBuilder.header("Referer", ref)
                    upReqBuilder.header("Origin", ref.trimEnd('/'))
                }
                if (!rangeHeader.isNullOrBlank() && !isLikelyPlaylist) {
                    upReqBuilder.header("Range", rangeHeader)
                }

                proxyClient.newCall(upReqBuilder.build()).execute().use { upRes ->
                    val statusCode = upRes.code
                    val statusMsg = upRes.message.ifBlank { if (statusCode == 206) "Partial Content" else "OK" }
                    val finalUrl = upRes.request.url.toString()
                    val upCt = upRes.header("Content-Type").orEmpty()
                    val upCtLower = upCt.lowercase()
                    val upLen = upRes.header("Content-Length")?.toLongOrNull() ?: -1L
                    val body = upRes.body

                    if (method == "HEAD" || body == null) {
                        val extras = LinkedHashMap<String, String>()
                        upRes.header("Content-Range")?.let { extras["Content-Range"] = it }
                        extras["Accept-Ranges"] = upRes.header("Accept-Ranges") ?: "bytes"
                        writeSimpleResponse(
                            output,
                            statusCode,
                            statusMsg,
                            upCt.ifBlank { "application/octet-stream" },
                            ByteArray(0),
                            extraHeaders = extras,
                            explicitLength = if (upLen >= 0) upLen else 0L
                        )
                        return
                    }

                    val isProgressive = PROGRESSIVE_REGEX.containsMatchIn(finalUrl) ||
                        finalUrl.contains("action=watch", true) ||
                        upLen > 12L * 1024L * 1024L

                    val shouldSniff = statusCode == 200 && !isProgressive && (
                        isLikelyPlaylist ||
                            isLikelyPlaylistUrl(finalUrl) ||
                            upCtLower.contains("mpegurl") ||
                            finalUrl.contains("/range/", true) ||
                            TEXT_EXT_REGEX.containsMatchIn(finalUrl) ||
                            (upCtLower.startsWith("image/") && (upLen in 0..(1536L * 1024L) || upLen < 0))
                        )

                    if (shouldSniff) {
                        val rawStream = BufferedInputStream(body.byteStream(), 16 * 1024)
                        rawStream.mark(4096)
                        val peekBuf = ByteArray(1024)
                        var peekTotal = 0
                        while (peekTotal < peekBuf.size) {
                            val r = rawStream.read(peekBuf, peekTotal, peekBuf.size - peekTotal)
                            if (r <= 0) break
                            peekTotal += r
                            if (peekTotal >= 64) break
                        }
                        rawStream.reset()

                        val peekStr = if (peekTotal > 0) String(peekBuf, 0, peekTotal, Charsets.UTF_8) else ""
                        if (peekStr.trimStart().startsWith("#EXTM3U") || peekStr.contains("#EXT-X-")) {
                            val baos = ByteArrayOutputStream(8192)
                            val chunk = ByteArray(16 * 1024)
                            var totalRead = 0
                            var exceededCap = false
                            while (true) {
                                val r = rawStream.read(chunk)
                                if (r <= 0) break
                                totalRead += r
                                if (totalRead > MAX_PLAYLIST_BYTES) {
                                    exceededCap = true
                                    break
                                }
                                baos.write(chunk, 0, r)
                            }
                            if (!exceededCap) {
                                val fullText = baos.toString(Charsets.UTF_8.name())
                                val rewritten = rewriteM3u8(fullText, finalUrl, ref)
                                val rewrittenBytes = rewritten.toByteArray(Charsets.UTF_8)
                                playlistCache[target] = CachedPlaylist(rewrittenBytes, System.currentTimeMillis())
                                headersWritten = true
                                writeSimpleResponse(
                                    output,
                                    200,
                                    "OK",
                                    "application/vnd.apple.mpegurl; charset=utf-8",
                                    rewrittenBytes,
                                    extraHeaders = mapOf("Accept-Ranges" to "bytes")
                                )
                                return
                            }
                            // Oversized response: stream already-read prefix + remainder directly without OOM
                            val mime = if (upCtLower.isBlank() || upCtLower == "application/octet-stream") {
                                guessMediaMime(finalUrl)
                            } else {
                                upCt
                            }
                            headersWritten = true
                            val prefix = baos.toByteArray()
                            val combined = java.io.SequenceInputStream(java.io.ByteArrayInputStream(prefix), rawStream)
                            streamHeadersAndBody(output, statusCode, statusMsg, mime, upLen, upRes, combined)
                            return
                        }

                        // Not a playlist — stream directly without loading whole file into RAM
                        val mime = if (upCtLower.isBlank() || upCtLower == "application/octet-stream") {
                            guessMediaMime(finalUrl)
                        } else {
                            upCt
                        }
                        headersWritten = true
                        streamHeadersAndBody(output, statusCode, statusMsg, mime, upLen, upRes, rawStream)
                        return
                    }

                    val mime = if (upCtLower.isBlank()) guessMediaMime(finalUrl) else upCt
                    headersWritten = true
                    streamHeadersAndBody(output, statusCode, statusMsg, mime, upLen, upRes, body.byteStream())
                }
            } catch (t: Throwable) {
                if (!headersWritten) {
                    try {
                        val isTimeout = t is java.net.SocketTimeoutException
                        val code = if (isTimeout) 504 else 502
                        val msg = if (isTimeout) "Gateway Timeout" else "Bad Gateway"
                        val bodyBytes = (t.message ?: msg).take(120).toByteArray(Charsets.UTF_8)
                        writeSimpleResponse(output, code, msg, "text/plain; charset=utf-8", bodyBytes)
                    } catch (_: Throwable) {
                    }
                }
            }
        }
    }

    private fun streamHeadersAndBody(
        output: BufferedOutputStream,
        statusCode: Int,
        statusMsg: String,
        contentType: String,
        contentLength: Long,
        upRes: okhttp3.Response,
        rawStream: java.io.InputStream
    ) {
        val sb = StringBuilder()
        sb.append("HTTP/1.1 ").append(statusCode).append(' ').append(statusMsg).append("\r\n")
        sb.append("Content-Type: ").append(contentType).append("\r\n")
        if (contentLength >= 0) {
            sb.append("Content-Length: ").append(contentLength).append("\r\n")
        }
        upRes.header("Content-Range")?.let { sb.append("Content-Range: ").append(it).append("\r\n") }
        sb.append("Accept-Ranges: ").append(upRes.header("Accept-Ranges") ?: "bytes").append("\r\n")
        sb.append("Access-Control-Allow-Origin: *\r\n")
        sb.append("Connection: close\r\n\r\n")
        output.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
        output.flush()

        val buf = ByteArray(64 * 1024)
        while (true) {
            val n = rawStream.read(buf)
            if (n <= 0) break
            output.write(buf, 0, n)
        }
        output.flush()
    }

    private fun writeSimpleResponse(
        output: BufferedOutputStream,
        statusCode: Int,
        statusMsg: String,
        contentType: String,
        bytes: ByteArray,
        extraHeaders: Map<String, String> = emptyMap(),
        explicitLength: Long = bytes.size.toLong()
    ) {
        val sb = StringBuilder()
        sb.append("HTTP/1.1 ").append(statusCode).append(' ').append(statusMsg).append("\r\n")
        sb.append("Content-Type: ").append(contentType).append("\r\n")
        sb.append("Content-Length: ").append(explicitLength).append("\r\n")
        extraHeaders.forEach { (k, v) -> sb.append(k).append(": ").append(v).append("\r\n") }
        sb.append("Access-Control-Allow-Origin: *\r\n")
        sb.append("Connection: close\r\n\r\n")
        output.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
        if (bytes.isNotEmpty()) output.write(bytes)
        output.flush()
    }

    private fun rewriteM3u8(content: String, baseUrl: String, referer: String): String {
        val uriAttrRegex = Regex("""URI="([^"]+)"""")
        return content.lineSequence().joinToString("\n") { line ->
            val trimmed = line.trim()
            when {
                trimmed.isEmpty() -> line
                trimmed.startsWith("#") -> {
                    if (line.contains("URI=\"")) {
                        uriAttrRegex.replace(line) { m ->
                            val resolved = resolveUrl(baseUrl, m.groupValues[1])
                            "URI=\"${toProxyUrl(resolved, referer)}\""
                        }
                    } else {
                        line
                    }
                }
                else -> toProxyUrl(resolveUrl(baseUrl, trimmed), referer)
            }
        }
    }

    private fun resolveUrl(base: String, ref: String): String {
        val s = ref.trim()
        if (s.startsWith("http://", true) || s.startsWith("https://", true)) return s
        return try {
            URL(URL(base), s).toString()
        } catch (_: Throwable) {
            try {
                URI(base).resolve(s).toString()
            } catch (_: Throwable) {
                s
            }
        }
    }

    private fun readHeaderLine(input: BufferedInputStream): String? {
        val baos = ByteArrayOutputStream()
        var found = false
        while (true) {
            val b = input.read()
            if (b == -1) return if (found) baos.toString(Charsets.ISO_8859_1.name()) else null
            found = true
            if (b == '\n'.code) break
            if (b != '\r'.code) baos.write(b)
            if (baos.size() > 16 * 1024) break
        }
        return baos.toString(Charsets.ISO_8859_1.name())
    }

    private fun parseQueryParams(query: String): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        query.split('&').forEach { pair ->
            if (pair.isBlank()) return@forEach
            val idx = pair.indexOf('=')
            if (idx > 0) {
                val k = URLDecoder.decode(pair.substring(0, idx), "UTF-8")
                val v = URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
                out[k] = v
            }
        }
        return out
    }

    private fun isLikelyPlaylistUrl(target: String): Boolean {
        val lower = target.lowercase()
        return lower.contains(".m3u8") ||
            lower.contains("mpegurl") ||
            lower.contains(".urlset/") ||
            PLAYLIST_PATH_REGEX.containsMatchIn(lower)
    }

    private fun guessMediaMime(target: String): String {
        val lower = target.lowercase()
        return when {
            lower.contains(".mp4") -> "video/mp4"
            lower.contains(".mkv") -> "video/x-matroska"
            lower.contains(".webm") -> "video/webm"
            lower.contains(".m3u8") -> "application/vnd.apple.mpegurl"
            else -> "video/MP2T"
        }
    }

    companion object {
        const val CHROME_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        private const val MAX_PLAYLIST_BYTES = 2 * 1024 * 1024

        private val PROGRESSIVE_REGEX = Regex("\\.(mp4|mkv|webm|mov)(\\?|$)", RegexOption.IGNORE_CASE)
        private val TEXT_EXT_REGEX = Regex("\\.(txt|css|html|js)(\\?|$)", RegexOption.IGNORE_CASE)
        private val PLAYLIST_PATH_REGEX = Regex("/(?:master|index-[^/?]+|[va]\\d+p?)\\.txt(?:$|\\?)", RegexOption.IGNORE_CASE)

        fun resolveAutoReferer(target: String, explicitRef: String = ""): String {
            if (explicitRef.isNotBlank()) return explicitRef
            return when {
                Regex("uprising|play4u|hdplay4u|furiosamedia|neopulse|gothamnet", RegexOption.IGNORE_CASE).containsMatchIn(target) -> "https://hdplay4u.tv/"
                target.contains("playdrive", true) -> "https://playdrive.vip/"
                Regex("vidaraa|s1q2105|97bf1", RegexOption.IGNORE_CASE).containsMatchIn(target) -> "https://vidaraa.cc/"
                target.contains("oafsuwb", true) -> "https://oafsuwb.com/"
                Regex("silveroakgrowthmedia|harmonyshoreventures|turboembed|turbovio", RegexOption.IGNORE_CASE).containsMatchIn(target) -> "https://turboembed.com/"
                Regex("hubstream|harmonynest|sldx|shky|sjt9", RegexOption.IGNORE_CASE).containsMatchIn(target) -> "https://hubstream.art/"
                Regex("hdstream4u|mediacorevia", RegexOption.IGNORE_CASE).containsMatchIn(target) -> "https://hdstream4u.com/"
                Regex("multidownload|multicloudlinks", RegexOption.IGNORE_CASE).containsMatchIn(target) -> "https://new3.multicloudlinks.com/"
                else -> ""
            }
        }
    }
}
