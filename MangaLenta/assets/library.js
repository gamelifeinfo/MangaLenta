'use strict';
function configureChapters(s,t,rows){
  $('downloadPick').hidden=!!(s.offline||s.siteReader||t.webReader||!rows.length);
  const teams=[...new Set(rows.map(c=>c.team).filter(Boolean))];
  const field=$('teamSelect'),key=JSON.stringify([s.name,t.id]);
  const choices=JSON.parse(vault.getItem('teamChoices')||'{}');
  field.replaceChildren(new Option('Все переводы',''),...teams.map(v=>new Option(v,v)));
  field.hidden=teams.length<2;
  field.value=teams.includes(choices[key])?choices[key]:'';
  field.onchange=()=>{choices[key]=field.value;store('teamChoices',JSON.stringify(choices));renderChapterRows(s,t,rows);};
}
function syncRequest(url,user,password,data='',tag=''){
  return new Promise((resolve,reject)=>{
    const id=++seq;
    pending.set(id,{chunks:[],resolve,reject,timer:setTimeout(()=>{pending.delete(id);reject(Error('Таймаут'));},60000)});
    App.syncFile(id,url,user,password,data,tag);
  });
}
function syncDialog(){
  openInfo('Синхронизация WebDAV',body=>{
    const fields=['https://сервер/папка/library.json','Логин','Пароль приложения'].map((placeholder,i)=>{
      const input=document.createElement('input');input.placeholder=placeholder;input.type=['url','text','password'][i];input.autocomplete='off';body.append(input);return input;
    });
    const status=text('p','Объединит историю, полки, настройки, подписки и репозитории с файлом на сервере. Пароль не сохраняется.','note');
    const sync=action('Объединить и отправить',async()=>{
      sync.disabled=true;status.textContent='Проверяем файл…';
      try{
        const args=fields.map(f=>f.value);fields[2].value='';
        const result=await syncRequest(...args);
        const merged=result.url==='*'?snapshot():mergeBackup(snapshot(),JSON.parse(result.body));
        const payload=JSON.stringify(merged);
        if(new Blob([payload]).size>8388608)throw Error('Копия больше 8 МБ');
        await syncRequest(...args,payload,result.url);
        restoreLibrary(merged);location.reload();
      }catch(e){status.textContent=e.message;sync.disabled=false;}
    });
    body.append(status,sync);
  });
}
function dailySnapshot(){
  if(!nativeStorage)return;
  const prev=JSON.parse(vault.getItem('snapshot')||'null');
  if((library.length||savedTitles.length||followed.length)&&(!prev||Date.now()-Date.parse(prev.exportedAt)>86400000))
    store('snapshot',JSON.stringify(snapshot()));
}
dailySnapshot();
const readStats=JSON.parse(vault.getItem('readingStats')||'{}');
setInterval(()=>{
  if(screen!=='reader'||document.hidden||!strip.querySelector('.loaded'))return;
  const day=new Date().toLocaleDateString('sv-SE');
  readStats[day]=(readStats[day]||0)+15;store('readingStats',JSON.stringify(readStats));dailySnapshot();
},15000);
$('libraryTools').onclick=()=>openInfo('Библиотека',body=>{
  body.append(text('p',library.length+' произведений · '+library.reduce((n,r)=>n+r.chapters.length,0)+' открытых глав'));
  body.append(text('p',Object.keys(readStats).length+' дней · '+Math.floor(Object.values(readStats).reduce((a,b)=>a+b,0)/60)+' мин в читалке'));
  body.append(action('Синхронизация WebDAV',syncDialog));
  for(const k of ['snapshot','beforeImport']){
    const data=JSON.parse(vault.getItem(k)||'null');
    if(data)body.append(action((k==='snapshot'?'Дополнить из автокопии':'Дополнить из копии до импорта')+' · '+new Date(data.exportedAt).toLocaleString('ru'),()=>{restoreLibrary(data);location.reload();}));
  }
  const interval=document.createElement('select');
  for(const n of [1,2,4,8,12,24])interval.add(new Option('Каждые '+n+' ч',n));
  interval.value=vault.getItem('checkHours')||'4';
  interval.onchange=()=>{App.scheduleChecks(+interval.value);store('checkHours',interval.value);};
  body.append(text('p','Фоновая проверка Mihon'),interval);
  for(const f of followed)body.append(text('p',f.title+' · '+(chapterUpdateErrors.get(f)||(f.checkedAt?new Date(f.checkedAt).toLocaleString('ru'):'Ожидает проверки')),'note'));
  for(const raw of [window.App?.lastChecks?.(),window.App?.mihonChecks?.()]){
    const log=JSON.parse(raw||'null');if(!log||!log.rows.length)continue;
    body.append(text('p','Фоновая проверка · '+new Date(log.time).toLocaleString('ru')));
    for(const row of log.rows)body.append(text('p',row.title+(row.failed?' · Ошибка':' · Проверено'),'note'));
  }
  body.append(action('Очистить кеш обложек',e=>{
    for(const k of Object.keys(localStorage))if(k.startsWith('thumb:'))localStorage.removeItem(k);
    window.caches?.delete(coverCacheName).catch(()=>{});
    e.currentTarget.textContent='Кеш обложек очищен';
  }));
});


