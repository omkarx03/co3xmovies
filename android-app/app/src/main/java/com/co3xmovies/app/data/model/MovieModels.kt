package com.co3xmovies.app.data.model

import com.google.gson.annotations.SerializedName

data class MovieItem(
    val title: String = "",
    @SerializedName("full_title") val fullTitle: String = "",
    val slug: String = "",
    @SerializedName("detail_url") val detailUrl: String = "",
    val id: String = "",
    val poster: String = "",
    val image: String = "",
    val backdrop: String = "",
    val year: Int? = null,
    val caption: String = "",
    val rating: String = "",
    @SerializedName("media_type") val mediaType: String = "movie",
    val qualities: List<String> = emptyList(),
    val audio: List<String> = emptyList(),
    @SerializedName("is_database") val isDatabase: Boolean = false
) {
    fun effectiveSlug(): String = slug.ifBlank { detailUrl }.ifBlank { id }

    fun normalizedKey(): String = effectiveSlug()
        .ifBlank { title }
        .replace(Regex("^https?://[^/]+/", RegexOption.IGNORE_CASE), "")
        .trim('/')
        .lowercase()

    fun isSeries(): Boolean {
        if (mediaType.equals("tv", ignoreCase = true)) return true
        val hay = "$title $fullTitle $caption $slug".lowercase()
        return Regex("\\b(season\\s*\\d+|s\\d{1,2}\\b|web[\\s-]*series|episode|ep\\s*\\d+|kdrama|k-drama)\\b").containsMatchIn(hay)
    }

    fun isAnime(): Boolean {
        val hay = "$title $fullTitle $caption $slug".lowercase()
        return Regex("\\b(anime|crunchyroll|donghua|naruto|one piece|jujutsu|demon slayer|attack on titan|solo leveling|dragon ball|bleach|chainsaw man|death note|my hero|tokyo revengers|black clover|hunter x hunter)\\b")
            .containsMatchIn(hay) || slug.contains("anime", ignoreCase = true) || caption.contains("anime", ignoreCase = true)
    }

    fun primaryQualityBadge(): String {
        val text = "$fullTitle $title ${qualities.joinToString(" ")}".uppercase()
        return when {
            text.contains("4K") || text.contains("2160P") || text.contains("DS4K") -> "4K"
            text.contains("1080P") -> "1080P"
            text.contains("720P") -> "720P"
            text.contains("480P") -> "480P"
            else -> qualities.firstOrNull()?.uppercase().orEmpty()
        }
    }

    fun audioSummary(): String {
        if (audio.isNotEmpty()) return audio.take(2).joinToString(" • ")
        val lower = "$fullTitle $title $caption".lowercase()
        val langs = listOf("Hindi", "English", "Tamil", "Telugu", "Malayalam", "Kannada", "Korean", "Japanese", "Spanish", "Punjabi")
            .filter { lower.contains(it.lowercase()) }
        return if (langs.isNotEmpty()) langs.take(2).joinToString(" • ") else "Multi Audio"
    }
}

data class CatalogResponse(
    val status: String? = null,
    val count: Int = 0,
    val results: List<MovieItem> = emptyList()
)

data class DownloadLink(
    val label: String = "",
    val quality: String = "",
    val size: String = "",
    val url: String = "",
    val provider: String = ""
)

data class StreamPlayer(
    val name: String = "",
    val label: String = "",
    @SerializedName("file_url") val fileUrl: String = "",
    @SerializedName("embed_url") val embedUrl: String = "",
    val episode: Int? = null
)

data class MovieDetails(
    val title: String = "",
    @SerializedName("full_title") val fullTitle: String = "",
    val year: Int? = null,
    val rating: String = "N/A",
    @SerializedName("imdb_url") val imdbUrl: String = "",
    @SerializedName("trailer_url") val trailerUrl: String = "",
    @SerializedName("media_type") val mediaType: String = "movie",
    val slug: String = "",
    val poster: String = "",
    val backdrop: String = "",
    val storyline: String = "",
    val screenshots: List<String> = emptyList(),
    @SerializedName("stream_players") val streamPlayers: List<StreamPlayer> = emptyList(),
    @SerializedName("download_links") val downloadLinks: List<DownloadLink> = emptyList()
)

data class DetailsResponse(
    val status: String? = null,
    val details: MovieDetails? = null,
    val data: MovieDetails? = null
)

data class PosterResponse(
    val status: String? = null,
    val poster: String = "",
    val backdrop: String = ""
)

data class StreamServer(
    val name: String = "CO3XMOVIES Server",
    val episode: Int? = null,
    @SerializedName("embed_url") val embedUrl: String = "",
    @SerializedName("direct_m3u8") val directM3u8: String = "",
    @SerializedName("proxy_m3u8") val proxyM3u8: String = "",
    @SerializedName("backup_proxy_m3u8") val backupProxyM3u8: String = "",
    val referer: String = "",
    @SerializedName("stream_type") val streamType: String = "hls",
    @SerializedName("lazy_resolve") val lazyResolve: Boolean = false
)

data class StreamsResponse(
    val status: String? = null,
    val source: String? = null,
    @SerializedName("media_type") val mediaType: String = "movie",
    val title: String = "",
    @SerializedName("full_title") val fullTitle: String = "",
    val poster: String = "",
    val backdrop: String = "",
    @SerializedName("primary_m3u8") val primaryM3u8: String = "",
    @SerializedName("primary_proxy_m3u8") val primaryProxyM3u8: String = "",
    @SerializedName("backup_proxy_m3u8") val backupProxyM3u8: String = "",
    @SerializedName("primary_referer") val primaryReferer: String = "",
    val servers: List<StreamServer> = emptyList(),
    @SerializedName("download_links") val downloadLinks: List<DownloadLink> = emptyList()
)

data class PingResponse(
    val status: String? = null,
    @SerializedName("active_domain") val activeDomain: String? = null
)

data class PlaybackProgressRecord(
    val movieKey: String,
    val epIdx: Int,
    val positionMs: Long,
    val durationMs: Long,
    val updatedAt: Long
)

data class LocalDownloadItem(
    val id: String,
    val title: String,
    val episodeName: String = "",
    val quality: String = "HD",
    val poster: String = "",
    val url: String,
    val filePath: String = "",
    val downloadManagerId: Long = -1L,
    val status: String = "downloading",
    val progressPercent: Int = 0,
    val bytesDownloaded: Long = 0L,
    val totalBytes: Long = 0L,
    val createdAt: Long = System.currentTimeMillis()
)
