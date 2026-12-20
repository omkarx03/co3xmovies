package com.co3xmovies.app.ui.player

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.pm.ActivityInfo
import android.media.AudioManager
import android.view.KeyEvent
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.AspectRatio
import androidx.compose.material.icons.filled.BrightnessHigh
import androidx.compose.material.icons.filled.ClosedCaption
import androidx.compose.material.icons.filled.Forward10
import androidx.compose.material.icons.filled.HighQuality
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.AdaptiveTrackSelection
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.co3xmovies.app.data.api.Co3xApiClient
import com.co3xmovies.app.data.local.Co3xStorage
import com.co3xmovies.app.ui.theme.Co3xBlack
import com.co3xmovies.app.ui.theme.Co3xBorderSubtle
import com.co3xmovies.app.ui.theme.Co3xGold
import com.co3xmovies.app.ui.theme.Co3xRed
import com.co3xmovies.app.ui.theme.Co3xSurface
import com.co3xmovies.app.ui.theme.Co3xSurfaceElevated
import com.co3xmovies.app.ui.theme.Co3xTextMuted
import com.co3xmovies.app.ui.theme.Co3xTextPrimary
import com.co3xmovies.app.ui.theme.Co3xTextSecondary
import com.co3xmovies.app.viewmodel.PlayerLaunchState
import kotlinx.coroutines.delay

private enum class ActiveMenu { NONE, SPEED, QUALITY, AUDIO_SUB, EPISODES }

private data class SimpleTrackOption(
    val id: String,
    val label: String,
    val group: Tracks.Group?,
    val trackIndex: Int,
    val selected: Boolean
)