matchMedia('(min-width: 600px)').addEventListener('change',e=>{
  const snap=screen==='reader'&&mark&&mark.s===selected?.s.name&&mark.id===selected.t.id?{...mark}:null;
  const wasBook=chapterReader.active;
  chapterReader.wideScreen=e.matches;
  if(screen==='reader'&&selected){
    const idx=selected.rows.findIndex(c=>c.id===snap?.c);
    const mode=chapterReader.active;
    if(mode===wasBook){if(mode)chapterReader.render();return;}
    start(idx>=0?idx:currentIndex,idx>=0?snap:null);
  }
});

async function openOffline(book){
  const source={name:book.source,offline:true,ref:'',pages:async c=>Array.from({length:c.offlineCount},(_,i)=>i)};
  const prev=latestReading(book.t);
  const rows=(await offlineTx('readonly',books=>books.getAll()))
    .filter(b=>b.source===book.source&&b.t.id===book.t.id)
    .map(b=>({...b.c,offlineCount:b.count}))
    .sort((a,b)=>Number(a.v||0)-Number(b.v||0)||Number(a.n)-Number(b.n));
  const index=rows.findIndex(c=>c.id===book.c.id);
  if(index<0)return;
  details(source,book.t,rows);
  start(index,prev?.c===book.c.id&&prev?.s===book.source?prev:null);
}

// Resolve the selected series again, so the widget uses the newest saved page.
function openReadingWidget(target,key=''){
  document.querySelectorAll('dialog[open]').forEach(d=>d.close());
  if(target===3){$('updatesToggle').click();return true;}
  if(target===2){$('savedToggle').click();return true;}
  if(screen==='reader'&&(!key||latestWidgetRows().find(r=>r.key===key)?.snap===mark))return true;
  goHome();
  const version=navigationVersion;
  Promise.race([mihonReady.catch(()=>{}),pause(1500)]).then(()=>{
    if(navigationVersion!==version)return;
    const row=key?library.find(r=>r.key===key):latestWidgetRows()[0];
    if(!row){$('savedToggle').click();return;}
    openRecentSnap(row.snap,viewed.find(v=>v.key===row.snap.seriesKey||v.key===row.key)||row.snap);
  });
  return true;
}
function latestWidgetRows(){
  return library.filter(r=>r?.snap?.title&&r.snap.c).sort((a,b)=>(b.time||0)-(a.time||0)).slice(0,10);
}
if(window.App?.updateWidget){
  const covers=new Map();
  let timer,last='';
  function thumbnail(url,t){
    if(!url)return '';
    if(covers.has(url))return covers.get(url);
    covers.set(url,'');
    const img=new Image();
    img.onload=()=>{
      if(!covers.has(url))return;
      try{
        const canvas=document.createElement('canvas');canvas.width=420;canvas.height=588;
        const ctx=canvas.getContext('2d'),scale=Math.max(420/img.width,588/img.height);ctx.imageSmoothingQuality="high";
        ctx.drawImage(img,(420-img.width*scale)/2,(588-img.height*scale)/2,img.width*scale,img.height*scale);
        let data;
        for(const q of [.94,.87,.78,.65,.5]){
          data=canvas.toDataURL('image/webp',q).split(',')[1];
          if(data.length<110000)break;
        }
        if(data.length<110000)covers.set(url,data);
        window.scheduleReadingWidget();
      }catch{}
    };
    (originalCover(t)===url||url.startsWith("data:")?ensureThumbnail(t):loadPoster(url)).then(src=>{
      const use=src||localCover(t);
      if(use&&covers.has(url))img.src=use;
    });
    return '';
  }
  function syncWidget(){
    clearTimeout(timer);
    const count=followed.reduce((n,f)=>n+f.unread.length,0);
    const dark=document.documentElement.dataset.theme==='dark';
    const used=new Set();
    const rows=latestWidgetRows().map(({key,snap})=>{
      const t=viewed.find(v=>v.key===snap.seriesKey||v.key===key)||snap;
      const url=originalCover(t)||originalCover(snap)||localCover(t)||localCover(snap)||'';
      used.add(url);
      const meta=[readableChapter(snap),!snap.web&&Number.isInteger(snap.page)?'Стр. '+(snap.page+1):''].filter(Boolean).join(' · ');
      return {key,title:String(snap.title).slice(0,300),meta:meta.slice(0,180),cover:thumbnail(url,t)};
    });
    for(const url of covers.keys())if(!used.has(url))covers.delete(url);
    const value=JSON.stringify(rows),signature=value+count+dark;
    if(last!==signature){App.updateWidget(value,count,dark);last=signature;}
  }
  window.scheduleReadingWidget=()=>{clearTimeout(timer);timer=setTimeout(syncWidget,500);};
  $('widgetPreview').hidden=false;
  $('widgetPreview').onclick=()=>{syncWidget();App.showWidgetPreview();};
  document.addEventListener('visibilitychange',syncWidget);
  syncWidget();
}
