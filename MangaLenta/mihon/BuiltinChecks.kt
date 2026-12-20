package ru.lenta.reader

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

/** Reuse the bundled source parsers for public chapter lists. Never navigate to a site. */
class BuiltinChecks(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())
    private val done = CountDownLatch(1)
    private var view: WebView? = null
    private val http = OkHttpClient.Builder().callTimeout(30,TimeUnit.SECONDS).build()
    private val prefs = context.getSharedPreferences("schedule",0)
    @Volatile private var output = "[]"

    @SuppressLint("SetJavaScriptEnabled")
    fun run(): List<Pair<String,List<String>>> {
        val input = prefs.getString("builtins","[]") ?: "[]"
        if (input == "[]") return emptyList()
        val js = "const vault={getItem:()=>null,setItem:()=>{}};\n" +
            listOf("sources.js","checks.js").joinToString("\n") { name ->
                context.assets.open(name).bufferedReader().use { it.readText() }
            }
        main.post {
            try {
                view = WebView(context).apply {
                    settings.javaScriptEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    settings.blockNetworkLoads = true
                    addJavascriptInterface(this@BuiltinChecks,"App")
                    webViewClient = object: WebViewClient() {
                        override fun shouldOverrideUrlLoading(v: WebView,r: WebResourceRequest) = true
                        override fun onPageFinished(v:WebView,url:String) {
                            if (v === view) v.evaluateJavascript(js+"\ncheckBuiltins("+JSONObject.quote(input)+");",null)
                        }
                    }
                    loadData("<html><body></body></html>","text/html","UTF-8")
                }
            } catch (_:Exception){done.countDown()}
        }
        try { done.await(150,TimeUnit.SECONDS) }
        finally {
            main.post { view?.destroy();view=null }
            http.dispatcher.cancelAll()
        }
        val rows=JSONArray(output)
        val results=mutableListOf<Pair<String,List<String>>>()
        val editor=prefs.edit()
        val log=JSONArray()
        for (i in 0 until rows.length()){
            val row=rows.getJSONObject(i)
            val labels=row.getJSONArray("labels")
            val key="notice:"+row.getString("source")+"|"+row.getString("id")
            val title=row.getString("title")
            val failed=row.optBoolean("failed")
            log.put(JSONObject().put("title",title).put("failed",failed))
            if(!failed){
                if(labels.length()>0 && prefs.getString(key,null)!=labels.toString())
                    results.add(title to List(labels.length()){labels.getString(it)})
                editor.putString(key,labels.toString())
            }
        }
        editor.putString("lastChecks",JSONObject().put("time",System.currentTimeMillis()).put("rows",log).toString()).apply()
        return results
    }
    @JavascriptInterface fun finishChecks(json:String){output=json;done.countDown()}
    @JavascriptInterface fun fetch(id:Int,url:String,ref:String,site:String)=send(id,url,ref,site,null)
    @JavascriptInterface fun fetchSenkuro(id:Int,body:String,adult:Boolean){
        val host=if(adult)"senkognito.com" else "senkuro.com"
        send(id,"https://api."+host+"/graphql","https://"+host,"",body)
    }
    private fun send(id:Int,url:String,ref:String,site:String,body:String?){
        fun reply(text:String,error:String){
            val script="reply("+id+","+JSONObject.quote(text)+","+JSONObject.quote(url)+","+JSONObject.quote(error)+")"
            main.post { view?.evaluateJavascript(script,null) }
        }
        try{
            require(url.startsWith("https://"))
            val builder=Request.Builder().url(url)
            if(ref.startsWith("https://"))builder.header("Referer",ref)
            if(site=="1"||site=="4")builder.header("Site-Id",site)
            if(body!=null)builder.post(body.toRequestBody("application/json".toMediaType()))
            http.newCall(builder.build()).enqueue(object:Callback{
                override fun onFailure(call:Call,e:java.io.IOException)=reply("","Ошибка сети")
                override fun onResponse(call:Call,response:Response){
                    try{
                        response.use {
                            val data=it.body ?: error("No body")
                            if(!it.isSuccessful||data.source().request(4194305L))reply("","HTTP "+it.code)
                            else reply(data.string(),"")
                        }
                    }catch(_:Exception){reply("","Ошибка чтения")}
                }
            })
        }catch(_:Exception){reply("","Ошибка запроса")}
    }
}
