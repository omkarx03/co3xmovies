# Preserve Gson JSON deserialization models
-keepattributes Signature
-keepattributes *Annotation*
-keep class com.co3xmovies.app.data.model.** { *; }
-keepclassmembers class com.co3xmovies.app.data.model.** { *; }

# Keep OkHttp & Media3 internals safe
-dontwarn okhttp3.**
-dontwarn okio.**
-keep class androidx.media3.** { *; }
