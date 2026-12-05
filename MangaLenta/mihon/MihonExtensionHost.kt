package ru.lenta.reader

import android.app.Application
import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.util.LruCache
import dalvik.system.DexClassLoader
import eu.kanade.tachiyomi.network.JavaScriptEngine
import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.online.HttpSource
import java.io.File
import java.io.IOException
import java.net.URI
import java.nio.file.Files
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.protobuf.ProtoBuf
import okhttp3.Request
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.addSingleton

class MihonExtensionHost private constructor(private val context: Context) {
    private val network = NetworkHelper(context)
    private val repository = ExtensionRepository(network.client)
    private val preferences = context.getSharedPreferences("mihonExtensionHost", Context.MODE_PRIVATE)
    private val directory = File(context.filesDir, "mihonExtensions").apply { mkdirs() }
    private val installed = linkedMapOf<String, Installed>()
    private val offers = linkedMapOf<String, ExtensionListing>()
    private val staged = linkedMapOf<String, Staged>()
    private val mangas = LruCache<String, SManga>(200)
    private val chapterModels = LruCache<String, SChapter>(2500)
    private val images = object : LinkedHashMap<String, Image>(192, .75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Image>) = size > 2000
    }

    init {
        Injekt.addSingleton<Context>(context)
        if (context is Application) Injekt.addSingleton<Application>(context)
        Injekt.addSingleton(network)
        Injekt.addSingleton(JavaScriptEngine(context))
        Injekt.addSingleton<Json>(Json { ignoreUnknownKeys = true; isLenient = true; explicitNulls = false })
        // Mihon's AppModule provides these too; extensions resolve them with injectLazy().
        Injekt.addSingleton<ProtoBuf>(ProtoBuf)
        for ((key, raw) in preferences.all) {
            if (!key.startsWith("installed:") || raw !is String) continue
            val record = runCatching { JSONObject(raw) }.getOrNull() ?: continue
            val packageName = key.removePrefix("installed:")
            val filename = record.optString("file")
            if (filename.isEmpty() || filename != File(filename).name) continue
            val file = File(directory, filename)
            if (!file.isFile) continue
            try {
                val archive = inspect(file)
                if (archive.packageName != packageName || archive.fingerprint != record.optString("signer")) {
                    throw IOException("Подпись сохранённого APK изменилась")
                }
                installed[packageName] = load(file, archive, record.optString("repository"))
            } catch (error: Exception) {
                installed[packageName] = Installed(packageName, file, record.optString("name", packageName),
                    record.optLong("version"), record.optString("versionName"), record.optString("signer"),
                    record.optString("repository"), emptyList(), friendlyError(error))
            } catch (error: LinkageError) {
                installed[packageName] = Installed(packageName, file, record.optString("name", packageName),
                    record.optLong("version"), record.optString("versionName"), record.optString("signer"),
                    record.optString("repository"), emptyList(), friendlyError(error))
            }
        }
    }

    fun execute(payload: String): String {
        val request = JSONObject(payload)
        val value = when (request.getString("action")) {
            "list" -> list()
            "repository" -> catalog(request.getString("url"))
            "prepare" -> prepare(request.getString("url"), request.getString("packageName"))
            "install" -> install(request.getString("ticket"), request.optString("language", "ru"))
            "cancel" -> cancel(request.getString("ticket"))
            "remove" -> remove(request.getString("packageName"))
            "enable" -> enable(request.getString("source"), request.getBoolean("enabled"))
            "search" -> search(source(request), request.getString("query"))
            "browse" -> browse(source(request), request.getInt("page"), request.optBoolean("latest"))
            "chapters" -> chapters(source(request), request.getString("titleId"), request.optString("title"))
            "pages" -> pages(source(request), request.getString("chapterId"), request.optString("label"))
            else -> throw IOException("Неизвестная команда расширения")
        }
        return value.toString()
    }

    private fun catalog(url: String): JSONObject {
        val (name, listings) = repository.catalog(url)
        synchronized(this) {
            val prefix = "$url\n"
            offers.keys.removeAll { it.startsWith(prefix) }
            listings.forEach { offers[prefix + it.packageName] = it }
        }
        return JSONObject().put("name", name).put("extensions", JSONArray(listings.map(ExtensionListing::json)))
    }

    private fun prepare(url: String, packageName: String): JSONObject {
        val item = synchronized(this) { offers["$url\n$packageName"] }
            ?: throw IOException("Обнови репозиторий перед установкой")
        if (item.api !in SUPPORTED) throw IOException("Версия API ${item.api} пока не поддерживается")
        val file = File.createTempFile("extension-", ".apk", directory)
        try {
            network.client.newCall(Request.Builder().url(item.apk).build()).execute().use { result ->
                if (!result.isSuccessful) throw IOException("APK недоступен: HTTP ${result.code}")
                val body = result.body
                if (body.contentLength() > MAX_APK) throw IOException("APK расширения слишком большой")
                file.outputStream().use { output ->
                    val buffer = ByteArray(16384)
                    var size = 0L
                    body.byteStream().use { input ->
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            size += count
                            if (size > MAX_APK) throw IOException("APK расширения слишком большой")
                            output.write(buffer, 0, count)
                        }
                    }
                }
            }
            if (!file.setReadOnly()) throw IOException("Не удалось защитить файл расширения от изменений")
            val archive = inspect(file)
            if (archive.packageName != item.packageName || archive.version != item.version || archive.api != item.api) {
                throw IOException("Данные APK отличаются от записи репозитория")
            }
            if (item.fingerprint != null && archive.fingerprint != item.fingerprint) {
                throw IOException("Подпись APK отличается от подписи в репозитории")
            }
            val token = UUID.randomUUID().toString()
            val now = System.currentTimeMillis()
            synchronized(this) {
                val current = installed[archive.packageName]
                checkUpdate(current, archive, url)
                val expired = staged.entries.filter { now - it.value.at > STAGE_TTL }.map { it.key }
                expired.forEach { staged.remove(it)?.file?.delete() }
                staged[token] = Staged(file, archive, url, now)
                return JSONObject().put("ticket", token).put("name", archive.name)
                    .put("fingerprint", archive.fingerprint).put("trusted", current?.fingerprint == archive.fingerprint)
            }
        } catch (error: Throwable) {
            file.delete()
            throw error
        }
    }

    @Synchronized
    private fun install(ticket: String, language: String): JSONObject {
        val item = staged.remove(ticket) ?: throw IOException("Загрузи APK заново")
        if (System.currentTimeMillis() - item.at > STAGE_TTL) {
            item.file.delete()
            throw IOException("Время подтверждения истекло")
        }
        val archive = item.archive
        val current = installed[archive.packageName]
        var target: File? = null
        try {
            checkUpdate(current, archive, item.repository)
            val verified = inspect(item.file)
            if (verified.fingerprint != archive.fingerprint || verified.version != archive.version ||
                verified.packageName != archive.packageName) throw IOException("APK изменился после проверки")
            target = File(directory, "${archive.packageName}-${archive.version}-${UUID.randomUUID()}.apk")
            Files.move(item.file.toPath(), target.toPath())
            val loaded = load(target, verified, item.repository)
            val value = JSONObject().put("file", target.name).put("name", archive.name).put("version", archive.version)
                .put("versionName", archive.versionName).put("signer", archive.fingerprint).put("repository", item.repository)
            val editor = preferences.edit().putString("installed:${archive.packageName}", value.toString())
            if (current == null) {
                val preferred = language.ifBlank { "ru" }
                val enabled = loaded.sources.filter { source ->
                    source.source.lang.equals(preferred, ignoreCase = true) ||
                        source.source.lang.startsWith("$preferred-", ignoreCase = true)
                }.ifEmpty { loaded.sources.take(1) }.map { it.key }.toSet()
                for (source in loaded.sources) {
                    val key = "enabled:${source.key}"
                    if (!preferences.contains(key)) editor.putBoolean(key, source.key in enabled)
                }
            }
            if (!editor.commit()) {
                throw IOException("Не удалось сохранить расширение")
            }
            installed[archive.packageName] = loaded
            current?.file?.delete()
            return list()
        } catch (error: Throwable) {
            target?.delete()
            throw error
        } finally {
            item.file.delete()
        }
    }

    private fun checkUpdate(current: Installed?, archive: Archive, repository: String) {
        if (current == null) return
        if (current.fingerprint != archive.fingerprint) throw IOException("Подпись обновления отличается от установленной")
        if (current.repo != repository) throw IOException("Обнови расширение из его репозитория")
        if (archive.version < current.version) throw IOException("Уже установлена более новая версия")
    }

    @Synchronized
    private fun cancel(ticket: String): JSONObject {
        staged.remove(ticket)?.file?.delete()
        return JSONObject()
    }

    @Synchronized
    private fun remove(packageName: String): JSONObject {
        val extension = installed[packageName] ?: return list()
        if (!preferences.edit().remove("installed:$packageName").commit()) throw IOException("Не удалось удалить расширение")
        installed.remove(packageName)
        extension.file.delete()
        return list()
    }

    @Synchronized
    private fun enable(key: String, enabled: Boolean): JSONObject {
        val source = installed.values.asSequence().flatMap { it.sources.asSequence() }.firstOrNull { it.key == key }
            ?: throw IOException("Расширение не найдено")
        if (!preferences.edit().putBoolean("enabled:${source.key}", enabled).commit()) throw IOException("Не удалось сохранить настройку")
        return list()
    }

    @Synchronized
    private fun list(): JSONObject = JSONObject().put("installed", JSONArray(installed.values.map { entry ->
        JSONObject().put("packageName", entry.packageName).put("name", entry.name).put("repository", entry.repo)
            .put("version", entry.version).put("versionName", entry.versionName).put("error", entry.error)
            .put("sources", JSONArray(entry.sources.map {
                JSONObject().put("key", it.key).put("name", it.source.name).put("lang", it.source.lang)
                    .put("mature", it.mature).put("ref", it.ref).put("latest", it.source.supportsLatest)
                    .put("enabled", preferences.getBoolean("enabled:${it.key}", true))
            }))
    }))

    @Synchronized
    private fun source(request: JSONObject): SourceEntry {
        val key = request.getString("source")
        return installed.values.asSequence().flatMap { it.sources.asSequence() }.firstOrNull { it.key == key }
            ?: throw IOException("Источник не установлен")
    }

    private fun search(entry: SourceEntry, query: String): JSONArray = runBlocking {
        withTimeout(NETWORK_TIMEOUT) {
            val matches = entry.source.getSearchManga(1, query, entry.source.getFilterList())
            JSONArray(matches.mangas.take(60).map { manga -> mangaJson(entry, manga) })
        }
    }

    private fun browse(entry: SourceEntry, page: Int, latest: Boolean): JSONObject = runBlocking {
        require(page > 0) { "Некорректный номер страницы каталога" }
        withTimeout(NETWORK_TIMEOUT) {
            val result = if (latest && entry.source.supportsLatest) entry.source.getLatestUpdates(page)
                else entry.source.getPopularManga(page)
            JSONObject().put("items", JSONArray(result.mangas.map { manga -> mangaJson(entry, manga) }))
                .put("more", result.hasNextPage)
        }
    }

    private fun mangaJson(entry: SourceEntry, manga: SManga): JSONObject {
        mangas.put("${entry.key}\n${manga.url}", manga)
        return JSONObject().put("id", manga.url).put("title", manga.title).put("description", manga.description)
            .put("url", siteUrl(entry) { it.getMangaUrl(manga) })
            .put("cover", manga.thumbnail_url?.let { imageUrl(entry, null, it) })
            .put("releaseStatus", releaseStatus(manga.status))
    }

    private fun chapters(entry: SourceEntry, id: String, title: String): JSONObject = runBlocking {
        withTimeout(NETWORK_TIMEOUT) {
            val manga = mangas.get("${entry.key}\n$id") ?: SManga.create().apply { url = id; this.title = title }
            val result = entry.source.getMangaUpdate(manga, emptyList(), false, true)
            mangas.put("${entry.key}\n$id", result.manga)
            val rows = result.chapters.map { chapter ->
                chapterModels.put("${entry.key}\n${chapter.url}", chapter)
                val number = chapter.chapter_number.takeIf { it.isFinite() && it >= 0f }?.toString()?.removeSuffix(".0")
                JSONObject().put("id", chapter.url).put("label", chapter.name).put("n", number)
                    .put("date", chapter.date_upload).put("team", chapter.scanlator)
                    .put("url", siteUrl(entry) { it.getChapterUrl(chapter) })
            }
            JSONObject().put("rows", JSONArray(rows)).put("description", result.manga.description)
                .put("url", siteUrl(entry) { it.getMangaUrl(result.manga) })
                .put("cover", result.manga.thumbnail_url?.let { imageUrl(entry, null, it) })
                .put("releaseStatus", releaseStatus(result.manga.status))
        }
    }

    private fun pages(entry: SourceEntry, id: String, label: String): JSONArray = runBlocking {
        withTimeout(NETWORK_TIMEOUT) {
            val chapter = chapterModels.get("${entry.key}\n$id") ?: SChapter.create().apply { url = id; name = label }
            JSONArray(entry.source.getPageList(chapter).map { page -> imageUrl(entry, page, null) })
        }
    }

    @Synchronized
    private fun imageUrl(entry: SourceEntry, page: Page?, url: String?): String {
        val key = UUID.randomUUID().toString()
        images[key] = Image(entry, page, url)
        return IMAGE_PREFIX + key
    }

    fun openImage(address: String): Response {
        val job = synchronized(this) { images[address.removePrefix(IMAGE_PREFIX)] }
            ?: throw IOException("Обнови список страниц расширения")
        return runBlocking {
            withTimeout(NETWORK_TIMEOUT) {
                val source = job.entry.source
                val page = job.page
                if (page != null && source is HttpSource) {
                    val copy = Page(page.index, page.url, page.imageUrl, page.uri)
                    if (copy.imageUrl.isNullOrEmpty()) copy.imageUrl = source.getImageUrl(copy)
                    source.getImage(copy)
                } else {
                    val url = job.url ?: page?.imageUrl ?: page?.url ?: throw IOException("Страница отсутствует")
                    val resolved = URI(job.entry.ref).resolve(url)
                    if (resolved.scheme != "https") throw IOException("Расширение вернуло адрес без HTTPS")
                    val builder = Request.Builder().url(resolved.toString())
                    if (source is HttpSource) builder.headers(source.headers)
                    val result = (if (source is HttpSource) source.client else network.client).newCall(builder.build()).execute()
                    if (!result.isSuccessful) {
                        result.close()
                        throw IOException("Страница вернула HTTP ${result.code}")
                    }
                    result
                }
            }
        }
    }

    /** Followed titles from extensions, mirrored from the WebView: [{source, id, title}]. */
    fun syncFollowed(json: String) {
        JSONArray(json)
        preferences.edit().putString("follows", json).apply()
    }

    /**
     * Fetches chapter lists of followed titles and returns (title, new chapter names) for each title
     * with chapters not seen on the previous run. The first run only records a baseline.
     */
    fun checkFollowed(): List<Pair<String, List<String>>> {
        val follows = JSONArray(preferences.getString("follows", "[]"))
        val found = mutableListOf<Pair<String, List<String>>>()
        for (i in 0 until follows.length()) {
            if (Thread.currentThread().isInterrupted) break
            val follow = follows.getJSONObject(i)
            val id = follow.getString("id")
            val rows = runCatching {
                chapters(source(follow), id, follow.optString("title")).getJSONArray("rows")
            }.getOrNull() ?: continue
            val chapters = (0 until rows.length()).map(rows::getJSONObject)
            val key = "seen:${follow.getString("source")}\n$id"
            val seen = preferences.getString(key, null)?.let { JSONArray(it) }?.let { list -> (0 until list.length()).map(list::getString).toSet() }
            if (seen != null) {
                val fresh = chapters.filter { it.getString("id") !in seen }.map { it.optString("label") }
                if (fresh.isNotEmpty()) found += follow.optString("title") to fresh
            }
            preferences.edit().putString(key, JSONArray(chapters.map { it.getString("id") }).toString()).apply()
        }
        return found
    }

    // Page address on the site itself, for signing in inside the app's WebView.
    private fun siteUrl(entry: SourceEntry, address: (HttpSource) -> String): String? =
        (entry.source as? HttpSource)?.let { runCatching { address(it) }.getOrNull() }?.takeIf { it.startsWith("https://") }

    private fun releaseStatus(value: Int): String? = when (value) {
        SManga.ONGOING -> "ongoing"
        SManga.COMPLETED, SManga.PUBLISHING_FINISHED -> "completed"
        SManga.ON_HIATUS -> "hiatus"
        SManga.CANCELLED -> "cancelled"
        else -> null
    }

    @Suppress("DEPRECATION")
    private fun inspect(file: File): Archive {
        val flags = PackageManager.GET_META_DATA or PackageManager.GET_CONFIGURATIONS or
            (if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES)
        val info = context.packageManager.getPackageArchiveInfo(file.path, flags)
            ?: throw IOException("Этот файл не является подписанным APK")
        if (info.reqFeatures?.none { it.name == "tachiyomi.extension" } != false) throw IOException("В APK отсутствует признак расширения Mihon")
        val app = info.applicationInfo ?: throw IOException("В APK отсутствует описание расширения")
        val metadata = app.metaData ?: throw IOException("В APK отсутствуют метаданные расширения")
        val declared = metadata.getString("tachiyomi.extension.class").orEmpty().split(';').map(String::trim).filter(String::isNotEmpty)
        if (declared.isEmpty()) throw IOException("Расширение не объявило классы источников")
        val signers = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
        if (signers.isNullOrEmpty()) throw IOException("В APK отсутствует подпись")
        val fingerprints = signers.map {
            MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).joinToString("") { b -> "%02x".format(b) }
        }.sorted().joinToString(", ")
        val versionName = info.versionName.orEmpty()
        val api = metadata.get("tachiyomix.extensionLib")?.toString() ?: Regex("^\\d+\\.\\d+").find(versionName)?.value.orEmpty()
        if (api !in SUPPORTED) throw IOException("Версия API ${api.ifBlank { "не указана" }} пока не поддерживается")
        app.sourceDir = file.path
        app.publicSourceDir = file.path
        val name = metadata.getString("tachiyomix.name") ?: app.loadLabel(context.packageManager).toString().removePrefix("Tachiyomi: ")
        val mature = if (metadata.containsKey("tachiyomix.contentWarning")) metadata.getInt("tachiyomix.contentWarning") > 0
            else metadata.getInt("tachiyomi.extension.nsfw") != 0
        return Archive(info, name, api, declared, mature, fingerprints)
    }

    private fun load(file: File, archive: Archive, repo: String): Installed {
        if (!file.setReadOnly()) throw IOException("Не удалось защитить APK от изменений")
        val loader = DexClassLoader(file.path, context.codeCacheDir.path, null, javaClass.classLoader)
        val sources = archive.classes.flatMap { declaration ->
            val name = if (declaration.startsWith('.')) archive.packageName + declaration else declaration
            val kind = Class.forName(name, false, loader)
            if (kind.classLoader !== loader || !(Source::class.java.isAssignableFrom(kind) || SourceFactory::class.java.isAssignableFrom(kind))) {
                throw IOException("Неизвестный класс источника $name")
            }
            val instance = kind.getDeclaredConstructor().newInstance()
            when (instance) {
                is Source -> listOf(instance)
                is SourceFactory -> instance.createSources()
                else -> emptyList()
            }
        }.distinctBy { it.id }.map { source ->
            val ref = (source as? HttpSource)?.baseUrl?.takeIf { it.startsWith("https://") } ?: "https://mihon.app"
            SourceEntry("${archive.packageName}/${source.id}", source, archive.mature, ref)
        }
        if (sources.isEmpty()) throw IOException("Расширение не предоставило источники")
        return Installed(archive.packageName, file, archive.name, archive.version, archive.versionName, archive.fingerprint, repo, sources)
    }

    private data class Archive(val info: PackageInfo, val name: String, val api: String, val classes: List<String>,
        val mature: Boolean, val fingerprint: String) {
        val packageName get() = info.packageName
        val versionName get() = info.versionName.orEmpty()
        @Suppress("DEPRECATION")
        val version: Long get() = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
    }
    private data class Staged(val file: File, val archive: Archive, val repository: String, val at: Long)
    private data class Installed(val packageName: String, val file: File, val name: String, val version: Long,
        val versionName: String, val fingerprint: String, val repo: String, val sources: List<SourceEntry>, val error: String? = null)
    private data class SourceEntry(val key: String, val source: Source, val mature: Boolean, val ref: String)
    private data class Image(val entry: SourceEntry, val page: Page?, val url: String?)

    companion object {
        private val SUPPORTED = setOf("1.4", "1.6")
        private const val MAX_APK = 64L * 1024 * 1024
        private val STAGE_TTL = TimeUnit.MINUTES.toMillis(10)
        private const val NETWORK_TIMEOUT = 25000L
        const val IMAGE_PREFIX = "https://reader.local/mihon-image/"
        @Volatile private var instance: MihonExtensionHost? = null

        @JvmStatic
        fun get(context: Context): MihonExtensionHost = instance ?: synchronized(this) {
            instance ?: MihonExtensionHost(context.applicationContext).also { instance = it }
        }

        @JvmStatic
        fun friendlyError(error: Throwable): String {
            val root = generateSequence(error) { it.cause?.takeUnless { cause -> cause === it } }.take(8).last()
            return when (root) {
                is LinkageError -> "Расширению требуется несовместимая версия библиотеки (${root.javaClass.simpleName})"
                is java.net.UnknownHostException -> "Домен источника недоступен"
                is kotlinx.coroutines.TimeoutCancellationException -> "Источник не ответил вовремя"
                else -> root.message?.take(220) ?: "Ошибка расширения"
            }
        }
    }
}
