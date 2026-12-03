package ru.lenta.reader;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.*;
import android.net.http.HttpResponseCache;
import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import java.util.*;
import org.json.JSONObject;

public class Reader extends Activity {
    static final String ORIGIN="https://reader.invalid/";
    static final String SENKURO_API="https://api.senkuro.com/graphql";
    final ExecutorService workers=Executors.newFixedThreadPool(6);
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
                return "https".equals(uri.getScheme()) && host!=null && host.matches("(?i)(?:[a-z0-9-]+\\.)*(?:selfmanga\\.live|readmanga\\.live|mintmanga\\.one|desu\\.uno|desu\\.me|readmanga\\.me|lib\\.social|remanga\\.org|recomics\\.org|mangalib\\.me|mangalib\\.org|cdnlibs\\.org|mangapoisk\\.me|mangatl\\.app|acomics\\.ru|mangolite\\.org|manga-shi\\.org)");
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
            public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                try {
                    if(!r.getUrl().toString().startsWith(ORIGIN))throw new IOException();
                    String p=r.getUrl().getPath();
                    if("/page".equals(p)){
                        HttpURLConnection c=connect(r.getUrl().getQueryParameter("u"),r.getUrl().getQueryParameter("ref"),"");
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
                    if(!p.matches("/(index\\.html|ui\\.js|reader\\.js|sources\\.js|style\\.css|reader\\.css)"))throw new IOException();
                    return new WebResourceResponse(p.endsWith("js")?"application/javascript":p.endsWith("css")?"text/css":"text/html","utf-8",getAssets().open(p.substring(1)));
                }catch(Exception ex){
                    String target=r.getUrl().getQueryParameter("u");
                    if(target!=null)imageErrors.put(target,ex.getMessage()==null?"Ошибка сети":ex.getMessage());
                    return new WebResourceResponse("text/plain","utf-8",502,"Unavailable",Collections.singletonMap("Cache-Control","no-store"),new ByteArrayInputStream(new byte[0]));
                }
            }
        });
        web.loadUrl(ORIGIN+"index.html");
    }
    static class HttpFailure extends IOException{
        final String detail;
        HttpFailure(int code,String detail){super("HTTP "+code);this.detail=detail;}
    }
    HttpURLConnection connect(String target,String ref,String site)throws IOException{
        return connect(target,ref,site,null);
    }
    HttpURLConnection connect(String target,String ref,String site,byte[] payload)throws IOException{
        URL url=new URL(target);
        for(int hop=0;hop<5;hop++){
            if(!"https".equals(url.getProtocol())||url.getUserInfo()!=null||(url.getPort()!=-1&&url.getPort()!=443))throw new IOException("Неподдерживаемый адрес");
            for(InetAddress a:InetAddress.getAllByName(url.getHost()))
                if(a.isAnyLocalAddress()||a.isLoopbackAddress()||a.isLinkLocalAddress()||a.isSiteLocalAddress()||a.isMulticastAddress())throw new IOException("Локальный адрес");
            HttpURLConnection c=(HttpURLConnection)url.openConnection();
            c.setInstanceFollowRedirects(false); c.setConnectTimeout(7000); c.setReadTimeout(11000);
            c.setRequestProperty("User-Agent","Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36");
            if(ref!=null&&ref.startsWith("https://"))c.setRequestProperty("Referer",ref);
            if("1".equals(site))c.setRequestProperty("Site-Id",site);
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
            if(payload==null&&code>=300&&code<400&&c.getHeaderField("Location")!=null){url=new URL(url,c.getHeaderField("Location"));c.disconnect();continue;}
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
        @JavascriptInterface public void openSite(String address){openSiteView(address,false);}
        @JavascriptInterface public void openLogin(String address){openSiteView(address,true);}
        private void openSiteView(String address,boolean login){
            android.net.Uri uri=android.net.Uri.parse(address);
            if(!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getUserInfo()!=null)return;
            runOnUiThread(()->showSite(uri.toString(),login));
        }
        @JavascriptInterface public String imageError(String target){return imageErrors.get(target);}
        @JavascriptInterface public void fetch(int id,String url,String ref,String site){
            fetchResponse(id,url,ref,site,null);
        }
        @JavascriptInterface public void fetchSenkuro(int id,String body){
            if(body==null||body.length()>4096)return;
            fetchResponse(id,SENKURO_API,"https://senkuro.com/","",body.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }
        private void fetchResponse(int id,String url,String ref,String site,byte[] payload){
            workers.execute(()->{
                String body="",resolved="",error="";
                try{
                    HttpURLConnection c=connect(url,ref,site,payload);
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
                final String content=body, location=resolved, failure=error;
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
            });
        }
        @JavascriptInterface public void installRelease(String url,String digest,int size){
            runOnUiThread(()->downloadRelease(url,digest,size));
        }
        @JavascriptInterface public void openSupport(){
            runOnUiThread(()->{
                android.net.Uri url=android.net.Uri.parse("https://www.donationalerts.com/r/gamelife_ow");
                try{startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,url));}
                catch(android.content.ActivityNotFoundException e){showSite(url.toString(),false);}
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

    void showSite(String url,boolean login){
        if(sitePanel!=null)return;
        sitePanel=new android.widget.LinearLayout(this);
        sitePanel.setOrientation(android.widget.LinearLayout.VERTICAL);
        sitePanel.setBackgroundColor(darkTheme?0xff151518:0xfffafafa);
        sitePanel.setOnApplyWindowInsetsListener((v,i)->{v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
        android.widget.LinearLayout bar=new android.widget.LinearLayout(this);
        bar.setPadding(dp(12),dp(6),dp(12),dp(8));
        android.widget.Button home=siteAction("На главную",false);
        home.setOnClickListener(v->{closeSite(false);web.evaluateJavascript("goHome()",null);});
        android.widget.Button back=siteAction(login?"Готово":"Вернуться",true);
        back.setOnClickListener(v->closeSite());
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
    @Override public void onBackPressed(){if(sitePanel!=null){if(siteView.canGoBack())siteView.goBack();else closeSite();}else web.evaluateJavascript("back()",null);}
    @Override public void onDestroy(){workers.shutdownNow();web.destroy();super.onDestroy();}
}
