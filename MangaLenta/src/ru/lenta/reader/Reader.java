package ru.lenta.reader;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.*;
import android.webkit.CookieManager;
import android.net.http.HttpResponseCache;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import java.util.*;
import org.json.JSONObject;

public class Reader extends Activity {
    static final String ORIGIN="https://reader.invalid/";
    static final String SENKURO_API="https://api.senkuro.com/graphql";
    static final String SENKOGNITO_API="https://api.senkognito.com/graphql";
    static final String YOMIHA="https://yomiha.com";
    static final String LIB_API="https://api.cdnlibs.org";
    private final YomihaSession yomihaSession=new YomihaSession();
    private final LibSession mangaLibSession=new LibSession("1","https://mangalib.org"),hentaiLibSession=new LibSession("4","https://hentailib.me");
    private boolean accountLinking;
    private volatile String defaultUserAgent="Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36";
    private volatile boolean volumeKeysReading=false;
    final ExecutorService workers=Executors.newFixedThreadPool(6);
    // Global search queries every enabled extension at once (each call may wait up to 25 s on the network);
    // a small pool queues them past the 55 s timeout on the JS side.
    final ExecutorService extensionWorkers=Executors.newFixedThreadPool(10);
    WebView web;
    android.widget.LinearLayout sitePanel;
    WebView siteView;
    final Map<String,String> imageErrors=Collections.synchronizedMap(new LinkedHashMap<String,String>(){
        protected boolean removeEldestEntry(Map.Entry<String,String> entry){return size()>100;}
    });
    // Keep an active download queue alive when its activity is dismissed.
    private static volatile Reader queueOwner;
    private static volatile boolean backgroundAllowed;
    private boolean disposed;
    private String pendingBackup;
    private static final int EXPORT_JSON=7201, IMPORT_JSON=7202;
    private static final int MB=1024*1024;
    private int cacheLimit(){return getSharedPreferences("limits",0).getInt("http",80);}
    public static final class DownloadService extends android.app.Service {
        private static final int ID=4813;
        private static final String CHANNEL="reader-downloads";
        public android.os.IBinder onBind(android.content.Intent i){return null;}
        @Override public int onStartCommand(android.content.Intent intent,int flags,int startId){
            android.app.NotificationManager nm=getSystemService(android.app.NotificationManager.class);
            nm.createNotificationChannel(new android.app.NotificationChannel(CHANNEL,"Загрузка глав",android.app.NotificationManager.IMPORTANCE_LOW));
            android.content.Intent open=new android.content.Intent(this,Reader.class).addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP|android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP);
            android.app.Notification n=new android.app.Notification.Builder(this,CHANNEL)
                .setContentTitle("Загрузка глав").setContentText("Открыть очередь загрузок")
                .setSmallIcon(getApplicationInfo().icon).setOngoing(true)
                .setContentIntent(android.app.PendingIntent.getActivity(this,ID,open.putExtra("downloads",true),android.app.PendingIntent.FLAG_IMMUTABLE|android.app.PendingIntent.FLAG_UPDATE_CURRENT)).build();
            startForeground(ID,n);
            if(queueOwner==null)stopSelf();
            return START_NOT_STICKY;
        }
        @Override public void onTimeout(int startId,int type){
            backgroundAllowed=false;
            Reader owner=queueOwner;
            if(owner!=null)owner.stopQueueService();
            stopSelf();
        }
    }
    private void stopQueueService(){
        if(queueOwner==this){
            queueOwner=null;
            stopService(new android.content.Intent(this,DownloadService.class));
        }
        if(isDestroyed())disposeReader();
    }
    private void disposeReader(){
        if(disposed)return;
        disposed=true;
        workers.shutdownNow();extensionWorkers.shutdownNow();
        if(web!=null)web.destroy();
        if(libraryDb!=null)libraryDb.close();
    }
    private File archiveDir() throws IOException{
        File dir=new File(getFilesDir(),"snapshots");
        if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("Нет места для копии");
        return dir;
    }
    private String[] archives() throws IOException{
        String[] list=archiveDir().list((dir,name)->name.matches("[0-9]{13}\\.json"));
        if(list==null)throw new IOException();
        Arrays.sort(list,Collections.reverseOrder());return list;
    }
    private String readBackup(InputStream stream)throws IOException{
        try(InputStream in=stream;ByteArrayOutputStream data=new ByteArrayOutputStream()){
            if(in==null)throw new IOException();
            byte[] buf=new byte[32768];int length;
            while((length=in.read(buf))!=-1){
                if(data.size()+length>16*MB)throw new IOException("Лимит 16 МБ");
                data.write(buf,0,length);
            }
            return data.toString("UTF-8");
        }
    }
    private void reportFile(String message){
        runOnUiThread(()->android.widget.Toast.makeText(getApplicationContext(),message,android.widget.Toast.LENGTH_LONG).show());
    }
    public void onCreate(Bundle state) {
        super.onCreate(state);
        backgroundAllowed=true;
        Reader previous=queueOwner;
        if(previous!=null&&previous!=this&&previous.isDestroyed())previous.stopQueueService();
        final android.webkit.CookieManager siteCookies=android.webkit.CookieManager.getInstance();
        siteCookies.setAcceptCookie(true);
        CookieHandler.setDefault(new java.net.CookieManager(null,CookiePolicy.ACCEPT_ORIGINAL_SERVER){
            boolean shared(URI uri){
                String host=uri.getHost();
                return "https".equals(uri.getScheme()) && host!=null && host.matches("(?i)(?:[a-z0-9-]+\\.)*(?:selfmanga\\.live|readmanga\\.live|mintmanga\\.one|desu\\.uno|desu\\.me|readmanga\\.me|lib\\.social|remanga\\.org|recomics\\.org|mangalib\\.me|mangalib\\.org|hentailib\\.me|cdnlibs\\.org|mangapoisk\\.me|mangatl\\.app|acomics\\.ru|mangolite\\.org|manga-shi\\.org)");
            }
            @Override public Map<String,List<String>> get(URI uri,Map<String,List<String>> headers)throws IOException{
                if(!shared(uri))return super.get(uri,headers);
                String value=siteCookies.getCookie(uri.toString());
                return value==null?Collections.emptyMap():Collections.singletonMap("Cookie",Collections.singletonList(value));
            }
            @Override public void put(URI uri,Map<String,List<String>> headers)throws IOException{
                if(!shared(uri)){super.put(uri,headers);return;}
                for(Map.Entry<String,List<String>> h:headers.entrySet())
                    if("Set-Cookie".equalsIgnoreCase(h.getKey()))
                        for(String value:h.getValue())siteCookies.setCookie(uri.toString(),value);
            }
        });
        try { defaultUserAgent=WebSettings.getDefaultUserAgent(this); } catch(RuntimeException ignored){}
        try { if(HttpResponseCache.getInstalled()==null) HttpResponseCache.install(new File(getCacheDir(),"network"),(long)cacheLimit()*MB); }
        catch(IOException ignored){}
        web=new WebView(this);
        android.widget.FrameLayout host=new android.widget.FrameLayout(this);
        host.addView(web);
        host.setOnApplyWindowInsetsListener((v,i)->{
            if(android.os.Build.VERSION.SDK_INT>=30){
                android.graphics.Insets ins=i.getInsets(android.view.WindowInsets.Type.systemBars()|android.view.WindowInsets.Type.ime());
                v.setPadding(ins.left,ins.top,ins.right,ins.bottom);
                return android.view.WindowInsets.CONSUMED;
            }
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i.consumeSystemWindowInsets();
        });
        setContentView(host);
        // The reader scales page content itself. The application chrome stays fixed.
        web.getSettings().setSupportZoom(false);
        web.getSettings().setBuiltInZoomControls(false);
        web.getSettings().setDisplayZoomControls(false);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(),"App");
        web.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            public void onPageFinished(WebView v,String page){openUpdatesFromNotification(getIntent());}
            public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                try {
                    if(!r.getUrl().toString().startsWith(ORIGIN))throw new IOException();
                    String p=r.getUrl().getPath();
                    if("/page".equals(p)){
                        String target=r.getUrl().getQueryParameter("u");
                        if(target!=null&&(target.startsWith(MihonExtensionHost.IMAGE_PREFIX)||target.startsWith(MihonExtensionHost.COVER_PREFIX)))return extensionImage(target);
                        HttpURLConnection c=connect(target,r.getUrl().getQueryParameter("ref"),"");
                        String mime=c.getContentType();
                        BufferedInputStream stream=new BufferedInputStream(c.getInputStream());
                        if(mime==null||!mime.toLowerCase(Locale.ROOT).startsWith("image/")){
                            stream.mark(32);
                            byte[] hdr=new byte[16];
                            int length=new DataInputStream(stream).read(hdr);
                            stream.reset();
                            String detected=URLConnection.guessContentTypeFromStream(stream);
                            if(length>=12 && hdr[0]=='R' && hdr[1]=='I' && hdr[8]=='W' && hdr[9]=='E' && hdr[10]=='B' && hdr[11]=='P')detected="image/webp";
                            if(length>=12 && hdr[4]=='f' && hdr[5]=='t' && hdr[6]=='y' && hdr[7]=='p' && hdr[8]=='a' && hdr[9]=='v')detected="image/avif";
                            if(detected==null||!detected.startsWith("image/")){stream.close();c.disconnect();throw new IOException("Сайт вернул "+(mime==null?"ответ без картинки":mime));}
                            mime=detected;
                        }
                        return new WebResourceResponse(mime.split(";")[0],null,new FilterInputStream(stream){
                            public void close()throws IOException{try{super.close();}finally{c.disconnect();}}
                        });
                    }
                    if(p.matches("/poster-\\d+\\.webp")){
                        return new WebResourceResponse("image/webp",null,getAssets().open(p.substring(1)));
                    }
                    if(!p.matches("/(index\\.html|storage\\.js|tools\\.js|library\\.js|catalog\\.js|shelves\\.js|updates\\.js|switching\\.js|pages\\.js|discover\\.js|discovery-feed\\.js|profiles\\.js|downloads\\.js|ui\\.js|reader\\.js|captions\\.js|sources\\.js|extensions\\.js|style\\.css|reader\\.css)"))throw new IOException();
                    return new WebResourceResponse(p.endsWith("js")?"application/javascript":p.endsWith("css")?"text/css":"text/html","utf-8",getAssets().open(p.substring(1)));
                }catch(Exception|LinkageError ex){
                    String target=r.getUrl().getQueryParameter("u");
                    if(target!=null)imageErrors.put(target,ex.getMessage()==null?"Ошибка сети":ex.getMessage());
                    return new WebResourceResponse("text/plain","utf-8",502,"Unavailable",Collections.singletonMap("Cache-Control","no-store"),new ByteArrayInputStream(new byte[0]));
                }
            }
        });
        web.loadUrl(ORIGIN+"index.html");
        try{ChapterUpdateJob.schedule(this);}catch(RuntimeException ignored){} // background updates are optional
    }
    @Override protected void onNewIntent(android.content.Intent intent){
        super.onNewIntent(intent);
        setIntent(intent);
        openUpdatesFromNotification(intent);
    }
    private void openUpdatesFromNotification(android.content.Intent intent){
        if(intent!=null&&intent.hasExtra("widgetTarget")){
            int target=intent.getIntExtra("widgetTarget",0);
            String key=intent.getStringExtra("widgetKey");
            if(target>=1&&target<=3)web.evaluateJavascript("typeof openReadingWidget==='function' && openReadingWidget("+target+","+JSONObject.quote(key==null?"":key)+")",result->{
                if("true".equals(result))intent.removeExtra("widgetTarget");
            });
            return;
        }
        if(intent!=null&&intent.getBooleanExtra("downloads",false)){
            intent.removeExtra("downloads");web.evaluateJavascript("typeof downloadManager==='function'&&downloadManager()",null);return;
        }
        if(intent==null||!intent.getBooleanExtra(ChapterUpdateJob.OPEN_UPDATES,false))return;
        intent.removeExtra(ChapterUpdateJob.OPEN_UPDATES);
        web.evaluateJavascript("typeof openChapterUpdates==='function'&&openChapterUpdates()",null);
    }
    private WebResourceResponse extensionImage(String address)throws IOException{
        okhttp3.Response response=MihonExtensionHost.get(this).openImage(address);
        try{
            okhttp3.ResponseBody body=response.body();
            BufferedInputStream stream=new BufferedInputStream(body.byteStream());
            String mime=body.contentType()==null?null:body.contentType().toString();
            if(mime==null||!mime.startsWith("image/")){
                stream.mark(32);
                byte[] prefix=new byte[16];
                int count=stream.read(prefix);
                stream.reset();
                mime=URLConnection.guessContentTypeFromStream(stream);
                if(count>=12&&prefix[0]=='R'&&prefix[1]=='I'&&prefix[8]=='W'&&prefix[9]=='E'&&prefix[10]=='B'&&prefix[11]=='P')
                    mime="image/webp";
                if(count>=12&&prefix[4]=='f'&&prefix[5]=='t'&&prefix[6]=='y'&&prefix[7]=='p'&&prefix[8]=='a'&&prefix[9]=='v')
                    mime="image/avif";
            }
            if(mime==null||!mime.startsWith("image/"))throw new IOException("Расширение не вернуло изображение");
            return new WebResourceResponse(mime.split(";")[0],null,new FilterInputStream(stream){
                public void close()throws IOException{try{super.close();}finally{response.close();}}
            });
        }catch(IOException|RuntimeException ex){
            response.close();
            throw ex;
        }
    }
    static class HttpFailure extends IOException{
        final int status;
        final String detail;
        HttpFailure(int code,String detail){
            super("HTTP "+code+(code==404&&detail.contains("<Code>NoSuchBucket</Code>")?" NoSuchBucket":""));
            this.status=code;this.detail=detail;
        }
    }
    HttpURLConnection connect(String target,String ref,String site)throws IOException{
        return connect(target,ref,site,null);
    }
    HttpURLConnection connect(String target,String ref,String site,byte[] payload)throws IOException{
        return connect(target,ref,site,payload,null);
    }
    private HttpURLConnection connect(String target,String ref,String site,byte[] payload,String bearer)throws IOException{
        URL url=new URL(target);
        for(int hop=0;hop<5;hop++){
            if(!"https".equals(url.getProtocol())||url.getUserInfo()!=null||(url.getPort()!=-1&&url.getPort()!=443))throw new IOException("Неподдерживаемый адрес");
            for(InetAddress a:InetAddress.getAllByName(url.getHost()))
                if(a.isAnyLocalAddress()||a.isLoopbackAddress()||a.isLinkLocalAddress()||a.isSiteLocalAddress()||a.isMulticastAddress())throw new IOException("Локальный адрес");
            HttpURLConnection c=(HttpURLConnection)url.openConnection();
            c.setInstanceFollowRedirects(false); c.setConnectTimeout(7000); c.setReadTimeout(11000);
            if(bearer!=null||"yomiha-chapter".equals(site)||"yomiha-auth".equals(site))c.setUseCaches(false);
            if(bearer!=null)c.setRequestProperty("Authorization","Bearer "+bearer);
            c.setRequestProperty("User-Agent",defaultUserAgent);
            if(ref!=null&&ref.startsWith("https://"))c.setRequestProperty("Referer",ref);
            if(libSession(site)!=null&&isLibApiHost(url)){
                c.setRequestProperty("Site-Id",site);
                c.setRequestProperty("Accept","application/json");
            }
            if(payload!=null){
                c.setRequestMethod("POST");
                c.setRequestProperty("Content-Type","application/json; charset=utf-8");
                c.setRequestProperty("Accept","application/json");
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(payload.length);
                try(OutputStream out=c.getOutputStream()){out.write(payload);}
                catch(IOException e){c.disconnect();throw e;}
            }
            int code=c.getResponseCode();
            if(payload==null&&bearer==null&&code>=300&&code<400&&c.getHeaderField("Location")!=null){url=new URL(url,c.getHeaderField("Location"));c.disconnect();continue;}
            if(code<200||code>=300){
                String detail="";
                try(InputStream stream=c.getErrorStream()){
                    if(stream!=null){
                        byte[] buf=new byte[2048];ByteArrayOutputStream out=new ByteArrayOutputStream();
                        while(out.size()<65536){int n=stream.read(buf);if(n<0)break;out.write(buf,0,n);}
                        detail=out.toString("UTF-8");
                    }
                }catch(IOException ignored){}finally{c.disconnect();}
                throw new HttpFailure(code,detail);
            }
            return c;
        }
        throw new IOException("Слишком много перенаправлений");
    }
    private HttpURLConnection connectYomihaChapter(String address)throws Exception{
        if(!address.matches("https://yomiha\\.com/api/chapters/[^/?#]+/"))throw new IOException("Неверный адрес главы Yomiha");
        String access=yomihaSession.token(null);
        try{return connect(address,YOMIHA,"yomiha-chapter",null,access);}
        catch(HttpFailure e){
            if(e.status!=401||access==null)throw e;
            return connect(address,YOMIHA,"yomiha-chapter",null,yomihaSession.token(access));
        }
    }
    private final class TokenStore {
        private final String alias;
        TokenStore(String alias){this.alias=alias;}
        private android.content.SharedPreferences prefs(){return getSharedPreferences(alias,MODE_PRIVATE);}
        boolean exists(){return prefs().contains("refresh");}
        void clear(){prefs().edit().remove("refresh").apply();}
        private SecretKey key(boolean create)throws Exception{
            KeyStore store=KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            SecretKey existing=(SecretKey)store.getKey(alias,null);
            if(existing!=null||!create)return existing;
            KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            return generator.generateKey();
        }
        void save(String token)throws Exception{
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key(true));
            Base64.Encoder encoder=Base64.getEncoder();
            String saved=encoder.encodeToString(cipher.getIV())+":"+encoder.encodeToString(cipher.doFinal(token.getBytes(StandardCharsets.UTF_8)));
            if(!prefs().edit().putString("refresh",saved).commit())throw new IOException("Не удалось сохранить вход");
        }
        String load()throws Exception{
            String saved=prefs().getString("refresh",null);
            if(saved==null)return null;
            String[] parts=saved.split(":",-1);
            SecretKey key=key(false);
            if(key==null||parts.length!=2){clear();return null;}
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            Base64.Decoder decoder=Base64.getDecoder();
            cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,decoder.decode(parts[0])));
            try{return new String(cipher.doFinal(decoder.decode(parts[1])),StandardCharsets.UTF_8);}
            catch(javax.crypto.AEADBadTagException e){clear();return null;}
        }
    }
    private JSONObject readAccountResponse(HttpURLConnection connection)throws Exception{
        try(InputStream in=connection.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buffer=new byte[2048];
            for(int n;(n=in.read(buffer))!=-1;){
                if(out.size()+n>131072)throw new IOException("Некорректный ответ авторизации");
                out.write(buffer,0,n);
            }
            return new JSONObject(out.toString("UTF-8"));
        }finally{connection.disconnect();}
    }
    private LibSession libSession(String site){
        return "1".equals(site)?mangaLibSession:"4".equals(site)?hentaiLibSession:null;
    }
    private boolean isLibApiHost(URL url){
        return "api.cdnlibs.org".equalsIgnoreCase(url.getHost())||"api.lib.social".equalsIgnoreCase(url.getHost());
    }
    private boolean isLibAccountRoute(String address){
        try{
            URL url=new URL(address);
            return isLibApiHost(url)&&url.getPath().matches("/api/(?:manga(?:/[^/]+(?:/chapters?)?)?|user/chapters/history)/?");
        }catch(MalformedURLException e){return false;}
    }
    private HttpURLConnection connectLibAccount(String address,String ref,LibSession account)throws Exception{
        String access=account.token(null);
        try{return connect(address,ref,account.site,null,access);}
        catch(HttpFailure e){
            if(e.status!=401||access==null)throw e;
            return connect(address,ref,account.site,null,account.token(access));
        }
    }
    private final class LibSession {
        private final String site,origin;
        private final TokenStore tokens;
        private String access;

        LibSession(String site,String origin){this.site=site;this.origin=origin;tokens=new TokenStore("lib.session."+site);}
        boolean isSignedIn(){return tokens.exists();}
        synchronized void signOut(){access=null;tokens.clear();notifyLibAccounts();}
        private boolean valid(String token){return token!=null&&token.length()<16000&&token.matches("[A-Za-z0-9._~+/-]+=*");}
        synchronized void link(String nextAccess,String refresh)throws Exception{
            if(!valid(nextAccess)||!valid(refresh))throw new IOException("Некорректная сессия сайта");
            JSONObject me=readAccountResponse(connect(LIB_API+"/api/auth/me",origin+"/",site,null,nextAccess));
            if(me.optJSONObject("data")==null||me.getJSONObject("data").optLong("id")<=0)throw new IOException("Сайт не подтвердил аккаунт");
            tokens.save(refresh);
            access=nextAccess;
        }
        synchronized String token(String rejected)throws Exception{
            if(access!=null&&!access.equals(rejected))return access;
            String refresh=tokens.load();
            if(refresh==null)return null;
            JSONObject payload=new JSONObject().put("grant_type","refresh_token").put("client_id","1").put("refresh_token",refresh).put("scope","");
            try{
                JSONObject result=readAccountResponse(connect(LIB_API+"/api/auth/oauth/token",origin+"/",site,payload.toString().getBytes(StandardCharsets.UTF_8)));
                String nextAccess=result.getString("access_token"),nextRefresh=result.optString("refresh_token",refresh);
                if(!valid(nextAccess)||!valid(nextRefresh))throw new IOException("Сайт не обновил сессию");
                if(!nextRefresh.equals(refresh))tokens.save(nextRefresh);
                return access=nextAccess;
            }catch(HttpFailure e){
                if(e.status!=400&&e.status!=401)throw e;
                signOut();return null;
            }
        }
    }
    private void notifyLibAccounts(){
        runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript("libAccountsChanged()",null);});
    }
    private void showLibAccount(LibSession account){
        String label="1".equals(account.site)?"MangaLib":"HentaiLib";
        if(account.isSignedIn()){
            new android.app.AlertDialog.Builder(this).setTitle(label).setMessage("Вход выполнен")
                .setNegativeButton("Закрыть",null).setPositiveButton("Отключить",(d,w)->workers.execute(account::signOut)).show();
        }else{
            showSite(account.origin+"/ru",true,false,(button,cancel)->linkLibWebsite(account,button,cancel));
        }
    }
    private void linkLibWebsite(LibSession account,android.widget.Button button,android.widget.Button cancel){
        String savedOrigin=JSONObject.quote(account.origin);
        if(siteView==null)return;
        accountLinking=true;
        button.setText("Подключаем…");button.setEnabled(false);cancel.setEnabled(false);
        siteView.evaluateJavascript("(()=>{if(location.origin!=="+savedOrigin+")return null;try{const t=JSON.parse(localStorage.getItem('auth')||'null')?.token;return t?.access_token&&t?.refresh_token?{access:t.access_token,refresh:t.refresh_token}:null;}catch{return null;}})()",value->{
            if(value==null||"null".equals(value)){
                finishLibLink(button,cancel,"Сначала войди на сайте и дождись возвращения в каталог");return;
            }
            workers.execute(()->{
                String error=null;
                try{
                    JSONObject session=new JSONObject(value);
                    account.link(session.getString("access"),session.getString("refresh"));
                }catch(HttpFailure e){error="Сайт не подтвердил вход (HTTP "+e.status+")";}
                catch(Exception e){error="Не удалось подключить аккаунт сайта";}
                final String message=error;
                runOnUiThread(()->{if(!isDestroyed())finishLibLink(button,cancel,message);});
            });
        });
    }
    private void finishLibLink(android.widget.Button button,android.widget.Button cancel,String error){
        accountLinking=false;
        if(error==null){closeSite(false);notifyLibAccounts();return;}
        button.setText("Подключить аккаунт");button.setEnabled(true);cancel.setEnabled(true);
        yomihaMessage(error);
    }
    private final class YomihaSession {
        private final TokenStore tokens=new TokenStore("yomiha.session");
        private String access;
        boolean isSignedIn(){return tokens.exists();}
        private JSONObject authRequest(String path,JSONObject body)throws Exception{
            return readAccountResponse(connect(YOMIHA+path,YOMIHA,"yomiha-auth",body.toString().getBytes(StandardCharsets.UTF_8)));
        }
        synchronized void signIn(String email,String password)throws Exception{
            JSONObject reply=authRequest("/api/auth/token/",new JSONObject().put("email",email).put("password",password));
            String nextAccess=reply.getString("access"),refresh=reply.getString("refresh");
            if(nextAccess.isEmpty()||refresh.isEmpty())throw new IOException("Yomiha не выдала токен входа");
            tokens.save(refresh);
            access=nextAccess;
        }
        private JSONObject exchangeRefresh(String refresh)throws Exception{
            return authRequest("/api/auth/token/refresh/",new JSONObject().put("refresh",refresh));
        }
        synchronized void linkWebsiteSession(String refresh)throws Exception{
            JSONObject reply=exchangeRefresh(refresh);
            String nextAccess=reply.getString("access"),nextRefresh=reply.optString("refresh","");
            if(nextAccess.isEmpty())throw new IOException("Yomiha не выдала токен входа");
            tokens.save(nextRefresh.isEmpty()?refresh:nextRefresh);
            access=nextAccess;
        }
        synchronized void signOut(){
            access=null;
            tokens.clear();
            notifyYomihaAccount();
        }
        synchronized String token(String rejected)throws Exception{
            if(access!=null&&!access.equals(rejected))return access;
            String refresh=tokens.load();
            if(refresh==null)return null;
            try{
                linkWebsiteSession(refresh);
                return access;
            }catch(HttpFailure e){
                if(e.status!=400&&e.status!=401)throw e;
                signOut();
                return null;
            }
        }
    }
    private void notifyYomihaAccount(){
        runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript("yomihaAccountChanged()",null);});
    }
    private void yomihaMessage(String message){
        android.widget.Toast.makeText(this,message,android.widget.Toast.LENGTH_LONG).show();
    }
    private void forgetYomihaWebsiteSession(){
        CookieManager cookies=CookieManager.getInstance();
        for(String name:new String[]{"access-token","refresh-token"})cookies.setCookie(YOMIHA+"/",name+"=; Max-Age=0; Path=/");
        cookies.flush();
    }
    private String yomihaWebsiteRefresh(){
        String header=CookieManager.getInstance().getCookie(YOMIHA+"/");
        if(header==null)return null;
        for(String part:header.split(";")){
            String entry=part.trim();
            if(!entry.startsWith("refresh-token="))continue;
            String token=android.net.Uri.decode(entry.substring("refresh-token=".length())).replaceAll("^\"|\"$","");
            if(token.matches("[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+"))return token;
        }
        return null;
    }
    private void linkYomihaWebsite(android.widget.Button button,android.widget.Button cancel){
        String refresh=yomihaWebsiteRefresh();
        if(refresh==null){yomihaMessage("Сначала войди на сайте Yomiha");return;}
        accountLinking=true;
        button.setText("Подключаем…");button.setEnabled(false);cancel.setEnabled(false);
        workers.execute(()->{
            String error=null;
            try{yomihaSession.linkWebsiteSession(refresh);}
            catch(HttpFailure e){error=e.status==400||e.status==401?"Сессия истекла. Войди на сайте снова":"Yomiha отклонила подключение (HTTP "+e.status+")";}
            catch(Exception e){error="Не удалось подключить аккаунт Yomiha";}
            final String message=error;
            runOnUiThread(()->{
                if(isDestroyed())return;
                accountLinking=false;
                if(message==null){closeSite(false);notifyYomihaAccount();return;}
                button.setText("Подключить аккаунт");button.setEnabled(true);cancel.setEnabled(true);
                yomihaMessage(message);
            });
        });
    }
    private void showYomihaAccount(){
        if(yomihaSession.isSignedIn()){
            new android.app.AlertDialog.Builder(this).setTitle("Аккаунт Yomiha").setMessage("Вход выполнен")
                .setNegativeButton("Закрыть",null).setPositiveButton("Выйти",(d,w)->{
                    forgetYomihaWebsiteSession();workers.execute(yomihaSession::signOut);
                }).show();
            return;
        }
        LinearLayout form=new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(24),dp(8),dp(24),0);
        EditText email=new EditText(this),password=new EditText(this);
        email.setHint("Почта");password.setHint("Пароль");
        email.setSingleLine(true);password.setSingleLine(true);
        email.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        password.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        email.setAutofillHints(android.view.View.AUTOFILL_HINT_EMAIL_ADDRESS);
        password.setAutofillHints(android.view.View.AUTOFILL_HINT_PASSWORD);
        TextView status=new TextView(this);
        form.addView(email);form.addView(password);form.addView(status);
        android.app.AlertDialog dialog=new android.app.AlertDialog.Builder(this).setTitle("Вход в Yomiha").setView(form)
            .setNegativeButton("Отмена",null).setNeutralButton("Через сайт",(d,w)->{
                password.getText().clear();showSite(YOMIHA+"/",true,false,Reader.this::linkYomihaWebsite);
            }).setPositiveButton("Войти",null).create();
        dialog.show();
        dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            String address=email.getText().toString().trim(),secret=password.getText().toString();
            if(address.isEmpty()||secret.isEmpty()){status.setText("Введи почту и пароль");return;}
            password.getText().clear();
            v.setEnabled(false);dialog.getButton(android.app.AlertDialog.BUTTON_NEGATIVE).setEnabled(false);dialog.setCancelable(false);
            dialog.getButton(android.app.AlertDialog.BUTTON_NEUTRAL).setEnabled(false);
            status.setText("Входим…");
            workers.execute(()->{
                String error=null;
                try{yomihaSession.signIn(address,secret);}
                catch(HttpFailure e){error=e.status==400||e.status==401?"Yomiha не приняла почту или пароль":e.status==429?"Слишком много попыток. Попробуй позже":"Yomiha отклонила вход (HTTP "+e.status+")";}
                catch(Exception e){error="Не удалось выполнить вход. Проверь подключение и повтори";}
                final String message=error;
                runOnUiThread(()->{
                    if(isDestroyed())return;
                    if(message==null){dialog.dismiss();notifyYomihaAccount();return;}
                    status.setText(message);v.setEnabled(true);dialog.getButton(android.app.AlertDialog.BUTTON_NEGATIVE).setEnabled(true);dialog.setCancelable(true);
                    dialog.getButton(android.app.AlertDialog.BUTTON_NEUTRAL).setEnabled(true);
                });
            });
        });
    }
    private boolean downloading;
    private File pendingUpdate;
    private static final int INSTALL_PERMISSION=153;
    private void updateStatus(String label,boolean busy){
        runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript("updateStatus("+JSONObject.quote(label)+","+busy+")",null);});
    }
    private void updateFailed(String message){
        runOnUiThread(()->{
            if(isDestroyed())return;
            downloading=false;updateStatus("Повторить",false);
            android.widget.Toast.makeText(this,message,android.widget.Toast.LENGTH_LONG).show();
        });
    }
    private void downloadRelease(String url,String digest,int size){
        if(downloading)return;
        if(url==null||!url.matches("https://github\\.com/gamelifeinfo/MangaLenta/releases/download/v?[0-9]+\\.[0-9]+(?:\\.[0-9]+)?/MangaLenta-[0-9]+\\.[0-9]+(?:\\.[0-9]+)?\\.apk")
            ||digest==null||!digest.matches("(?i)[0-9a-f]{64}")||size<=0){updateFailed("Не удалось проверить данные обновления");return;}
        downloading=true;
        workers.execute(()->{
            File partial=null;
            try{
                File dir=new File(getCacheDir(),"updates");dir.mkdirs();
                File[] old=dir.listFiles();if(old!=null)for(File f:old)if(f.lastModified()<System.currentTimeMillis()-86400000L)f.delete();
                File ready=new File(dir,digest+".apk");
                if(!ready.isFile()){
                    partial=File.createTempFile("download-",".part",dir);
                    java.security.MessageDigest hash=java.security.MessageDigest.getInstance("SHA-256");
                    HttpURLConnection c=connect(url,"","");
                    try(InputStream in=c.getInputStream();OutputStream out=new FileOutputStream(partial)){
                        byte[] buf=new byte[65536];long total=0;int n,previous=-1;
                        while((n=in.read(buf))!=-1){
                            if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
                            total+=n;if(total>size)throw new IOException();
                            out.write(buf,0,n);hash.update(buf,0,n);
                            int percent=(int)(100L*total/size);
                            if(percent!=previous){previous=percent;updateStatus(percent+" %",true);}
                        }
                        if(total!=size)throw new IOException();
                    }finally{c.disconnect();}
                    StringBuilder hex=new StringBuilder();for(byte b:hash.digest())hex.append(String.format(Locale.ROOT,"%02x",b&255));
                    if(!digest.equalsIgnoreCase(hex.toString())||!partial.renameTo(ready))throw new IOException();
                }
                android.content.pm.PackageManager pm=getPackageManager();
                android.content.pm.PackageInfo pkg=pm.getPackageArchiveInfo(ready.getPath(),android.content.pm.PackageManager.GET_SIGNATURES);
                android.content.pm.PackageInfo own=pm.getPackageInfo(getPackageName(),android.content.pm.PackageManager.GET_SIGNATURES);
                if(pkg==null||!getPackageName().equals(pkg.packageName)||pkg.versionCode<=own.versionCode||
                    own.signatures==null||own.signatures.length==0||!Arrays.equals(pkg.signatures,own.signatures)){
                    ready.delete();throw new IOException();
                }
                runOnUiThread(()->{if(isDestroyed())return;downloading=false;pendingUpdate=ready;offerInstall();});
            }catch(Exception e){updateFailed("Не удалось загрузить или проверить APK. Попробуй ещё раз.");}
            finally{if(partial!=null)partial.delete();}
        });
    }
    private void offerInstall(){
        if(pendingUpdate==null)return;
        updateStatus("Установить",false);
        try{
            if(!getPackageManager().canRequestPackageInstalls()){
                startActivityForResult(new android.content.Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    android.net.Uri.parse("package:"+getPackageName())),INSTALL_PERMISSION);return;
            }
            android.net.Uri apk=new android.net.Uri.Builder().scheme("content").authority(getPackageName()+".updates").appendPath(pendingUpdate.getName()).build();
            android.content.Intent intent=new android.content.Intent(android.content.Intent.ACTION_VIEW);
            intent.setDataAndType(apk,"application/vnd.android.package-archive");
            intent.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);startActivity(intent);
        }catch(RuntimeException e){updateFailed("Не удалось открыть установщик Android");}
    }
    @Override protected void onActivityResult(int request,int result,android.content.Intent data){
        super.onActivityResult(request,result,data);
        if(request==EXPORT_JSON||request==IMPORT_JSON){
            final String content=pendingBackup;pendingBackup=null;
            if(result!=RESULT_OK||data==null||data.getData()==null)return;
            android.net.Uri uri=data.getData();
            workers.execute(()->{
                try{
                    if(request==EXPORT_JSON){
                        if(content==null)throw new IOException();
                        try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                            if(out==null)throw new IOException();
                            out.write(content.getBytes(StandardCharsets.UTF_8));
                        }
                        reportFile("Копия сохранена");
                    }else{
                        String json=readBackup(getContentResolver().openInputStream(uri));
                        for(int i=0;i<json.length();i+=32768){
                            String part=json.substring(i,Math.min(i+32768,json.length()));
                            runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript("window.fileBackup=(window.fileBackup||'')+"+JSONObject.quote(part),null);});
                        }
                        runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript("previewFileBackup()",null);});
                    }
                }catch(Exception e){reportFile("Ошибка файла. Проверьте доступ и размер до 16 МБ");}
            });
            return;
        }
        if(request==INSTALL_PERMISSION&&pendingUpdate!=null&&getPackageManager().canRequestPackageInstalls())offerInstall();
    }
    public static class UpdateFile extends android.content.ContentProvider{
        private File file(android.net.Uri uri){
            String name=uri.getLastPathSegment();
            if(uri.getPathSegments().size()!=1||name==null||!name.matches("(?i)[0-9a-f]{64}\\.apk"))throw new IllegalArgumentException();
            return new File(new File(getContext().getCacheDir(),"updates"),name);
        }
        public boolean onCreate(){return true;}
        public String getType(android.net.Uri uri){return "application/vnd.android.package-archive";}
        public android.os.ParcelFileDescriptor openFile(android.net.Uri uri,String mode)throws FileNotFoundException{
            if(!"r".equals(mode))throw new FileNotFoundException();
            return android.os.ParcelFileDescriptor.open(file(uri),android.os.ParcelFileDescriptor.MODE_READ_ONLY);
        }
        public android.database.Cursor query(android.net.Uri uri,String[] cols,String where,String[] args,String order){
            File f=file(uri);if(cols==null)cols=new String[]{"_display_name","_size"};
            android.database.MatrixCursor cursor=new android.database.MatrixCursor(cols);Object[] row=new Object[cols.length];
            for(int i=0;i<cols.length;i++){if("_display_name".equals(cols[i]))row[i]="MangaLenta.apk";if("_size".equals(cols[i]))row[i]=f.length();}
            cursor.addRow(row);return cursor;
        }
        public android.net.Uri insert(android.net.Uri u,android.content.ContentValues v){throw new UnsupportedOperationException();}
        public int delete(android.net.Uri u,String w,String[] a){throw new UnsupportedOperationException();}
        public int update(android.net.Uri u,android.content.ContentValues v,String w,String[] a){throw new UnsupportedOperationException();}
    }

    private android.database.sqlite.SQLiteDatabase libraryDb;
    private synchronized android.database.sqlite.SQLiteDatabase libraryDb(){
        if(libraryDb==null){
            libraryDb=openOrCreateDatabase("library.db",MODE_PRIVATE,null);
            libraryDb.execSQL("CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY,v TEXT)");
            libraryDb.execSQL("CREATE TABLE IF NOT EXISTS history(k TEXT PRIMARY KEY,v TEXT)");
        }
        return libraryDb;
    }
    private void saveEntry(android.database.sqlite.SQLiteDatabase db,JSONObject item)throws Exception{
        db.execSQL("INSERT OR REPLACE INTO history VALUES(?,?)",new Object[]{item.getString("key"),item.toString()});
    }
    // Optional AndroidX Window Extensions library supplied by the device.
    // Keep references reflective so phones without the library can load Reader.
    // Draw in the physical panel's natural orientation, independently of the reader.
    private static final class CoverView extends android.view.View implements android.hardware.display.DisplayManager.DisplayListener {
        final android.graphics.Paint paint=new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG);
        final android.hardware.display.DisplayManager displays;
        android.graphics.Bitmap bitmap;
        CoverView(android.content.Context ctx){
            super(ctx);
            displays=ctx.getSystemService(android.hardware.display.DisplayManager.class);
            setBackgroundColor(android.graphics.Color.BLACK);
        }
        void setImageBitmap(android.graphics.Bitmap next){bitmap=next;invalidate();}
        @Override protected void onAttachedToWindow(){
            super.onAttachedToWindow();
            displays.registerDisplayListener(this,null);
        }
        @Override protected void onDetachedFromWindow(){
            displays.unregisterDisplayListener(this);
            super.onDetachedFromWindow();
        }
        public void onDisplayAdded(int id){}
        public void onDisplayRemoved(int id){}
        public void onDisplayChanged(int id){
            if(getDisplay()!=null&&getDisplay().getDisplayId()==id)invalidate();
        }
        @Override protected void onDraw(android.graphics.Canvas canvas){
            if(bitmap==null||getDisplay()==null)return;
            int rotation=getDisplay().getRotation();
            boolean swap=(rotation&1)!=0;
            float w=swap?getHeight():getWidth(),h=swap?getWidth():getHeight();
            float scale=Math.max(w/bitmap.getWidth(),h/bitmap.getHeight());
            canvas.save();
            canvas.translate(getWidth()/2f,getHeight()/2f);
            canvas.rotate(-90f*rotation);
            canvas.scale(scale,scale);
            canvas.drawBitmap(bitmap,-bitmap.getWidth()/2f,-bitmap.getHeight()/2f,paint);
            canvas.restore();
        }
    }
    private final class FoldCover {
        final String area="androidx.window.extensions.area.";
        final android.os.Handler main=new android.os.Handler(android.os.Looper.getMainLooper());
        Class<?> component,consumer;
        Object controller,listener;
        android.graphics.Bitmap bitmap;
        CoverView image;
        boolean resumed,requested;
        int generation;

        Object callback(java.util.function.Consumer<Object> action){
            return java.lang.reflect.Proxy.newProxyInstance(consumer.getClassLoader(),new Class[]{consumer},
                (proxy,method,args)->{
                    switch(method.getName()){
                        case "accept":main.post(()->action.accept(args[0]));return null;
                        case "equals":return proxy==args[0];
                        case "hashCode":return System.identityHashCode(proxy);
                        default:return "FoldCover";
                    }
                });
        }
        void set(android.graphics.Bitmap next){
            bitmap=next;
            if(next==null)stop();
            else if(image!=null)image.setImageBitmap(next);
            else watch();
        }
        void watch(){
            if(!resumed||bitmap==null||listener!=null||isFinishing()||isDestroyed())return;
            int token=++generation;
            try{
                if(controller==null){
                    String pkg="androidx.window.extensions.";
                    Object extensions=Class.forName(pkg+"WindowExtensionsProvider").getMethod("getWindowExtensions").invoke(null);
                    component=Class.forName(area+"WindowAreaComponent");
                    consumer=Class.forName(pkg+"core.util.function.Consumer");
                    controller=Class.forName(pkg+"WindowExtensions").getMethod("getWindowAreaComponent").invoke(extensions);
                    if(controller==null)return;
                }
                listener=callback(status->{
                    if(token!=generation||requested)return;
                    try{
                        int value=(int)Class.forName(area+"ExtensionWindowAreaStatus").getMethod("getWindowAreaStatus").invoke(status);
                        if(value!=2)return; // STATUS_AVAILABLE
                        Object session=callback(state->sessionChanged(token,(int)state));
                        requested=true;
                        component.getMethod("startRearDisplayPresentationSession",Activity.class,consumer).invoke(controller,Reader.this,session);
                    }catch(Exception|LinkageError e){failed(e);}
                });
                component.getMethod("addRearDisplayPresentationStatusListener",consumer).invoke(controller,listener);
            }catch(ClassNotFoundException ignored){stop();}
            catch(Exception|LinkageError e){failed(e);}
        }
        void sessionChanged(int token,int state){
            if(token!=generation)return;
            if(state==0){requested=false;image=null;return;}
            if(state!=1||image!=null)return; // SESSION_STATE_ACTIVE
            try{
                Object presentation=component.getMethod("getRearDisplayPresentation").invoke(controller);
                Class<?> api=Class.forName(area+"ExtensionWindowAreaPresentation");
                android.content.Context ctx=(android.content.Context)api.getMethod("getPresentationContext").invoke(presentation);
                image=new CoverView(ctx);
                image.setImageBitmap(bitmap);
                api.getMethod("setPresentationView",android.view.View.class).invoke(presentation,image);
            }catch(Exception|LinkageError e){failed(e);}
        }
        void failed(Throwable error){
            android.util.Log.w("FoldCover","Presentation unavailable",error);
            stop();
        }
        void stop(){
            generation++;
            if(image!=null)image.setImageBitmap(null);
            image=null;
            if(listener!=null)try{
                component.getMethod("removeRearDisplayPresentationStatusListener",consumer).invoke(controller,listener);
            }catch(Exception|LinkageError ignored){}
            listener=null;
            if(requested)try{
                component.getMethod("endRearDisplayPresentationSession").invoke(controller);
            }catch(Exception|LinkageError e){android.util.Log.w("FoldCover","End presentation",e);}
            requested=false;
        }
    }
    private final FoldCover foldCover=new FoldCover();
    @Override protected void onResume(){
        super.onResume();
        foldCover.resumed=true;
        foldCover.watch();
    }
    @Override protected void onPause(){
        foldCover.resumed=false;
        foldCover.stop();
        super.onPause();
    }
    public static class ReadingWidget extends android.appwidget.AppWidgetProvider {
        private static int id(android.content.Context c,String name){
            return c.getResources().getIdentifier("w_"+name,"id",c.getPackageName());
        }
        private static int res(android.content.Context c,String type,String name){
            return c.getResources().getIdentifier("w_"+name,type,c.getPackageName());
        }
        static android.content.SharedPreferences prefs(android.content.Context c){
            return c.getSharedPreferences("continue_widget",0);
        }
        static android.content.ComponentName component(android.content.Context c){
            return new android.content.ComponentName(c,ReadingWidget.class);
        }
        static final String STEP="ru.lenta.reader.widget.STEP";
        static org.json.JSONArray entries(android.content.Context c){
            try{return new org.json.JSONArray(prefs(c).getString("recent","[]"));}
            catch(Exception e){return new org.json.JSONArray();}
        }
        static void refresh(android.content.Context c){
            android.appwidget.AppWidgetManager m=android.appwidget.AppWidgetManager.getInstance(c);
            for(int widget:m.getAppWidgetIds(component(c)))render(c,m,widget);
        }
        static void render(android.content.Context c,android.appwidget.AppWidgetManager m,int widget){
            Bundle options=m.getAppWidgetOptions(widget);
            boolean large=options.getInt("appWidgetMinHeight",150)>=235 && options.getInt("appWidgetMinWidth",270)>=285;
            if(android.os.Build.VERSION.SDK_INT>=31&&entries(c).length()>1){
                try{m.updateAppWidget(widget,stack(c,widget,large));return;}
                catch(RuntimeException failure){android.util.Log.w("ReadingWidget","Stack unavailable",failure);}
            }
            m.updateAppWidget(widget,views(c,widget,large));
        }
        @Override public void onUpdate(android.content.Context c,android.appwidget.AppWidgetManager m,int[] ids){
            for(int widget:ids)render(c,m,widget);
        }
        @Override public void onAppWidgetOptionsChanged(android.content.Context c,android.appwidget.AppWidgetManager m,int widget,Bundle options){
            render(c,m,widget);
        }
        @Override public void onDeleted(android.content.Context c,int[] ids){
            for(int widget:ids)prefs(c).edit().remove("index"+widget).apply();
        }
        static int index(android.content.Context c,int widget,int size){
            return Math.floorMod(prefs(c).getInt("index"+widget,0),Math.max(1,size));
        }
        static void move(android.content.Context c,int widget,int delta){
            int size=entries(c).length();
            if(size>0)prefs(c).edit().putInt("index"+widget,Math.floorMod(index(c,widget,size)+delta,size)).apply();
        }
        @Override public void onReceive(android.content.Context c,android.content.Intent i){
            if(!STEP.equals(i.getAction())){super.onReceive(c,i);return;}
            int widget=i.getIntExtra("widget",-1);
            android.appwidget.AppWidgetManager m=android.appwidget.AppWidgetManager.getInstance(c);
            move(c,widget,i.getIntExtra("delta",0));render(c,m,widget);
        }
        static android.app.PendingIntent step(android.content.Context c,int widget,int delta){
            android.content.Intent i=new android.content.Intent(c,ReadingWidget.class).setAction(STEP)
                .setData(android.net.Uri.parse("lenta://step/"+widget+"/"+delta)).putExtra("widget",widget).putExtra("delta",delta);
            return android.app.PendingIntent.getBroadcast(c,0,i,android.app.PendingIntent.FLAG_IMMUTABLE|android.app.PendingIntent.FLAG_UPDATE_CURRENT);
        }
        static android.app.PendingIntent open(android.content.Context c,int widget,int target,String key){
            android.content.Intent i=new android.content.Intent(c,Reader.class).putExtra("widgetTarget",target)
                .putExtra("widgetKey",key).setData(android.net.Uri.parse("lenta://read/"+widget+"/"+target))
                .addFlags(android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP|android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP);
            return android.app.PendingIntent.getActivity(c,840+target,i,android.app.PendingIntent.FLAG_IMMUTABLE|android.app.PendingIntent.FLAG_UPDATE_CURRENT);
        }
        static android.graphics.Bitmap poster(android.content.Context c,JSONObject row,boolean small,boolean active){
            // Reserve enough memory for ten full cards plus their five-item strips.
            android.util.DisplayMetrics metrics=c.getResources().getDisplayMetrics();
            double budget=metrics.widthPixels*(double)metrics.heightPixels*4.8;
            double scale=Math.min(1,Math.sqrt(budget/(4.0*(10*360*504+50*112*156))));
            int w=(int)Math.round(scale*(small?112:360)),h=Math.round(w*1.4f);
            android.graphics.Bitmap b=android.graphics.Bitmap.createBitmap(w,h,android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas canvas=new android.graphics.Canvas(b);
            android.graphics.Paint p=new android.graphics.Paint(7);
            android.graphics.Bitmap image=null;
            try{
                byte[] data=android.util.Base64.decode(row.optString("cover"),0);
                if(data.length>0){
                    android.graphics.BitmapFactory.Options o=new android.graphics.BitmapFactory.Options();
                    o.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeByteArray(data,0,data.length,o);
                    if(o.outWidth>0&&o.outWidth<=640&&o.outHeight>0&&o.outHeight<=960)
                        image=android.graphics.BitmapFactory.decodeByteArray(data,0,data.length);
                }
            }catch(IllegalArgumentException ignored){}
            android.graphics.RectF rect=new android.graphics.RectF(5,5,w-5,h-5);
            float r=w*(small?.16f:.095f);
            if(image!=null){
                android.graphics.BitmapShader shader=new android.graphics.BitmapShader(image,android.graphics.Shader.TileMode.CLAMP,android.graphics.Shader.TileMode.CLAMP);
                android.graphics.Matrix matrix=new android.graphics.Matrix();
                float fit=Math.max(rect.width()/image.getWidth(),rect.height()/image.getHeight());
                matrix.setScale(fit,fit);
                matrix.postTranslate((w-image.getWidth()*fit)/2,(h-image.getHeight()*fit)/2);
                shader.setLocalMatrix(matrix);p.setShader(shader);
            }else{
                int[] tones={0xff3163c8,0xff5945ab,0xff146773,0xff954772,0xff435072};
                p.setShader(new android.graphics.LinearGradient(0,0,w,h,0xff83aef9,tones[Math.floorMod(row.optString("key").hashCode(),tones.length)],android.graphics.Shader.TileMode.CLAMP));
            }
            canvas.drawRoundRect(rect,r,r,p);p.setShader(null);
            if(image==null){
                String letters="";
                for(String part:row.optString("title").split("\\s+"))if(!part.isEmpty()&&letters.length()<2)letters+=part.substring(0,part.offsetByCodePoints(0,1));
                p.setColor(0xffffffff);p.setTextAlign(android.graphics.Paint.Align.CENTER);p.setFakeBoldText(true);p.setTextSize(w*.33f);
                canvas.drawText(letters.toUpperCase(Locale.ROOT),w/2f,h*.58f,p);
            }
            if(active){
                p.setStyle(android.graphics.Paint.Style.STROKE);p.setColor(0xff4c8cff);p.setStrokeWidth(9);
                canvas.drawRoundRect(rect,r,r,p);
            }
            return b;
        }
        @android.annotation.TargetApi(31)
        static android.widget.RemoteViews stack(android.content.Context c,int widget,boolean large){
            org.json.JSONArray list=entries(c);
            android.widget.RemoteViews host=new android.widget.RemoteViews(c.getPackageName(),res(c,"layout","stack"));
            android.widget.RemoteViews.RemoteCollectionItems.Builder cards=new android.widget.RemoteViews.RemoteCollectionItems.Builder();
            for(int i=0;i<list.length();i++)cards.addItem(i,card(c,widget,large,list,i,true));
            int deck=id(c,"deck");
            // The perspective stack reserves space above and to the right of its front card.
            // Keep a narrow rim visible instead of exposing clipped titles on the cards behind.
            Bundle o=android.appwidget.AppWidgetManager.getInstance(c).getAppWidgetOptions(widget);
            float h=o.getInt("appWidgetMinHeight",150),w=o.getInt("appWidgetMinWidth",270);
            host.setViewLayoutMargin(deck,android.widget.RemoteViews.MARGIN_TOP,-h*.075f,android.util.TypedValue.COMPLEX_UNIT_DIP);
            host.setViewLayoutMargin(deck,android.widget.RemoteViews.MARGIN_RIGHT,-w*.078f,android.util.TypedValue.COMPLEX_UNIT_DIP);
            host.setRemoteAdapter(deck,cards.setHasStableIds(false).setViewTypeCount(1).build());
            android.content.Intent template=new android.content.Intent(c,WidgetAction.class)
                .setData(android.net.Uri.parse("lenta://deck/"+widget)).putExtra("widget",widget)
                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK|android.content.Intent.FLAG_ACTIVITY_NO_ANIMATION);
            host.setPendingIntentTemplate(deck,android.app.PendingIntent.getActivity(c,widget,template,
                android.app.PendingIntent.FLAG_MUTABLE|android.app.PendingIntent.FLAG_UPDATE_CURRENT));
            host.setDisplayedChild(deck,index(c,widget,list.length()));
            return host;
        }
        static android.widget.RemoteViews views(android.content.Context c,int widget,boolean large){
            org.json.JSONArray list=entries(c);
            return card(c,widget,large,list,index(c,widget,list.length()),false);
        }
        static android.widget.RemoteViews card(android.content.Context c,int widget,boolean large,org.json.JSONArray rows,int pos,boolean stacked){


            android.content.SharedPreferences p=prefs(c);
            int size=rows.length();
            boolean dark=p.getBoolean("dark",false),empty=size==0;
            JSONObject row=empty?new JSONObject():rows.optJSONObject(pos);
            int ink=dark?0xfff4f8ff:0xff142139,blue=dark?0xff94beff:0xff104fd2,muted=dark?0xffbed0ea:0xff4e607d;
            android.widget.RemoteViews v=new android.widget.RemoteViews(c.getPackageName(),res(c,"layout",large?"continue":"compact"));
            v.setInt(id(c,"card"),"setBackgroundResource",res(c,"drawable",dark?"dark":"light"));
            for(String name:new String[]{"prev","next","resume","updates"})
                v.setInt(id(c,name),"setBackgroundResource",res(c,"drawable",dark?"night":"day"));
            for(String name:new String[]{"prev","next","play","bell","book"})v.setInt(id(c,name),"setColorFilter",blue);
            for(String name:new String[]{"brand","cta","count"})v.setTextColor(id(c,name),blue);
            v.setTextColor(id(c,"title"),ink);v.setTextColor(id(c,"meta"),muted);v.setTextColor(id(c,"number"),muted);
            v.setTextViewText(id(c,"number"),empty?"":(pos+1)+" / "+size);
            v.setTextViewText(id(c,"title"),row.optString("title","Моя библиотека"));
            v.setTextViewText(id(c,"meta"),row.optString("meta","Выберите мангу"));
            v.setTextViewText(id(c,"cta"),empty?"Открыть":large?"Продолжить":"Читать");
            int n=p.getInt("count",0);
            v.setTextViewText(id(c,"count"),n>99?"99+":String.valueOf(n));
            v.setContentDescription(id(c,"updates"),"Обновления, новых глав "+n);
            if(!empty)v.setImageViewBitmap(id(c,"cover"),poster(c,row,false,false));
            else v.setImageViewResource(id(c,"cover"),c.getApplicationInfo().icon);
            android.app.PendingIntent resume=stacked?null:open(c,widget,empty?2:1,row.optString("key"));
            android.content.Intent read=new android.content.Intent().putExtra("widgetKey",row.optString("key")).putExtra("widgetTarget",1);
            if(stacked){
                v.setOnClickFillInIntent(id(c,"card"),read);
                v.setOnClickFillInIntent(id(c,"main"),read);
                v.setOnClickFillInIntent(id(c,"resume"),read);
                v.setOnClickFillInIntent(id(c,"updates"),new android.content.Intent().putExtra("widgetTarget",3));
            }else{
                v.setOnClickPendingIntent(id(c,"main"),resume);
                v.setOnClickPendingIntent(id(c,"resume"),resume);
                v.setOnClickPendingIntent(id(c,"updates"),open(c,widget,3,""));
            }
            for(int d:new int[]{-1,1}){
                int button=id(c,d<0?"prev":"next");
                v.setViewVisibility(button,size>1?0:8);
                if(stacked)v.setOnClickFillInIntent(button,new android.content.Intent().putExtra("page",Math.floorMod(pos+d,size)));
                else v.setOnClickPendingIntent(button,step(c,widget,d));
            }
            if(large){
                v.setViewVisibility(id(c,"carousel"),size>1?0:8);
                for(int j=0;j<5;j++){
                    int cell=id(c,"thumb"+j);
                    v.setViewVisibility(cell,j<size?0:8);
                    if(j>=size)continue;
                    int delta=size<=5?j-pos:j-2;
                    JSONObject other=rows.optJSONObject(Math.floorMod(pos+delta,size));
                    v.setImageViewBitmap(cell,poster(c,other,true,delta==0));
                    v.setContentDescription(cell,other.optString("title"));
                    if(stacked)v.setOnClickFillInIntent(cell,delta==0?read:new android.content.Intent().putExtra("page",Math.floorMod(pos+delta,size)));
                    else v.setOnClickPendingIntent(cell,delta==0?resume:step(c,widget,delta));
                }
            }
            return v;
        }
    }


    public static class WidgetAction extends Activity {
        @Override public void onCreate(Bundle state){
            super.onCreate(state);
            try{
                android.content.Intent i=getIntent();
                int widget=i.getIntExtra("widget",-1);
                int page=i.getIntExtra("page",-1);
                if(page>=0&&widget>0){
                    android.appwidget.AppWidgetManager m=android.appwidget.AppWidgetManager.getInstance(this);
                    ReadingWidget.prefs(this).edit().putInt("index"+widget,page).apply();
                    android.widget.RemoteViews patch=new android.widget.RemoteViews(getPackageName(),ReadingWidget.res(this,"layout","stack"));
                    patch.setDisplayedChild(ReadingWidget.id(this,"deck"),page);
                    m.partiallyUpdateAppWidget(widget,patch);
                }else if(i.hasExtra("widgetTarget")){
                    startActivity(new android.content.Intent(this,Reader.class)
                        .putExtra("widgetTarget",i.getIntExtra("widgetTarget",1)).putExtra("widgetKey",i.getStringExtra("widgetKey"))
                        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK|android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP|android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP));
                }
            }finally{finish();}
        }
    }


    private void previewWidget(){
        android.appwidget.AppWidgetManager manager=android.appwidget.AppWidgetManager.getInstance(this);
        android.widget.FrameLayout frame=new android.widget.FrameLayout(this);
        float d=getResources().getDisplayMetrics().density;
        int pad=(int)(14*d);
        frame.setPadding(pad,pad,pad,pad);
        boolean dark=ReadingWidget.prefs(this).getBoolean("dark",false);
        android.app.AlertDialog.Builder builder=new android.app.AlertDialog.Builder(this,dark?
            android.R.style.Theme_Material_Dialog_Alert:android.R.style.Theme_Material_Light_Dialog_Alert)
            .setTitle("Продолжить чтение").setView(frame).setNegativeButton("Закрыть",null);
        if(manager.isRequestPinAppWidgetSupported()){
            builder.setPositiveButton("Добавить", (dlg,which)->{
                if(!manager.requestPinAppWidget(ReadingWidget.component(this),null,null))
                    android.widget.Toast.makeText(this,"Откройте виджеты на рабочем столе и выберите МангаЛенту",1).show();
            });
        }else builder.setMessage("На рабочем столе откройте «Виджеты» и выберите МангаЛенту.");
        android.app.AlertDialog dialog=builder.show();
        android.graphics.drawable.GradientDrawable surface=new android.graphics.drawable.GradientDrawable();
        surface.setCornerRadius(26*d);
        surface.setColor(dark?0xff141e30:0xffeaf0fb);
        dialog.getWindow().setBackgroundDrawable(surface);
        int available=getResources().getDisplayMetrics().widthPixels-(int)(24*d);
        dialog.getWindow().setLayout(Math.min(available,(int)(460*d)),android.view.ViewGroup.LayoutParams.WRAP_CONTENT);
        int accent=dark?0xff91baff:0xff104fd2;
        for(int which:new int[]{-1,-2}){
            android.widget.Button button=dialog.getButton(which);
            if(button!=null){button.setAllCaps(false);button.setTextColor(accent);}
        }
        ReadingWidget.prefs(this).edit().remove("index0").apply();
        drawWidgetSample(frame,dialog);
    }
    private void advancePreview(android.widget.FrameLayout frame,android.app.AlertDialog dialog,android.view.View current,int delta,boolean horizontal,int direction){
        ReadingWidget.move(this,0,delta);
        drawWidgetSample(frame,dialog);
        if(!android.animation.ValueAnimator.areAnimatorsEnabled())return;
        android.view.View next=frame.getChildAt(0);
        android.view.View cover=next.findViewById(ReadingWidget.id(this,"cover"));
        android.view.View old=current.findViewById(ReadingWidget.id(this,"cover"));
        float density=getResources().getDisplayMetrics().density;
        float offset=-direction*24*density;
        cover.setCameraDistance(1900*density);
        cover.setPivotX(horizontal?(direction<0?old.getWidth():0):old.getWidth()*.5f);
        cover.setPivotY(horizontal?old.getHeight()*.5f:(direction<0?old.getHeight():0));
        cover.setRotationX(horizontal?0:direction*58);
        cover.setRotationY(horizontal?-direction*65:0);
        cover.setTranslationX(horizontal?offset:0);cover.setTranslationY(horizontal?0:offset);
        cover.setAlpha(.25f);
        android.view.animation.Interpolator ease=new android.view.animation.PathInterpolator(.18f,.76f,.2f,1);
        cover.animate().rotationX(0).rotationY(0).translationX(0).translationY(0).alpha(1).setDuration(310).setInterpolator(ease).start();
        android.view.View info=next.findViewById(ReadingWidget.id(this,"info"));
        info.setTranslationY(9*density);info.setAlpha(.2f);
        info.animate().translationY(0).alpha(1).setDuration(210).setInterpolator(ease).start();
        for(int j=0;j<5;j++){
            android.view.View cell=next.findViewById(ReadingWidget.id(this,"thumb"+j));
            cell.setTranslationX((delta>0?1:-1)*12*density);
            cell.animate().translationX(0).setDuration(240).setInterpolator(ease).start();
        }
    }


    private void drawWidgetSample(android.widget.FrameLayout frame,android.app.AlertDialog dialog){
        frame.removeAllViews();
        android.view.View sample=ReadingWidget.views(this,0,true).apply(this,frame);
        frame.addView(sample,new android.widget.FrameLayout.LayoutParams(-1,(int)(275*getResources().getDisplayMetrics().density)));
        org.json.JSONArray list=ReadingWidget.entries(this);
        int pos=ReadingWidget.index(this,0,list.length());
        String key=list.length()==0?"":list.optJSONObject(pos).optString("key");
        android.view.View.OnClickListener read=v->{dialog.dismiss();web.evaluateJavascript("openReadingWidget(1,"+JSONObject.quote(key)+")",null);};
        for(String name:new String[]{"main","resume"})sample.findViewById(ReadingWidget.id(this,name)).setOnClickListener(read);
        sample.findViewById(ReadingWidget.id(this,"updates")).setOnClickListener(v->{dialog.dismiss();web.evaluateJavascript("openReadingWidget(3)",null);});
        if(list.length()>1)sample.findViewById(ReadingWidget.id(this,"cover")).setOnTouchListener(new android.view.View.OnTouchListener(){
            float startX,startY;
            final float density=getResources().getDisplayMetrics().density;
            final int slop=android.view.ViewConfiguration.get(Reader.this).getScaledTouchSlop();
            boolean dragging,horizontal;
            public boolean onTouch(android.view.View v,android.view.MotionEvent e){
                int action=e.getActionMasked();
                if(action==android.view.MotionEvent.ACTION_DOWN){
                    startX=e.getRawX();startY=e.getRawY();dragging=false;
                    v.animate().cancel();v.setCameraDistance(1900*density);
                    return true;
                }
                float dx=e.getRawX()-startX,dy=e.getRawY()-startY;
                if(!dragging&&Math.max(Math.abs(dx),Math.abs(dy))>slop){
                    dragging=true;horizontal=Math.abs(dx)>Math.abs(dy);
                }
                float distance=horizontal?dx:dy;
                float size=Math.max(1,horizontal?v.getWidth():v.getHeight());
                boolean motion=android.animation.ValueAnimator.areAnimatorsEnabled();
                if(action==android.view.MotionEvent.ACTION_MOVE&&dragging&&motion){
                    float ratio=Math.max(-1f,Math.min(1f,distance/size));
                    v.setPivotX(horizontal?(ratio<0?0:v.getWidth()):v.getWidth()*.5f);
                    v.setPivotY(horizontal?v.getHeight()*.5f:(ratio<0?0:v.getHeight()));
                    v.setRotationY(horizontal?ratio*64:0);v.setRotationX(horizontal?0:-ratio*60);
                    v.setTranslationX(horizontal?ratio*size*.14f:0);v.setTranslationY(horizontal?0:ratio*size*.14f);
                    v.setAlpha(1-Math.abs(ratio)*.38f);
                }
                if(action==android.view.MotionEvent.ACTION_CANCEL||action==android.view.MotionEvent.ACTION_UP){
                    if(action==android.view.MotionEvent.ACTION_UP&&!dragging){
                        sample.findViewById(ReadingWidget.id(Reader.this,"main")).performClick();
                    }else if(action==android.view.MotionEvent.ACTION_UP&&Math.abs(distance)>Math.min(38*density,size*.23f)){
                        int direction=distance<0?-1:1;
                        advancePreview(frame,dialog,sample,horizontal?-direction:direction,horizontal,direction);
                    }else{
                        v.animate().rotationX(0).rotationY(0).translationX(0).translationY(0).alpha(1)
                            .setDuration(motion?210:0).setInterpolator(new android.view.animation.DecelerateInterpolator(1.6f)).start();
                    }
                }
                return true;
            }
        });

        for(int j=-2;j<Math.min(5,list.length());j++){
            int delta=j<0?(j==-2?-1:1):list.length()<=5?j-pos:j-2;
            String name=j==-2?"prev":j==-1?"next":"thumb"+j;
            sample.findViewById(ReadingWidget.id(this,name)).setOnClickListener(delta==0?read:v->{
                advancePreview(frame,dialog,sample,delta,true,delta>0?-1:1);
            });
        }
    }

    public class Bridge{
        @JavascriptInterface public void showWidgetPreview(){runOnUiThread(Reader.this::previewWidget);}
        @JavascriptInterface public void updateWidget(String recent,int count,boolean dark){
            if(recent==null||recent.length()>1250000)return;
            android.content.SharedPreferences p=ReadingWidget.prefs(Reader.this);
            if(recent.equals(p.getString("recent",null))&&count==p.getInt("count",-1)&&dark==p.getBoolean("dark",false))return;
            android.content.SharedPreferences.Editor edit=p.edit();
            try{
                org.json.JSONArray list=new org.json.JSONArray(recent);
                if(list.length()>10)return;
                for(int i=0;i<list.length();i++)list.getJSONObject(i).getString("key");
                org.json.JSONArray old=ReadingWidget.entries(Reader.this);
                if(old.length()>0&&(list.length()==0||!old.getJSONObject(0).optString("key").equals(list.getJSONObject(0).optString("key")))){
                    for(String k:p.getAll().keySet())if(k.startsWith("index"))edit.remove(k);
                }
            }catch(Exception invalid){return;}
            edit.remove("cover").remove("title").remove("meta").putString("recent",recent).putInt("count",count).putBoolean("dark",dark).apply();
            runOnUiThread(()->ReadingWidget.refresh(Reader.this));
        }
        @JavascriptInterface public void setFoldCover(String encoded){
            android.graphics.Bitmap result=null;
            if(encoded!=null&&!encoded.isEmpty()&&encoded.length()<14000000)try{
                byte[] bytes=android.util.Base64.decode(encoded,android.util.Base64.DEFAULT);
                android.graphics.BitmapFactory.Options options=new android.graphics.BitmapFactory.Options();
                options.inJustDecodeBounds=true;
                android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
                if(options.outWidth>0&&options.outHeight>0&&options.outWidth<=1248&&options.outHeight<=1972){
                    options.inJustDecodeBounds=false;
                    result=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
                }
            }catch(IllegalArgumentException ignored){}
            android.graphics.Bitmap cover=result;
            runOnUiThread(()->foldCover.set(cover));
        }

        @JavascriptInterface public void downloadingChapters(boolean running){
            runOnUiThread(()->{
                if(!running){stopQueueService();return;}
                if(isDestroyed()||!backgroundAllowed||queueOwner==Reader.this)return;
                try{
                    queueOwner=Reader.this;
                    startForegroundService(new android.content.Intent(Reader.this,DownloadService.class));
                }catch(RuntimeException e){queueOwner=null;reportFile("Для загрузки оставьте приложение открытым");}
            });
        }
        @JavascriptInterface public String cacheInfo(){
            HttpResponseCache cache=HttpResponseCache.getInstalled();
            return cacheLimit()+","+(cache==null?0:Math.max(0,cache.size()));
        }
        @JavascriptInterface public boolean resizeCache(int mb,boolean clear){
            if(mb!=16&&mb!=40&&mb!=80&&mb!=160&&mb!=320)return false;
            try{
                HttpResponseCache cache=HttpResponseCache.getInstalled();
                if(cache!=null){if(clear)cache.delete();else cache.close();}
                HttpResponseCache.install(new File(getCacheDir(),"network"),(long)mb*MB);
                getSharedPreferences("limits",0).edit().putInt("http",mb).apply();
                if(clear)runOnUiThread(()->web.clearCache(true));
                return true;
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public boolean archiveLibrary(String json){
            try{
                if(json.getBytes(StandardCharsets.UTF_8).length>16*MB)return false;
                File dir=archiveDir();
                android.util.AtomicFile file=new android.util.AtomicFile(new File(dir,System.currentTimeMillis()+".json"));
                FileOutputStream out=file.startWrite();
                try{out.write(json.getBytes(StandardCharsets.UTF_8));file.finishWrite(out);}
                catch(Exception e){file.failWrite(out);throw e;}
                String[] names=archives();
                for(int i=7;i<names.length;i++)new File(dir,names[i]).delete();
                return true;
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public String listArchives(){
            try{return new org.json.JSONArray(Arrays.asList(archives())).toString();}catch(Exception e){return "[]";}
        }
        @JavascriptInterface public String openArchive(String name){
            if(!name.matches("[0-9]{13}\\.json"))return null;
            try{return readBackup(new FileInputStream(new File(archiveDir(),name)));}catch(Exception e){return null;}
        }
        @JavascriptInterface public void chooseBackup(String content){
            runOnUiThread(()->{
                boolean save=content!=null&&!content.isEmpty();
                android.content.Intent i=new android.content.Intent(save?android.content.Intent.ACTION_CREATE_DOCUMENT:android.content.Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(android.content.Intent.CATEGORY_OPENABLE).setType(save?"application/json":"*/*");
                if(save)i.putExtra(android.content.Intent.EXTRA_TITLE,"MangaLenta-"+System.currentTimeMillis()+".json");
                pendingBackup=content;
                try{startActivityForResult(i,save?EXPORT_JSON:IMPORT_JSON);}catch(Exception e){pendingBackup=null;reportFile("Файловый менеджер недоступен");}
            });
        }

        @JavascriptInterface public boolean isLab(){return getPackageName().endsWith(".lab");}
        @JavascriptInterface public boolean isPreview(){return getPackageName().endsWith(".preview");}
        @JavascriptInterface public String releaseVersion(){
            try{return getPackageManager().getPackageInfo(getPackageName(),0).versionName;}
            catch(android.content.pm.PackageManager.NameNotFoundException e){return "";}
        }
        @JavascriptInterface public String readState(String key){
            android.database.sqlite.SQLiteDatabase db=libraryDb();
            try(android.database.sqlite.SQLiteStatement q=db.compileStatement("SELECT v FROM state WHERE k=?")){
                q.bindString(1,key);
                String value=q.simpleQueryForString();
                if(!key.equals("readingHistory"))return value;
            }catch(android.database.sqlite.SQLiteDoneException missing){return null;}
            StringJoiner rows=new StringJoiner(",","[","]");
            try(android.database.Cursor c=db.rawQuery("SELECT v FROM history ORDER BY rowid",null)){
                while(c.moveToNext())rows.add(c.getString(0));
            }
            return rows.toString();
        }
        @JavascriptInterface public boolean writeState(String payload){
            try{
                JSONObject changes=new JSONObject(payload);
                android.database.sqlite.SQLiteDatabase db=libraryDb();
                db.beginTransaction();
                try{
                    Iterator<String> keys=changes.keys();
                    while(keys.hasNext()){
                        String k=keys.next(),v=changes.getString(k);
                        if(k.equals("entry")){
                            saveEntry(db,new JSONObject(v));
                            k="readingHistory";v="[]";
                        }else if(k.equals("readingHistory")){
                            org.json.JSONArray list=new org.json.JSONArray(v);
                            db.execSQL("DELETE FROM history");
                            for(int i=0;i<list.length();i++)saveEntry(db,list.getJSONObject(i));
                            v="[]";
                        }
                        db.execSQL("INSERT OR REPLACE INTO state VALUES(?,?)",new Object[]{k,v});
                    }
                    db.setTransactionSuccessful();
                }finally{db.endTransaction();}
                return true;
            }catch(Exception e){android.util.Log.e("MangaLenta","Library write failed",e);return false;}
        }

        @JavascriptInterface public boolean isLibSignedIn(String site){LibSession account=libSession(site);return account!=null&&account.isSignedIn();}
        @JavascriptInterface public void manageLibAccount(String site){LibSession account=libSession(site);if(account!=null)runOnUiThread(()->showLibAccount(account));}
        @JavascriptInterface public boolean isYomihaSignedIn(){return yomihaSession.isSignedIn();}
        @JavascriptInterface public void manageYomihaAccount(){runOnUiThread(()->showYomihaAccount());}
        @JavascriptInterface public void setVolumeKeys(boolean enabled){volumeKeysReading=enabled;}
        @JavascriptInterface public void readingMode(boolean hide){
            runOnUiThread(()->{
                if(android.os.Build.VERSION.SDK_INT>=30){
                    android.view.WindowInsetsController ctrl=getWindow().getInsetsController();
                    if(ctrl!=null){
                        if(hide){
                            ctrl.hide(android.view.WindowInsets.Type.systemBars());
                            ctrl.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                        }else{
                            ctrl.show(android.view.WindowInsets.Type.systemBars());
                        }
                    }
                    return;
                }
                android.view.View decor=getWindow().getDecorView();
                int flags=android.view.View.SYSTEM_UI_FLAG_FULLSCREEN|android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
                decor.setSystemUiVisibility(hide?decor.getSystemUiVisibility()|flags:decor.getSystemUiVisibility()&~flags);
            });
        }
        @JavascriptInterface public void theme(boolean dark){
            runOnUiThread(()->{
                if(android.os.Build.VERSION.SDK_INT>=30){
                    android.view.WindowInsetsController ctrl=getWindow().getInsetsController();
                    if(ctrl!=null){
                        int mask=android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                        ctrl.setSystemBarsAppearance(dark?0:mask,mask);
                    }
                }else{
                    android.view.View decor=getWindow().getDecorView();
                    int flags=android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    decor.setSystemUiVisibility(dark?decor.getSystemUiVisibility()&~flags:decor.getSystemUiVisibility()|flags);
                }
                darkTheme=dark;
                int color=android.graphics.Color.parseColor(dark?"#182235":"#eaf0fb");
                web.setBackgroundColor(color);((android.view.View)web.getParent()).setBackgroundColor(color);getWindow().setStatusBarColor(color);getWindow().setNavigationBarColor(color);
            });
        }
        @JavascriptInterface public void openSite(String address){openSiteView(address,false,false);}
        @JavascriptInterface public void openLogin(String address){openSiteView(address,true,false);}
        @JavascriptInterface public void openTitleSite(String address,boolean login){openSiteView(address,login,true);}
        private android.net.Uri httpsSite(String address){
            if(address==null)return null;
            android.net.Uri uri=android.net.Uri.parse(address);
            return "https".equals(uri.getScheme())&&uri.getHost()!=null&&uri.getUserInfo()==null?uri:null;
        }
        private void openSiteView(String address,boolean login,boolean titleCard){
            android.net.Uri uri=httpsSite(address);
            if(uri==null)return;
            runOnUiThread(()->showSite(uri.toString(),login,titleCard));
        }
        @JavascriptInterface public void openBrowser(String address){
            android.net.Uri uri=httpsSite(address);
            if(uri==null)return;
            runOnUiThread(()->{
                try{startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,uri).addCategory(android.content.Intent.CATEGORY_BROWSABLE));}
                catch(android.content.ActivityNotFoundException e){android.widget.Toast.makeText(Reader.this,"Не удалось найти браузер",android.widget.Toast.LENGTH_LONG).show();}
            });
        }
        @JavascriptInterface public String imageError(String target){return imageErrors.get(target);}
        @JavascriptInterface public void syncFollowed(String json){
            extensionWorkers.execute(()->{try{MihonExtensionHost.get(Reader.this).syncFollowed(json);}catch(Exception|LinkageError ignored){}});
        }
        @JavascriptInterface public void syncBuiltins(String data){
            getSharedPreferences("schedule",0).edit().putString("builtins",data).apply();
        }
        @JavascriptInterface public String mihonChecks(){
            return getSharedPreferences("mihonExtensionHost",0).getString("lastChecks","null");
        }
        @JavascriptInterface public String lastChecks(){
            return getSharedPreferences("schedule",0).getString("lastChecks","null");
        }
        @JavascriptInterface public void scheduleChecks(int hours){
            if(hours<1||hours>24)return;
            getSharedPreferences("schedule",0).edit().putInt("hours",hours).apply();
            ChapterUpdateJob.schedule(Reader.this);
        }
        @JavascriptInterface public void syncFile(int id,String address,String login,String password,String data,String tag){
            workers.execute(()->{
                try{
                    URL u=new URL(address);
                    if(!"https".equals(u.getProtocol())||u.getUserInfo()!=null)throw new IOException("Нужен адрес HTTPS");
                    okhttp3.OkHttpClient client=new okhttp3.OkHttpClient.Builder().followRedirects(false)
                        .callTimeout(45,TimeUnit.SECONDS).build();
                    okhttp3.Request.Builder request=new okhttp3.Request.Builder().url(u)
                        .header("Authorization",okhttp3.Credentials.basic(login,password,StandardCharsets.UTF_8));
                    if(!data.isEmpty()){
                        if(tag.isEmpty())throw new IOException("Сервер не вернул ETag");
                        request.header("*".equals(tag)?"If-None-Match":"If-Match",tag)
                            .put(okhttp3.RequestBody.create(okhttp3.MediaType.parse("application/json"),data));
                    }
                    try(okhttp3.Response r=client.newCall(request.build()).execute()){
                        if(r.code()==404&&data.isEmpty()){deliver(id,"","*","");return;}
                        if(!r.isSuccessful())throw new IOException("HTTP "+r.code());
                        if(!data.isEmpty()){deliver(id,"","","");return;}
                        String etag=r.header("ETag","");
                        if(etag.isEmpty()||etag.startsWith("W/")||etag.equals("*"))throw new IOException("Нужен сильный ETag");
                        if(r.body().source().request(8*1024*1024+1))throw new IOException("Копия больше 8 МБ");
                        deliver(id,r.body().string(),etag,"");
                    }
                }catch(Exception e){deliver(id,"","",e.getMessage()==null?"Ошибка WebDAV":e.getMessage());}
            });
        }
        @JavascriptInterface public void requestNotifications(){
            if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=android.content.pm.PackageManager.PERMISSION_GRANTED)
                runOnUiThread(()->requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},1));
        }
        @JavascriptInterface public void extensionAction(int id,String payload){
            extensionWorkers.execute(()->{
                try{deliver(id,MihonExtensionHost.get(Reader.this).execute(payload),"","");}
                catch(Exception|LinkageError error){deliver(id,"","",MihonExtensionHost.friendlyError(error));}
            });
        }
        @JavascriptInterface public void fetch(int id,String url,String ref,String site){
            if(url!=null&&(url.startsWith(MihonExtensionHost.IMAGE_PREFIX)||url.startsWith(MihonExtensionHost.COVER_PREFIX))){
                extensionWorkers.execute(()->{
                    if(!"image-check".equals(site)){deliver(id,"","","Некорректный запрос страницы расширения");return;}
                    try(InputStream image=extensionImage(url).getData()){
                        if(image.read()<0)throw new IOException("Расширение не вернуло изображение");
                        deliver(id,"","","");
                    }catch(Exception|LinkageError error){deliver(id,"","",MihonExtensionHost.friendlyError(error));}
                });
                return;
            }
            fetchResponse(id,url,ref,site,null);
        }
        @JavascriptInterface public void fetchSenkuro(int id,String body,boolean adult){
            if(body==null||body.length()>4096){deliver(id,"","","Слишком большой запрос");return;}
            fetchResponse(id,adult?SENKOGNITO_API:SENKURO_API,adult?"https://senkognito.com/":"https://senkuro.com/","",body.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }
        private void fetchResponse(int id,String url,String ref,String site,byte[] payload){
            workers.execute(()->{
                String body="",resolved="",error="";
                try{
                    LibSession account=libSession(site);
                    HttpURLConnection c;
                    if("yomiha-chapter".equals(site)&&payload==null)c=connectYomihaChapter(url);
                    else if(account!=null&&payload==null&&isLibAccountRoute(url))c=connectLibAccount(url,ref,account);
                    else c=connect(url,ref,site,payload);
                    try(BufferedInputStream raw=new BufferedInputStream(c.getInputStream());ByteArrayOutputStream out=new ByteArrayOutputStream()){
                        if("image-check".equals(site)){
                            byte[] prefix=new byte[512];int size=0;
                            while(size<prefix.length){int n=raw.read(prefix,size,prefix.length-size);if(n<0)break;size+=n;}
                            String mime=c.getContentType(),detected=URLConnection.guessContentTypeFromStream(new ByteArrayInputStream(prefix,0,size));
                            if(size>=12&&prefix[0]=='R'&&prefix[1]=='I'&&prefix[8]=='W'&&prefix[9]=='E'&&prefix[10]=='B'&&prefix[11]=='P')detected="image/webp";
                            if(size>=12&&prefix[4]=='f'&&prefix[5]=='t'&&prefix[6]=='y'&&prefix[7]=='p'&&prefix[8]=='a'&&prefix[9]=='v')detected="image/avif";
                            if(size==0||!((mime!=null&&mime.toLowerCase(Locale.ROOT).startsWith("image/"))||(detected!=null&&detected.startsWith("image/"))))
                                throw new IOException("Сайт не вернул изображение");
                        }else{
                        raw.mark(2);boolean gzip=raw.read()==31 && raw.read()==139;raw.reset();
                        InputStream in=gzip?new java.util.zip.GZIPInputStream(raw):raw;
                        byte[] buf=new byte[8192];int n;
                        while((n=in.read(buf))!=-1){if(out.size()+n>8*1024*1024)throw new IOException("Большой ответ");out.write(buf,0,n);}
                        body=out.toString("UTF-8");resolved=c.getURL().toString();
                        }
                    }finally{c.disconnect();}
                }catch(Exception ex){error=ex.toString();if(ex instanceof HttpFailure)body=((HttpFailure)ex).detail;}
                deliver(id,body,resolved,error);
            });
        }
        private void deliver(int id,String content,String location,String failure){
            runOnUiThread(()->{
                if(disposed)return;
                for(int start=0;start<content.length();){
                    int end=Math.min(content.length(),start+32768);
                    if(end<content.length()&&Character.isHighSurrogate(content.charAt(end-1)))end--;
                    web.evaluateJavascript("replyPart("+id+","+JSONObject.quote(content.substring(start,end))+")",null);
                    start=end;
                }
                web.evaluateJavascript("reply("+id+",\"\","+JSONObject.quote(location)+","+JSONObject.quote(failure)+")",null);
            });
        }
        @JavascriptInterface public void installRelease(String url,String digest,int size){
            runOnUiThread(()->downloadRelease(url,digest,size));
        }
        @JavascriptInterface public void openSupport(){
            runOnUiThread(()->{
                android.net.Uri url=android.net.Uri.parse("https://www.donationalerts.com/r/gamelife_ow");
                try{startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,url));}
                catch(android.content.ActivityNotFoundException e){showSite(url.toString(),false,false);}
            });
        }
        @JavascriptInterface public void closeApp(){runOnUiThread(()->{if(queueOwner==Reader.this)moveTaskToBack(true);else finish();});}
    }
    private boolean darkTheme;
    private int dp(int value){return Math.round(value*getResources().getDisplayMetrics().density);}

    private android.widget.Button siteAction(String label,boolean primary){
        android.widget.Button button=new android.widget.Button(this);
        button.setAllCaps(false);
        button.setText(label);
        button.setTextSize(16);
        button.setStateListAnimator(null);
        button.setMinWidth(0);
        button.setPadding(dp(8),dp(4),dp(8),dp(4));
        button.setTextColor(primary?(darkTheme?0xff142139:0xffffffff):(darkTheme?0xfff2f2f4:0xff19191d));
        android.graphics.drawable.GradientDrawable shape=new android.graphics.drawable.GradientDrawable();
        shape.setColor(primary?(darkTheme?0xff91baff:0xff1857d6):(darkTheme?0xff293952:0xffe6edf9));
        shape.setCornerRadius(dp(18));
        button.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(android.graphics.Color.TRANSPARENT),shape,null));
        return button;
    }

    void showSite(String url,boolean login,boolean titleCard){
        showSite(url,login,titleCard,null);
    }
    private void showSite(String url,boolean login,boolean titleCard,java.util.function.BiConsumer<android.widget.Button,android.widget.Button> link){
        if(sitePanel!=null)return;
        sitePanel=new android.widget.LinearLayout(this);
        sitePanel.setOrientation(android.widget.LinearLayout.VERTICAL);
        sitePanel.setBackgroundColor(darkTheme?0xff182235:0xffeaf0fb);
        sitePanel.setOnApplyWindowInsetsListener((v,i)->{
            if(android.os.Build.VERSION.SDK_INT>=30){
                android.graphics.Insets ins=i.getInsets(android.view.WindowInsets.Type.systemBars()|android.view.WindowInsets.Type.ime());
                v.setPadding(ins.left,ins.top,ins.right,ins.bottom);
                return android.view.WindowInsets.CONSUMED;
            }
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i.consumeSystemWindowInsets();
        });
        android.widget.LinearLayout bar=new android.widget.LinearLayout(this);
        bar.setPadding(dp(12),dp(6),dp(12),dp(8));
        android.widget.Button home=siteAction(link!=null?"Отмена":titleCard?"Карточка тайтла":"На главную",false);
        home.setOnClickListener(v->{closeSite(false);if(link==null)web.evaluateJavascript(titleCard?"siteTitleCard()":"goHome()",null);});
        android.widget.Button back=siteAction(link!=null?"Подключить аккаунт":login?"Готово":"Вернуться",true);
        back.setOnClickListener(v->{if(link!=null)link.accept(back,home);else closeSite();});
        android.widget.LinearLayout.LayoutParams left=new android.widget.LinearLayout.LayoutParams(0,-2,1);
        left.setMarginEnd(dp(8));
        home.setMinHeight(dp(48));
        back.setMinHeight(dp(48));
        bar.addView(home,left);
        bar.addView(back,new android.widget.LinearLayout.LayoutParams(0,-2,1));
        sitePanel.addView(bar);
        siteView=new WebView(this);
        siteView.getSettings().setJavaScriptEnabled(true);siteView.getSettings().setDomStorageEnabled(true);
        siteView.getSettings().setAllowContentAccess(false);siteView.getSettings().setAllowFileAccess(false);
        siteView.setWebViewClient(new WebViewClient(){
            boolean attempted=false;
            public void onPageFinished(WebView v,String page){
                if(!login||attempted||!android.net.Uri.parse(url).getHost().equalsIgnoreCase(android.net.Uri.parse(page).getHost()))return;
                attempted=true;
                try(InputStream in=getAssets().open("login.js");java.util.Scanner scanner=new java.util.Scanner(in,"UTF-8")){
                    scanner.useDelimiter("\\A");if(scanner.hasNext())v.evaluateJavascript(scanner.next(),null);
                }catch(IOException ignored){}
            }
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return !"https".equals(r.getUrl().getScheme());}
        });
        sitePanel.addView(siteView,new android.widget.LinearLayout.LayoutParams(-1,0,1));
        addContentView(sitePanel,new android.view.ViewGroup.LayoutParams(-1,-1));sitePanel.requestApplyInsets();
        siteView.loadUrl(url);
    }
    void closeSite(){closeSite(true);}
    void closeSite(boolean notify){
        if(sitePanel==null)return;
        ((android.view.ViewGroup)sitePanel.getParent()).removeView(sitePanel);
        sitePanel.removeView(siteView);siteView.destroy();sitePanel=null;siteView=null;
        android.webkit.CookieManager.getInstance().flush();
        if(notify)web.evaluateJavascript("siteClosed()",null);
    }
    @Override public boolean dispatchKeyEvent(android.view.KeyEvent event){
        if(volumeKeysReading&&sitePanel==null){
            int code=event.getKeyCode();
            if(code==android.view.KeyEvent.KEYCODE_VOLUME_UP||code==android.view.KeyEvent.KEYCODE_VOLUME_DOWN){
                if(event.getAction()==android.view.KeyEvent.ACTION_DOWN){
                    int delta=code==android.view.KeyEvent.KEYCODE_VOLUME_UP?-1:1;
                    web.evaluateJavascript("typeof handleVolumeKey==='function'&&handleVolumeKey("+delta+")",null);
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }
    @Override public void onBackPressed(){if(accountLinking)return;if(sitePanel!=null){if(siteView.canGoBack())siteView.goBack();else closeSite();}else web.evaluateJavascript("back()",null);}
    @Override public void onDestroy(){
        if(siteView!=null)siteView.destroy();
        if(queueOwner==this){
            if(web.getParent() instanceof android.view.ViewGroup)((android.view.ViewGroup)web.getParent()).removeView(web);
        }else disposeReader();
        super.onDestroy();
    }
}
