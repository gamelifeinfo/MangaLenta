package ru.lenta.reader

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.util.zip.GZIPInputStream
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.protobuf.ProtoBuf
import kotlinx.serialization.protobuf.ProtoNumber
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

internal data class ExtensionListing(
    val name: String,
    val packageName: String,
    val version: Long,
    val versionName: String,
    val api: String,
    val apk: HttpUrl,
    val languages: List<String>,
    val content: String,
    val fingerprint: String? = null,
) {
    fun json() = JSONObject()
        .put("name", name).put("packageName", packageName).put("version", version)
        .put("versionName", versionName).put("api", api)
        .put("languages", JSONArray(languages)).put("content", content)
}

@OptIn(ExperimentalSerializationApi::class)
internal class ExtensionRepository(private val http: OkHttpClient) {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true }
    private val packagePattern = Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+")

    fun catalog(address: String): Pair<String, List<ExtensionListing>> {
        var url = secureUrl(address)
        val filename = url.pathSegments.last()
        var metadataFingerprint: String? = null
        if (!filename.endsWith(".pb") && !filename.endsWith(".json")) {
            if (filename.isNotEmpty()) url = url.newBuilder().addPathSegment("").build()
            url = url.resolve("index.pb")!!
        }
        val last = url.pathSegments.last()
        if (last == "repo.json" || last == "index.min.json" || last == "index.json") {
            val metadataUrl = url.resolve("repo.json")!!
            val metadata = runCatching {
                http.newCall(Request.Builder().url(metadataUrl).build()).execute().use {
                    if (it.isSuccessful) JSONObject(readIndex(it.body.byteStream()).toString(Charsets.UTF_8)) else null
                }
            }.getOrNull()
            metadataFingerprint = fingerprint(metadata?.optJSONObject("meta")?.optString("signingKeyFingerprint"))
            val modernUrl = metadata?.optString("index_v2")?.takeIf(String::isNotBlank)
            if (modernUrl != null) url = resolve(metadataUrl, modernUrl)
            else if (last == "repo.json") url = url.resolve("index.min.json")!!
        }
        val response = http.newCall(Request.Builder().url(url).build()).execute()
        val (resolved, bytes) = response.use {
            if (!it.isSuccessful) throw IOException("Репозиторий вернул HTTP ${it.code}")
            it.request.url to readIndex(it.body.byteStream())
        }
        val first = bytes.firstOrNull { !it.toInt().toChar().isWhitespace() }
        if (first == '['.code.toByte()) {
            val entries = JSONArray(bytes.toString(Charsets.UTF_8))
            val listings = (0 until entries.length()).mapNotNull { parseLegacy(entries.optJSONObject(it), resolved, metadataFingerprint) }
            return resolved.host to listings
        }
        val index = if (first == '{'.code.toByte()) json.decodeFromString<Index>(bytes.toString(Charsets.UTF_8))
        else ProtoBuf.decodeFromByteArray(Index.serializer(), bytes)
        val signingKey = fingerprint(index.signingKey) ?: metadataFingerprint
        if (metadataFingerprint != null && signingKey != metadataFingerprint) throw IOException("Подпись индекса отличается от метаданных репозитория")
        val list = index.list ?: index.listUrl?.let {
            val listUrl = resolve(resolved, it)
            val listBytes = http.newCall(Request.Builder().url(listUrl).build()).execute().use { result ->
                if (!result.isSuccessful) throw IOException("Индекс вернул HTTP ${result.code}")
                readIndex(result.body.byteStream())
            }
            if (listBytes.firstOrNull { b -> !b.toInt().toChar().isWhitespace() } == '{'.code.toByte()) {
                json.decodeFromString<IndexList>(listBytes.toString(Charsets.UTF_8))
            } else ProtoBuf.decodeFromByteArray(IndexList.serializer(), listBytes)
        } ?: throw IOException("В репозитории отсутствует список расширений")
        val listings = list.extensions.mapNotNull { item ->
            if (!packagePattern.matches(item.packageName) || item.resources.apkUrl.isEmpty()) return@mapNotNull null
            val apk = runCatching { resolve(resolved, item.resources.apkUrl) }.getOrNull() ?: return@mapNotNull null
            ExtensionListing(item.name, item.packageName, item.versionCode, item.versionName, item.extensionLib,
                apk, item.sources.map { it.language }.distinct(), when (item.contentWarning) {
                    ContentWarning.CONTENT_WARNING_SAFE -> "safe"
                    ContentWarning.CONTENT_WARNING_MIXED -> "mixed"
                    ContentWarning.CONTENT_WARNING_NSFW -> "adult"
                    else -> "unknown"
                }, signingKey)
        }
        return index.name.ifBlank { resolved.host } to listings
    }

    private fun parseLegacy(entry: JSONObject?, base: HttpUrl, signingKey: String?): ExtensionListing? {
        if (entry == null) return null
        val packageName = entry.optString("pkg")
        val filename = entry.optString("apk")
        val versionName = entry.optString("version")
        if (!packagePattern.matches(packageName) || filename.isBlank()) return null
        val apk = runCatching {
            if (filename.startsWith("https://")) secureUrl(filename)
            else resolve(base, "apk/${filename.substringAfterLast('/')}")
        }.getOrNull() ?: return null
        val sourceRows = entry.optJSONArray("sources")
        val languages = (0 until (sourceRows?.length() ?: 0)).mapNotNull {
            sourceRows?.optJSONObject(it)?.optString("lang")?.takeIf(String::isNotBlank)
        }.ifEmpty { listOf(entry.optString("lang")) }.distinct()
        val api = Regex("^\\d+\\.\\d+").find(versionName)?.value.orEmpty()
        return ExtensionListing(entry.optString("name").removePrefix("Tachiyomi: ").ifBlank { packageName },
            packageName, entry.optLong("code"), versionName, api, apk, languages,
            if (entry.optInt("nsfw") != 0 || entry.optBoolean("nsfw")) "adult" else "safe", signingKey)
    }

    private fun fingerprint(value: String?): String? =
        value?.lowercase()?.replace(":", "")?.takeIf { it.matches(Regex("[\\da-f]{64}")) }

    private fun resolve(base: HttpUrl, value: String): HttpUrl =
        base.resolve(value)?.takeIf { it.isHttps } ?: throw IOException("Требуется HTTPS-ссылка")

    private fun secureUrl(url: String): HttpUrl =
        url.trim().toHttpUrlOrNull()?.takeIf { it.isHttps && it.username.isEmpty() && it.password.isEmpty() }
            ?: throw IOException("Введи HTTPS-ссылку на репозиторий")

    private fun readIndex(stream: InputStream): ByteArray {
        val bytes = readLimited(stream, 12 * 1024 * 1024)
        if (bytes.size >= 2 && bytes[0] == 31.toByte() && bytes[1] == 139.toByte()) {
            return GZIPInputStream(ByteArrayInputStream(bytes)).use { readLimited(it, 12 * 1024 * 1024) }
        }
        return bytes
    }

    private fun readLimited(stream: InputStream, limit: Int): ByteArray {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(16384)
        while (true) {
            val count = stream.read(buffer)
            if (count < 0) return output.toByteArray()
            if (output.size() + count > limit) throw IOException("Индекс репозитория слишком большой")
            output.write(buffer, 0, count)
        }
    }

    @Serializable
    private data class Index(
        @ProtoNumber(1) val name: String = "",
        @ProtoNumber(3) val signingKey: String = "",
        @ProtoNumber(101) @kotlinx.serialization.SerialName("extensionList") val list: IndexList? = null,
        @ProtoNumber(102) @kotlinx.serialization.SerialName("extensionListUrl") val listUrl: String? = null,
    )

    @Serializable
    private data class IndexList(@ProtoNumber(1) val extensions: List<IndexEntry> = emptyList())

    @Serializable
    private data class IndexEntry(
        @ProtoNumber(1) val name: String = "",
        @ProtoNumber(2) val packageName: String = "",
        @ProtoNumber(3) val resources: IndexResources = IndexResources(),
        @ProtoNumber(4) val extensionLib: String = "",
        @ProtoNumber(5) val versionCode: Long = 0,
        @ProtoNumber(6) val versionName: String = "",
        @ProtoNumber(7) val contentWarning: ContentWarning = ContentWarning.CONTENT_WARNING_UNSPECIFIED,
        @ProtoNumber(8) val sources: List<IndexSource> = emptyList(),
    )

    @Serializable
    private data class IndexResources(@ProtoNumber(1) val apkUrl: String = "")

    @Serializable
    private data class IndexSource(@ProtoNumber(3) val language: String = "")

    @Serializable
    private enum class ContentWarning {
        CONTENT_WARNING_UNSPECIFIED, CONTENT_WARNING_SAFE, CONTENT_WARNING_MIXED, CONTENT_WARNING_NSFW,
    }
}