@OptIn(UnstableApi::class)
@Composable
fun PlayerOverlay(
    state: PlayerLaunchState,
    apiClient: Co3xApiClient,
    storage: Co3xStorage,
    onSelectEpisode: (Int) -> Unit,
    onSwitchToBackup: () -> Boolean,
    onRetryStream: () -> Unit,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val audioManager = remember { context.getSystemService(Context.AUDIO_SERVICE) as AudioManager }
    val maxSystemVol = remember { audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1) }

    var controlsVisible by remember { mutableStateOf(true) }
    var isLocked by remember { mutableStateOf(false) }
    var showUnlockBanner by remember { mutableStateOf(false) }
    var activeMenu by remember { mutableStateOf(ActiveMenu.NONE) }
    var playbackSpeed by remember { mutableFloatStateOf(1f) }
    var selectedQualityHeight by remember { mutableIntStateOf(-1) } // -1 = Auto
    var resizeZoom by remember { mutableStateOf(false) }
    var interactionTick by remember { mutableIntStateOf(0) }

    var brightnessFraction by remember {
        val initial = activity?.window?.attributes?.screenBrightness ?: -1f
        mutableFloatStateOf(if (initial in 0.05f..1f) initial else 0.7f)
    }
    var volumeFraction by remember {
        val cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
        mutableFloatStateOf((cur.toFloat() / maxSystemVol).coerceIn(0f, 1f))
    }

    var isPlaying by remember { mutableStateOf(false) }
    var isBuffering by remember { mutableStateOf(true) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var bufferedMs by remember { mutableLongStateOf(0L) }
    var playbackError by remember { mutableStateOf<String?>(null) }
    var seekToast by remember { mutableStateOf<String?>(null) }
    var audioTrackOptions by remember { mutableStateOf<List<SimpleTrackOption>>(emptyList()) }
    var subtitleTrackOptions by remember { mutableStateOf<List<SimpleTrackOption>>(emptyList()) }
    var availableHeights by remember { mutableStateOf(listOf(1080, 720, 480)) }

    // Manage landscape orientation, keep screen on, and immersive bars while Player is open
    DisposableEffect(Unit) {
        val prevOrientation = activity?.requestedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        val window = activity?.window
        val prevBrightness = window?.attributes?.screenBrightness ?: WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window?.let { w ->
            WindowCompat.getInsetsController(w, w.decorView).apply {
                hide(WindowInsetsCompat.Type.systemBars())
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        }
        onDispose {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            window?.let { w ->
                val lp = w.attributes
                lp.screenBrightness = prevBrightness
                w.attributes = lp
                WindowCompat.getInsetsController(w, w.decorView).show(WindowInsetsCompat.Type.systemBars())
            }
            activity?.requestedOrientation = prevOrientation
        }
    }

    val isLowRamDevice = remember {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        am?.isLowRamDevice == true
    }

    val trackSelector = remember {
        val abrFactory = AdaptiveTrackSelection.Factory(
            /* minDurationForQualityIncreaseMs = */ 15_000,
            /* maxDurationForQualityDecreaseMs = */ 12_000,
            /* minDurationToRetainAfterDiscardMs = */ 20_000,
            /* bandwidthFraction = */ 0.70f
        )
        DefaultTrackSelector(context, abrFactory).apply {
            setParameters(
                buildUponParameters()
                    .setAllowVideoMixedMimeTypeAdaptiveness(true)
                    .setAllowAudioMixedMimeTypeAdaptiveness(true)
                    .build()
            )
        }
    }

    val exoPlayer = remember {
        val okHttpFactory = OkHttpDataSource.Factory(apiClient.mediaHttpClient)
        val loadErrorPolicy = object : DefaultLoadErrorHandlingPolicy() {
            override fun getRetryDelayMsFor(loadErrorInfo: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
                val ex = loadErrorInfo.exception
                if (ex is HttpDataSource.InvalidResponseCodeException) {
                    val code = ex.responseCode
                    if (code in listOf(400, 401, 403, 404, 410)) {
                        return C.TIME_UNSET // Fail fast on invalid/expired URLs
                    }
                }
                if (loadErrorInfo.errorCount > 2) return C.TIME_UNSET
                return (600L * loadErrorInfo.errorCount).coerceAtMost(2000L)
            }

            override fun getMinimumLoadableRetryCount(dataType: Int): Int = 2
        }
        val mediaSourceFactory = DefaultMediaSourceFactory(context)
            .setDataSourceFactory(okHttpFactory)
            .setLoadErrorHandlingPolicy(loadErrorPolicy)

        val targetBytes = if (isLowRamDevice) 16 * 1024 * 1024 else 32 * 1024 * 1024
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                /* minBufferMs = */ 20_000,
                /* maxBufferMs = */ 60_000,
                /* bufferForPlaybackMs = */ 1_200,
                /* bufferForPlaybackAfterRebufferMs = */ 3_500
            )
            .setTargetBufferBytes(targetBytes)
            .setPrioritizeTimeOverSizeThresholds(true)
            .setBackBuffer(/* backBufferDurationMs = */ 12_000, /* retainBackBufferFromKeyframe = */ true)
            .build()

        ExoPlayer.Builder(context)
            .setMediaSourceFactory(mediaSourceFactory)
            .setTrackSelector(trackSelector)
            .setLoadControl(loadControl)
            .build()
    }

    fun extractTracks(tracks: Tracks) {
        val audioList = mutableListOf<SimpleTrackOption>()
        val subList = mutableListOf<SimpleTrackOption>()
        val heights = mutableSetOf<Int>()

        for (group in tracks.groups) {
            when (group.type) {
                C.TRACK_TYPE_VIDEO -> {
                    for (i in 0 until group.length) {
                        val fmt = group.getTrackFormat(i)
                        if (fmt.height > 0) heights.add(fmt.height)
                    }
                }
                C.TRACK_TYPE_AUDIO -> {
                    for (i in 0 until group.length) {
                        val fmt = group.getTrackFormat(i)
                        val lang = fmt.language ?: "und"
                        val label = fmt.label?.takeIf { it.isNotBlank() } ?: lang.uppercase()
                        audioList.add(SimpleTrackOption("a_${audioList.size}", label, group, i, group.isTrackSelected(i)))
                    }
                }
                C.TRACK_TYPE_TEXT -> {
                    for (i in 0 until group.length) {
                        val fmt = group.getTrackFormat(i)
                        val label = fmt.label?.takeIf { it.isNotBlank() } ?: (fmt.language?.uppercase() ?: "Subtitles ${subList.size + 1}")
                        subList.add(SimpleTrackOption("s_${subList.size}", label, group, i, group.isTrackSelected(i)))
                    }
                }
            }
        }

        if (heights.isNotEmpty()) {
            availableHeights = heights.sortedDescending()
        }
        audioTrackOptions = audioList
        subtitleTrackOptions = subList
    }

    DisposableEffect(exoPlayer) {
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                isBuffering = playbackState == Player.STATE_BUFFERING
                if (playbackState == Player.STATE_READY) {
                    durationMs = exoPlayer.duration.coerceAtLeast(0L)
                    playbackError = null
                }
            }

            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
            }

            override fun onTracksChanged(tracks: Tracks) {
                extractTracks(tracks)
            }

            override fun onPlayerError(error: PlaybackException) {
                isBuffering = false
                val humanMsg = when (val cause = error.cause) {
                    is HttpDataSource.InvalidResponseCodeException ->
                        "Stream unavailable (HTTP ${cause.responseCode}). Tap Retry."
                    is java.net.UnknownHostException, is java.net.ConnectException ->
                        "Network connection lost. Check your internet and tap Retry."
                    is java.net.SocketTimeoutException ->
                        "Connection timed out on slow network. Tap Retry."
                    else -> when (error.errorCode) {
                        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ->
                            "Network error while loading stream. Tap Retry."
                        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT ->
                            "Stream connection timed out. Tap Retry."
                        PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED,
                        PlaybackException.ERROR_CODE_PARSING_MANIFEST_MALFORMED ->
                            "Invalid stream format. Tap Retry."
                        else -> {
                            val detail = cause?.message?.take(60)?.let { ": $it" }.orEmpty()
                            "Playback failed (${error.errorCodeName}$detail). Tap Retry."
                        }
                    }
                }
                playbackError = humanMsg
            }
        }
        exoPlayer.addListener(listener)
        onDispose {
            try {
                storage.saveProgress(state.movie, state.activeIdx, exoPlayer.currentPosition, exoPlayer.duration)
            } catch (_: Throwable) {
            }
            exoPlayer.removeListener(listener)
            exoPlayer.stop()
            exoPlayer.clearMediaItems()
            exoPlayer.release()
        }
    }

    var lastLoadedUri by remember { mutableStateOf("") }

    // Load new stream URL cleanly without unnecessary reloads when URI is unchanged
    LaunchedEffect(state.playableUrl, state.activeIdx) {
        if (state.playableUrl.isNotBlank()) {
            if (lastLoadedUri == state.playableUrl && playbackError == null && exoPlayer.playbackState != Player.STATE_IDLE) {
                return@LaunchedEffect
            }
            lastLoadedUri = state.playableUrl
            playbackError = null
            isBuffering = true
            val currentSrv = state.servers.getOrNull(state.activeIdx)
            val isProgressiveMp4 = currentSrv?.streamType.equals("mp4", ignoreCase = true) ||
                Regex("\\.(mp4|mkv|webm|mov)(\\?|$)", RegexOption.IGNORE_CASE).containsMatchIn(state.playableUrl)
            val mediaBuilder = MediaItem.Builder().setUri(state.playableUrl)
            if (!isProgressiveMp4 && (
                    state.playableUrl.contains("/proxy", ignoreCase = true) ||
                        currentSrv?.streamType.equals("hls", ignoreCase = true) ||
                        state.playableUrl.contains(".m3u8", ignoreCase = true)
                    )
            ) {
                mediaBuilder.setMimeType(MimeTypes.APPLICATION_M3U8)
            }
            exoPlayer.stop()
            exoPlayer.setMediaItem(mediaBuilder.build())
            exoPlayer.playbackParameters = PlaybackParameters(playbackSpeed)
            exoPlayer.prepare()
            if (state.resumePositionMs > 4000L) {
                exoPlayer.seekTo(state.resumePositionMs)
                seekToast = "Resumed from ${formatDuration(state.resumePositionMs)}"
            }
            exoPlayer.playWhenReady = true
        } else {
            lastLoadedUri = ""
            exoPlayer.stop()
            exoPlayer.clearMediaItems()
        }
    }

    // Progress polling, periodic resume persistence, and 20s buffering stall watchdog
    LaunchedEffect(exoPlayer, state.activeIdx) {
        var saveCounter = 0
        var stallSeconds = 0
        var prevPos = -1L
        var prevBuf = -1L
        while (true) {
            positionMs = exoPlayer.currentPosition.coerceAtLeast(0L)
            durationMs = exoPlayer.duration.coerceAtLeast(0L)
            bufferedMs = exoPlayer.bufferedPosition.coerceAtLeast(0L)
            saveCounter++
            if (saveCounter % 5 == 0 && exoPlayer.isPlaying) {
                storage.saveProgress(state.movie, state.activeIdx, positionMs, durationMs)
            }
            if (isBuffering && state.playableUrl.isNotBlank() && playbackError == null && state.errorMessage == null && exoPlayer.playWhenReady) {
                if (positionMs == prevPos && bufferedMs <= prevBuf) {
                    stallSeconds++
                    if (stallSeconds >= 20) {
                        isBuffering = false
                        playbackError = "Stream stalled or connection is too slow. Tap Retry."
                        exoPlayer.stop()
                        stallSeconds = 0
                    }
                } else {
                    stallSeconds = 0
                }
            } else {
                stallSeconds = 0
            }
            prevPos = positionMs
            prevBuf = bufferedMs
            delay(1000L)
        }
    }

    // Auto-hide controls 3.8s after interaction during active playback
    LaunchedEffect(controlsVisible, isPlaying, interactionTick, activeMenu, isLocked) {
        if (controlsVisible && isPlaying && activeMenu == ActiveMenu.NONE && !isLocked) {
            delay(3800L)
            controlsVisible = false
        }
    }

    LaunchedEffect(seekToast) {
        if (seekToast != null) {
            delay(1500L)
            seekToast = null
        }
    }

    LaunchedEffect(showUnlockBanner) {
        if (showUnlockBanner) {
            delay(2500L)
            showUnlockBanner = false
        }
    }

    BackHandler {
        when {
            activeMenu != ActiveMenu.NONE -> activeMenu = ActiveMenu.NONE
            isLocked -> showUnlockBanner = true
            else -> {
                storage.saveProgress(state.movie, state.activeIdx, exoPlayer.currentPosition, exoPlayer.duration)
                onClose()
            }
        }
    }

    fun applyBrightness(fraction: Float) {
        val clamped = fraction.coerceIn(0.05f, 1f)
        brightnessFraction = clamped
        activity?.window?.let { w ->
            val lp = w.attributes
            lp.screenBrightness = clamped
            w.attributes = lp
        }
        interactionTick++
    }

    fun applyVolume(fraction: Float) {
        val clamped = fraction.coerceIn(0f, 1f)
        volumeFraction = clamped
        val volInt = (clamped * maxSystemVol).toInt().coerceIn(0, maxSystemVol)
        audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, volInt, 0)
        interactionTick++
    }

    fun skipBy(deltaMs: Long) {
        val target = (exoPlayer.currentPosition + deltaMs).coerceIn(0L, durationMs.coerceAtLeast(0L))
        exoPlayer.seekTo(target)
        seekToast = if (deltaMs > 0) "+10s" else "-10s"
        interactionTick++
    }

    val activeServer = state.servers.getOrNull(state.activeIdx)
    val playerTitle = if (state.isSeries && activeServer != null) activeServer.name else state.movie.title
    val playerSub = if (state.isSeries) state.movie.title else "CO3XMOVIES"
    val hasNextEpisode = state.isSeries && (state.activeIdx + 1 < state.servers.size)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusable()
            .onKeyEvent { keyEvent ->
                if (keyEvent.type != KeyEventType.KeyDown) return@onKeyEvent false
                when (keyEvent.nativeKeyEvent.keyCode) {
                    KeyEvent.KEYCODE_DPAD_CENTER,
                    KeyEvent.KEYCODE_ENTER,
                    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                        if (!isLocked) {
                            if (exoPlayer.isPlaying) exoPlayer.pause() else exoPlayer.play()
                            controlsVisible = true
                            interactionTick++
                        }
                        true
                    }
                    KeyEvent.KEYCODE_MEDIA_PLAY -> { exoPlayer.play(); true }
                    KeyEvent.KEYCODE_MEDIA_PAUSE -> { exoPlayer.pause(); true }
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> {
                        if (!isLocked) {
                            skipBy(-10_000L)
                            controlsVisible = true
                        }
                        true
                    }
                    KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                        if (!isLocked) {
                            skipBy(10_000L)
                            controlsVisible = true
                        }
                        true
                    }
                    else -> false
                }
            }
    ) {
        // Video Surface
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    useController = false
                    player = exoPlayer
                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                }
            },
            update = { view ->
                view.resizeMode = if (resizeZoom) {
                    AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                } else {
                    AspectRatioFrameLayout.RESIZE_MODE_FIT
                }
            },
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(isLocked) {
                    detectTapGestures(
                        onTap = {
                            if (isLocked) {
                                showUnlockBanner = true
                            } else {
                                controlsVisible = !controlsVisible
                                interactionTick++
                            }
                        },
                        onDoubleTap = { offset ->
                            if (!isLocked) {
                                if (offset.x < size.width / 2f) skipBy(-10_000L) else skipBy(10_000L)
                            }
                        }
                    )
                }
        )

        // Controls Overlay
        AnimatedVisibility(
            visible = controlsVisible && !isLocked,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0.0f to Color(0xBB000000),
                            0.25f to Color(0x33000000),
                            0.72f to Color(0x33000000),
                            1.0f to Color(0xCC000000)
                        )
                    )
                    .padding(horizontal = 18.dp, vertical = 14.dp)
            ) {
                // Top Bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.TopCenter),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        IconButton(onClick = {
                            storage.saveProgress(state.movie, state.activeIdx, exoPlayer.currentPosition, exoPlayer.duration)
                            onClose()
                        }) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Close", tint = Color.White)
                        }
                        Spacer(modifier = Modifier.width(6.dp))
                        Column {
                            Text(
                                text = playerTitle,
                                color = Color.White,
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = playerSub,
                                color = Co3xTextSecondary,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        PlayerTopPill(
                            icon = Icons.Default.Speed,
                            label = if (playbackSpeed == 1f) "1x" else "${playbackSpeed}x",
                            onClick = { activeMenu = ActiveMenu.SPEED }
                        )
                        PlayerTopPill(
                            icon = Icons.Default.HighQuality,
                            label = if (selectedQualityHeight <= 0) "Auto" else "${selectedQualityHeight}p",
                            onClick = { activeMenu = ActiveMenu.QUALITY }
                        )
                        IconButton(onClick = {
                            resizeZoom = !resizeZoom
                            seekToast = if (resizeZoom) "Fill Screen" else "Fit Screen"
                            interactionTick++
                        }) {
                            Icon(Icons.Default.AspectRatio, contentDescription = "Aspect Ratio", tint = Color.White)
                        }
                    }
                }

                // Middle Transport Row: Left Brightness | Center Skip & Play | Right Volume
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.Center),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    // Left Brightness Vertical Bar
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        modifier = Modifier.width(48.dp)
                    ) {
                        Icon(Icons.Default.BrightnessHigh, contentDescription = "Brightness", tint = Co3xGold, modifier = Modifier.size(20.dp))
                        Spacer(modifier = Modifier.height(6.dp))
                        VerticalControlBar(
                            fraction = brightnessFraction,
                            onFractionChange = { applyBrightness(it) },
                            activeColor = Color.White,
                            modifier = Modifier
                                .width(34.dp)
                                .height(118.dp)
                        )
                    }

                    // Center Transport Buttons
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(28.dp)
                    ) {
                        Surface(
                            shape = CircleShape,
                            color = Color.White.copy(alpha = 0.14f),
                            modifier = Modifier
                                .size(52.dp)
                                .clickable { skipBy(-10_000L) }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Default.Replay10, contentDescription = "Rewind 10s", tint = Color.White, modifier = Modifier.size(30.dp))
                            }
                        }

                        Surface(
                            shape = CircleShape,
                            color = Co3xGold,
                            modifier = Modifier
                                .size(66.dp)
                                .clickable {
                                    if (exoPlayer.isPlaying) exoPlayer.pause() else exoPlayer.play()
                                    interactionTick++
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                    contentDescription = "Play/Pause",
                                    tint = Co3xBlack,
                                    modifier = Modifier.size(38.dp)
                                )
                            }
                        }

                        Surface(
                            shape = CircleShape,
                            color = Color.White.copy(alpha = 0.14f),
                            modifier = Modifier
                                .size(52.dp)
                                .clickable { skipBy(10_000L) }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Default.Forward10, contentDescription = "Forward 10s", tint = Color.White, modifier = Modifier.size(30.dp))
                            }
                        }
                    }

                    // Right Volume Vertical Bar
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        modifier = Modifier.width(48.dp)
                    ) {
                        Icon(
                            imageVector = if (volumeFraction <= 0.01f) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
                            contentDescription = "Volume",
                            tint = Co3xGold,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        VerticalControlBar(
                            fraction = volumeFraction,
                            onFractionChange = { applyVolume(it) },
                            activeColor = Co3xGold,
                            modifier = Modifier
                                .width(34.dp)
                                .height(118.dp)
                        )
                    }
                }

                // Bottom Seekbar + Footer Actions
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.BottomCenter)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(formatDuration(positionMs), color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        Text(formatDuration(durationMs), color = Co3xTextSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }

                    Slider(
                        value = if (durationMs > 0L) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f,
                        onValueChange = { frac ->
                            if (durationMs > 0L) {
                                exoPlayer.seekTo((frac * durationMs).toLong())
                            }
                            interactionTick++
                        },
                        colors = SliderDefaults.colors(
                            thumbColor = Co3xRed,
                            activeTrackColor = Co3xRed,
                            inactiveTrackColor = Color.White.copy(alpha = 0.3f)
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(28.dp)
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceEvenly,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (state.isSeries && state.servers.isNotEmpty()) {
                            PlayerBottomAction(
                                icon = Icons.Default.List,
                                label = "Episodes",
                                onClick = { activeMenu = ActiveMenu.EPISODES }
                            )
                        }
                        PlayerBottomAction(
                            icon = Icons.Default.ClosedCaption,
                            label = "Audio & Subtitles",
                            onClick = {
                                extractTracks(exoPlayer.currentTracks)
                                activeMenu = ActiveMenu.AUDIO_SUB
                            }
                        )
                        PlayerBottomAction(
                            icon = Icons.Default.Lock,
                            label = "Lock",
                            onClick = {
                                isLocked = true
                                controlsVisible = false
                                showUnlockBanner = true
                            }
                        )
                        if (hasNextEpisode) {
                            PlayerBottomAction(
                                icon = Icons.Default.SkipNext,
                                label = "Next episode",
                                onClick = { onSelectEpisode(state.activeIdx + 1) }
                            )
                        }
                    }
                }
            }
        }

        // Screen Unlock Floating Pill
        if (isLocked && showUnlockBanner) {
            Surface(
                shape = RoundedCornerShape(999.dp),
                color = Color(0xCC131007),
                border = BorderStroke(1.dp, Co3xGold),
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 28.dp)
                    .clickable {
                        isLocked = false
                        controlsVisible = true
                        interactionTick++
                    }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Default.LockOpen, contentDescription = "Unlock", tint = Co3xGold, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Screen Locked • Tap to Unlock", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                }
            }
        }

        // Instant Toast / Feedback Pill
        if (seekToast != null) {
            Surface(
                shape = RoundedCornerShape(999.dp),
                color = Color(0xCC070709),
                border = BorderStroke(1.dp, Co3xGold.copy(alpha = 0.6f)),
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 64.dp)
            ) {
                Text(
                    text = seekToast.orEmpty(),
                    color = Co3xGold,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp)
                )
            }
        }

        // Resolving / Buffering Spinner Overlay
        val combinedErr = state.errorMessage ?: playbackError
        if ((state.isLoadingInitial || state.isResolvingEpisode || isBuffering) && combinedErr == null) {
            Column(
                modifier = Modifier.align(Alignment.Center),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                CircularProgressIndicator(color = Co3xGold, modifier = Modifier.size(46.dp))
                Spacer(modifier = Modifier.height(10.dp))
                Text(
                    text = if (state.isLoadingInitial || state.isResolvingEpisode) state.loadingMessage else "Buffering stream...",
                    color = Color.White,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium
                )
            }
        }

        // Error Overlay with Retry
        if (combinedErr != null) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xDD070709)),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                    Text(combinedErr, color = Co3xTextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    Spacer(modifier = Modifier.height(16.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Button(
                            onClick = {
                                playbackError = null
                                onRetryStream()
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Co3xRed, contentColor = Color.White)
                        ) {
                            Text("Retry", fontWeight = FontWeight.Bold)
                        }
                        Button(
                            onClick = onClose,
                            colors = ButtonDefaults.buttonColors(containerColor = Co3xSurfaceElevated, contentColor = Color.White)
                        ) {
                            Text("Close")
                        }
                    }
                }
            }
        }

        // Popover Dialogs: Speed, Quality, Audio & Subtitles, Episodes
        when (activeMenu) {
            ActiveMenu.SPEED -> {
                AlertDialog(
                    onDismissRequest = { activeMenu = ActiveMenu.NONE },
                    containerColor = Co3xSurface,
                    title = { Text("Playback Speed", color = Co3xTextPrimary, fontWeight = FontWeight.Bold) },
                    text = {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf(0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 2.0f).forEach { spd ->
                                val selected = playbackSpeed == spd
                                MenuOptionRow(
                                    label = if (spd == 1.0f) "1x (Normal)" else "${spd}x",
                                    selected = selected,
                                    onClick = {
                                        playbackSpeed = spd
                                        exoPlayer.playbackParameters = PlaybackParameters(spd)
                                        activeMenu = ActiveMenu.NONE
                                    }
                                )
                            }
                        }
                    },
                    confirmButton = {
                        TextButton(onClick = { activeMenu = ActiveMenu.NONE }) {
                            Text("Close", color = Co3xGold)
                        }
                    }
                )
            }

            ActiveMenu.QUALITY -> {
                AlertDialog(
                    onDismissRequest = { activeMenu = ActiveMenu.NONE },
                    containerColor = Co3xSurface,
                    title = { Text("Video Quality", color = Co3xTextPrimary, fontWeight = FontWeight.Bold) },
                    text = {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            MenuOptionRow(
                                label = "Auto (Adaptive)",
                                selected = selectedQualityHeight <= 0,
                                onClick = {
                                    selectedQualityHeight = -1
                                    trackSelector.setParameters(trackSelector.buildUponParameters().clearVideoSizeConstraints())
                                    activeMenu = ActiveMenu.NONE
                                }
                            )
                            availableHeights.forEach { h ->
                                MenuOptionRow(
                                    label = "${h}p",
                                    selected = selectedQualityHeight == h,
                                    onClick = {
                                        selectedQualityHeight = h
                                        trackSelector.setParameters(
                                            trackSelector.buildUponParameters()
                                                .setMaxVideoSize(Int.MAX_VALUE, h)
                                        )
                                        activeMenu = ActiveMenu.NONE
                                    }
                                )
                            }
                        }
                    },
                    confirmButton = {
                        TextButton(onClick = { activeMenu = ActiveMenu.NONE }) {
                            Text("Close", color = Co3xGold)
                        }
                    }
                )
            }

            ActiveMenu.AUDIO_SUB -> {
                AlertDialog(
                    onDismissRequest = { activeMenu = ActiveMenu.NONE },
                    containerColor = Co3xSurface,
                    title = { Text("Audio & Subtitles", color = Co3xTextPrimary, fontWeight = FontWeight.Bold) },
                    text = {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxHeight(0.65f)) {
                            item {
                                Text("AUDIO TRACKS", color = Co3xGold, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold)
                            }
                            if (audioTrackOptions.isEmpty()) {
                                item {
                                    Text("Default Audio", color = Co3xTextMuted, fontSize = 13.sp, modifier = Modifier.padding(6.dp))
                                }
                            } else {
                                items(audioTrackOptions, key = { it.id }) { opt ->
                                    MenuOptionRow(
                                        label = opt.label,
                                        selected = opt.selected,
                                        onClick = {
                                            opt.group?.let { grp ->
                                                trackSelector.setParameters(
                                                    trackSelector.buildUponParameters()
                                                        .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, false)
                                                        .setOverrideForType(TrackSelectionOverride(grp.mediaTrackGroup, opt.trackIndex))
                                                )
                                            }
                                            activeMenu = ActiveMenu.NONE
                                        }
                                    )
                                }
                            }

                            item {
                                Spacer(modifier = Modifier.height(8.dp))
                                Text("SUBTITLES", color = Co3xGold, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold)
                            }
                            item {
                                MenuOptionRow(
                                    label = "Off",
                                    selected = subtitleTrackOptions.none { it.selected },
                                    onClick = {
                                        trackSelector.setParameters(
                                            trackSelector.buildUponParameters()
                                                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                                        )
                                        activeMenu = ActiveMenu.NONE
                                    }
                                )
                            }
                            items(subtitleTrackOptions, key = { it.id }) { opt ->
                                MenuOptionRow(
                                    label = opt.label,
                                    selected = opt.selected,
                                    onClick = {
                                        opt.group?.let { grp ->
                                            trackSelector.setParameters(
                                                trackSelector.buildUponParameters()
                                                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                                                    .setOverrideForType(TrackSelectionOverride(grp.mediaTrackGroup, opt.trackIndex))
                                            )
                                        }
                                        activeMenu = ActiveMenu.NONE
                                    }
                                )
                            }
                        }
                    },
                    confirmButton = {
                        TextButton(onClick = { activeMenu = ActiveMenu.NONE }) {
                            Text("Close", color = Co3xGold)
                        }
                    }
                )
            }

            ActiveMenu.EPISODES -> {
                AlertDialog(
                    onDismissRequest = { activeMenu = ActiveMenu.NONE },
                    containerColor = Co3xSurface,
                    title = { Text("Select Episode", color = Co3xTextPrimary, fontWeight = FontWeight.Bold) },
                    text = {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxHeight(0.65f)) {
                            itemsIndexed(state.servers) { idx, srv ->
                                MenuOptionRow(
                                    label = srv.name.ifBlank { "Episode ${idx + 1}" },
                                    selected = idx == state.activeIdx,
                                    onClick = {
                                        activeMenu = ActiveMenu.NONE
                                        if (idx != state.activeIdx) {
                                            storage.saveProgress(state.movie, state.activeIdx, exoPlayer.currentPosition, exoPlayer.duration)
                                            onSelectEpisode(idx)
                                        }
                                    }
                                )
                            }
                        }
                    },
                    confirmButton = {
                        TextButton(onClick = { activeMenu = ActiveMenu.NONE }) {
                            Text("Close", color = Co3xGold)
                        }
                    }
                )
            }

            ActiveMenu.NONE -> Unit
        }
    }
}

