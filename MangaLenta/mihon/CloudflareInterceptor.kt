package eu.kanade.tachiyomi.network.interceptor

import okhttp3.Interceptor

// Extensions use this position to order the host and source interceptors.
class CloudflareInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain) = chain.proceed(chain.request())
}
