package eu.kanade.tachiyomi.network

import android.content.Context
import android.webkit.WebView
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.json.JSONTokener

class JavaScriptEngine(private val context: Context) {
    @Suppress("UNCHECKED_CAST")
    suspend fun <T> evaluate(script: String): T = withContext(Dispatchers.Main) {
        val view = WebView(context)
        try {
            view.settings.javaScriptEnabled = true
            view.settings.blockNetworkLoads = true
            view.settings.allowFileAccess = false
            view.settings.allowContentAccess = false
            suspendCancellableCoroutine { continuation ->
                view.evaluateJavascript(script) { result ->
                    if (continuation.isActive) {
                        try {
                            val value = result?.let { JSONTokener(it).nextValue() }
                            continuation.resume(value.takeUnless { it === JSONObject.NULL } as T)
                        } catch (error: Exception) {
                            continuation.resumeWithException(error)
                        }
                    }
                }
            }
        } finally {
            view.destroy()
        }
    }
}
