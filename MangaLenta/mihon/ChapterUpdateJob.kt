package ru.lenta.reader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import java.util.concurrent.TimeUnit

/** Periodic background check of followed titles from Mihon extensions; posts a notification per title. */
class ChapterUpdateJob : JobService() {
    @Volatile private var worker: Thread? = null

    override fun onStartJob(params: JobParameters): Boolean {
        worker = Thread {
            try {
                val extensions=runCatching { MihonExtensionHost.get(this).checkFollowed() }.getOrDefault(emptyList())
                extensions.forEachIndexed { index, (title, chapters) -> runCatching { notify(index,title,chapters) }.getOrNull() }
                if (!Thread.currentThread().isInterrupted) BuiltinChecks(this).run().forEachIndexed { index,(title,chapters) ->
                    runCatching { notify(index+extensions.size,title,chapters) }.getOrNull()
                }
            } catch (_: Throwable) {
                // A broken extension must not crash the app in the background; the next run retries.
            }
            if (worker === Thread.currentThread()) jobFinished(params, false)
        }
        worker?.start()
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        val old=worker
        worker=null
        old?.interrupt()
        return true
    }

    private fun notify(index: Int, title: String, chapters: List<String>) {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Новые главы", NotificationManager.IMPORTANCE_DEFAULT))
        val open = Intent().setClassName(this, "ru.lenta.reader.Reader").putExtra(OPEN_UPDATES, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val text = if (chapters.size == 1) chapters[0] else "Новых глав: ${chapters.size} · ${chapters.first()}" // Mihon lists newest first
        val notification = Notification.Builder(this, CHANNEL)
            // R is not visible to this Kotlin module, so the drawable is looked up by name.
            .setSmallIcon(resources.getIdentifier("ic_stat_chapters", "drawable", packageName).takeIf { it != 0 } ?: applicationInfo.icon)
            .setColor(0xFFE88A9A.toInt())
            .setContentTitle(title).setContentText(text)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            .setAutoCancel(true).build()
        manager.notify(title.hashCode() + index, notification)
    }

    companion object {
        const val OPEN_UPDATES = "openUpdates"
        private const val CHANNEL = "chapters"
        private const val JOB = 4701

        @JvmStatic
        fun schedule(context: Context) {
            val scheduler = context.getSystemService(JobScheduler::class.java)
            val interval = TimeUnit.HOURS.toMillis(context.getSharedPreferences("schedule", 0).getInt("hours", 4).toLong())
            if (scheduler.getPendingJob(JOB)?.intervalMillis == interval) return
            scheduler.schedule(JobInfo.Builder(JOB, ComponentName(context, ChapterUpdateJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(interval)
                .setPersisted(true).build())
        }
    }
}
