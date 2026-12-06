package com.nova.pro.assistant

import android.content.Context
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.IOException

/**
 * Securely serves bundled frontend assets from `app/src/main/assets/www/`
 * at the virtual HTTPS origin `https://appassets.androidplatform.net/`.
 *
 * Benefits:
 * - Zero internet required to load HTML, CSS, JS, fonts, icons, or KaTeX math styles.
 * - Real HTTPS origin so Firebase Auth, IndexedDB (Firestore offline cache),
 *   localStorage, Web Audio, and MediaRecorder work reliably.
 * - Rejects directory traversal (`..`) and falls back SPA navigation routes to `index.html`.
 */
class AssetsWwwPathHandler(private val context: Context) : WebViewAssetLoader.PathHandler {

    override fun handle(path: String): WebResourceResponse? {
        val cleanPath = path.trimStart('/').substringBefore('?').substringBefore('#')

        // Block path traversal attempts
        if (cleanPath.contains("..")) {
            return null
        }

        // Never intercept remote API paths (JS routes /api/* directly to NOVA_API_BASE_URL)
        if (cleanPath.startsWith("api/")) {
            return null
        }

        val targetPath = if (cleanPath.isEmpty()) "index.html" else cleanPath

        openAssetOrNull("www/$targetPath")?.let { stream ->
            return WebResourceResponse(
                guessMimeType(targetPath),
                "UTF-8",
                200,
                "OK",
                mapOf("Cache-Control" to "no-cache"),
                stream
            )
        }

        // SPA client-side route fallback (e.g. /chat/123 -> www/index.html)
        if (!targetPath.contains('.')) {
            openAssetOrNull("www/index.html")?.let { stream ->
                return WebResourceResponse(
                    "text/html",
                    "UTF-8",
                    200,
                    "OK",
                    mapOf("Cache-Control" to "no-cache"),
                    stream
                )
            }
        }

        return null
    }

    private fun openAssetOrNull(assetPath: String) = try {
        context.assets.open(assetPath)
    } catch (_: IOException) {
        null
    }

    private fun guessMimeType(path: String): String {
        val ext = path.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "html", "htm" -> "text/html"
            "js", "mjs" -> "application/javascript"
            "css" -> "text/css"
            "json" -> "application/json"
            "webmanifest" -> "application/manifest+json"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "ico" -> "image/x-icon"
            "woff" -> "font/woff"
            "woff2" -> "font/woff2"
            "ttf" -> "font/ttf"
            "otf" -> "font/otf"
            "wasm" -> "application/wasm"
            "pdf" -> "application/pdf"
            else -> "application/octet-stream"
        }
    }
}