@Composable
private fun PlayerTopPill(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    onClick: () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(999.dp),
        color = Color.Black.copy(alpha = 0.55f),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.25f)),
        modifier = Modifier.clickable { onClick() }
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(icon, contentDescription = null, tint = Co3xGold, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(4.dp))
            Text(label, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun PlayerBottomAction(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .clickable { onClick() }
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(icon, contentDescription = label, tint = Color.White, modifier = Modifier.size(18.dp))
        Spacer(modifier = Modifier.width(6.dp))
        Text(label, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun MenuOptionRow(
    label: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = if (selected) Co3xGold else Co3xSurfaceElevated,
        border = BorderStroke(1.dp, if (selected) Co3xGold else Co3xBorderSubtle),
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
    ) {
        Text(
            text = label,
            color = if (selected) Co3xBlack else Co3xTextPrimary,
            fontSize = 13.sp,
            fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
        )
    }
}

@Composable
private fun VerticalControlBar(
    fraction: Float,
    onFractionChange: (Float) -> Unit,
    activeColor: Color,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .pointerInput(Unit) {
                detectVerticalDragGestures { change, _ ->
                    change.consume()
                    val h = size.height.toFloat().coerceAtLeast(1f)
                    val next = 1f - (change.position.y / h).coerceIn(0f, 1f)
                    onFractionChange(next)
                }
            }
            .pointerInput(Unit) {
                detectTapGestures { offset ->
                    val h = size.height.toFloat().coerceAtLeast(1f)
                    val next = 1f - (offset.y / h).coerceIn(0f, 1f)
                    onFractionChange(next)
                }
            },
        contentAlignment = Alignment.BottomCenter
    ) {
        Box(
            modifier = Modifier
                .width(6.dp)
                .fillMaxHeight()
                .clip(RoundedCornerShape(999.dp))
                .background(Color.White.copy(alpha = 0.26f)),
            contentAlignment = Alignment.BottomCenter
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .fillMaxHeight(fraction.coerceIn(0.03f, 1f))
                    .clip(RoundedCornerShape(999.dp))
                    .background(activeColor)
            )
        }
    }
}

private fun formatDuration(ms: Long): String {
    if (ms <= 0L) return "00:00"
    val totalSec = ms / 1000L
    val h = totalSec / 3600L
    val m = (totalSec % 3600L) / 60L
    val s = totalSec % 60L
    return if (h > 0) String.format("%d:%02d:%02d", h, m, s) else String.format("%02d:%02d", m, s)
}
