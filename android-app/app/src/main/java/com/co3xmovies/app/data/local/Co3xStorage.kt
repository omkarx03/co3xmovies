package com.co3xmovies.app.data.local

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import com.co3xmovies.app.data.model.LocalDownloadItem
import com.co3xmovies.app.data.model.MovieItem
import com.co3xmovies.app.data.model.PlaybackProgressRecord
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File

class Co3xStorage(private val context: Context) {

    private val prefs = context.getSharedPreferences("co3xmovies_store", Context.MODE_PRIVATE)
    private val gson = Gson()

    private val _watchlist = MutableStateFlow(loadWatchlist())
    val watchlist: StateFlow<List<MovieItem>> = _watchlist.asStateFlow()

    private val _downloads = MutableStateFlow(loadDownloads())
    val downloads: StateFlow<List<LocalDownloadItem>> = _downloads.asStateFlow()

    // ---------------- Watchlist ----------------

    private fun loadWatchlist(): List<MovieItem> {
        return try {
            val json = prefs.getString("watchlist_json", null) ?: return emptyList()
            val type = object : TypeToken<List<MovieItem>>() {}.type
            gson.fromJson<List<MovieItem>>(json, type).orEmpty()
        } catch (_: Throwable) {
            emptyList()
        }
    }

    fun isInWatchlist(movie: MovieItem): Boolean {
        val key = movie.normalizedKey()
        return _watchlist.value.any { it.normalizedKey() == key }
    }

    fun toggleWatchlist(movie: MovieItem): Boolean {
        val key = movie.normalizedKey()
        val current = _watchlist.value.toMutableList()
        val removed = current.removeAll { it.normalizedKey() == key }
        val added = if (!removed) {
            current.add(0, movie)
            true
        } else {
            false
        }
        _watchlist.value = current
        prefs.edit().putString("watchlist_json", gson.toJson(current)).apply()
        return added
    }

    fun clearWatchlist() {
        _watchlist.value = emptyList()
        prefs.edit().remove("watchlist_json").apply()
    }

    // ---------------- Playback Progress Resume ----------------

    private fun progressKey(movieKey: String, epIdx: Int): String = "prog_${movieKey}_ep$epIdx"

    fun saveProgress(movie: MovieItem, epIdx: Int, positionMs: Long, durationMs: Long) {
        if (positionMs < 4000L) return
        val mKey = movie.normalizedKey()
        val rec = PlaybackProgressRecord(
            movieKey = mKey,
            epIdx = epIdx,
            positionMs = positionMs,
            durationMs = durationMs,
            updatedAt = System.currentTimeMillis()
        )
        prefs.edit()
            .putString(progressKey(mKey, epIdx), gson.toJson(rec))
            .putInt("latest_ep_$mKey", epIdx)
            .apply()
    }

    fun getProgress(movie: MovieItem, epIdx: Int): PlaybackProgressRecord? {
        return try {
            val raw = prefs.getString(progressKey(movie.normalizedKey(), epIdx), null) ?: return null
            gson.fromJson(raw, PlaybackProgressRecord::class.java)
        } catch (_: Throwable) {
            null
        }
    }

    fun getLatestEpisodeIdx(movie: MovieItem): Int? {
        val key = "latest_ep_${movie.normalizedKey()}"
        return if (prefs.contains(key)) prefs.getInt(key, 0) else null
    }

    // ---------------- Offline Downloads (Android DownloadManager) ----------------

    private fun loadDownloads(): List<LocalDownloadItem> {
        return try {
            val raw = prefs.getString("downloads_json", null) ?: return emptyList()
            val type = object : TypeToken<List<LocalDownloadItem>>() {}.type
            gson.fromJson<List<LocalDownloadItem>>(raw, type).orEmpty()
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun persistDownloads(list: List<LocalDownloadItem>) {
        _downloads.value = list
        prefs.edit().putString("downloads_json", gson.toJson(list)).apply()
    }

    fun enqueueFileDownload(
        movie: MovieItem,
        episodeName: String,
        quality: String,
        downloadUrl: String
    ): LocalDownloadItem {
        val safeTitle = movie.title.replace(Regex("[^a-zA-Z0-9._-]+"), "_").take(42)
        val ext = if (downloadUrl.contains(".mkv", ignoreCase = true)) "mkv" else "mp4"
        val fileName = "${safeTitle}_${quality.replace(" ", "_")}.$ext"
        val outDir = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: context.filesDir
        outDir.mkdirs()
        val destFile = File(outDir, fileName)

        val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val request = DownloadManager.Request(Uri.parse(downloadUrl))
            .setTitle("${movie.title}${if (episodeName.isNotBlank()) " • $episodeName" else ""}")
            .setDescription("CO3XMOVIES ($quality)")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationUri(Uri.fromFile(destFile))
            .setAllowedOverMetered(true)
            .setAllowedOverRoaming(true)

        val dmId = dm.enqueue(request)
        val item = LocalDownloadItem(
            id = "dl_${System.currentTimeMillis()}",
            title = movie.title,
            episodeName = episodeName,
            quality = quality,
            poster = movie.poster,
            url = downloadUrl,
            filePath = destFile.absolutePath,
            downloadManagerId = dmId,
            status = "downloading"
        )
        persistDownloads(listOf(item) + _downloads.value)
        return item
    }

    fun refreshDownloadStatuses() {
        val list = _downloads.value
        if (list.isEmpty()) return
        val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        var changed = false
        val updated = list.map { entry ->
            if (entry.downloadManagerId <= 0L) return@map entry
            val q = DownloadManager.Query().setFilterById(entry.downloadManagerId)
            dm.query(q)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val statusIdx = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS)
                    val dlIdx = cursor.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
                    val totalIdx = cursor.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
                    val dmStatus = if (statusIdx >= 0) cursor.getInt(statusIdx) else -1
                    val dlBytes = if (dlIdx >= 0) cursor.getLong(dlIdx) else entry.bytesDownloaded
                    val totBytes = if (totalIdx >= 0) cursor.getLong(totalIdx) else entry.totalBytes
                    val pct = if (totBytes > 0) ((dlBytes * 100L) / totBytes).toInt().coerceIn(0, 100) else entry.progressPercent
                    val newStatus = when (dmStatus) {
                        DownloadManager.STATUS_SUCCESSFUL -> "completed"
                        DownloadManager.STATUS_FAILED -> "failed"
                        DownloadManager.STATUS_PAUSED -> "paused"
                        else -> "downloading"
                    }
                    if (newStatus != entry.status || pct != entry.progressPercent || dlBytes != entry.bytesDownloaded) {
                        changed = true
                        return@map entry.copy(
                            status = newStatus,
                            progressPercent = if (newStatus == "completed") 100 else pct,
                            bytesDownloaded = dlBytes,
                            totalBytes = totBytes
                        )
                    }
                }
            }
            entry
        }
        if (changed) {
            persistDownloads(updated)
        }
    }

    fun removeDownload(id: String) {
        val current = _downloads.value
        val target = current.find { it.id == id }
        if (target != null) {
            if (target.downloadManagerId > 0L) {
                try {
                    val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                    dm.remove(target.downloadManagerId)
                } catch (_: Throwable) {
                }
            }
            if (target.filePath.isNotBlank()) {
                try {
                    File(target.filePath).delete()
                } catch (_: Throwable) {
                }
            }
        }
        persistDownloads(current.filterNot { it.id == id })
    }

    fun clearCompletedDownloads() {
        persistDownloads(_downloads.value.filterNot { it.status == "completed" })
    }
}
