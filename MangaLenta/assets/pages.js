'use strict';
function start(i,snap=null,opening=null){
  releaseOffline();
  if(selected.s.siteReader||(selected.t.webReader&&!selected.tryInternal)){
    const {s,t,rows}=selected,c=rows[i];
    return openChapterSite(s,t,c,()=>{
      mark={s:s.name,id:t.id,title:t.title,c:c.id,n:c.n,v:c.v,label:c.label,page:0,fraction:0,seriesKey:snap?.seriesKey||searchSeriesKey(),total:rows.length,web:true};
      remember(mark);
    });
  }
  stopAutoScroll();resetScrollZoom();
  // Авторежим: манхва и маньхуа — лента, остальное — книга; форма страниц уточнит в appendChapter
  const sKey=selected.seriesKey||normalizeTitle(titleName(selected.t));
  chapterReader.setTitleKey(sKey);
  const format=publication(null,selected.t.format||profileFor(selected.t).format||knownTitle(selected.t.title)?.format).format;
  chapterReader.setAuto(format==='манхва'||format==='маньхуа'?'scroll':'book');chapterReader.readSettings();autoShapeChecked=false;
  cancelWarm();session++;next=i;busy=false;blocked=false;show('reader');$('strip').replaceChildren();chapterReader.reset();
  if($('readerSourceBtn')){$('readerSourceBtn').textContent=selected.s.name+' ▾';$('readerSourceBtn').onclick=()=>openSourceSwitcher('reader');}
  if($('autoScrollToggle'))$('autoScrollToggle').hidden=chapterReader.active;
  syncAutoScrollUi();
  if(!vault.getItem('gestureHelpV2')){
    const label={double:'двойное касание',tap:'одно касание',hold:'удержание'};
    showReaderToast('Панели · '+label[chapterReader.settings.panelGesture]+' в центре');
    store('gestureHelpV2','1');
  }
  setCurrent(i);
  $('reading').textContent=titleName(selected.t);$('more').hidden=false;return appendChapter(snap,opening);
}
function siteClosed(){
  syncFoldCover();
  const retry=returnFromSite;
  returnFromSite=null;siteTitle=null;
  if(retry)retry();
  if(screen==='home'&&!$('welcome').hidden)renderHomeReading();
  if(screen==='updates')renderChapterUpdates();
}
function siteTitleCard(){
  if(siteTitle)openTitleCard(siteTitle);
}
function showTitleSite(url,t,login=false){
  if(t&&App.openTitleSite){siteTitle=t;App.openTitleSite(url,login);}
  else if(login&&App.openLogin)App.openLogin(url);
  else App.openSite(url);
}
function openAccessSite(s,t,c,gate,retry){
  const page=c?chapterSiteUrl(s,t,c):t?publicTitle(s,t):null;
  if(s.externalBrowser){App.openBrowser((gate&&t&&publicTitle(s,t))||page||s.ref);return;}
  const age=gate==='age';
  let url=page||(s===re?'https://recomics.org/':s.ref);
  if(!age&&s===shi)url=s.ref+'/login/?next='+enc(new URL(url).pathname);
  if(!age&&s===desu)url=s.ref+'/login/';
  if(!age&&s.name==='ReadManga')url='https://3.grouple.co/internal/auth/login?siteId=1';
  returnFromSite=retry;
  showTitleSite(workingUrl(url),t,Boolean(gate&&!age));
}
function accessButton(s,t,c,gate,retry){
  const label=s.externalBrowser?'Открыть в браузере':gate==='age'?'Подтвердить 18+':'Залогиниться';
  return action(label,()=>openAccessSite(s,t,c,gate,retry),'siteLogin');
}
function chapterSiteUrl(s,t,c){
  if(s===lib)return publicTitle(s,t);
  if(s===re)return 'https://recomics.org/manga/'+enc(t.id)+'/'+enc(c.id)+'?page=1';
  return s.chapterUrl?.(c)||abs(c.id);
}
async function openChapterSite(s,t,c,onOpen){
  const url=chapterSiteUrl(s,t,c);
  if(s.externalBrowser&&url){App.openBrowser(url);return;}
  const request=++siteOpenSequence,navigation=navigationVersion;
  const active=()=>request===siteOpenSequence&&navigation===navigationVersion;
  try{
    if(!url)throw Error('Адрес главы отсутствует');
    const page=await checkedSitePage(url,s.ref);
    if(!active())return;
    onOpen();
    showTitleSite(page.finalUrl,t);
    syncFoldCover({s,t});
  }catch(e){
    if(!active())return;
    const reason=/HTTP 404\b/.test(e.message)?'Сайт не нашёл эту главу.':message(e);
    openInfo(c.label+' · '+s.name,body=>{
      body.append(text('p',reason,'note'));
      if(e.access&&e.access!=='rights')body.append(accessButton(s,t,c,e.access,()=>openChapterSite(s,t,c,onOpen)));
    });
  }
}
function chapterSiteButton(s,t,c,retry){
  const token=session;
  const label='Открыть '+(s===lib?'произведение':'главу')+(s.externalBrowser?' в браузере':' на сайте')+' · '+s.name;
  return action(label,()=>openChapterSite(s,t,c,()=>{
    returnFromSite=usesGroupReader(s.name)?null:()=>{if(session===token&&screen==='reader')retry();};
  }));
}
async function probeChapter(source,c){
  const pages=await source.pages(c);
  if(!pages.length)throw Error('Страницы не найдены');
  const ref=c.readerRef||workingUrl(source===lib?lib.ref:(/^https:/.test(c.id)?c.id:source.ref));
  for(let i=0;i<Math.min(2,pages.length);i++){
    try{await request(pages[i],ref,'image-check');return {page:i+1};}
    catch(e){if(source.mihonKey)markMihonLogin(e);if(e.access||i+1===Math.min(2,pages.length))throw e;}
  }
}
function transient(e){
  return !e.access&&(e.mirrorsDown||/timeout|timed out|waiting|connect|socket|unknownhost|network|ioexception|reset|broken pipe|unexpected end|ошибка сети|подключ|время ожидания|HTTP (?:408|429|5\d\d)/i.test(String(e.message||e)));
}
async function chapterPages(source,c,token){
  for(let attempt=0;token===session;attempt++){
    try{return await source.pages(c);}catch(e){
      if(!transient(e)||attempt>=2)throw e;
      await pause(900*2**attempt);
    }
  }
  return [];
}
function cancelWarm(){
  if(warm?.img)warm.img.removeAttribute('src');
  warm=null;
}
function readerImageUrl(c,page,source){
  const ref=c.readerRef||workingUrl(source===lib?lib.ref:(/^https:/.test(c.id)?c.id:source.ref));
  return '/page?u='+enc(page)+'&ref='+enc(ref);
}
function warmNext(){
  if(selected?.s.offline||warm||screen!=='reader'||busy||blocked||!selected?.rows[next])return;
  const token=session,c=selected.rows[next],source=selected.s;
  const job={token,c};warm=job;
  job.pages=source.pages(c).then(pages=>{
    if(warm===job&&token===session&&pages.length){
      job.img=new Image();job.img.src=readerImageUrl(c,pages[0],source)+'&try=0';
    }
    return pages;
  }).catch(()=>null);
}
async function appendChapter(snap=null,opening=null){
  if(screen!=='reader'||busy||blocked||next>=selected.rows.length)return;
  const token=session,c=selected.rows[next],{s,t}=selected;busy=true;
  $('strip').querySelector('[data-chapter-fallback]')?.remove();
  const more=$('more');more.classList.remove('error');more.textContent='Загружаем '+c.label.toLowerCase().replace(/^глава/,'главу')+'…';
  delete more.dataset.networkRetry;
  try{
    const job=warm?.token===token&&warm.c===c?warm:null;
    const ready=job?await job.pages:null;
    if(token!==session)return;
    const pages=opening?.pages||((ready?.length)?ready:await chapterPages(s,c,token));if(token!==session)return;
    if(!pages.length)throw Error('Нет доступных страниц');
    const divider=text('div',c.label,'divider');divider.dataset.i=next;$('strip').append(divider);
    const failedPages=new Set();
    const retryAll=action('Повторить загрузку страниц',()=>{
      for(const retry of [...failedPages])retry();
    },'retryPages');
    retryAll.hidden=true;divider.after(retryAll);
    const first=snap?(snap.progressRatio!=null?Math.min(pages.length-1,Math.floor(snap.progressRatio*pages.length)):Math.max(0,Math.min(snap.page||0,pages.length-1))):0;
    const boxes=[];
    const imageAt=performance.now();
    if(opening?.report)opening.report.pages=Math.round(imageAt-opening.report.started);
    for(let i=0;i<pages.length;i++){
      const box=text('div','','page');box.dataset.i=next;box.dataset.page=i;
      const img=new Image();img.className='pageImage';img.loading=i===first?'eager':'lazy';img.alt=c.label+', страница '+(i+1);
      const url=s.offline?'':readerImageUrl(c,pages[i],s);
      let attempt=0;
      box.loadPage=()=>{
        if(chapterReader.active)img.loading='eager';
        if(!attempt)load();
      };
      box.unloadPage=()=>{
        if(!box.classList.contains('loaded'))return;
        if(!chapterReader.active&&box.offsetHeight>40)box.style.minHeight=box.offsetHeight+'px';
        if(offlineUrls.delete(img.src))URL.revokeObjectURL(img.src);
        img.onload=img.onerror=null;img.removeAttribute('src');attempt=0;
        box.classList.remove('loaded');box.dataset.sleeping='1';
      };
      function load(){
        delete box.dataset.sleeping;
        box.replaceChildren(img);img.onload=()=>{
          box.style.minHeight='';box.classList.add('loaded');
          if(img.naturalWidth>img.naturalHeight)box.classList.add('widePage');
          if(chapterReader.settings.fill==='smart')window.applySmartCropToImage?.(img,true);
          // Вебтун режут на длинные полосы: в «Авто» такая глава читается лентой, даже если формат неизвестен
          if(!autoShapeChecked&&token===session&&chapterReader.settings.mode==='auto'&&img.naturalHeight>img.naturalWidth*2.2){
            autoShapeChecked=true;if(chapterReader.setAuto('scroll')&&screen==='reader')changeReaderSettings();
          }
          if(chapterReader.current?.dataset.i===box.dataset.i)chapterReader.imageChanged();
          if(snap&&i===first&&token===session){
            if(opening?.report){
              const r=opening.report,now=performance.now();
              r.image=Math.round(now-imageAt);r.total=Math.round(now-r.started);
              vault.setItem('lastOpenTime',JSON.stringify(r));
            }
          }
          queueSave();
        };
        img.onerror=async()=>{
          if(token!==session)return;
          box.classList.remove('loaded');
          const reason=s.offline?'Глава повреждена. Скачайте заново':App.imageError?.(pages[i])||'ошибка сети';
          if(attempt<=3&&transient(reason)){
            await pause(800*2**(attempt-1));
            if(token===session&&box.isConnected)load();
            return;
          }
          failedPages.add(retryPage);retryAll.hidden=false;
          retryAll.textContent='Повторить загрузку страниц · '+failedPages.size;
          const retry=action('Страница '+(i+1)+' · Повторить',retryPage,'pageRetry');
          if(!divider.querySelector('.otherEdition'))divider.append(otherEdition(c));
          if(usesGroupReader(s.name)&&!divider.querySelector('.siteFallback')){
            const site=chapterSiteButton(s,t,c,retryPage);site.classList.add('siteFallback');divider.append(text('p','Страница '+(i+1)+' · '+message(reason),'note'),site);
          }
          if(transient(reason))retry.dataset.networkRetry='1';
          const details=text('p',message(reason),'pageError');details.setAttribute('role','status');
          box.replaceChildren(details,retry,reportButton(s,t,c,i+1,'Загрузка изображения',reason));
          const alternatives=text('div','','pageAlternatives');
          alternatives.append(otherEdition(c),chapterSiteButton(s,t,c,retryPage));box.append(alternatives);
        };
        if(s.offline){attempt++;offlinePage(offlineKey(s,t,c),i,img,token);}
        else img.src=url+'&try='+attempt++;
      }
      function retryPage(){
        failedPages.delete(retryPage);retryAll.hidden=!failedPages.size;
        retryAll.textContent='Повторить загрузку страниц · '+failedPages.size;
        attempt=0;load();
      }
      strip.append(box);boxes.push(box);
      if(!chapterReader.active)box.loadPage();
    }
    if(chapterReader.active){
      if(!chapterReader.current)chapterReader.useChapter(boxes,first);
    }
    else{
      const snapFrac=snap?.progressRatio!=null?(snap.progressRatio*pages.length)-first:(snap?.fraction||0);
      if(snap)restoreAnchor(boxes[first],Math.max(0,Math.min(0.95,snapFrac)),token);
      pruneScrollChapters();
    }
    if(job&&warm===job)warm=null;
    next++;
    if(!s.offline&&selected.rows[next]&&vault.getItem('autoDownload')==='true')enqueueChapter(s,t,selected.rows[next]).catch(storageWarning);
    more.hidden=next>=selected.rows.length;more.textContent='Следующая глава';
  }catch(e){if(token===session){
    if(e.siteReader){
      blocked=true;more.hidden=true;
      const options=text('div','');options.dataset.chapterFallback='1';
      options.append(text('p',c.label+' · Читать на сайте','note onSite'),chapterSiteButton(s,t,c,()=>{}));
      options.append(reportButton(s,t,c,null,'Список страниц',e),otherEdition(c));$('strip').append(options);return;
    }
    blocked=true;if(transient(e))more.dataset.networkRetry='1';
    more.classList.add('error');more.textContent=s.name+' · '+c.label+' · '+message(e)+' · Повторить';
    const b=s.externalBrowser&&e.access&&e.access!=='rights'?accessButton(s,t,c,e.access):
      chapterSiteButton(s,t,c,()=>{blocked=false;appendChapter(snap);});
    const options=text('div','');options.dataset.chapterFallback='1';
    if(!s.externalBrowser&&e.access!=='rights')options.append(accessButton(s,t,c,e.access,()=>{if(session===token){blocked=false;appendChapter(snap);}}));
    const alternate=otherEdition(c);
    options.append(b,reportButton(s,t,c,null,'Список страниц',e),alternate);$('strip').append(options);
    if(transient(e)&&!s.offline&&navigator.onLine)alternate.querySelector('button')?.click();
  }}
  finally{if(token===session){busy=false;requestAnimationFrame(checkNext);}}
}
function checkNext(){
  if(screen!=='reader'||chapterReader.active||busy||blocked||$('more').hidden)return;
  const distance=$('more').getBoundingClientRect().top-innerHeight;
  if(distance<=650)appendChapter();
  else if(distance<=Math.max(1200,innerHeight*2))warmNext();
}
function queueSave(){clearTimeout(timer);timer=setTimeout(save,140);}
function scrollPage(){
  const y=readerTop();
  let node=document.elementFromPoint(innerWidth/2,y)?.closest('.page');
  if(!node){
    const bottom=$('chapterBar').getBoundingClientRect().top||innerHeight;
    node=Array.from($('strip').querySelectorAll('.page.loaded')).find(page=>{
      const r=page.getBoundingClientRect();return r.bottom>y&&r.top<bottom;
    });
  }
  return node;
}
