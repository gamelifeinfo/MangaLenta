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
    public void onCreate(Bundle state) {
        super.onCreate(state);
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
        try { if(HttpResponseCache.getInstalled()==null) HttpResponseCache.install(new File(getCacheDir(),"network"),80L*1024*1024); }
        catch(IOException ignored){}
        web=new WebView(this);
        android.widget.FrameLayout host=new android.widget.FrameLayout(this);
        host.addView(web);
        host.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i.consumeSystemWindowInsets();
        });
        setContentView(host);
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
                        if(target!=null&&target.startsWith(MihonExtensionHost.IMAGE_PREFIX))return extensionImage(target);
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
                    if(!p.matches("/(index\\.html|ui\\.js|reader\\.js|sources\\.js|extensions\\.js|style\\.css|reader\\.css)"))throw new IOException();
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
            c.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36");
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

    public class Bridge{
        @JavascriptInterface public boolean isLibSignedIn(String site){LibSession account=libSession(site);return account!=null&&account.isSignedIn();}
        @JavascriptInterface public void manageLibAccount(String site){LibSession account=libSession(site);if(account!=null)runOnUiThread(()->showLibAccount(account));}
        @JavascriptInterface public boolean isYomihaSignedIn(){return yomihaSession.isSignedIn();}
        @JavascriptInterface public void manageYomihaAccount(){runOnUiThread(()->showYomihaAccount());}
        @JavascriptInterface public void readingMode(boolean hide){
            runOnUiThread(()->{
                android.view.View decor=getWindow().getDecorView();
                int flags=android.view.View.SYSTEM_UI_FLAG_FULLSCREEN|android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
                decor.setSystemUiVisibility(hide?decor.getSystemUiVisibility()|flags:decor.getSystemUiVisibility()&~flags);
            });
        }
        @JavascriptInterface public void theme(boolean dark){
            runOnUiThread(()->{
                android.view.View decor=getWindow().getDecorView();
                int flags=android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                decor.setSystemUiVisibility(dark?decor.getSystemUiVisibility()&~flags:decor.getSystemUiVisibility()|flags);
                darkTheme=dark;
                int color=android.graphics.Color.parseColor(dark?"#151518":"#fafafa");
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
            if(url!=null&&url.startsWith(MihonExtensionHost.IMAGE_PREFIX)){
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
            if(body==null||body.length()>4096)return;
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
                            if(size==0||!((mime!=null&&mime.startsWith("image/"))||(detected!=null&&detected.startsWith("image/"))))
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
                if(isDestroyed())return;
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
        @JavascriptInterface public void closeApp(){runOnUiThread(()->finish());}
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
        button.setTextColor(primary?(darkTheme?0xff26171b:0xffffffff):(darkTheme?0xfff2f2f4:0xff19191d));
        android.graphics.drawable.GradientDrawable shape=new android.graphics.drawable.GradientDrawable();
        shape.setColor(primary?(darkTheme?0xffffa3af:0xff9a3442):(darkTheme?0xff27272d:0xfff1f1f3));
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
        sitePanel.setBackgroundColor(darkTheme?0xff151518:0xfffafafa);
        sitePanel.setOnApplyWindowInsetsListener((v,i)->{v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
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
        ((android.view.ViewGroup)sitePanel.getParent()).removeView(sitePanel);
        sitePanel.removeView(siteView);siteView.destroy();sitePanel=null;siteView=null;
        android.webkit.CookieManager.getInstance().flush();
        if(notify)web.evaluateJavascript("siteClosed()",null);
    }
    @Override public void onBackPressed(){if(accountLinking)return;if(sitePanel!=null){if(siteView.canGoBack())siteView.goBack();else closeSite();}else web.evaluateJavascript("back()",null);}
    @Override public void onDestroy(){workers.shutdownNow();extensionWorkers.shutdownNow();web.destroy();super.onDestroy();}
}
