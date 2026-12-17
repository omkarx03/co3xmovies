package com.co3xmovies.app

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.disk.DiskCache
import coil.memory.MemoryCache
import com.co3xmovies.app.data.api.Co3xApiClient
import com.co3xmovies.app.data.local.Co3xStorage
import java.io.File

class Co3xApplication : Application(), ImageLoaderFactory {

    lateinit var apiClient: Co3xApiClient
        private set

    lateinit var storage: Co3xStorage
        private set

    override fun onCreate() {
        super.onCreate()
        apiClient = Co3xApiClient(this)
        storage = Co3xStorage(this)
    }

    override fun newImageLoader(): ImageLoader {
        return ImageLoader.Builder(this)
            .okHttpClient { apiClient.apiHttpClient }
            .memoryCache {
                MemoryCache.Builder(this)
                    .maxSizePercent(0.25)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(File(cacheDir, "co3x_image_cache"))
                    .maxSizeBytes(120L * 1024L * 1024L)
                    .build()
            }
            .crossfade(true)
            .respectCacheHeaders(false)
            .build()
    }
}
