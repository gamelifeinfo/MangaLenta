package eu.kanade.tachiyomi.network

import android.content.Context
import eu.kanade.tachiyomi.network.interceptor.CloudflareInterceptor
import eu.kanade.tachiyomi.network.interceptor.UncaughtExceptionInterceptor
import eu.kanade.tachiyomi.network.interceptor.UserAgentInterceptor
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.Cache
import okhttp3.OkHttpClient

class NetworkHelper(context: Context) {
    val cookieJar = AndroidCookieJar()
    // Same UA as the in-app WebView: anti-bot cookies (cf_clearance) obtained there are bound to it.
    private val webViewUserAgent by lazy { android.webkit.WebSettings.getDefaultUserAgent(context) }
    fun defaultUserAgentProvider(): String = webViewUserAgent

    val client: OkHttpClient = OkHttpClient.Builder()
        .cache(Cache(File(context.cacheDir, "mihon-http"), 24L * 1024 * 1024))
        .cookieJar(cookieJar)
        // Extension code may throw Errors (failed static init, linkage) on OkHttp's dispatcher
        // thread, which would kill the whole app; turn them into a failed request instead.
        .addInterceptor { chain ->
            try {
                chain.proceed(chain.request())
            } catch (error: VirtualMachineError) {
                throw error
            } catch (error: Error) {
                throw java.io.IOException(error)
            }
        }
        .addInterceptor(UncaughtExceptionInterceptor())
        .addInterceptor(UserAgentInterceptor(::defaultUserAgentProvider))
        .addInterceptor(CloudflareInterceptor())
        .followSslRedirects(false)
        .connectTimeout(7, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .callTimeout(22, TimeUnit.SECONDS)
        .build()

    // Older extensions refer to this property for their normal HTTP client.
    val cloudflareClient: OkHttpClient get() = client
}
