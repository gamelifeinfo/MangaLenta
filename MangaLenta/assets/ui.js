'use strict';
let navigationVersion=0;
const $=id=>document.getElementById(id);
// История, закладки и место чтения: при переполнении хранилища выкидываем превью обложек (их можно скачать заново)
// и пишем ещё раз — иначе прогресс чтения молча перестаёт сохраняться
function store(key,value){
  try{localStorage.setItem(key,value);}
  catch{for(const k of Object.keys(localStorage))if(k.startsWith('thumb:'))localStorage.removeItem(k);try{localStorage.setItem(key,value);}catch{}}
}
function setTheme(dark){
  document.documentElement.dataset.theme=dark?'dark':'light';
  $('themeGlyph').textContent=dark?'☀':'☾';$('themeLabel').textContent=dark?'Светлая тема':'Тёмная тема';
  $('theme').setAttribute('aria-label',dark?'Включить светлую тему':'Включить тёмную тему');
  window.App?.theme?.(dark);
}
const preference=localStorage.getItem('theme');
setTheme(preference?preference==='dark':true);
$('theme').onclick=()=>{const dark=document.documentElement.dataset.theme!=='dark';setTheme(dark);localStorage.setItem('theme',dark?'dark':'light');closeMenu(true);};
let savedTitles=[];
try{const data=JSON.parse(localStorage.getItem('savedTitles')||'[]');if(Array.isArray(data))savedTitles=data.filter(v=>v&&typeof v.title==='string');}catch{}
function savedIndex(t){
  const names=new Set(titles(t).map(normalizeTitle));
  return savedTitles.findIndex(item=>titles(item).some(n=>names.has(normalizeTitle(n))));
}
const thumbnailJobs=new WeakMap();
function ensureThumbnail(t){
  const guideIndex=guideLookup(titles(t).map(normalizeTitle));
  if(guideIndex>=0)return Promise.resolve($('guidePosters').content.children[guideIndex].src);
  if(thumbnailJobs.has(t))return thumbnailJobs.get(t);
  const key='thumb:'+normalizeTitle(t.title);
  const cached=localStorage.getItem(key);
  if(cached)return Promise.resolve(cached);
  const job=(async()=>{
    const tried=new Set();
    async function fetchThumb(url){
      if(!url?.startsWith('/page?')||tried.has(url))return null;
      tried.add(url);
      const img=new Image();img.src=url;
      try{
        await img.decode();
        const canvas=document.createElement('canvas');canvas.width=84;canvas.height=118;
        const scale=Math.max(84/img.naturalWidth,118/img.naturalHeight);
        const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
        canvas.getContext('2d').drawImage(img,(84-w)/2,(118-h)/2,w,h);
        const data=canvas.toDataURL('image/jpeg',0.77);
        try{localStorage.setItem(key,data);}catch{}
        if(savedTitles.includes(t)){
          t.cover=url;store('savedTitles',JSON.stringify(savedTitles));
        }
        return data;
      }catch{return null;}
    }
    let image=await fetchThumb(t.cover);
    if(image)return image;
    const names=titles(t).map(normalizeTitle);
    for(const source of [lib,shi,desu]){
      if(!savedTitles.includes(t)&&!viewed.some(v=>v===t)&&!library.some(e=>e.snap===t))break;
      try{
        const hit=(await lookup(source,t.title)).find(h=>titles(h).some(n=>names.includes(normalizeTitle(n))));
        if(!hit)continue;
        let cover=hit.cleanCover||hit.cover;
        if(!cover&&source===lib){
          const r=await json(libAPI+'/'+enc(hit.id)+'?fields%5B%5D=summary',lib.ref,'1');
          cover=metadata(r.data,lib.ref).cover;
        }
        if(cover){image=await fetchThumb('/page?u='+enc(cover)+'&ref='+enc(source.ref));if(image)return image;}
      }catch{}
    }
    return null;
  })().finally(()=>thumbnailJobs.delete(t));
  thumbnailJobs.set(t,job);return job;
}
function putOnShelf(t,shelf){
  const i=savedIndex(t);
  const format=t.format||profileFor(t).format||knownTitle(t.title)?.format;
  if(i>=0){
    const item=savedTitles[i];
    if(shelf===completedShelf&&item.shelf!==shelf)item.completedAt=Date.now();
    item.shelf=shelf;
    if(format)item.format=format;
  }
  else{
    const poster=titles(t).some(n=>normalizeTitle(n)===overviewKey)?$('poster').getAttribute('src'):null;
    const item={title:t.title,names:titles(t),shelf,format,cover:(poster?.startsWith('/page?')?poster:null)||t.savedCover||null};
    if(shelf===completedShelf)item.completedAt=Date.now();
    savedTitles.unshift(item);
    ensureThumbnail(item);
  }
  store('savedTitles',JSON.stringify(savedTitles));
}
function bindSave(button,t){
  button.refresh=()=>bindSave(button,t);
  const active=savedIndex(t)>=0;
  button.hidden=false;button.textContent=active?'✓ '+(savedTitles[savedIndex(t)].shelf||shelves[0]):'+ В закладки';button.setAttribute('aria-pressed',String(active));
  if(button.id==='saveOverview'){button.setAttribute('aria-label',active?'Убрать из закладок':'Добавить в закладки');button.title=button.getAttribute('aria-label');}
  button.setAttribute('aria-label',active?'Изменить группу закладки':'Добавить в закладки');
  button.title=button.getAttribute('aria-label');
  button.onclick=()=>{
    const i=savedIndex(t);
    openInfo(i<0?'Добавить в закладки':'Группа закладки', body=>{
      for(const shelf of shelves){
        const choice=action(shelf,()=>{
          putOnShelf(t,shelf);
          finish();
        },'shelfChoice');
        choice.setAttribute('aria-pressed',String(i>=0&&(savedTitles[i].shelf||shelves[0])===shelf));
        body.append(choice);
      }
      if(i>=0)body.append(action('Убрать из закладок',()=>{
        savedTitles.splice(i,1);finish();
      },'shelfRemove'));
      function finish(){
        store('savedTitles',JSON.stringify(savedTitles));
        $('infoDialog').close();bindSave(button,t);
      }
    });
  };
}
function latestReading(t){
  const names=titles(t).map(normalizeTitle);
  return library.filter(e=>names.includes(e.key)||names.includes(e.snap.seriesKey)||names.includes(normalizeTitle(e.snap.title)))
    .sort((a,b)=>b.time-a.time)[0]?.snap;
}
function bookmarkPosition(snap){
  if(!snap)return ' · Чтение не начато';
  const chapter=snap.n!=null&&snap.n!==''?'Глава '+snap.n:snap.label;
  return ' · '+chapter+(snap.total!=null?' из '+snap.total:'')+' · '+snap.s;
}
const pendingTotals=new WeakMap();
function loadSavedTotal(snap){
  if(pendingTotals.has(snap))return pendingTotals.get(snap);
  const job=(async()=>{
    const source=readingSource(snap);
    if(!source)return;
    const rows=await source.chapters({id:snap.id,title:snap.title,webReader:snap.web===true});
    if(rows.length&&library.some(entry=>entry.snap===snap)){
      const delta=snap.total==null?0:Math.max(0,rows.length-snap.total);
      if(snap.total!==rows.length){snap.total=rows.length;store('readingHistory',JSON.stringify(library));}
      return delta;
    }
  })().catch(()=>{}).finally(()=>pendingTotals.delete(snap));
  pendingTotals.set(snap,job);return job;
}
function thumbnailObserver(){
  return new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)if(isIntersecting&&target.loadThumbnail){
      target.thumbObserver.unobserve(target);target.loadThumbnail();delete target.loadThumbnail;delete target.thumbObserver;
    }
  },{rootMargin:'180px'});
}
const savedThumbObserver=thumbnailObserver(),historyThumbObserver=thumbnailObserver();
function titleThumbnail(t,observer,sharp){
  const thumb=text('span',t.title.slice(0,1),'savedThumb');
  thumb.setAttribute('aria-hidden','true');
  thumb.thumbObserver=observer;
  thumb.loadThumbnail=()=>{
    const img=new Image();img.alt='';
    img.onload=()=>thumb.replaceChildren(img);
    if(t.cover?.startsWith('/page?'))img.src=t.cover;
    if(sharp&&img.getAttribute('src')){img.onerror=()=>ensureThumbnail(t).then(url=>{if(url)img.src=url;});return;}
    ensureThumbnail(t).then(url=>{if(url&&img.getAttribute('src')!==url)img.src=url;});
  };
  observer.observe(thumb);
  return thumb;
}
const completedShelf='Прочитано';
const shelves=['Читаю','Буду читать',completedShelf,'Дроп'];
let selectedShelf=shelves[0];
function renderSaved(){
  const tabs=$('shelves');tabs.replaceChildren();
  for(const shelf of shelves){
    const tab=action(shelf,()=>{selectedShelf=shelf;renderSaved();},'shelfTab');
    tab.setAttribute('aria-pressed',String(selectedShelf===shelf));tabs.append(tab);
  }
  const visible=savedTitles.filter(t=>(t.shelf||shelves[0])===selectedShelf);
  savedThumbObserver.disconnect();const box=$('savedList');box.replaceChildren();
  if(!visible.length)box.append(text('p','В этой группе пока нет закладок.','note'));
  for(const t of visible){
    const row=action('',()=>{
      goHome();chosen=t;$('query').value=t.title;syncClear();$('search').requestSubmit();
    },'savedRow');
    const thumb=titleThumbnail(t,savedThumbObserver);
    const snap=latestReading(t);
    const label=text('span',catalogueTitle(t).title);const facts=metaLine({...t,...profileFor(t)});if(facts)label.append(text('small',facts,'publication'));
    const note=text('small',bookmarkPosition(snap),'savedCount');
    label.append(note);
    if(snap)loadSavedTotal(snap).then(delta=>{
      note.textContent=bookmarkPosition(snap);
      if(delta>0)label.append(text('small','+'+delta+' '+({one:'новая глава',few:'новые главы'}[new Intl.PluralRules('ru').select(delta)]||'новых глав'),'newChapters'));
    });
    row.append(thumb,label);
    const line=text('div','','savedLine');line.append(row);
    if(snap&&readingSource(snap)){
      const play=action('▶',()=>resumeAt(snap,'saved'),'savedPlay');
      play.setAttribute('aria-label','Продолжить · '+t.title+' · '+snap.label);line.append(play);
    }
    box.append(line);
  }
}
$('savedToggle').onclick=()=>{selectedShelf=shelves[0];renderSaved();show('saved');};
const trophyFormats=new Map([
  ['all','Все'],['манга','Манга'],['манхва','Манхва'],['маньхуа','Маньхуа'],['комикс','Комиксы'],['other','Другое']
]);
const trophyObserver=thumbnailObserver();
let trophyFormat='all',trophyWidth=0,trophyPick=null;
function trophyBookFormat(t){
  return publication(null,t.format||profileFor(t).format||knownTitle(t.title)?.format).format||'other';
}
function titleHash(t){let h=0;for(const c of normalizeTitle(t.title))h=(h*31+c.codePointAt(0))>>>0;return h;}
// Корешок: ширина от числа глав, высота чуть гуляет, цвет — из обложки (картинка под тонировкой)
function trophySpine(book,selected){
  const hash=titleHash(book),chapters=latestReading(book)?.total||0;
  const spine=action('',()=>pickTrophy(book),'spine');spine.book=book;
  spine.type='button';spine.setAttribute('aria-pressed',String(selected));
  spine.setAttribute('aria-label',catalogueTitle(book).title);
  spine.style.setProperty('--w',Math.round(chapters?Math.min(46,28+chapters/10):30+hash%9)+'px');
  spine.style.setProperty('--h',(160+hash%22)+'px');
  spine.style.setProperty('--hue',hash%360);
  const art=text('span','','spineArt');art.append(titleThumbnail(book,trophyObserver,true));
  spine.append(art,text('b',catalogueTitle(book).title));
  if(chapters)spine.append(text('i',String(chapters)));
  return spine;
}
// Выбранная книга — объёмная, обложкой к зрителю. Манга переплетена справа, остальное — слева
function trophyFeature(book){
  const box=text('section','','trophyFeature');box.setAttribute('aria-live','polite');
  const volume=text('span','',trophyBookFormat(book)==='манга'?'trophyVolume rtl':'trophyVolume');
  const snap=latestReading(book),chapters=snap?.total||0;
  volume.style.setProperty('--book-depth',Math.round(Math.min(34,Math.max(16,12+chapters/8)))+'px');
  const cover=text('span','','bookCover');cover.append(titleThumbnail(book,trophyObserver,true));
  const spine=text('span','','bookSpine');spine.append(text('b',catalogueTitle(book).title));
  volume.append(text('span','','bookBack'),text('span','','bookPages'),text('span','','bookTop'),spine,cover);
  const info=text('div','','trophyInfo');
  info.append(text('h2',catalogueTitle(book).title));
  const format=trophyBookFormat(book),facts=format==='other'?[]:[trophyFormats.get(format)];
  if(chapters)facts.push(chapters+' '+{one:'глава',few:'главы',many:'глав'}[new Intl.PluralRules('ru').select(chapters)]);
  if(book.completedAt)facts.push('дочитано '+new Date(book.completedAt).toLocaleDateString('ru',{day:'numeric',month:'long',year:'numeric'}));
  info.append(text('p',facts.join(' · '),'trophyFacts'));
  const actions=text('div','','trophyActions');
  if(snap&&readingSource(snap))actions.append(action('Перечитать',()=>resumeAt(snap,'trophy'),'trophyPrimary'));
  actions.append(action('Главы',()=>searchStory(book),'trophySecondary'));
  info.append(actions);
  box.append(volume,info);
  return box;
}
function pickTrophy(book){
  trophyPick=book;
  const room=$('trophyRoom'),feature=trophyFeature(book);
  room.querySelector('.trophyFeature').replaceWith(feature);
  for(const spine of room.querySelectorAll('.spine'))spine.setAttribute('aria-pressed',String(spine.book===book));
  if(feature.getBoundingClientRect().top<0)feature.scrollIntoView({block:'start',behavior:'smooth'});
}
function renderTrophy(){
  const room=$('trophyRoom');
  trophyObserver.disconnect();
  const completed=savedTitles.filter(t=>t.shelf===completedShelf).sort((a,b)=>(b.completedAt||0)-(a.completedAt||0));
  const books=completed.filter(t=>trophyFormat==='all'||trophyBookFormat(t)===trophyFormat);
  const count=completed.length;
  $('trophyCount').textContent=count+' '+{one:'тайтл',few:'тайтла',many:'тайтлов'}[new Intl.PluralRules('ru').select(count)];
  for(const filter of $('trophyFilters').children)filter.setAttribute('aria-pressed',String(filter.dataset.format===trophyFormat));
  room.replaceChildren();
  trophyWidth=room.clientWidth;
  if(!books.length){
    const empty=text('div','','trophyEmpty');
    empty.append(text('p',count?'В этой категории пока пусто.':'Дочитай тайтл до конца — он встанет сюда корешком наружу.'));
    empty.append(count?action('Все тайтлы',()=>{trophyFormat='all';renderTrophy();},'trophySecondary'):
      action('Открыть историю',openHistory,'trophySecondary'));
    room.append(empty,text('div','','shelfRow shelfEmpty'));
    return;
  }
  if(!books.includes(trophyPick))trophyPick=books[0];
  room.append(trophyFeature(trophyPick));
  // раскладка по полкам: корешки разной ширины, переносим по сумме ширин
  const usable=trophyWidth-28;let row=null,used=Infinity;
  for(const book of books){
    const spine=trophySpine(book,book===trophyPick),w=parseFloat(spine.style.getPropertyValue('--w'))+2;
    if(used+w>usable){row=text('ul','','shelfRow');room.append(row);used=0;}
    const slot=text('li','');slot.append(spine);row.append(slot);used+=w;
  }
}
function openTrophy(){
  if(!$('trophyFilters').children.length)for(const [key,label] of trophyFormats){
    const filter=action(label,()=>{trophyFormat=key;renderTrophy();},'trophyFilter');
    filter.dataset.format=key;$('trophyFilters').append(filter);
  }
  show('trophy');renderTrophy();
}
$('trophyToggle').onclick=$('homeTrophy').onclick=openTrophy;
new ResizeObserver(()=>{
  if(screen==='trophy'&&Math.abs(trophyWidth-$('trophyRoom').clientWidth)>8)renderTrophy();
}).observe($('trophyRoom'));
function syncClear(){$('clearQuery').hidden=!$('query').value.length;}
$('clearQuery').onclick=()=>{goHome();$('query').focus();};
let overviewKey='',overviewToken=0,currentIndex=0,coverTimer,coverBatch=0;
const covers=new Map(),testedCovers=new Set();
let bestCoverScore=-1;
const catalogueCards=new Map();
let catalogueTask=null;
function showDescription(value){
  if(!value)return;
  $('storyFull').textContent=$('storyTeaser').textContent=value;
  $('storyToggle').hidden=false;$('storyTeaser').hidden=!$('storyFull').hidden;revealReadyPanel();
}
function setDescriptionExpanded(expanded){
  $('storyFull').hidden=!expanded;$('storyTeaser').hidden=expanded;
  $('storyToggle').setAttribute('aria-expanded',String(expanded));
  $('storyToggle').textContent=expanded?'Свернуть описание':'Развернуть описание';
}
$('storyToggle').onclick=()=>setDescriptionExpanded($('storyFull').hidden);
function metaLine(t){return [t.year,t.format].filter(Boolean).join(', ');}
const releaseLabels={ongoing:'Выходит',completed:'Завершён',hiatus:'На паузе',cancelled:'Прекращён'};
let releaseStatusPriority=-1;
function displayReleaseStatus(element,value){
  element.textContent=releaseLabels[publicationStatus(value)]||'';
  element.hidden=!element.textContent;
}
function setSeriesMeta(t,priority=1){
  const el=$('seriesMeta');if(t.year)el.dataset.year=t.year;if(t.format)el.dataset.format=t.format;
  el.textContent=metaLine(el.dataset);el.hidden=!el.textContent;
  if(publicationStatus(t.releaseStatus)&&priority>=releaseStatusPriority){
    releaseStatusPriority=priority;
    el.dataset.releaseStatus=t.releaseStatus;
  }
  displayReleaseStatus($('seriesStatus'),el.dataset.releaseStatus);
}
function scoreText(score){return score==null?'Оценок пока нет':'★ '+score.toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1})+' / 10';}
function displayScore(score){
  $('rating').textContent=scoreText(score);
  $('rating').hidden=false;revealReadyPanel();
}
function catalogueInfo(series,hit){
  const token=overviewToken;
  const names=strings([series,titles(hit),chosen?titles(chosen):[]]);
  const keys=names.map(normalizeTitle);
  const guide=starterTitles[guideLookup(keys)];
  if(catalogueTask?.token!==token)catalogueTask={token,terms:new Set(),tried:new Set()};
  const task=catalogueTask;
  if(guide&&task.guide!==guide){
    task.guide=guide;
    setSeriesMeta(guide);showDescription(guide.description);
    const poster=$('guidePosters').content.children[starterTitles.indexOf(guide)].src;
    if($('poster').hidden){$('poster').src=poster;$('poster').hidden=false;}
  }
  if(hit.description&&!$('storyFull').textContent)showDescription(hit.description);
  if(task.done||(guide&&$('seriesMeta').dataset.releaseStatus))return;
  for(const name of names)task.terms.add(name);
  if(task.running)return;
  task.running=true;
  (async()=>{
    while(token===overviewToken&&!task.done){
      const q=[...task.terms].filter(n=>!task.tried.has(n)).sort((a,b)=>Number(/^[A-Za-z]/.test(b))-Number(/^[A-Za-z]/.test(a)))[0];
      if(!q||task.tried.size>=5)break;
      task.tried.add(q);
      try{
        let rows=catalogueCards.get(q);
        if(!rows){
          rows=(await json('https://api.mangabaka.org/v1/series/search?q='+enc(q),'https://mangabaka.org/')).data;
          if(!Array.isArray(rows))continue;
          if(catalogueCards.size>=40)catalogueCards.delete(catalogueCards.keys().next().value);
          catalogueCards.set(q,rows);
        }
        if(token!==overviewToken||task!==catalogueTask)return;
        const aliases=new Set([...task.terms].map(normalizeTitle));
        const matches=rows.filter(r=>['manga','manhwa','manhua','oel'].includes(r.type)&&r.state!=='merged'&&[r.title,r.native_title,r.romanized_title,...(r.titles||[]).map(x=>x.title)].some(n=>n&&aliases.has(normalizeTitle(n))));
        if(matches.length!==1)continue;
        const r=matches[0];setSeriesMeta(publication(r.year,r.type,r.status),2);
        task.done=true;
        if(!$('storyFull').textContent&&r.source?.my_anime_list?.id){
          try{const detail=await recDetail(r.source.my_anime_list.id);
            if(token===overviewToken&&!$('storyFull').textContent)showDescription(new DOMParser().parseFromString(detail.description_html||'','text/html').body.textContent.trim()||detail.description);
          }catch{}
        }
      }catch{}
    }

  })().finally(()=>{task.running=false;});
}
let panelTimer=0;
function revealTitlePanel(){
  clearTimeout(panelTimer);
  const panel=$('titlePanel');
  if(!panel.classList.contains('preparing'))return;
  panel.classList.remove('preparing');$('titleContent').inert=false;
  panel.classList.add('revealed');
}
function revealReadyPanel(){
  if(!$('titlePanel').classList.contains('preparing')||!$('results').childElementCount)return;
  if(!$('poster').hidden&&(!$('rating').hidden||!$('storyTeaser').hidden))revealTitlePanel();
}
function prepareTitlePanel(){
  clearTimeout(panelTimer);
  const panel=$('titlePanel');panel.classList.remove('revealed');panel.classList.add('preparing');
  $('titleContent').inert=true;panelTimer=setTimeout(revealTitlePanel,1150);
}
function clearOverview(){
  $('relatedTitles').hidden=true;$('relatedTitles').replaceChildren();
  releaseStatusPriority=-1;delete $('seriesMeta').dataset.releaseStatus;
  delete $('seriesMeta').dataset.year;delete $('seriesMeta').dataset.format;setSeriesMeta({});setDescriptionExpanded(false);$('storyToggle').hidden=true;catalogueTask=null;$('storyFull').textContent='';$('storyFull').hidden=$('storyTeaser').hidden=true;$('rating').textContent='';$('poster').onload=$('poster').onerror=null;
  bestCoverScore=-1;testedCovers.clear();$('savedContinue').hidden=true;$('rating').hidden=true;overviewKey='';overviewToken++;coverBatch=0;clearTimeout(coverTimer);covers.clear();$('overview').hidden=true;$('poster').hidden=true;
  $('poster').removeAttribute('src');
}
async function overview(s,t,series=t.title){
  const key=normalizeTitle(series);
  if(overviewKey&&overviewKey!==key)return;
  const firstTitle=overviewKey!==key;
  if(firstTitle){clearOverview();trackView(series,titles(t));}
  overviewKey=key;const token=overviewToken;
  bindSave($('saveOverview'),{title:series,names:strings([titles(t),chosen?titles(chosen):[]])});
  { const story={title:series,names:strings([titles(t),chosen?titles(chosen):[]])};$('similarOverview').onclick=()=>openSimilar(story);if(firstTitle)loadRelated(story,token); }$('series').textContent=series;$('overview').hidden=false;
  const loadCover=async()=>{
    const img=$('poster');
    if(token!==overviewToken||coverBatch||!covers.size||!$('poster').hidden)return;
    coverBatch=1;
    const candidates=[...covers.entries()];covers.clear();
    for(const [url] of candidates)testedCovers.add(url);
    const images=await Promise.all(candidates.map(([url,priority])=>new Promise(resolve=>{
      const probe=new Image(),timer=setTimeout(()=>resolve(null),5000);
      probe.onload=()=>{clearTimeout(timer);const w=probe.naturalWidth,h=probe.naturalHeight;
        resolve(w>=80&&h>=100&&w/h>=0.4&&w/h<0.99?{url,score:priority+(h>=w?4:0)+Math.min(w,1200)/1200}:null);};
      probe.onerror=()=>{clearTimeout(timer);resolve(null);};probe.src=url;
    })));
    if(token!==overviewToken)return;
    coverBatch=0;
    const best=images.filter(Boolean).sort((a,b)=>b.score-a.score)[0];
    if(!best||best.score<=bestCoverScore){if(covers.size)loadCover();return;}
    img.onload=()=>{
      if(token!==overviewToken)return;
      img.hidden=false;revealReadyPanel();
      const visit=viewed.find(v=>v.key===key||normalizeTitle(v.title)===key);
      if(visit&&visit.cover!==best.url){visit.cover=best.url;store('viewedTitles',JSON.stringify(viewed));}
      const i=savedIndex({title:series,names:titles(t)});
      if(i>=0&&savedTitles[i].cover!==best.url){savedTitles[i].cover=best.url;store('savedTitles',JSON.stringify(savedTitles));}
    };
    img.onerror=()=>{if(token===overviewToken){bestCoverScore=-1;img.hidden=true;img.removeAttribute('src');loadCover();}};
    bestCoverScore=best.score;img.src=best.url;if(covers.size)loadCover();
  };
  const fill=data=>{
    if(token!==overviewToken||!data)return;
    setSeriesMeta(profileFor(t),0);
    setSeriesMeta(data);catalogueInfo(series,{...t,...data});
    if(!$('poster').hidden)return;
    const candidates=[data.cleanCover,data.cover].filter(Boolean);
    for(const candidate of candidates){
      const cover=abs(candidate,s.ref);
      if(!cover||/placeholder|no[_-]?(?:cover|image)|opengraph|og[-_/]image|social[-_/](?:card|preview)/i.test(cover))continue;
      const score=candidate===data.cleanCover?10:s===lib?0.2:0;
      const url='/page?u='+enc(cover)+'&ref='+enc(s.ref);
      if(testedCovers.has(url))continue;
      covers.set(url,Math.max(score,covers.get(url)??0));
      clearTimeout(coverTimer);coverTimer=setTimeout(loadCover,100);
    }
  };
  if(firstTitle){
    const preview=t.hintCover||viewed.find(v=>v.key===key)?.cover;
    if(preview?.startsWith('/page?')){
      const params=new URLSearchParams(preview.slice(6)),url=params.get('u');
      if(url&&!/placeholder|opengraph|social[-_/](?:card|preview)/i.test(url))covers.set(preview,-1);
    }
    if(covers.size)coverTimer=setTimeout(loadCover,60);
  }
  fill(t);
  if(s===lib&&!t.cover&&t.id)try{
    const r=await json(libAPI+'/'+enc(t.id)+'?fields%5B%5D=summary',lib.ref,'1');fill(metadata(r.data,lib.ref));
  }catch(e){/* The chapter list remains usable when the metadata request fails. */}
}
const text=(tag,value,cls)=>{
  const n=document.createElement(tag);if(cls)n.className=cls;n.textContent=value;return n;
};
const action=(label,fn,cls='item')=>{let b=text('button',label,cls);b.onclick=fn;return b;};
let generation=0,session=0,screen='home',selected=null,next=0,busy=false,blocked=false,mark=null;
try{mark=JSON.parse(localStorage.getItem('bookmark'));}catch(e){}
let library=[];
try{library=JSON.parse(localStorage.getItem('readingHistory')||'[]');if(!Array.isArray(library))library=[];}catch(e){}
const followed=[];
try{
  const data=JSON.parse(localStorage.getItem('chapterSubscriptions')||'[]');
  if(Array.isArray(data))followed.push(...data.filter(t=>t?.s&&t.id&&Array.isArray(t.known)&&Array.isArray(t.unread)));
}catch{}
let viewed=[];
try{const list=JSON.parse(localStorage.getItem('viewedTitles')||'[]');if(Array.isArray(list))viewed=list;}catch{}
function trackView(title,names){
  const key=normalizeTitle(knownTitle(title)?.title||title);
  let row=viewed.find(v=>v.key===key);
  if(!row){row={key,title,names};viewed.push(row);}
  row.time=Date.now();store('viewedTitles',JSON.stringify(viewed));
}
function remember(snap){
  const key=normalizeTitle(knownTitle(snap.title)?.title||snap.title);
  let entry=library.find(x=>x.key===key);
  if(!entry){entry={key,chapters:[],snap};library.push(entry);}
  const chapterKey=(snap.v||'')+'|'+(snap.n||snap.c);
  if(entry.snap.v==null&&entry.snap.c===snap.c&&entry.snap.s===snap.s)entry.chapters=entry.chapters.map(k=>k==='|'+(snap.n||snap.c)?chapterKey:k);
  if(!entry.chapters.includes(chapterKey))entry.chapters.push(chapterKey);
  entry.snap=snap;entry.time=Date.now();
  store('readingHistory',JSON.stringify(library));
  markFollowedChapter(snap);
}
if(!library.length&&mark)remember(mark);
function mergeMangaLibHistory(rows){
  const updated=new Map(library.map(entry=>[entry.key,{...entry,chapters:[...entry.chapters]}]));
  let chapters=0;
  const touched=new Set();
  for(const {snap:remote,time} of rows){
    const key=normalizeTitle(knownTitle(remote.title)?.title||remote.title);
    let entry=updated.get(key);
    if(!entry){entry={key,chapters:[],snap:remote,time};updated.set(key,entry);touched.add(key);}
    const chapterKey=remote.v+'|'+remote.n;
    if(!entry.chapters.includes(chapterKey)){entry.chapters.push(chapterKey);chapters++;touched.add(key);}
    if(time>entry.time){entry.snap=remote;entry.time=time;touched.add(key);}
  }
  if(touched.size){
    const next=[...updated.values()];
    const value=JSON.stringify(next);
    store('readingHistory',value);
    if(localStorage.getItem('readingHistory')!==value)throw Error('Не удалось сохранить историю на устройстве');
    library=next;
  }
  return {titles:touched.size,chapters};
}
const same=(a,b)=>a?.toLocaleLowerCase('ru').trim()===b?.toLocaleLowerCase('ru').trim();
function setReadingMode(hide){
  $('reader').classList.toggle('immersive',hide);window.App?.readingMode?.(hide);
}
let lastTap=null,down=null;
const strip=$('strip');
const chapterReader=new ChapterReader((event,delta)=>{
  if(event==='page')save();
  if(event==='chapter')stepChapter(delta);
  if(event==='chrome')setReadingMode(!$('reader').classList.contains('immersive'));
  if(event==='settings')changeReaderSettings();
});
strip.addEventListener('pointerdown',e=>{
  if(chapterReader.active)return;
  if(!e.isPrimary||e.target.closest('button,a')){lastTap=down=null;return;}
  down={x:e.clientX,y:e.clientY,t:performance.now()};
});
strip.addEventListener('pointercancel',()=>{down=lastTap=null;});
strip.addEventListener('pointerup',e=>{
  const t=performance.now(),x=e.clientX,y=e.clientY;
  if(!down||!e.isPrimary||t-down.t>350||Math.hypot(x-down.x,y-down.y)>18){lastTap=down=null;return;}
  down=null;
  if(lastTap&&t-lastTap.t<330&&Math.hypot(x-lastTap.x,y-lastTap.y)<30){
    setReadingMode(!$('reader').classList.contains('immersive'));lastTap=null;
  }else lastTap={x,y,t};
});
function closeMenu(focus=false){
  $('menuPanel').hidden=true;$('menuToggle').setAttribute('aria-expanded','false');
  if(focus)$('menuToggle').focus();
}
const adultSourcesToggle=$('adultSourcesToggle');
adultSourcesToggle.checked=adultSourcesEnabled();
let adultSourcesAtSettingsOpen=false,settingsAccountChanged=false;
adultSourcesToggle.onchange=()=>{
  store('adultSources',String(adultSourcesToggle.checked));
  hideHints();currentHints=[];
};
$('settingsToggle').onclick=()=>{
  adultSourcesAtSettingsOpen=adultSourcesToggle.checked;settingsAccountChanged=false;
  refreshYomihaAccountLabel();refreshLibAccountLabels();show('settings');
};
const yomihaAccountLabel=text('small','');
const libAccountLabels=new Map();
for(const source of [lib,re,senkuro,hentaiLib,senkognito,mangaDex,yomiha]){
  if(source===lib||source===hentaiLib){
    const button=action(source.name,()=>App.manageLibAccount(source.site),'settingsRow'),label=text('small','');
    libAccountLabels.set(source.site,label);
    button.append(label);$('siteAccounts').append(button);
    continue;
  }
  if(source===yomiha){
    const button=action(source.name,()=>App.manageYomihaAccount(),'settingsRow');
    button.append(yomihaAccountLabel);
    $('siteAccounts').append(button);
    continue;
  }
  const button=action(source.name,()=>App.openBrowser(source.ref),'settingsRow');
  button.append(text('small','Войти в браузере ›'));
  $('siteAccounts').append(button);
}
function refreshYomihaAccountLabel(){
  yomihaAccountLabel.textContent=App.isYomihaSignedIn()?'Вход выполнен ›':'Подключить аккаунт ›';
}
function yomihaAccountChanged(){
  refreshYomihaAccountLabel();
  settingsAccountChanged=true;
}
let mangaLibImporting=false;
function refreshLibAccountLabels(){
  for(const [site,label] of libAccountLabels)label.textContent=App.isLibSignedIn(site)?'Вход выполнен ›':'Подключить аккаунт ›';
  $('importMangaLib').disabled=mangaLibImporting||!App.isLibSignedIn(lib.site);
}
function libAccountsChanged(){refreshLibAccountLabels();settingsAccountChanged=true;}
$('importMangaLib').onclick=async()=>{
  if(mangaLibImporting||!App.isLibSignedIn(lib.site))return;
  mangaLibImporting=true;refreshLibAccountLabels();
  const status=$('importMangaLibStatus');
  status.textContent='Загружаем историю MangaLib…';
  try{
    const rows=await loadMangaLibHistory();
    const result=mergeMangaLibHistory(rows);
    status.textContent=result.titles?`Обновлено тайтлов: ${result.titles}. Добавлено отметок о главах: ${result.chapters}.`:
      rows.length?'В читалке уже есть эти отметки.':'В истории MangaLib нет отметок о главах.';
    if(screen==='home'&&!$('welcome').hidden)renderHomeReading();
  }catch(e){status.textContent='Не удалось импортировать прогресс. '+message(e);}
  finally{mangaLibImporting=false;refreshLibAccountLabels();}
};
$('menuToggle').onclick=()=>{
  if(!$('menuPanel').hidden){closeMenu(true);return;}
  $('menuPanel').hidden=false;$('menuToggle').setAttribute('aria-expanded','true');$('historyToggle').focus();
};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#menuWrap'))closeMenu();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('menuPanel').hidden)closeMenu(true);});
$('support').onclick=()=>App.openSupport();
let detailsParent='home';
let recommendationScroll=null;
function returnToRecommendations(){
  const y=recommendationScroll;
  goHome();show('recommend');scrollTo(0,y||0);
}
$('backToRecommendations').onclick=returnToRecommendations;
function show(id){
  navigationVersion++;
  if(screen==='recommend'&&id!=='recommend'&&recommendationScroll===null){
    clearCategories();$('recQuery').value='';searchRecommendations();
  }
  if(typeof releaseAnchor==='function')releaseAnchor();
  if(id!=='reader'){
    cancelWarm();chapterReader.reset();
    if(chapterReader.dialog.open)chapterReader.dialog.close();
  }
  closeMenu();
  lastTap=down=null;
  if(id!=='reader'&&$('reader').classList.contains('immersive'))setReadingMode(false);
  if(id==='home'){
    $('saveOverview').refresh?.();
    if(!$('welcome').hidden)renderHomeReading();
  }
  screen=id;for(const s of ['home','details','reader','history','saved','trophy','guide','recommend','top','updates','settings','extensions','mihonBrowse'])$(s).hidden=s!==id;
  if(id==='updates')renderChapterUpdates();
  scrollTo(0,0);
}
function back(){
  if(chapterReader.dialog.open){chapterReader.dialog.close();return;}
  if($('infoDialog').open){$('infoDialog').close();return;}
  if(!$('walkthrough').hidden){advanceTour();return;}
  if(!$('menuPanel').hidden){closeMenu(true);return;}
  if(screen==='settings'){
    show('home');
    if((settingsAccountChanged||adultSourcesAtSettingsOpen!==adultSourcesToggle.checked)&&$('query').value.trim()&&!$('resultsHeading').hidden)$('search').requestSubmit();
    $('menuToggle').focus({preventScroll:true});
    return;
  }
  if(screen==='reader'){save();session++;$('strip').replaceChildren();show('details');updateChapterList();}
  else if(screen==='details'){session++;show(detailsParent);if(detailsParent==='history')resume();}
  else if(screen==='mihonBrowse')show('extensions');
  else if(['history','saved','trophy','guide','recommend','top','updates','extensions'].includes(screen))show('home');
  else if(screen==='home'&&recommendationScroll!==null)returnToRecommendations();
  else if(screen==='home'&&$('welcome').hidden)goHome();
  else App.closeApp();
}
for(const b of document.querySelectorAll('.back'))b.onclick=back;
$('openReaderCard').onclick=()=>{if(selected)openTitleCard(selected.t);};
function readingSource(snap){
    const legacy={'SelfManga':'https://1.selfmanga.live','MintManga':'https://2.mintmanga.one'};
    return sources.find(x=>x.name===snap.s)||(snap.s===poisk.name?poisk:null)||(legacy[snap.s]&&group(snap.s,legacy[snap.s]));
}
let preferredList=null;
function readingList(s,t){
  const key=s.name+'|'+t.id;
  if(preferredList?.key===key)return preferredList.rows;
  return s.chapters(t);
}
const chapterRefreshInterval=15*60*1000;
let chapterRefresh=null;
const chapterUpdateErrors=new Map();
function followedTitle(source,id){return followed.find(t=>t.s===source&&t.id===id);}
function followedChapterKey(row){
  if(row.n==null||row.n==='')return 'id:'+row.id;
  return 'chapter:'+String(row.v||'').replace(',','.')+'|'+String(row.n).replace(',','.');
}
function followedChapterList(rows){return unique(rows.filter(c=>c.id),followedChapterKey);}
function persistFollowed(){
  store('chapterSubscriptions',JSON.stringify(followed));
  updateChapterCount();
  syncFollowedExtensions();
}
// Titles from Mihon extensions are also checked natively in the background (ChapterUpdateJob).
function syncFollowedExtensions(){
  App.syncFollowed?.(JSON.stringify(followed.flatMap(t=>{
    const source=sources.find(s=>s.name===t.s);
    return source?.mihonKey?[{source:source.mihonKey,id:t.id,title:t.title}]:[];
  })));
}
function updateChapterCount(){
  const count=followed.reduce((total,t)=>total+t.unread.length,0);
  const badge=$('homeUpdatesCount');
  badge.textContent=count?String(count):'';
  badge.hidden=!count;
}
function markFollowedChapter(snap){
  const target=followedTitle(snap.s,snap.id);
  if(!target||!snap.c)return;
  const key=followedChapterKey({id:snap.c,n:snap.n,v:snap.v});
  const index=target.unread.findIndex(c=>c.id===snap.c||followedChapterKey(c)===key);
  const wasKnown=target.known.includes(key);
  if(index<0&&wasKnown)return;
  if(index>=0)target.unread.splice(index,1);
  if(!wasKnown)target.known.push(key);
  persistFollowed();
}
function bindChapterFollow(source,title,rows){
  const button=$('followDetails');
  const current=followedTitle(source.name,title.id);
  button.hidden=!rows.length&&!current;
  button.textContent=current?'Отслеживается':'Отслеживать главы';
  button.setAttribute('aria-pressed',String(Boolean(current)));
  button.onclick=()=>{
    if(current)removeChapterFollow(current);
    else{
      const now=Date.now();
      followed.unshift({s:source.name,id:title.id,title:titleName(title),web:Boolean(title.webReader||source.siteReader),
        known:followedChapterList(rows).map(followedChapterKey),unread:[],checkedAt:now});
      persistFollowed();
      if(source.mihonKey)App.requestNotifications?.();
    }
    bindChapterFollow(source,title,rows);
  };
}
function removeChapterFollow(target){
  const index=followed.indexOf(target);
  if(index<0)return;
  followed.splice(index,1);
  chapterUpdateErrors.delete(target);
  persistFollowed();
  if(screen==='updates')renderChapterUpdates();
}
function refreshChapterUpdates(force=false){
  if(chapterRefresh)return chapterRefresh;
  const candidates=followed.filter(t=>force||Date.now()-(t.checkedAt||0)>=chapterRefreshInterval);
  if(!candidates.length)return Promise.resolve();
  async function checkNext(){
    while(candidates.length){
      const target=candidates.shift();
      if(!followed.includes(target))continue;
      const source=readingSource(target);
      try{
        if(!source)throw Error('Источник недоступен');
        const rows=followedChapterList(await source.chapters({id:target.id,title:target.title,webReader:target.web}));
        if(!rows.length)throw Error('Источник не вернул список глав');
        if(!followed.includes(target))continue;
        const known=new Set(target.known);
        const incoming=rows.filter(c=>!known.has(followedChapterKey(c)));
        target.unread.push(...incoming);
        for(const row of rows)known.add(followedChapterKey(row));
        target.known=[...known];
        chapterUpdateErrors.delete(target);
      }catch(e){
        if(followed.includes(target))chapterUpdateErrors.set(target,message(e));
      }
      if(followed.includes(target)){
        target.checkedAt=Date.now();
        persistFollowed();
      }
    }
  }
  chapterRefresh=Promise.all([checkNext(),checkNext()]).finally(()=>{
    chapterRefresh=null;
    if(screen==='updates')renderChapterUpdates();
  });
  if(screen==='updates')renderChapterUpdates();
  return chapterRefresh;
}
function renderChapterUpdates(){
  $('refreshUpdates').disabled=!followed.length||Boolean(chapterRefresh);
  const box=$('updatesList');
  box.replaceChildren();
  $('updatesStatus').textContent=chapterRefresh?'Проверяем источники…':
    followed.length?'':'Открой список глав тайтла и нажми «Отслеживать главы».';
  for(const target of followed){
    const card=text('section','','updateTitle');
    const heading=text('div','','updateTitleHeading');
    const title=text('div','');
    title.append(text('h2',target.title),text('small',target.s,'updateSource'));
    const remove=action('Отписаться',()=>removeChapterFollow(target),'homeLink updateLink');
    remove.setAttribute('aria-label','Перестать отслеживать '+target.title);
    heading.append(title,remove);
    card.append(heading);
    const error=chapterUpdateErrors.get(target);
    if(error)card.append(text('p','Не удалось проверить главы · '+error,'note'));
    if(!target.unread.length&&!error)card.append(text('p','Новых глав пока нет.','note'));
    for(const c of [...target.unread].reverse()){
      card.append(action((c.v?'Том '+c.v+' · ':'')+c.label,()=>resumeAt({
        s:target.s,id:target.id,title:target.title,web:target.web,c:c.id,n:c.n,v:c.v,label:c.label,page:0,fraction:0
      },'updates'),'item updateChapter'));
    }
    if(target.unread.length)card.append(action('Отметить все просмотренными',()=>{
      target.unread=[];persistFollowed();renderChapterUpdates();
    },'homeLink updateLink'));
    box.append(card);
  }
}
function openChapterUpdates(){show('updates');refreshChapterUpdates();}
$('homeUpdates').onclick=$('updatesToggle').onclick=openChapterUpdates;
$('refreshUpdates').onclick=()=>refreshChapterUpdates(true);
async function resumeAt(snap,parent){
    const s=readingSource(snap);if(!s)return;
    const t={id:snap.id,title:snap.title,webReader:snap.web===true};const token=++session;
    detailsParent=parent;
    const opener=document.activeElement;
    if(opener?.tagName==='BUTTON')opener.setAttribute('aria-busy','true');
    const navigation=navigationVersion;
    const active=()=>session===token&&screen===parent&&navigationVersion===navigation;
    try{
    const started=performance.now(),report={source:s.name,title:t.title,started};
    const current=chapter(snap.c,snap.n,snap.v,snap.label);
    const direct=snap.c&&!snap.web&&!s.siteReader?s.pages(current).then(p=>p.length?p:null).catch(()=>null):null;
    const listAt=performance.now();
    const list=readingList(s,t).then(rows=>{report.list=Math.round(performance.now()-listAt);if(report.total!=null&&JSON.parse(localStorage.getItem('lastOpenTime')||'null')?.started===report.started)localStorage.setItem('lastOpenTime',JSON.stringify(report));return rows;}).catch(()=>null);
    const pages=direct?await direct:null;
    if(!active())return;
    report.pages=Math.round(performance.now()-started);
    const findIndex=rows=>{
      const exact=rows.findIndex(c=>c.id===snap.c);
      return exact>=0?exact:rows.findIndex(c=>snap.n!=null&&String(c.n)===String(snap.n)&&String(c.v||'')===String(snap.v||''));
    };
    if(pages){
      selected={s,t,rows:[current],seriesKey:snap.seriesKey,loadingChapterList:true};renderChapters(s,t,[current]);const owner=selected;owner.pendingTotal=snap.total;
      const mounted=start(0,snap,{pages,report});const readerSession=session;
      const [rows]=await Promise.all([list,mounted]);
      if(selected!==owner||!rows?.length)return;
      if(session!==readerSession&&screen!=='details')return;
      const i=findIndex(rows);
      if(i<0){if(screen==='details')details(s,t,rows);return;}
      owner.rows=rows;delete owner.pendingTotal;delete owner.loadingChapterList;renderChapters(s,t,rows);
      if(screen==='reader'){
        for(const el of $('strip').querySelectorAll('[data-i]'))el.dataset.i=i;
        next=i+1;setCurrent(i);$('more').hidden=next>=rows.length;
        if(chapterReader.active)chapterReader.render();
        requestAnimationFrame(checkNext);
      }
      return;
    }
    const rows=await list;if(!active())return;
    if(!rows){details(s,t,[]);$('chapters').textContent='Не удалось обновить список. Вернись к поиску и выбери другой источник.';return;}
    selected={s,t,rows,seriesKey:snap.seriesKey};renderChapters(s,t,rows);
    const i=findIndex(rows);
    if(i>=0)start(i,snap,{report});else {show('details');$('source').textContent=s.name+' · сохранённая глава отсутствует';}

    }finally{opener?.removeAttribute('aria-busy');}
}
function resume(){
  historyThumbObserver.disconnect();const box=$('resume');box.replaceChildren();
  try{const r=JSON.parse(localStorage.getItem('lastOpenTime'));if(r){
    const sec=n=>(n/1000).toLocaleString('ru',{maximumFractionDigits:2})+' с';
    $('resumeStats').hidden=false;$('resumeStats').querySelector('p').textContent=r.source+' · '+r.title+' · До картинки '+sec(r.total)+' · Адреса страниц '+sec(r.pages)+' · Картинка '+sec(r.image)+(r.list==null?'':' · Оглавление '+sec(r.list));
  }}catch{}
  const books=new Map(viewed.map(t=>[t.key,{t,time:t.time}]));
  for(const entry of library){
    const key=entry.snap.seriesKey&&books.has(entry.snap.seriesKey)?entry.snap.seriesKey:entry.key;
    const row=books.get(key);
    books.set(key,{t:row?.t||entry.snap,snap:entry.snap,time:Math.max(row?.time||0,entry.time||0)});
  }
  if(!books.size)box.append(text('p','Здесь появятся открытые тобой произведения.','note'));
  for(const {t,snap} of [...books.values()].sort((a,b)=>b.time-a.time)){
    const button=action('',()=>searchStory(t),'savedRow');
    const label=text('span',catalogueTitle(t).title);const facts=metaLine({...t,...profileFor(t)});if(facts)label.append(text('small',facts,'publication'));label.append(text('small',snap?snap.s+' · '+snap.label:'Открыта карточка','savedCount'));
    button.append(titleThumbnail(savedTitles[savedIndex(t)]||t,historyThumbObserver),label);box.append(button);
  }
}
function openHistory(){resume();show('history');}
$('historyToggle').onclick=$('homeHistory').onclick=openHistory;
const homeThumbObserver=thumbnailObserver();
function renderHomeReading(){
  const area=$('homeRecent');
  homeThumbObserver.disconnect();
  const recent=library.filter(row=>row?.snap?.title&&row.snap.c)
    .sort((a,b)=>(b.time||0)-(a.time||0)).slice(0,4);
  if(!recent.length){
    area.replaceChildren(text('p','Здесь появятся главы, которые ты начнёшь читать.','homeReadingEmpty'));
    return;
  }
  const cards=recent.map(({snap,key})=>{
    const title=viewed.find(row=>row.key===snap.seriesKey||row.key===key)||snap;
    const resume=action('',()=>readingSource(snap)?resumeAt(snap,'home'):searchStory(title),'homeReadingCard');
    const label=text('span','','homeReadingText');
    label.append(text('strong',catalogueTitle(title).title));
    const position=[snap.label||'Глава '+(snap.n??'?')];
    if(!snap.web&&Number.isInteger(snap.page))position.push('Страница '+(snap.page+1));
    label.append(text('span',position.join(' · '),'homeReadingPosition'));
    resume.append(titleThumbnail(savedTitles[savedIndex(title)]||title,homeThumbObserver),label,text('span','›','homeReadingArrow'));
    resume.lastElementChild.setAttribute('aria-hidden','true');
    return resume;
  });
  area.replaceChildren(...cards);
}
function searchStory(t,fromRecommendations=false){
  goHome(fromRecommendations);
  chosen={...t,names:strings([t.names,titles(knownTitle(t.title)||t)])};
  $('query').value=t.title;syncClear();$('search').requestSubmit();
}
function openTitleCard(t){
  searchStory({title:titleName(t),names:strings([titleName(t),titles(t)])});
}
function goHome(fromRecommendations=false){
  recommendationScroll=fromRecommendations===true?scrollY:null;
  $('backToRecommendations').hidden=recommendationScroll===null;
  if(screen==='reader')save();
  revealTitlePanel();$('titlePanel').classList.remove('revealed');
  $('results').classList.remove('waitingResults');preferredList=null;generation++;session++;selected=null;returnFromSite=null;siteTitle=null;hideHints();chosen=null;currentHints=[];
  clearOverview();$('query').value='';syncClear();$('query').blur();$('strip').replaceChildren();$('results').replaceChildren();
  $('support').hidden=false;$('welcome').hidden=false;$('resultsHeading').hidden=true;show('home');
}
for(const brand of document.querySelectorAll('button.brand'))brand.onclick=goHome;
let hintsVersion=0,hintsTimer,chosen=null,currentHints=[];
const primaryHintSources=[lib,shi,desu];
function hideHints(){++hintsVersion;clearTimeout(hintsTimer);$('suggestions').hidden=true;}
function hintCover(t){
  const names=titles(t).map(normalizeTitle);
  const guide=guideLookup(names);
  if(guide>=0)return $('guidePosters').content.children[guide].src;
  for(const name of names){
    const cached=localStorage.getItem('thumb:'+name);if(cached)return cached;
  }
  return t.hintCover||savedTitles[savedIndex(t)]?.cover||viewed.find(v=>names.includes(v.key))?.cover;
}
function updateHintCover(slot,t){
  const url=hintCover(t);
  if(!url||slot.dataset.cover===url)return;
  slot.dataset.cover=url;
  const image=new Image();image.alt='';
  image.onload=()=>{if(slot.dataset.cover===url)slot.replaceChildren(image);};
  image.src=url;
}
function addHintLabel(button,t,label,subtitle){
  const slot=text('span',label.slice(0,1),'savedThumb');
  slot.setAttribute('aria-hidden','true');
  const name=text('span',label);
  if(metaLine(t))name.append(text('small',metaLine(t),'publication'));
  if(subtitle)name.append(text('small',subtitle,'note'));
  button.replaceChildren(slot,name);button.classList.add('titleHint');updateHintCover(slot,t);
}
function hintImageUrl(raw,ref){
  if(!raw)return '';
  try{const url=new URL(raw,ref);return url.protocol==='https:'?'/page?u='+enc(url.href)+'&ref='+enc(ref):'';}catch{return '';}
}
function mergeHints(entries){
  const merged=[];
  for(const raw of entries){
    const item=catalogueTitle(raw);
    if(!item.title||excludedTitle(item.title))continue;
    const names=titles(item), keys=names.map(normalizeTitle);
    const matches=merged.filter(t=>titles(t).some(n=>keys.includes(normalizeTitle(n))));
    const sources=new Set([raw.hintSource||'known']),pos=raw.hintPos??0;
    if(!matches.length){merged.push({...item,names,hintSources:sources,hintPos:pos});continue;}
    const first=matches[0];
    first.year||=item.year;first.format||=item.format;first.names=strings([matches.map(titles),names]);first.hintCover||=item.hintCover||matches.find(x=>x.hintCover)?.hintCover;
    for(const m of matches){for(const s of m.hintSources||[])sources.add(s);first.hintPos=Math.min(first.hintPos??pos,m.hintPos??pos,pos);}
    first.hintSources=sources;
    for(const duplicate of matches.slice(1))merged.splice(merged.indexOf(duplicate),1);
  }
  return merged;
}
function isOneEditAway(a,b){
  if(Math.abs(a.length-b.length)>1)return false;
  let i=0;
  while(i<Math.min(a.length,b.length)&&a[i]===b[i])i++;
  if(a.length>b.length)return a.slice(i+1)===b.slice(i);
  if(b.length>a.length)return a.slice(i)===b.slice(i+1);
  return i<a.length&&a.slice(i+1)===b.slice(i+1);
}
function displayHints(items,q,version){
  if(version!==hintsVersion)return;
  const box=$('suggestions');
  const term=normalizeTitle(q);
  // Каталоги отвечают в разном порядке: ранжируем всё собранное, иначе первый ответ занимает все 8 мест
  const rank=t=>Math.min(...titles(t).map(normalizeTitle).map(n=>{
    if(n===term)return 0;
    if(n.startsWith(term))return /[\p{L}\p{N}]/u.test(n[term.length])?2:1;
    if(n.includes(term))return (' '+n).includes(' '+term)?3:4;
    if(term.length>=6&&isOneEditAway(n,term))return 5;
    return Infinity;
  }));
  // Точное совпадение — первым; дальше доверяем каталогам: тайтл, найденный в нескольких каталогах и стоящий
  // у них выше, важнее короткого додзинси с похожим именем (иначе «клин» не находит «Клинок, рассекающий демонов»)
  const choices=mergeHints(items).map((t,i)=>{
    const confirmed=primaryHintSources.every(s=>t.hintSources.has(s.name));
    return {t,i,r:rank(t),votes:t.hintSources.size+Number(confirmed),confirmed,p:t.hintPos};
  })
    .filter(x=>Number.isFinite(x.r))
    .sort((a,b)=>(a.r===5)-(b.r===5)||(a.r>0)-(b.r>0)||b.votes-a.votes||b.confirmed-a.confirmed||a.p-b.p||a.r-b.r||a.i-b.i).map(x=>x.t);
  currentHints=choices;
  const kept=[];
  for(const t of choices.slice(0,8)){
    const keys=new Set(titles(t).map(normalizeTitle));
    const existing=[...box.children].find(b=>b.hint&&titles(b.hint).some(n=>keys.has(normalizeTitle(n))));
    if(existing){existing.hint=t;updateHintCover(existing.firstElementChild,t);const caption=existing.lastElementChild;if(metaLine(t)&&!caption.querySelector('.publication'))caption.append(text('small',metaLine(t),'publication'));kept.push(existing);continue;}
    const names=titles(t),label=names.find(n=>normalizeTitle(n)===term)||names.find(n=>normalizeTitle(n).startsWith(term))||t.title;
    const b=action(label,()=>{recommendationScroll=null;$('backToRecommendations').hidden=true;chosen=b.hint;$('query').value=label;syncClear();$('search').requestSubmit();});b.hint=t;
    const others=names.filter(n=>normalizeTitle(n)!==normalizeTitle(label));
    const alt=others.find(n=>/[а-яё]/i.test(n))||others[0];
    addHintLabel(b,t,label,alt);kept.push(b);
  }
  for(const b of [...box.children])if(b.hint&&!kept.includes(b))b.remove();
  box.prepend(...kept);
  box.hidden=!box.childElementCount;
}
$('query').addEventListener('input',()=>{
  hideHints();syncClear();$('suggestions').replaceChildren();chosen=null;currentHints=[];const q=$('query').value.trim();
  if(!q)return;
  const version=hintsVersion,items=[...knownSeries];
  displayHints(items,q,version);
  // Поиск по введённому доступен, пока каталоги отвечают.
  const syncLiteral=()=>{
    if(version!==hintsVersion)return;
    const box=$('suggestions'),old=box.querySelector('.literalSearch');
    if(currentHints.some(t=>titles(t).some(n=>normalizeTitle(n)===normalizeTitle(q)))){old?.remove();box.hidden=!box.childElementCount;return;}
    if(old){box.append(old);return;}
    box.append(action('Искать «'+q+'» по введённому названию',()=>{
      recommendationScroll=null;$('backToRecommendations').hidden=true;chosen={title:q,names:[]};$('search').requestSubmit();
    },'literalSearch'));
    box.hidden=false;
  };
  syncLiteral();
  hintsTimer=setTimeout(()=>{
    const active=enabledSources();
    const hints=[...primaryHintSources,senkuro,astraManga,...active.filter(s=>s.mature||s.mihonKey)];
    for(const source of new Set(hints.filter(s=>active.includes(s))))lookup(source,q).then(rows=>{
      if(version!==hintsVersion)return;
      items.push(...rows.map((t,i)=>({...t,hintSource:source.name,hintPos:i,hintCover:hintImageUrl(t.cleanCover||t.cover,source.ref)})));
      displayHints(items,q,version);syncLiteral();
    },()=>{});
  },350);
});
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#search,#suggestions'))hideHints();});
$('query').addEventListener('focus',()=>{if($('suggestions').hidden&&$('query').value.trim())$('query').dispatchEvent(new Event('input'));});
$('query').addEventListener('keydown',e=>{if(e.key==='Escape')hideHints();});
$('search').onsubmit=async ev=>{
  ev.preventDefault();const input=$('query').value.trim();if(!input)return;
  // Enter без выбора подсказки: лучшая подсказка («клин» → «Клинок, рассекающий демонов»); поиск по введённому — только если подсказок нет
  let picked=false;
  if(!chosen){
    picked=Boolean(currentHints[0]);
    chosen=currentHints[0]||{title:input,names:[]};recommendationScroll=null;$('backToRecommendations').hidden=true;
  }
  chosen=catalogueTitle(chosen);
  const known=knownTitle(chosen.title);
  if(known)chosen={...chosen,...known,names:strings([titles(known),titles(chosen)])};
  const q=picked||known||input.includes(' / ')?chosen.title:input;$('query').value=q;
  hideHints();clearOverview();prepareTitlePanel();$('query').blur();const token=++generation;
  if(!mihonSourcesReady){await Promise.race([mihonReady,pause(350)]);if(token!==generation)return;}
  const activeSources=enabledSources();
  if(!activeSources.length){
    $('support').hidden=$('welcome').hidden=true;$('resultsHeading').hidden=false;
    $('count').classList.remove('searching');$('count').textContent='Выбери источники для поиска';
    $('results').classList.remove('waitingResults');
    $('results').replaceChildren(action('Источники и расширения',openMihon));
    revealTitlePanel();return;
  }
  const activeSourceByName=new Map(activeSources.map(s=>[s.name,s]));
  const entry=chosen;
  const catalogHit=typeof entry.id==='string'&&entry.id.startsWith(shi.ref+'/manga/')?entry:null;
  const hintedSource=activeSourceByName.get(entry.hintSource);
  const preferredExtension=hintedSource?.mihonKey&&entry.id?hintedSource:null;
  const ambiguous=new Set((known?.ambiguousNames||[]).map(normalizeTitle));
  const terms=strings([q,titles(entry)]).filter(term=>!ambiguous.has(normalizeTitle(term)));
  const last=latestReading(entry||{title:q});
  preferredList=null;
  if(last&&chosen){
    const source=readingSource(last);
    if(activeSources.includes(source)){
      const target={id:last.id,title:last.title};
      const preferred={key:source.name+'|'+last.id,rows:source.chapters(target)};
      preferredList=preferred;
      preferred.rows.catch(()=>{if(preferredList===preferred)preferredList=null;});
    }
  }
  if(entry)overview({ref:lib.ref},entry,entry.title);
  if(last&&activeSources.includes(readingSource(last))){
    if(entry||last){
      overview({ref:lib.ref},entry||{title:q},entry?.title||q);
      const button=$('savedContinue');button.hidden=false;
      button.textContent='Продолжить';button.setAttribute('aria-label','Продолжить · '+last.s+' · '+last.label);button.title=button.getAttribute('aria-label');
      button.onclick=()=>resumeAt(last,'home');
    }
  }
  const keys=terms.map(normalizeTitle);
  const prior=profileFor(entry||{title:q});
  const initialScore=prior.score??entry?.catalogScore;
  const initialScale=prior.scale??10;
  let preferredRating=null;displayScore(initialScore);if(!validVote(initialScore))$('rating').textContent='Проверяем оценку…';
  const exact=h=>titles(h).some(n=>keys.includes(normalizeTitle(n)));
  // Expand aliases only from an exact catalogue match. Similar titles remain separate.
  const expandAliases=async source=>{
    try{
      const hits=await lookup(source,entry?.title||q);
      if(token!==generation)return;
      const matches=hits.filter(exact);
      if(matches.length!==1)return;
      for(const name of titles(matches[0])){
        const key=normalizeTitle(name);
        if(!ambiguous.has(key)&&!keys.includes(key)){keys.push(key);terms.push(name);}
      }
    }catch{}
  };
  const aliasLookup=Promise.all([lib,shi].filter(source=>activeSources.includes(source)).map(expandAliases));
  let done=0,found=0,failed=0;
  const results=$('results');
  $('support').hidden=true;$('welcome').hidden=true;$('resultsHeading').hidden=false;

  let pins=new Set();
  try{pins=new Set(JSON.parse(localStorage.getItem('sourcePins')||'[]'));}catch{}
  let cache=[];
  try{const stored=JSON.parse(localStorage.getItem('titleResultsScaleV1')||'[]');if(Array.isArray(stored))cache=stored;}catch{}
  // Снимок берём, только если сохранённые в нём тайтлы и есть искомый: раньше чужое имя прилипало к записи
  // (запрос «ван пис» оказался в записи «Хоримии») и поиск показывал результаты другого произведения
  const queryKey=normalizeTitle(q),ownNames=new Set([queryKey,...titles(entry||{title:q}).map(normalizeTitle)]);
  const sameRecord=r=>titles(r.best||{}).some(n=>ownNames.has(normalizeTitle(n)));
  const activeMatches=item=>Object.entries(item.matches||{}).filter(([name,r])=>{
    const source=activeSourceByName.get(name);
    return source&&sameRecord(r)&&(!source.ratings||source.ratings.includes(r.best?.contentRating))&&
      (source!==re||adultSourcesEnabled()||r.best?.contentRating==='other');
  });
  const cachedItem=cache.find(item=>item.names.some(n=>keys.includes(n))&&activeMatches(item).length);
  // из снимка — только записи каталогов про это же произведение, имена — только основные названия
  const sameMatches=cachedItem&&Object.fromEntries(activeMatches(cachedItem));
  const snapshot=cachedItem&&{...cachedItem,matches:sameMatches,names:[...new Set([...ownNames,...Object.values(sameMatches).map(r=>normalizeTitle(r.best?.title))].filter(Boolean))]};
  if(snapshot)for(const term of snapshot.names){if(!keys.includes(term)){keys.push(term);terms.push(term);}}
  const refreshed=new Map();
  const preferredRows=new Map();
  function storeMatches(){
    if(!refreshed.size){if(snapshot&&!failed){try{localStorage.setItem('titleResultsScaleV1',JSON.stringify(cache.filter(x=>x!==cachedItem)));}catch{}}return;}
    // Введённый текст пишем в имена, только если он и есть название выбранного тайтла
    const entryNames=new Set(titles(entry||{title:q}).map(normalizeTitle));
    const names=[...new Set([...keys.filter(k=>k!==queryKey||entryNames.has(k)),...Array.from(refreshed.values()).map(record=>normalizeTitle(record.best?.title)).filter(Boolean),...(snapshot?.names||[])])];
    const item={names,at:Date.now(),matches:Object.fromEntries(refreshed)};
    const entries=[item,...cache.filter(x=>x!==cachedItem)].slice(0,32);
    try{localStorage.setItem('titleResultsScaleV1',JSON.stringify(entries));}catch{}
  }
  const pendingCards=new Set();
  let batchTimer=0;
  function place(card,tier,size=0){
    card.dataset.tier=tier;card.dataset.size=size;pendingCards.add(card);
    if(!batchTimer)batchTimer=setTimeout(flushCards,420);
  }
  function flushCards(){
    batchTimer=0;
    if(token!==generation)return;
    if(results.matches(':active')||results.querySelector(':active')){
      batchTimer=setTimeout(flushCards,160);return;
    }
    for(const card of pendingCards){
      const stale=[...results.children].find(el=>el.dataset.cached===card.dataset.source);
      if(stale)stale.replaceWith(card);
    }
    const cards=[...new Set([...results.querySelectorAll('.card'),...pendingCards])];
    pendingCards.clear();
    cards.sort((a,b)=>Number(pins.has(b.dataset.source))-Number(pins.has(a.dataset.source))
      ||Number(b.dataset.tier)-Number(a.dataset.tier)||Number(b.dataset.size)-Number(a.dataset.size)
      ||a.dataset.source.localeCompare(b.dataset.source,'ru'));
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const positions=new Map(cards.filter(el=>el.isConnected).map(el=>[el,el.getBoundingClientRect().top]));
    let delay=0;
    if(cards.length||done===activeSources.length)results.classList.remove('waitingResults');
    cards.forEach((el,i)=>{
      if(results.children[i]!==el)results.insertBefore(el,results.children[i]||null);
    });

    const firstReveal=$('titlePanel').classList.contains('preparing');
    if(!cards.length&&done===activeSources.length)revealTitlePanel();else revealReadyPanel();
    if(!reduced&&!firstReveal)for(const el of cards){
      if(!positions.has(el)){
        el.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:260,delay,fill:'backwards',easing:'ease-out'});delay=Math.min(delay+24,96);
      }else{
        const offset=positions.get(el)-el.getBoundingClientRect().top;
        if(Math.abs(offset)>1)el.animate([{transform:'translateY('+offset+'px)'},{transform:'none'}],{duration:240,easing:'ease-out'});
      }
    }
  }
  results.classList.add('waitingResults');$('count').classList.add('searching');
  $('count').textContent='Ищу главы…';$('results').replaceChildren();
  if(snapshot){
    for(const [name,record] of Object.entries(snapshot.matches).sort(([a,x],[b,y])=>Number(pins.has(b))-Number(pins.has(a))||y.rank-x.rank||y.size-x.size)){
      const source=activeSourceByName.get(name);if(!source||!record.hits?.length||(usesGroupReader(name)&&record.rank===2))continue;
      const match=record.best||record.hits[0];
      const card=text('section','','card');card.dataset.cached=card.dataset.source=name;
      card.dataset.tier=record.rank;card.dataset.size=record.size;
      card.append(text('b',name),record.rank>0?action(match.title,()=>openTitle(source,{...match},null)):text('p',match.title,'matchTitle'),text('small',record.size+' глав · '+(record.rank===3?'Читать в приложении':record.rank===2?'Читать на сайте':'Доступ не подтверждён')+' · Проверено '+new Date(record.at||snapshot.at).toLocaleDateString('ru-RU'),'note'));
      results.append(card);
      if(!overviewKey||overviewKey===normalizeTitle(entry?.title||q))overview({name,ref:source.ref},match,entry?.title||q);
    }
  }
  if(snapshot&&results.childElementCount)requestAnimationFrame(()=>{if(token===generation)revealReadyPanel();});
  async function checkSource(s,previous){
    if(previous){previous.remove();for(const key of searchCache.keys())if(key.startsWith(s.name+'|'))searchCache.delete(key);}
    const card=text('section','','card');card.dataset.source=s.name;
    card.append(text('b',s.name));
    const pin=action('',()=>{
      if(pins.has(s.name))pins.delete(s.name);else pins.add(s.name);
      localStorage.setItem('sourcePins',JSON.stringify([...pins]));
      updatePin();place(card,card.dataset.tier,card.dataset.size);clearTimeout(batchTimer);flushCards();
    },'sourcePin');
    function updatePin(){
      const pinned=pins.has(s.name);pin.textContent=pinned?'★':'☆';pin.setAttribute('aria-pressed',String(pinned));
      pin.setAttribute('aria-label',(pinned?'Открепить ':'Закрепить ')+s.name);
    }
    updatePin();card.append(pin);
    const seen=new Set(),groups=new Map();let shown=false;
    const hits=[];let lookupFailed=false,lookupError;
    const saved=snapshot?.matches[s.name];
    const storedHits=s===preferredExtension||(s===shi&&catalogHit)?[entry]:
      saved?.hits||((chosen&&last?.s===s.name)?[{id:last.id,title:last.title,names:terms}]:[]);
    if(!previous&&storedHits.length){
      for(const stored of storedHits){
        const hit={...stored};
        try{const rows=await readingList(s,hit);if(token!==generation)return;
          if(rows.length){preferredRows.set(hit,rows);hits.push(hit);}
        }catch{}
      }
    }
    if(storedHits.length&&!hits.length)for(const term of terms)searchCache.delete(s.name+'|'+normalizeTitle(term));
    const tried=new Set();
    for(const term of hits.length?[]:terms){
      tried.add(term);
      if(token!==generation)return;
      try{hits.push(...await lookup(s,term));}
      catch(e){lookupFailed=true;lookupError=e;if(!hits.length)failed++;if(e.mirrorsDown||e.sourceUnavailable||e.access||/HTTP 40[13]|UnknownHost/.test(e.message))break;}
      if(hits.some(exact))break;
    }
    if(token!==generation)return;
    if(!hits.some(exact)&&!lookupError?.access&&!lookupError?.sourceUnavailable&&!lookupError?.mirrorsDown){
      await aliasLookup;
      if(token!==generation)return;
      for(const term of terms.filter(n=>!tried.has(n))){
        try{hits.push(...await lookup(s,term));}catch{break;}
        if(token!==generation)return;
        if(hits.some(exact))break;
      }
    }
    hits.sort((a,b)=>Number(exact(b))-Number(exact(a)));
    for(const t of hits){
      if(token!==generation)return;
      if(!t.id||!t.title||excludedTitle(t.title)||seen.has(t.id)||(entry&&!exact(t)))continue;
      // Каталоги путают алиасы (у One Piece в Manga-Shi есть «Horimiya: A Piece of Memories»): совпадение только
      // по алиасу не берём, если в той же выдаче есть совпадение по самому названию — иначе побеждает тайтл с большим числом глав
      const primary=new Set([queryKey,normalizeTitle(entry?.title||q)]);
      const byName=h=>titles(h).some(n=>primary.has(normalizeTitle(n)));
      if(entry&&!byName(t)&&hits.some(h=>h!==t&&byName(h)))continue;
      seen.add(t.id);
      let rows,notice,gate,partial,rank=0;
      try{rows=preferredRows.get(t)||await s.chapters(t);}catch(e){if(e.excluded)continue;notice=message(e);gate=e.access;rank=0;failed++;}
      if(token!==generation)return;
      if(entry||exact(t))overview(s,t,entry?.title||t.title);
      if(entry&&exact(t))t.shownTitle=entry.title; // каталог может звать тайтл иначе («Система всемогущего дизайнера»)
      const key=normalizeTitle(entry&&exact(t)?entry.title:t.title);
      let group=groups.get(key);
      if(!group){
        if(groups.size>=6)continue;
        group={versions:[],rank:-1,size:0};
        group.button=action(t.title,()=>{
          const v=group.best;
          if(v.siteAccess){openAccessSite(s,v.t,v.siteAccess.chapter,v.siteAccess.gate,()=>$('search').requestSubmit());return;}
          if(!overviewKey)overview(s,v.t);openTitle(s,v.t,v.rows,group.versions);
        });
        group.heading=text('p',t.title,'matchTitle');
        group.count=text('strong','','chapterCount');
        group.access=text('p','','note');
        
        const layout=text('div','','matchLayout');
        layout.append(group.heading,group.count,group.access,group.button);card.append(layout);groups.set(key,group);
      }
      const version={t,rows};
      let sample;
      group.versions.push(version);
      if(!group.best)group.best=version;
      if(!shown){shown=true;found++;}
      let status=notice||'Главы в каталоге отсутствуют';
      if(rows?.length){
        t.webReader=false;
        if(group.rank<0){
          group.best=version;
          group.heading.textContent=t.title;
          group.count.textContent='Глав в списке: '+rows.length;
          group.access.textContent='Проверяем страницы…';
          group.access.hidden=false;group.access.classList.remove('error');
          group.button.textContent='Список глав';
          group.button.dataset.access='1';
          group.button.hidden=false;
          const top=[...groups.values()].sort((a,b)=>b.rank-a.rank||b.size-a.size)[0];
          place(card,Math.max(1,top.rank),Math.max(rows.length,top.size));
        }
        sample=(last?.s===s.name&&last.id===t.id&&rows.find(c=>c.id===last.c))||rows.find(c=>Number(c.n)>0)||rows[0];
        const count='В списке: '+rows.length+' · '+rows[rows.length-1].label;
        try{
          if(s.siteReader){
            const reader=await checkedSitePage(chapterSiteUrl(s,t,sample),s.ref);
            if(!reader.doc.title.includes('Глава'))throw Error('Страница главы недоступна');
            rank=2;status=count+' · Читать на сайте';
          }else{
          const neighbor=rows[rows.indexOf(sample)+1];
          let checked;
          try{checked=await probeChapter(s,sample);}
          catch(first){
            if(!neighbor||first.access||token!==generation)throw first;
            try{await probeChapter(s,neighbor);}catch{throw first;}
            checked={neighbor:true};
          }
          rank=3;partial=checked.neighbor?sample.label+' не загрузилась · '+neighbor.label+' открывается':checked.page===2?'Первая картинка не загрузилась, вторая открывается':'';status=count+(checked.neighbor?' · '+sample.label+' не загрузилась · '+neighbor.label+' открывается':checked.page===2?' · первая картинка не загрузилась, вторая открывается':'');

          }
        }catch(e){
          gate=e.access;
          if(s===hentaiLib&&/HTTP 404\b/.test(e.message))version.siteAccess={chapter:sample};
          if(!gate&&(e.siteReader||(usesGroupReader(s.name)&&/HTTP 300\b/.test(e.message)))){
            try{
              await checkedSitePage(chapterSiteUrl(s,t,sample),s.ref);
              if(token!==generation)return;
              t.webReader=true;rank=2;
              status=count+' · Читать на сайте · '+sample.label;
            }catch(error){
              if(token!==generation)return;
              gate=error.access;status=count+' · '+sample.label+' · '+message(error);
            }
          }
          else if(usesGroupReader(s.name)&&['age','ageLogin','login'].includes(gate)){
            t.webReader=true;
            status=count+' · '+sample.label+' · '+message(e);
          }else{status='В списке: '+rows.length+' · '+sample.label+' · '+message(e);rank=0;}
        }
      }
      delete t.webLanding;
      if(s.siteOnRestrictedChapter&&rank===0&&['age','ageLogin','login'].includes(gate))version.siteAccess={chapter:sample,gate};
      version.status=status;
      if(token===generation&&exact(t)&&rank>=2&&validVote(t.rating)){
        preferredRating=preferRating(preferredRating,{rank,count:rows.length,score:t.rating,scale:t.ratingScale??10,source:s.name});
        if(!validVote(initialScore))displayScore(preferredRating.score);
      }
      const size=rows?.length||Number(t.count)||0;
      const score=size;
      if(rank>group.rank||(rank===group.rank&&size>group.size)){
        group.score=score;
        group.rank=rank;group.size=size;group.best=version;
        group.heading.textContent=t.title;
        const plural=new Intl.PluralRules('ru').select(size);
        group.count.textContent=size||rows?size+' '+({one:'глава',few:'главы'}[plural]||'глав'):'';
        group.button.textContent=rank===3?'Читать в приложении':rank===2?'Читать на сайте':'Список глав';
        group.button.dataset.access=rank;group.button.classList.toggle('webAction',rank===2);
        group.access.hidden=rank!==0&&!partial;group.access.textContent=partial||(rank===0?(accessLabels[gate]||'Не удалось открыть главу'):'');
        group.access.classList.toggle('error',rank===0);
        if(rank===0){
          group.access.textContent=accessLabels[gate]||notice||(rows?.length?status.split(' · ').slice(2).join(' · '):'Главы не найдены');
          group.button.hidden=!version.siteAccess&&!rows?.length;
          if(version.siteAccess)group.button.textContent=s.externalBrowser?'Читать в браузере':'Открыть на сайте';
        }
        else group.button.hidden=false;
        if(token===generation){const top=[...groups.values()].sort((a,b)=>b.rank-a.rank||b.score-a.score)[0];place(card,top.rank,top.score);}
      }
    }
    if(token===generation){
      if((lookupFailed||s===desu||s.mihonKey)&&!shown){ // installed extensions always report back, even with no match
        if(lookupFailed){
          card.append(text('p',accessLabels[lookupError?.access]||message(lookupError),'note error'));
        }else card.append(text('small','Совпадений в каталоге не найдено','note'));place(card,-1);
      }
      const best=[...groups.values()].sort((a,b)=>b.rank-a.rank||b.size-a.size)[0];
      if(best&&exact(best.best.t)){
        const compact=t=>({title:t.title,id:t.id,names:titles(t).slice(0,12),cover:t.cover,cleanCover:t.cleanCover,rating:t.rating,ratingScale:t.ratingScale,releaseStatus:t.releaseStatus,contentRating:t.contentRating,webReader:t.webReader,webLanding:t.webLanding});
        refreshed.set(s.name,{at:Date.now(),hits:[...groups.values()].flatMap(g=>g.versions).map(v=>v.t).filter(exact).slice(0,8).map(compact),best:compact(best.best.t),rank:best.rank,size:best.size});
      }else if(lookupFailed&&saved)refreshed.set(s.name,saved);
      else if(!shown&&!lookupFailed)for(const el of results.children){if(el.dataset.cached===s.name){el.remove();break;}}
      if(!previous)done++;$('count').textContent=done<activeSources.length?'Ищу главы…':done+' из '+activeSources.length;
      if(done===activeSources.length){clearTimeout(batchTimer);flushCards();$('count').classList.remove('searching');}
    }
  }
  const priority=preferredExtension||(catalogHit?shi:last&&readingSource(last));
  const run=async s=>{
    if(priority&&s!==priority)await pause(260);
    if(token===generation)await checkSource(s,null);
  };
  await Promise.all(activeSources.map(run));
  if(token===generation){
    storeMatches();const meta=$('seriesMeta').dataset;
    if(validVote(initialScore)&&initialScale===10&&preferredRating?.scale!==10)preferredRating=null;
    saveProfile(entry||{title:q},{...publication(meta.year,meta.format,meta.releaseStatus),verified:!!preferredRating||!!prior.verified,scale:preferredRating?.scale??initialScale,score:preferredRating?.score??initialScore});
    displayScore(preferredRating?.score??initialScore);
  }
  if(token===generation&&!found)$('results').prepend(text('p',failed?'Не нашли доступных глав. Часть каталогов не ответила.':'Для этого запроса главы не найдены.'));
};
function message(e){
  const m=String(e.message||e);
  if(e.access||e.sourceUnavailable)return m;
  if(/\bNoSuchBucket\b/.test(m))return 'Хранилище изображений сайта недоступно';
  if(/HTTP 404/.test(m))return 'Страница отсутствует (404). Сайт не указал причину';
  if(/HTTP 403/.test(m))return 'Сайт запретил доступ (403). Причина не указана';
  if(/страниц[ыа].*не найден|нет доступных страниц/i.test(m))return 'Не удалось получить страницы. Сайт не указал причину';
  return m.match(/HTTP \d+/)?.[0]||(/не вернул изображение/.test(m)?'Сайт не вернул изображение':/JSON|Unexpected|parse/i.test(m)?'ответ сайта изменился':/UnknownHost|Timeout|IOException|SSL/i.test(m)?'ошибка сети':m);
}
// The search overview names the series only for titles opened from those search results; a title
// opened from an extension catalogue or elsewhere while old results linger must not inherit it.
function searchSeriesKey(){return detailsParent==='home'?overviewKey:'';}
async function openTitle(s,t,rows,versions=[],parent='home'){
  detailsParent=parent;
  const token=++session;selected=null;show('details');$('name').textContent=titleName(t);$('source').textContent=s.name;
  displayReleaseStatus($('detailsStatus'),t.releaseStatus||profileFor(t).releaseStatus);
  $('followDetails').hidden=true;
  $('chapters').replaceChildren(text('p','Получаем главы…'));
  try{rows=rows||await s.chapters(t);if(token===session)details(s,t,rows);}
  catch(e){if(token===session)$('chapters').replaceChildren(text('p',message(e),'error'),action('Повторить',()=>openTitle(s,t,null,versions,parent)));}
  if(token===session&&versions.length>1){
    const select=document.createElement('select');select.setAttribute('aria-label','Версия произведения');
    versions.forEach((v,i)=>select.add(new Option('Версия '+(i+1)+' · '+(v.status||v.t.title),String(i),false,v.t.id===t.id)));
    select.onchange=()=>{const v=versions[select.selectedIndex];openTitle(s,v.t,v.rows,versions,parent);};
    $('chapters').prepend(select);
  }
}
function details(s,t,rows){
  selected={s,t,rows};show('details');renderChapters(s,t,rows);
}
// Название, по которому тайтл нашли и выбрали; своё название каталога показываем рядом с источником
function titleName(t){return t.shownTitle||knownTitle(t.title)?.title||t.title;}
function renderChapters(s,t,rows){
  $('name').textContent=titleName(t);
  displayReleaseStatus($('detailsStatus'),t.releaseStatus||profileFor(t).releaseStatus);
  bindSave($('saveDetails'),{title:titleName(t),names:strings([titleName(t),titles(t)])});
  bindChapterFollow(s,t,selected?.loadingChapterList?[]:rows);
  // из «Продолжить» и истории карточки тайтла (описание, источники, похожее, связанные) раньше было не достать
  $('openCard').onclick=()=>openTitleCard(t);
  $('source').textContent=s.name+(normalizeTitle(titleName(t))!==normalizeTitle(t.title)?' · «'+t.title+'»':'')+' · Глав в списке: '+rows.length;$('chapters').replaceChildren();
  if(!rows.length)$('chapters').append(text('p','Главы не найдены','note'));
  for(const [i,c] of rows.entries()){const b=action((c.v?'Том '+c.v+' · ':'')+c.label,()=>start(i));b.dataset.chapterIndex=i;$('chapters').append(b);}
  updateChapterList();
}
function updateChapterList(){
  const i=selected&&mark?.s===selected.s.name&&mark.id===selected.t.id?selected.rows.findIndex(c=>c.id===mark.c):-1;
  $('bookmarkLabel').hidden=i<0;
  if(i>=0)$('bookmarkLabel').textContent='Сейчас читаешь · '+selected.rows[i].label;
  for(const b of $('chapters').querySelectorAll('[data-chapter-index]'))b.classList.toggle('active',Number(b.dataset.chapterIndex)===i);
}
function setCurrent(i){
  currentIndex=i;$('currentChapter').textContent=selected.rows[i].label;
  $('readerChapterLabel').textContent=selected.rows[i].label;
  $('previousChapter').disabled=i===0;$('nextChapter').disabled=i===selected.rows.length-1;
  updateFinishTitle();
}
function updateFinishTitle(){
  const button=$('finishTitle');
  const last=chapterReader.pages.at(-1);
  const canFinish=screen==='reader'&&chapterReader.active&&!selected?.loadingChapterList&&
    currentIndex===selected?.rows.length-1&&last?.classList.contains('loaded')&&last.hasAttribute('data-visible');
  button.hidden=!canFinish;$('nextChapter').hidden=Boolean(canFinish);
  if(canFinish)button.textContent=savedTitles[savedIndex(selected.t)]?.shelf===completedShelf?'На полку':'Отметить прочитанным';
}
$('finishTitle').onclick=()=>{
  save();
  if(savedTitles[savedIndex(selected.t)]?.shelf===completedShelf){openTrophy();return;}
  putOnShelf(selected.t,completedShelf);
  updateFinishTitle();
};
function readerTop(){return Math.max(0,$('reader').querySelector('nav').getBoundingClientRect().bottom)+2;}
var releaseAnchor;
function restoreAnchor(box,fraction,token){
  releaseAnchor?.();
  const align=()=>{
    if(token!==session||screen!=='reader'||!box.isConnected)return stop();
    const delta=box.getBoundingClientRect().top+box.offsetHeight*fraction-readerTop();
    if(Math.abs(delta)>1)window.scrollBy(0,delta);
  };
  const observer=new ResizeObserver(align);
  const inputs=['pointerdown','wheel','keydown','touchstart'];
  function stop(){observer.disconnect();for(const type of inputs)removeEventListener(type,stop,true);releaseAnchor=null;}
  releaseAnchor=stop;
  for(const type of inputs)addEventListener(type,stop,{capture:true,passive:true});
  observer.observe($('strip'));observer.observe(box);align();
}
function followScroll(){
  if(screen!=='reader'||chapterReader.active)return;
  const y=readerTop();
  const n=document.elementFromPoint(innerWidth/2,y)?.closest('[data-i]');
  if(n)setCurrent(Number(n.dataset.i));
}
function stepChapter(delta){
  save();followScroll();const i=currentIndex+delta;
  if(i>=0&&i<selected.rows.length)start(i);
}
$('previousChapter').onclick=()=>stepChapter(-1);$('nextChapter').onclick=()=>stepChapter(1);
addEventListener('scroll',followScroll,{passive:true});
function changeReaderSettings(){
  const wasBook=chapterReader.active;
  save();
  const box=wasBook?chapterReader.current:scrollPage();
  const fraction=!wasBook&&box?.offsetHeight?Math.max(0,(readerTop()-box.getBoundingClientRect().top)/box.offsetHeight):0;
  releaseAnchor?.();
  chapterReader.stopTurn();
  chapterReader.storeSettings();
  if(chapterReader.active){
    const chapter=box?.dataset.i??String(currentIndex);
    const pages=[...strip.querySelectorAll('.page')].filter(page=>page.dataset.i===chapter);
    if(pages.length)setCurrent(Number(chapter));
    chapterReader.useChapter(pages,box?pages.indexOf(box):0);
    scrollTo(0,0);
  }else{
    chapterReader.render();
    strip.querySelectorAll('.page').forEach(page=>page.loadPage());
    if(box)restoreAnchor(box,fraction,session);
    requestAnimationFrame(checkNext);
  }
  save();
}
let autoShapeChecked=false;
function start(i,snap=null,opening=null){
  if(selected.s.siteReader||(selected.t.webReader&&!selected.tryInternal)){
    const {s,t,rows}=selected,c=rows[i];
    return openChapterSite(s,t,c,()=>{
      mark={s:s.name,id:t.id,title:t.title,c:c.id,n:c.n,v:c.v,label:c.label,page:0,fraction:0,seriesKey:snap?.seriesKey||searchSeriesKey(),total:rows.length,web:true};
      remember(mark);store('bookmark',JSON.stringify(mark));
    });
  }
  // Авторежим: манхва и маньхуа — лента, остальное — книга; форма страниц уточнит в appendChapter
  const format=publication(null,selected.t.format||profileFor(selected.t).format||knownTitle(selected.t.title)?.format).format;
  chapterReader.setAuto(format==='манхва'||format==='маньхуа'?'scroll':'book');chapterReader.readSettings();autoShapeChecked=false;
  cancelWarm();session++;next=i;busy=false;blocked=false;show('reader');$('strip').replaceChildren();chapterReader.reset();
  setCurrent(i);
  $('reading').textContent=titleName(selected.t);$('more').hidden=false;return appendChapter(snap,opening);
}
let returnFromSite=null,siteTitle=null;
function siteClosed(){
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
let siteOpenSequence=0;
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
var warm=null;
function cancelWarm(){
  if(warm?.img)warm.img.removeAttribute('src');
  warm=null;
}
function readerImageUrl(c,page,source){
  const ref=c.readerRef||workingUrl(source===lib?lib.ref:(/^https:/.test(c.id)?c.id:source.ref));
  return '/page?u='+enc(page)+'&ref='+enc(ref);
}
function warmNext(){
  if(warm||screen!=='reader'||busy||blocked||!selected?.rows[next])return;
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
    const first=snap?Math.max(0,Math.min(snap.page||0,pages.length-1)):0;
    const boxes=[];
    const imageAt=performance.now();
    if(opening?.report)opening.report.pages=Math.round(imageAt-opening.report.started);
    for(let i=0;i<pages.length;i++){
      const box=text('div','','page');box.dataset.i=next;box.dataset.page=i;
      const img=new Image();img.className='pageImage';img.loading=i===first?'eager':'lazy';img.alt=c.label+', страница '+(i+1);
      const url=readerImageUrl(c,pages[i],s);
      let attempt=0;
      box.loadPage=()=>{
        if(chapterReader.active)img.loading='eager';
        if(!attempt)load();
      };
      function load(){
        box.replaceChildren(img);img.onload=()=>{
          box.classList.add('loaded');
          if(img.naturalWidth>img.naturalHeight)box.classList.add('widePage');
          // Вебтун режут на длинные полосы: в «Авто» такая глава читается лентой, даже если формат неизвестен
          if(!autoShapeChecked&&token===session&&chapterReader.settings.mode==='auto'&&img.naturalHeight>img.naturalWidth*2.2){
            autoShapeChecked=true;if(chapterReader.setAuto('scroll')&&screen==='reader')changeReaderSettings();
          }
          if(chapterReader.current?.dataset.i===box.dataset.i)chapterReader.imageChanged();
          if(snap&&i===first&&token===session){
            if(opening?.report){
              const r=opening.report,now=performance.now();
              r.image=Math.round(now-imageAt);r.total=Math.round(now-r.started);
              localStorage.setItem('lastOpenTime',JSON.stringify(r));
            }
          }
          queueSave();
        };
        img.onerror=async()=>{
          if(token!==session)return;
          box.classList.remove('loaded');
          const reason=App.imageError?.(pages[i])||'ошибка сети';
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
        img.src=url+'&try='+attempt++;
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
    else if(snap)restoreAnchor(boxes[first],snap.fraction||0,token);
    if(job&&warm===job)warm=null;
    next++;more.hidden=next>=selected.rows.length;more.textContent='Следующая глава';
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
    options.append(b,reportButton(s,t,c,null,'Список страниц',e),otherEdition(c));$('strip').append(options);
  }}
  finally{if(token===session){busy=false;requestAnimationFrame(checkNext);}}
}
$('more').onclick=()=>{blocked=false;appendChapter();};
addEventListener('online',()=>{
  if(screen==='reader')for(const retry of $('reader').querySelectorAll('[data-network-retry]'))retry.click();
});
function checkNext(){
  if(screen!=='reader'||chapterReader.active||busy||blocked||$('more').hidden)return;
  const distance=$('more').getBoundingClientRect().top-innerHeight;
  if(distance<=650)appendChapter();
  else if(distance<=Math.max(1200,innerHeight*2))warmNext();
}
new IntersectionObserver(checkNext,{rootMargin:'650px'}).observe($('more'));
addEventListener('scroll',checkNext,{passive:true});
let timer;
function queueSave(){clearTimeout(timer);timer=setTimeout(save,140);}
let savedReaderSession=-1,lastSavedPosition='';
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
function save(){
  if(screen!=='reader'||!selected)return;
  updateFinishTitle();
  const node=chapterReader.active?chapterReader.current:scrollPage();
  if(!node||!node.classList.contains('loaded'))return;
  const c=selected.rows[Number(node.dataset.i)];const rect=node.getBoundingClientRect();
  const fraction=chapterReader.active?0:Math.max(0,Math.min(0.99,(readerTop()-rect.top)/rect.height));
  mark={s:selected.s.name,id:selected.t.id,title:selected.t.title,c:c.id,n:c.n,label:c.label,page:Number(node.dataset.page),fraction};
  mark.v=c.v;mark.seriesKey=selected.seriesKey||searchSeriesKey();mark.total=selected.pendingTotal??selected.rows.length;
  const serialized=JSON.stringify(mark);
  if(session!==savedReaderSession||serialized!==lastSavedPosition){
    remember(mark);store('bookmark',serialized);
    savedReaderSession=session;lastSavedPosition=serialized;
  }
  setCurrent(Number(node.dataset.i));
}
addEventListener('scroll',queueSave,{passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)save();});

const starterTitles=[
  {
    "title": "Поднятие уровня в одиночку",
    "names": [
      "Solo Leveling"
    ],
    "description": "Даже простое подземелье для охотника Сон Джину может стать последним. После провального рейда перед ним появляется окно с заданием на завтра. Теперь он единственный, кто способен становиться сильнее после каждого боя.",
    "guideId": "https://manga-shi.org/manga/solo-leveling/",
    "catalogScore": 9.9
  },
  {
    "title": "Всеведущий читатель",
    "names": [
      "Omniscient Reader"
    ],
    "description": "Ким Докча дочитывает последний выпуск любимого веб-романа в метро. Через минуту свет в вагоне гаснет и начинается первая сцена из книги. Докча знает сюжет до самого финала, но теперь в истории появился лишний персонаж — он сам.",
    "guideId": "https://manga-shi.org/manga/orv/",
    "catalogScore": 9.7
  },
  {
    "title": "Величайший застройщик",
    "names": [
      "The Greatest Estate Developer",
      "Система всемогущего дизайнера"
    ],
    "description": "Студент-инженер просыпается в теле дворянина, чья семья тонет в долгах. У него нет армии и почти нет денег, зато он знает, как провести водопровод. Спасение поместья начинается с первой стройки и очень непростых переговоров.",
    "guideId": "https://manga-shi.org/manga/the-greatest-estate-developer/",
    "catalogScore": 9.7
  },
  {
    "title": "Наномашины",
    "names": [
      "Nano Machine",
      "Наномашина"
    ],
    "description": "Чхон Ёун растёт в клане, где наследники борются за власть. Во время нападения незнакомец вводит ему в кровь наномашину. Теперь разобраться в боевых искусствах ему помогает голос из далёкого будущего.",
    "guideId": "36410--nanomasin",
    "catalogScore": 9.19
  },
  {
    "title": "Башня Бога",
    "names": [
      "Tower of God"
    ],
    "description": "Когда Рахиль уходит в Башню, Баам решается последовать за ней. На каждом этаже его ждёт новое испытание со своими правилами. Иногда труднее всего понять, кому из остальных участников можно доверить свою спину.",
    "guideId": "https://manga-shi.org/manga/tower-of-god/",
    "catalogScore": 8.9
  },
  {
    "title": "Семья шпиона",
    "names": [
      "Spy x Family"
    ],
    "description": "Для новой миссии шпиону срочно нужны жена и ребёнок. Его выбор падает на наёмную убийцу и девочку, которая читает мысли. О секретах всей семьи знает только маленькая Аня, а впереди у неё вступительное собеседование в школу.",
    "guideId": "https://manga-shi.org/manga/spy-x-family/",
    "catalogScore": 9.4
  },
  {
    "title": "Элисед",
    "names": [
      "Eleceed"
    ],
    "description": "Джиу скрывает свою сверхъестественную скорость, пока однажды не подбирает раненого кота. Внутри пушистого толстяка прячется грозный боец Кайден. Так у Джиу появляется первый наставник, которому ещё и нужен лоток.",
    "guideId": "https://manga-shi.org/manga/elised/",
    "catalogScore": 9.6,
    "year": 2018,
    "format": "манхва"
  },
  {
    "title": "Я стал графским ублюдком",
    "names": [
      "Lout of Count’s Family"
    ],
    "description": "Читатель просыпается в теле Кейла Хенитьюза, скандального наследника графа. По сюжету романа его скоро изобьёт главный герой. Желание избежать одной драки неожиданно делает Кейла центром чужих приключений.",
    "guideId": "https://manga-shi.org/manga/lout-of-counts-family/",
    "catalogScore": 9.5
  },
  {
    "title": "Охотник-самоубийца SSS-класса",
    "names": [
      "SSS-Class Revival Hunter",
      "Охотник SSS-уровня"
    ],
    "description": "Ким Гонджа завидует лучшим охотникам Башни, пока сам не получает редкий навык. Чтобы тот сработал, герой должен погибнуть. Вскоре Гонджа находит этой странной способности совершенно неожиданное применение.",
    "guideId": "https://manga-shi.org/manga/sss-class-revival-hunter/",
    "catalogScore": 9.6
  },
  {
    "title": "Стальной алхимик",
    "names": [
      "Fullmetal Alchemist"
    ],
    "description": "Попытка вернуть мать обходится братьям Элрикам слишком дорого. Эдвард теряет руку и ногу, а Альфонс остаётся душой в пустых доспехах. В поисках способа вернуть свои тела они выходят на след философского камня.",
    "guideId": "105--fullmetal_alchemist",
    "catalogScore": 9.8,
    "year": 2001,
    "format": "манга"
  },
  {
    "title": "Младший сын мастера меча",
    "names": [
      "The Swordmaster's Son"
    ],
    "description": "Джин рождается в знаменитой семье мечников и оказывается худшим из наследников. Когда ему выпадает шанс заново прожить детство, он уже знает цену семейной славы. На этот раз Джин намерен сам выбрать, каким мечником станет.",
    "guideId": "https://manga-shi.org/manga/the-youngest-son-of-a-swordsman/",
    "catalogScore": 8.9
  },
  {
    "title": "Наёмник-подросток",
    "names": [
      "Teenage Mercenary",
      "Прирождённый наёмник"
    ],
    "description": "Выживший в авиакатастрофе мальчик вырос вдали от дома и стал наёмником. Спустя годы он возвращается к родным и надевает школьную форму. Теперь его самое важное задание — защитить семью и научиться жить рядом с ней.",
    "guideId": "https://manga-shi.org/manga/teenage-mercenary/",
    "catalogScore": 9.5
  },
  {
    "title": "Безграничный маг",
    "names": [
      "The Infinite Mage",
      "Бесконечный маг"
    ],
    "description": "Широн вырос в семье дровосека и обожает книги. Случайная встреча с магией открывает ему путь в школу волшебников. Но для мальчика без знатного имени даже право учиться придётся отстаивать.",
    "guideId": "https://manga-shi.org/manga/the-infinite-mage/",
    "catalogScore": 9
  },
  {
    "title": "Хоримия",
    "names": [
      "Horimiya"
    ],
    "description": "Одноклассники привыкли видеть Хори всеобщей любимицей, а Миямуру — молчаливым парнем с последней парты. Однажды он приводит к ней домой её младшего брата. За пределами школы этим двоим гораздо легче быть собой.",
    "guideId": "701--horimiya",
    "catalogScore": 9.5,
    "year": 2011,
    "format": "манга"
  },
  {
    "title": "Сволочь",
    "names": [
      "Bastard",
      "Ублюдок"
    ],
    "description": "Джин живёт с отцом, которого окружающие считают образцовым человеком. Только сын знает, что скрывается за закрытыми дверями их дома. Когда отец выбирает новую жертву, Джину впервые приходится открыто ему противостоять.",
    "guideId": "2035--bastard-hwang-youngchan-",
    "catalogScore": 9.1
  },
  {
    "title": "Дворянство",
    "names": [
      "Noblesse",
      "Благородство"
    ],
    "description": "Рай пробуждается после многовекового сна и оказывается в современной Корее. Старый знакомый устраивает его в школу. Пока Рай осваивает жизнь среди людей, за ним уже охотятся гости из прошлого.",
    "guideId": "203--noblesse_",
    "catalogScore": 8.95
  },
  {
    "title": "Выбери меня!",
    "names": [
      "Pick Me Up!",
      "Подними меня!"
    ],
    "description": "Знаток мобильной стратегии оказывается внутри игры в теле героя с одной звездой. Его судьбой распоряжается неопытный игрок. Чтобы отряд выдержал следующее задание, бывшему стратегу придётся лично взяться за подготовку новичков.",
    "guideId": "https://manga-shi.org/manga/pick-me-up/",
    "catalogScore": 9.6
  },
  {
    "title": "Клинок, рассекающий демонов",
    "names": [
      "Demon Slayer: Kimetsu no Yaiba"
    ],
    "description": "Вернувшись домой, Тандзиро находит в живых только сестру Нэдзуко, которая превратилась в демона. Он отправляется с ней в путь и учится владеть мечом. За каждым боем для него стоит один вопрос — можно ли вернуть сестре человеческую жизнь?",
    "guideId": "https://manga-shi.org/manga/kimetsu-no-yaiba/",
    "catalogScore": 9.4
  },
  {
    "title": "Звёздный мастер меча",
    "names": [
      "The Stellar Swordmaster",
      "Звёздный мечник"
    ],
    "description": "Влад вырос в трущобах и привык смотреть на рыцарей издали. После удара молнии он начинает слышать таинственный голос. Путь к собственному мечу начинается для него с потери единственного дома.",
    "guideId": "https://manga-shi.org/manga/the-stellar-swordmaster/",
    "catalogScore": 9.5
  },
  {
    "title": "Нуб максимального уровня",
    "names": [
      "I’m the Max-Level Newbie",
      "Поднятие уровня в одиночку: Новичок"
    ],
    "description": "Джинхёк годами проходил игру о неприступной башне. Когда та появляется посреди города, вчерашние игровые секреты становятся вопросом выживания. Теперь у него всего одна попытка.",
    "guideId": "https://manga-shi.org/manga/im-the-max-level-newbie/",
    "catalogScore": 9.1
  }
];
const guideAliasIndex=new Map();
starterTitles.forEach((title,index)=>{
  for(const alias of titles(title)){const key=normalizeTitle(alias);if(!guideAliasIndex.has(key))guideAliasIndex.set(key,index);}
});
function guideLookup(keys){
  let index=Infinity;
  for(const key of keys){const hit=guideAliasIndex.get(key);if(hit!==undefined&&hit<index)index=hit;}
  return Number.isFinite(index)?index:-1;
}
function renderGuide(){
  const box=$('guideList');
  if(box.childElementCount)return;
  const posters=$('guidePosters').content.children;
  for(const t of starterTitles){
    makeStoryCard(box,t,posters[box.childElementCount].cloneNode(true));
  }
}
function renderHomePicks(){
  const posters=$('guidePosters').content.children;
  $('homePicks').replaceChildren(...starterTitles.slice(0,4).map((story,index)=>{
    const title=catalogueTitle(story);
    const pick=action('',()=>searchStory(title),'homePick');
    const image=posters[index].cloneNode(true);
    image.loading='lazy';
    pick.append(image,text('strong',title.title));
    return pick;
  }));
}
function makeStoryCard(box,raw,image){
    const t=catalogueTitle(raw);
    const open=()=>searchStory(t,screen==='recommend'&&box===$('recList'));
    const card=text('article','','guideCard');
    const cover=action('',open,'guideCover');
    cover.append(image);
    cover.setAttribute('aria-label','Найти главы · '+t.title);
    const info=text('div','','guideInfo');
    const heading=text('h2','');
    heading.append(action(t.title,open,'guideName'));
    const teaser=text('span',t.description,'guideTeaser');
    const rating=text('small','','guideRating');
    const meta=text('small','','publication');
    const paint=()=>{const profile=profileFor(t);Object.assign(t,publication(profile.year||t.year,profile.format||t.format));
      const score=t.useCatalogScore?t.catalogScore:(profile.verified?profile.score:null)??(t.guideId?profile.score:null)??t.catalogScore??profile.score;
      meta.textContent=metaLine(t);meta.hidden=!meta.textContent;
      rating.textContent=validVote(score)?scoreText(score):t.useCatalogScore||profile.at?'Оценок пока нет':'Проверяем оценку…';
      card.dataset.score=score??'';card.dataset.year=t.year||'';};
    card.refreshProfile=paint;card.story=t;paint();
    info.append(heading,meta,teaser,rating);
    card.append(cover,info);
    const full=text('p',t.description,'guideFull');
    full.id=box.id+'Description'+box.childElementCount;full.hidden=true;
    const toggle=action('Развернуть описание',()=>{
      full.hidden=!full.hidden;teaser.hidden=!full.hidden;
      toggle.textContent=full.hidden?'Развернуть описание':'Свернуть описание';
      toggle.setAttribute('aria-expanded',String(!full.hidden));
    },'guideSummary');
    toggle.setAttribute('aria-controls',full.id);toggle.setAttribute('aria-expanded','false');
    info.insertBefore(toggle,rating);card.append(full);
    if(!t.description){teaser.hidden=toggle.hidden=true;}
    box.append(card);storyObserver.observe(card);
    return description=>{teaser.textContent=full.textContent=description;toggle.hidden=!description;teaser.hidden=!description||!full.hidden;};
}
$('guideToggle').onclick=()=>{show('guide');renderGuide();};
// Shikimori переехал: shikimori.one и .me с ноября 2026 не отвечают (таймаут 22 с), API живёт на .io
const recHost='https://shikimori.io';
const recDetails=new Map();
let recVersion=0,recTimer;
const recActive=v=>v===recVersion&&(screen==='recommend'||recommendationScroll!==null)&&!$('titleMode').hidden;
const comicKind=r=>['manga','manhwa','manhua','one_shot','doujin'].includes(r.kind);
const recTitle=r=>r.russian||r.name;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function recApi(path){
  const url=recHost+'/api/mangas'+path;
  try{return await json(url,recHost);}
  catch(e){if(!/HTTP 429/.test(e.message))throw e;await pause(1500);return json(url,recHost);}
}
async function recDetail(id){
  if(!recDetails.has(id)){
    const task=recApi('/'+id).catch(e=>{recDetails.delete(id);throw e;});
    recDetails.set(id,task);
  }
  return recDetails.get(id);
}
function recNotice(value){$('recStatus').textContent=value;}
function searchRecommendations(immediate=false){
  resetCategoryFeed();setRecMode('start');
  clearTimeout(recTimer);const v=++recVersion,q=$('recQuery').value.trim();
  $('recHints').replaceChildren();$('recList').replaceChildren();recNotice('');
  if(q.length<2)return;
  recTimer=setTimeout(async()=>{
    if(!recActive(v))return;recNotice('Ищем произведение…');
    try{
      // Поиск Shikimori не сортирует по известности и игнорирует order: берём 50 и ранжируем сами —
      // совпадение по названию, затем оценка (иначе по «клинок» нет «Клинка, рассекающего демонов»)
      const term=normalizeTitle(q);
      const tier=r=>Math.min(...[r.russian,r.name].filter(Boolean).map(normalizeTitle).map(n=>n===term?0:n.startsWith(term)?1:(' '+n).includes(' '+term)?2:3));
      const hits=(await recApi('?search='+enc(q)+'&limit=50')).filter(comicKind)
        .map((r,i)=>({r,i,t:tier(r),s:Number(r.score)||0})).sort((a,b)=>a.t-b.t||b.s-a.s||a.i-b.i).map(x=>x.r).slice(0,8);
      if(!recActive(v))return;
      recNotice(hits.length?'Выбери произведение':'Совпадений не найдено');
      if(!hits.length)$('recHints').append(action('Искать «'+q+'» в источниках',()=>{
        goHome(true);chosen={title:q,names:[]};$('query').value=q;syncClear();$('search').requestSubmit();
      }));
      for(const h of hits){
        const b=action(recTitle(h),()=>recommendFor(h));
        addHintLabel(b,{title:recTitle(h),names:[h.name],...publication(h.aired_on,h.kind),hintCover:hintImageUrl(h.image?.preview||h.image?.original,recHost)},recTitle(h),h.name!==recTitle(h)?h.name:null);
        $('recHints').append(b);
      }
    }catch{if(recActive(v)){recNotice('Не удалось загрузить каталог.');$('recHints').append(action('Повторить',()=>searchRecommendations(true)));}}
  },immediate?0:350);
}
let similarFeed=null;
function setRecMode(mode){
  similarFeed=null;$('similarMore').hidden=true;
  $('titleMode').hidden=mode==='category';
  $('recIntro').hidden=$('recOr').hidden=mode!=='start';
  $('categoryMode').hidden=mode==='similar';
  $('recClear').hidden=!$('recQuery').value;
}
function recommendFor(seed){
  clearTimeout(recTimer);const version=++recVersion;
  $('recQuery').value=recTitle(seed);$('recQuery').blur();
  resetCategoryFeed();setRecMode('similar');$('recHints').replaceChildren();$('recList').replaceChildren();recNotice('');
  similarFeed={seed,version,ids:new Set([seed.id]),names:new Set([normalizeTitle(recTitle(seed))]),pending:[],shown:0,
    similarDone:false,groups:null,page:1,loading:false};
  nextSimilarBatch();
}
async function nextSimilarBatch(){
  const feed=similarFeed;
  if(!feed||feed.loading||!recActive(feed.version))return;
  const active=()=>similarFeed===feed&&recActive(feed.version);
  feed.loading=true;$('similarMore').hidden=true;recNotice('');
  function collect(rows){
    for(const r of rows){
      const key=normalizeTitle(recTitle(r));
      if(!key||!comicKind(r)||feed.ids.has(r.id)||feed.names.has(key))continue;
      feed.ids.add(r.id);feed.names.add(key);feed.pending.push(r);
      if(feed.shown+feed.pending.length>=50)break;
    }
  }
  try{
    if(!feed.similarDone){
      try{collect(await recApi('/'+feed.seed.id+'/similar'));}
      catch(e){if(!/404/.test(String(e)))throw e;}
      feed.similarDone=true;
    }
    const limit=Math.min(10,50-feed.shown);
    while(active()&&feed.pending.length<limit){
      if(!feed.groups){
        const detail=await recDetail(feed.seed.id);
        const ids=(detail.genres||[]).filter(g=>g.kind==='genre').map(g=>g.id);
        feed.groups=[...new Set([ids.slice(0,2).join(','),...ids.map(String)].filter(Boolean))];
      }
      if(!active()||!feed.groups.length)break;
      const rows=await recApi('?genre='+enc(feed.groups[0])+'&order=popularity&limit=50&page='+feed.page);
      collect(rows);
      if(rows.length<50||feed.page>=4){feed.groups.shift();feed.page=1;}else feed.page++;
    }
    if(!active())return;
    const batch=feed.pending.splice(0,limit);
    feed.shown+=batch.length;
    renderSimilarBatch(batch,feed.version);
    $('similarMore').textContent='Ещё 10';
    $('similarMore').hidden=feed.shown>=50||(!feed.pending.length&&feed.groups?.length===0);
    if(!feed.shown)recNotice('Похожих произведений пока нет.');
  }catch{
    if(!active())return;
    if(feed.pending.length){const partial=feed.pending.splice(0,10);feed.shown+=partial.length;renderSimilarBatch(partial,feed.version);}
    recNotice('Не удалось загрузить подборку.');$('similarMore').textContent='Повторить';$('similarMore').hidden=false;
  }finally{feed.loading=false;}
}
async function renderSimilarBatch(batch,v){
    const queue=[];
    for(const r of batch){
      const names=[recTitle(r),r.name].map(normalizeTitle);
      const index=guideLookup(names);
      let image;
      if(index>=0)image=$('guidePosters').content.children[index].cloneNode(true);
      else{
        image=new Image();image.alt='';image.loading='lazy';image.decoding='async';
        if(r.image?.original)image.src='/page?u='+enc(new URL(r.image.original,recHost).href)+'&ref='+enc(recHost);
        image.onerror=()=>image.replaceWith(text('span',recTitle(r).slice(0,1),'missingCover'));
      }
      const t={...(index>=0?starterTitles[index]:{}),title:recTitle(r),names:[r.name],...publication(r.aired_on,r.kind),description:index>=0?starterTitles[index].description:'Загружаем описание…'};
      const update=makeStoryCard($('recList'),t,image);
      if(index<0)queue.push({id:r.id,update});
    }
    for(const {id,update} of queue){
      if(!recActive(v))break;
      try{
        const d=await recDetail(id);
        const description=new DOMParser().parseFromString(d.description_html||'','text/html').body.textContent.trim()||d.description;
        update(description||'У этого произведения пока нет описания.');
      }catch{update('Не удалось загрузить описание.');}
      await pause(540);
    }
}
$('similarMore').onclick=nextSimilarBatch;
new IntersectionObserver(entries=>{
  if(entries.some(e=>e.isIntersecting)&&!$('similarMore').hidden&&$('similarMore').textContent==='Ещё 10')nextSimilarBatch();
}).observe($('similarMore'));
$('recClear').onclick=()=>{clearCategories();$('recQuery').value='';searchRecommendations();$('recQuery').focus();};
let categoryFeed=null;
const categoryForm=$('categoryFilters');
const categoryTags=new Map([['tag-897bb76d','Романтика'],['tag-f626cde3','Фэнтези'],['tag-794fbe56','Драма'],
  ['tag-65c3e2be','Приключения'],['tag-b2cc99f6','Сёнэн'],['tag-c71e5cc0','Повседневность'],['tag-8b857526','Дзёсэй'],
  ['tag-d52b5e63','Комедия'],['tag-121431c0','Магия'],['tag-41b4b132','ГГ имба'],['tag-386280c1','Боевик'],
  ['tag-394f730e','Детектив'],['tag-246a4b88','Реинкарнация'],['tag-8e2ba444','Боевые искусства'],
  ['tag-a68cdc29','Выживание'],['tag-14319722','Игровые элементы'],['tag-c855893e','Гарем']]);
const categoryChoices=new Map();
const categoryFormatLabels={MANGA:'манга',MANHWA:'манхва',MANHUA:'маньхуа',WESTERN:'западный комикс',RUMANGA:'руманга'};
const categoryPresetKey='categoryPresetsV1';
let categoryPresets=[];
try{
  const saved=JSON.parse(localStorage.getItem(categoryPresetKey)||'[]');
  if(Array.isArray(saved))categoryPresets=saved.filter(p=>typeof p?.name==='string'&&p.settings&&Array.isArray(p.settings.tags));
}catch{}
let categoryTagsLoaded=false,categoryTagsLoading=false;
function renderCategoryTags(){
  const query=$('categoryTagQuery').value.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
  const mode=$('categoryTagAction').value;
  const selected=[...categoryChoices.values()];
  $('categoryTagCount').textContent=selected.length?' · '+selected.length:'';
  $('categorySelectedTags').replaceChildren(...selected.map(({id,label,mode})=>{
    const button=action((mode==='exclude'?'− ':'+ ')+label,()=>{
      categoryChoices.delete(id);renderCategoryTags();$('categoryTagQuery').focus();
    },'categoryTag');
    button.type='button';
    button.setAttribute('aria-label','Убрать тег «'+label+'»');return button;
  }));
  const matches=[...categoryTags].filter(([,label])=>label.toLocaleLowerCase('ru').replaceAll('ё','е').includes(query));
  $('categoryTags').replaceChildren(...matches.map(([id,label])=>{
    const pressed=categoryChoices.get(id)?.mode===mode;
    const button=action(label,()=>{
      if(pressed)categoryChoices.delete(id);else categoryChoices.set(id,{id,label,mode});
      renderCategoryTags();
      $('categoryTags').querySelector('[data-tag="'+id+'"]')?.focus({preventScroll:true});
    },'categoryTag');
    button.type='button';
    button.dataset.tag=id;button.setAttribute('aria-pressed',String(pressed));return button;
  }));
  $('categoryTags').hidden=!matches.length;
  const status=$('categoryTagStatus');
  status.textContent=categoryTagsLoading?'Загружаем теги…':!$('categoryTagRetry').hidden?'Полный список тегов пока недоступен.':matches.length?'':'Теги не найдены';
  status.hidden=!status.textContent;
}
async function loadCategoryTags(){
  if(categoryTagsLoaded||categoryTagsLoading)return;
  categoryTagsLoading=true;$('categoryTagRetry').hidden=true;renderCategoryTags();
  try{
    const page=await html(shi.ref+'/catalog/',shi.ref);
    const tags=page.doc.querySelectorAll('#filter-form input[name="tag"]');
    if(!tags.length)throw Error('Теги каталога недоступны');
    for(const input of tags){
      const label=input.closest('label')?.textContent.trim();
      if(label&&/^tag-[\da-f]+$/i.test(input.value)&&!categoryTags.has(input.value))categoryTags.set(input.value,label);
    }
    categoryTagsLoaded=true;
  }catch{$('categoryTagRetry').hidden=false;}
  finally{categoryTagsLoading=false;renderCategoryTags();}
}
function categorySettings(){
  const data=new FormData(categoryForm);
  return {...Object.fromEntries(data),format:data.getAll('format'),tags:[...categoryChoices.values()]};
}
function categorySettingsError(settings){
  const invalid=[...categoryForm.elements].find(field=>field.validity&&!field.validity.valid);
  if(invalid){const panel=invalid.closest('details');if(panel)panel.open=true;invalid.reportValidity();return 'Проверь значение поля.';}
  if(settings.chapters_max!==''&&Number(settings.chapters_min)>Number(settings.chapters_max))return 'Минимум глав должен быть меньше максимума или равен ему.';
  if(settings.yearMax&&Number(settings.yearMin)>Number(settings.yearMax)){
    $('categoryMoreFilters').open=true;return 'Начальный год должен быть раньше конечного или совпадать с ним.';
  }
  if(settings.hasChapters&&settings.chapters_max==='0'){
    $('categoryMoreFilters').open=true;return 'Укажи максимум хотя бы в одну главу.';
  }
  return '';
}
function setCategoryError(message){
  $('categoryFilterError').textContent=message;
  $('categoryFilterError').hidden=!message;
}
function renderCategoryPresets(selected=''){
  $('categoryPreset').replaceChildren(new Option('Выбери пресет',''),...categoryPresets.map(p=>new Option(p.name,p.name)));
  $('categoryPreset').value=selected;
  $('categoryPresetRemove').disabled=!$('categoryPreset').value;
}
function saveCategoryPresets(name){
  store(categoryPresetKey,JSON.stringify(categoryPresets));renderCategoryPresets(name);
}
function categoryPresetNotice(message){
  $('categoryPresetStatus').textContent=message;
  $('categoryPresetStatus').hidden=!message;
}
function applyCategoryPreset(settings){
  categoryForm.reset();
  for(const field of categoryForm.elements){
    if(!field.name||!Object.hasOwn(settings,field.name))continue;
    if(field.name==='format')field.checked=settings.format.includes(field.value);
    else if(field.type==='checkbox')field.checked=Boolean(settings[field.name]);
    else field.value=settings[field.name];
  }
  categoryChoices.clear();
  for(const tag of settings.tags){
    if(!/^tag-[\da-f]+$/i.test(tag?.id)||typeof tag.label!=='string'||!['include','exclude'].includes(tag.mode))continue;
    categoryTags.set(tag.id,tag.label);categoryChoices.set(tag.id,tag);
  }
  renderCategoryTags();
}
$('categoryGenrePanel').ontoggle=()=>{if($('categoryGenrePanel').open)loadCategoryTags();};
$('categoryTagQuery').oninput=renderCategoryTags;
$('categoryTagAction').onchange=renderCategoryTags;
$('categoryTagRetry').onclick=loadCategoryTags;
$('categoryPreset').onchange=()=>{
  const name=$('categoryPreset').value;
  const preset=categoryPresets.find(p=>p.name===name);
  if(preset){
    applyCategoryPreset(preset.settings);$('categoryPreset').value=name;$('categoryPresetName').value=name;
    setCategoryError('');categoryPresetNotice('Пресет загружен. Нажми «Найти».');
  }
  $('categoryPresetRemove').disabled=!preset;
};
$('categoryPresetSave').onclick=()=>{
  const name=$('categoryPresetName').value.trim();
  const settings=categorySettings(),error=categorySettingsError(settings);
  if(!name||error){categoryPresetNotice(error||'Введи название пресета.');if(!name)$('categoryPresetName').focus();return;}
  categoryPresets=[...categoryPresets.filter(p=>p.name!==name),{name,settings}];
  saveCategoryPresets(name);categoryPresetNotice('Пресет сохранён.');
};
$('categoryPresetRemove').onclick=()=>{
  const name=$('categoryPreset').value;
  categoryPresets=categoryPresets.filter(p=>p.name!==name);
  saveCategoryPresets('');$('categoryPresetName').value='';categoryPresetNotice('Пресет удалён.');
};
categoryForm.noValidate=true;
categoryForm.oninput=()=>setCategoryError('');
categoryForm.onkeydown=event=>{
  if(event.key!=='Enter')return;
  if(event.target.id==='categoryTagQuery')event.preventDefault();
  if(event.target.id==='categoryPresetName'){event.preventDefault();$('categoryPresetSave').click();}
};
renderCategoryPresets();
renderCategoryTags();
function sortCategoryCards(){
  if(!categoryFeed||screen!=='recommend')return;
  const key={year:'year',rating:'score'}[categoryFeed.settings.sort];
  if(!key)return;
  const box=$('recList'),cards=[...box.children];
  const sorted=[...cards].sort((a,b)=>Number(b.dataset[key]||0)-Number(a.dataset[key]||0));
  if(sorted.some((c,i)=>c!==cards[i]))box.append(...sorted);
}
function resetCategoryFeed(){
  categoryFeed=null;$('categoryMore').hidden=true;
}
function clearCategories(){
  categoryForm.reset();categoryChoices.clear();renderCategoryTags();setCategoryError('');
  $('categoryPresetRemove').disabled=true;categoryPresetNotice('');resetCategoryFeed();
}
// «Похожее» с карточки тайтла: находим тайтл на Shikimori по названиям и сразу открываем подборку похожих;
// не нашли точно — показываем варианты, как в «Что почитать»
// Тайтл на Shikimori по всем его названиям: русское там часто другое («Система всемогущего дизайнера»)
const shikiHits=new Map();
function findShiki(story){
  const key=normalizeTitle(story.title);
  if(!shikiHits.has(key))shikiHits.set(key,(async()=>{
    const keys=new Set(titles(story).map(normalizeTitle));
    for(const name of titles(story).slice(0,4)){
      const rows=(await recApi('?search='+enc(name)+'&limit=20')).filter(comicKind);
      const hit=rows.find(r=>[r.russian,r.name].some(n=>n&&keys.has(normalizeTitle(n))));
      if(hit)return hit;
    }
    return null;
  })().catch(()=>{shikiHits.delete(key);return null;}));
  return shikiHits.get(key);
}
async function openSimilar(story){
  show('recommend');clearCategories();$('recQuery').value=story.title;setRecMode('start');
  $('recHints').replaceChildren();$('recList').replaceChildren();recNotice('Ищем похожее…');
  const v=++recVersion,hit=await findShiki(story);
  if(v!==recVersion)return;
  if(hit){recommendFor(hit);$('recQuery').value=story.title;}else searchRecommendations(true);
}
// «Связанные» под карточкой тайтла: только то, что читается в приложении (без аниме и ранобэ)
const relationOrder=['prequel','sequel','side_story','spin_off','alternative_version','alternative_setting','parent_story','summary','full_story','other'];
async function loadRelated(story,token){
  try{
    const hit=await findShiki(story);if(!hit||token!==overviewToken)return;
    const rows=(await recApi('/'+hit.id+'/related')).filter(r=>r.manga&&comicKind(r.manga));
    if(token!==overviewToken||!rows.length)return;
    const rank=r=>relationOrder.indexOf(String(r.relation).toLowerCase().replace(/[\s-]+/g,'_'))+1||99; // API: «Side Story», «Spin-off»
    rows.sort((a,b)=>rank(a)-rank(b));
    const box=$('relatedTitles'),row=text('div','','relatedRow');box.replaceChildren(text('h2','Связанные'),row);
    for(const r of rows.slice(0,12)){
      const t={title:recTitle(r.manga),names:[r.manga.name]};
      const card=action('',()=>searchStory(t),'relatedCard');
      const cover=r.manga.image?.preview&&!/missing/.test(r.manga.image.preview)?new Image():text('span',t.title.slice(0,1),'missingCover');
      if(cover instanceof Image){cover.alt='';cover.loading='lazy';cover.src=hintImageUrl(r.manga.image.original||r.manga.image.preview,recHost);
        cover.onerror=()=>cover.replaceWith(text('span',t.title.slice(0,1),'missingCover'));}
      // «Клинок, рассекающий демонов: Гайдэн» → «Гайдэн»: общее начало обрезалось бы и скрывало разницу
      const head=story.title.toLocaleLowerCase('ru'),own=t.title.toLocaleLowerCase('ru').startsWith(head)?t.title.slice(story.title.length).replace(/^[\s:.,—–-]+/,''):'';
      card.append(cover,text('small',r.relation_russian||'Связано'),text('span',own||t.title));
      card.setAttribute('aria-label',(r.relation_russian||'Связано')+' · '+t.title);
      row.append(card);
    }
    box.hidden=false;
  }catch{}
}
$('recToggle').onclick=()=>{show('recommend');clearCategories();$('recQuery').value='';searchRecommendations();};
$('recQuery').oninput=()=>searchRecommendations();
$('recForm').onsubmit=e=>{e.preventDefault();searchRecommendations(true);};

function otherEdition(c){
  const token=session,original=selected;
  const panel=text('div','','otherEdition');
  const find=action('Найти главу в другом источнике',async()=>{
    find.disabled=true;find.textContent='Ищем '+c.label+'…';
    const aliases=strings([titles(original.t),titles(knownTitle(original.t.title)||original.t),overviewKey]);
    const keys=new Set(aliases.map(normalizeTitle));
    const active=()=>session===token&&selected===original&&screen==='reader'&&panel.isConnected;
    let found=0;
    await Promise.all(enabledSources().filter(s=>s!==original.s&&!s.siteReader).map(async s=>{
      try{
        let hit;
        for(const name of aliases){if(!active())return;hit=(await lookup(s,name)).find(t=>titles(t).some(n=>keys.has(normalizeTitle(n))));if(hit)break;}
        if(!hit||!active())return;
        const rows=await s.chapters(hit);
        const matches=rows.filter(row=>c.n!=null&&String(row.n)===String(c.n));
        const exact=matches.filter(row=>String(row.v||'')===String(c.v||''));
        const candidates=exact.length?exact:matches;
        let added=false;
        for(const row of candidates.slice(0,4)){
          if(!active())return;
          try{await probeChapter(s,row);}catch{continue;}
          if(!active())return;
          panel.append(action(s.name+' · '+(row.v?'Том '+row.v+' · ':'')+row.label,()=>{
            save();session++;detailsParent='home';details(s,hit,rows);start(rows.indexOf(row));
          }));found++;added=true;
        }
        if(!added&&rows.length&&active()){
          panel.append(action(s.name+' · Выбрать главу вручную',()=>{save();session++;detailsParent='home';details(s,hit,rows);}));found++;
        }
      }catch{}
    }));
    if(!active())return;
    if(found)find.remove();else{find.textContent='Других глав не найдено · Повторить';find.disabled=false;}
  });
  panel.append(find);return panel;
}
const tourSteps=[['menuToggle','Это меню'],['search','Это поиск'],['homeCollectionsHeading','Здесь можно выбрать, что почитать'],['support','Здесь можно поддержать приложение']];
let tourIndex=-1;
function positionTour(){
  if(tourIndex<0)return;
  const rect=$(tourSteps[tourIndex][0]).getBoundingClientRect(),spot=$('tourSpot'),caption=$('tourCaption');
  const top=Math.max(4,rect.top-4),bottom=Math.min(innerHeight-4,rect.bottom+4);
  Object.assign(spot.style,{left:(rect.left-4)+'px',top:top+'px',width:(rect.width+8)+'px',height:(bottom-top)+'px'});
  const captionY=bottom+68<=innerHeight?bottom+8:Math.max(4,top-64);
  caption.style.top=captionY+'px';caption.style.right=Math.max(12,innerWidth-rect.right)+'px';
}
function advanceTour(){
  if(++tourIndex>=tourSteps.length){
    tourIndex=-1;$('walkthrough').hidden=true;$('home').inert=false;scrollTo(0,0);$('menuToggle').focus({preventScroll:true});return;
  }
  const [target,label]=tourSteps[tourIndex];
  $(target).scrollIntoView({block:'nearest',behavior:'instant'});
  $('tourLabel').textContent=label;$('tourCount').textContent=(tourIndex+1)+' / '+tourSteps.length;
  $('walkthrough').classList.toggle('firstStep',tourIndex===0);positionTour();
}
if(!localStorage.getItem('menuTourV1')&&!['readingHistory','savedTitles','theme','sourcePins','bookmark'].some(key=>localStorage.getItem(key)!==null)){
  localStorage.setItem('menuTourV1','1');
  $('walkthrough').hidden=false;$('home').inert=true;advanceTour();$('walkthrough').focus({preventScroll:true});
  $('walkthrough').onclick=advanceTour;
  addEventListener('resize',positionTour);addEventListener('scroll',positionTour,{passive:true});
}



function reportButton(source,title,chapter,page,stage,error){
  const button=action('Скопировать отчёт',async()=>{
    const code=String(error?.message||error||'').match(/HTTP\s+(\d{3})/i);
    const reason=code?'HTTP '+code[1]:accessLabels[error?.access]||(error?.siteReader?'Формат читалки сайта':transient(error)?'Ошибка сети':'Не удалось получить страницы');
    const report=['МангаЛента '+installedRelease,source.name,title.title,(chapter.v?'Том '+chapter.v+' · ':'')+chapter.label,page?'Страница '+page:null,stage+' · '+reason].filter(Boolean).join('\n').replace(/https?:\/\/\S+/gi,'[ссылка]');
    try{await navigator.clipboard.writeText(report);button.textContent='Скопировано';return;}catch{}
    const field=document.createElement('textarea');field.readOnly=true;field.value=report;field.setAttribute('aria-label','Отчёт об ошибке');
    button.after(field);field.focus();field.select();
    if(document.execCommand('copy')){field.remove();button.textContent='Скопировано';}
    else{button.disabled=true;button.textContent='Выдели и скопируй отчёт';}
  },'reportButton');
  return button;
}

$('categoryReset').onclick=()=>{clearCategories();searchRecommendations();};
categoryForm.onsubmit=event=>{
  event.preventDefault();
  const settings=categorySettings(),error=categorySettingsError(settings);
  setCategoryError(error);if(error)return;
  clearTimeout(recTimer);++recVersion;$('recQuery').value='';setRecMode('category');$('recQuery').blur();$('recHints').replaceChildren();
  $('recList').replaceChildren();$('categoryMore').hidden=true;
  $('categoryGenrePanel').open=$('categoryMoreFilters').open=false;
  const includes=settings.tags.filter(t=>t.mode==='include').map(t=>t.id);
  const excludes=settings.tags.filter(t=>t.mode==='exclude').map(t=>t.id);
  // The catalog intersects repeated tags. Union their independently paged results for "any".
  const groups=settings.tagMatch==='any'&&includes.length>1?includes.map(tag=>[tag]):[includes];
  const firstYear=Number(settings.yearMin),lastYear=Number(settings.yearMax);
  const nativeYears=firstYear&&lastYear&&lastYear-firstYear<=5;
  const years=nativeYears?Array.from({length:lastYear-firstYear+1},(_,i)=>String(lastYear-i)):[''];
  const base={sort:settings.sort,age_rating:adultSourcesEnabled()?'':'sfw',status:settings.status,
    type:settings.format.length===1?settings.format[0]:'',
    chapters_min:settings.hasChapters?Math.max(1,Number(settings.chapters_min)):settings.chapters_min,
    chapters_max:settings.chapters_max};
  const catalogFilters=Object.fromEntries(Object.entries(base).filter(([,value])=>value!==''));
  const queries=years.flatMap(year=>groups.map(tags=>({tags,year,page:1})));
  categoryFeed={settings,catalogFilters,excludes,queries,nativeYears,seen:new Set(),pending:[],busy:false};
  nextCategoryBatch();
};
function catalogChapterAge(card){
  const chip=card.querySelector('.chapter-meta-chip');
  if(!chip)return null;
  const label=chip.lastElementChild?.textContent.trim().toLowerCase()||'';
  if(/сегодня|только что/.test(label))return 0;
  if(/вчера/.test(label))return 1;
  const match=label.match(/(\d+)\s*(минут|час|день|дня|дней|недел|месяц|год|лет)/);
  if(!match)return null;
  const days={минут:1/1440,час:1/24,день:1,дня:1,дней:1,недел:7,месяц:30,год:365,лет:365};
  return Number(match[1])*days[match[2]];
}
async function fetchCategoryPage(feed){
  const params=new URLSearchParams({sort:feed.sort||'popular',...feed.catalogFilters,page:String(feed.page)});
  for(const id of feed.tags)params.append('tag',id);
  for(const id of feed.excludes||[])params.append('exclude_tag',id);
  const page=await html(shi.ref+'/catalog/?'+params,shi.ref);
  const grid=page.doc.querySelector('#manga-grid');
  if(!grid){checkAccess(page.body,page.url);throw Error('Каталог изменился');}
  const rows=[];
  for(const a of grid.querySelectorAll('a[href^="/manga/"]')){
    const title=a.querySelector('h3')?.textContent.trim();
    if(!title||excludedTitle(title))continue;
    const id=abs(a.getAttribute('href'),page.url);
    const img=a.querySelector('img');
    const badge=a.querySelector('.backdrop-blur-sm');
    const catalogScore=tenPointRating(badge?.querySelector('span:last-child')?.textContent,10);
    const format=a.querySelector('span.truncate')?.textContent.trim().toLowerCase();
    const catalogFormat=Object.keys(categoryFormatLabels).find(key=>categoryFormatLabels[key]===format)||
      (format==='комикс'?'WESTERN':null);
    rows.push(catalogueTitle({id,title,catalogScore,catalogFormat,chapterAge:catalogChapterAge(a),
      ...publication(feed.catalogFilters?.year,format==='западный комикс'?'комикс':format),
      cover:abs(img?.getAttribute('src'),page.url)}));
  }
  const nextMarker=[...grid.querySelectorAll('[hx-vals]'),...page.doc.querySelectorAll('[hx-trigger*="prefetch"][hx-vals]')].some(el=>{
    try{return Number(JSON.parse(el.getAttribute('hx-vals')).page)===feed.page+1;}catch{return false;}
  });
  return {rows,nextMarker};
}
function matchesCategoryLibrary(row,mode){
  if(!mode)return true;
  const shelf=savedTitles[savedIndex(row)]?.shelf;
  if(mode==='planned')return shelf==='Буду читать';
  if(mode==='hideFinished')return ![completedShelf,'Дроп'].includes(shelf);
  return !['Читаю',completedShelf,'Дроп'].includes(shelf)&&!latestReading(row);
}
async function categoryMatches(rows,feed,active){
  const {settings,seen,nativeYears}=feed;
  const matches=rows.filter(row=>!seen.has(row.id)
    &&(settings.format.length<2||settings.format.includes(row.catalogFormat))
    &&(!Number(settings.ratingMin)||row.catalogScore>=Number(settings.ratingMin))
    &&(!settings.freshness||(row.chapterAge!=null&&row.chapterAge<=Number(settings.freshness)))
    &&matchesCategoryLibrary(row,settings.library));
  if(nativeYears||!(settings.yearMin||settings.yearMax))return matches;
  const ranged=[];
  for(let i=0;i<matches.length&&active();i+=4){
    const batch=matches.slice(i,i+4);
    await Promise.all(batch.map(async row=>{row.catalogDetails=await readCatalogStory(row);}));
    ranged.push(...batch.filter(row=>{
      const year=row.catalogDetails.year;
      if(year)row.year=year;
      return year&&(!settings.yearMin||year>=Number(settings.yearMin))&&(!settings.yearMax||year<=Number(settings.yearMax));
    }));
  }
  return ranged;
}
async function nextCategoryBatch(){
  const feed=categoryFeed;
  if(!feed||feed.busy||screen!=='recommend')return;
  const active=()=>categoryFeed===feed&&(screen==='recommend'||recommendationScroll!==null);
  feed.busy=true;$('categoryMore').hidden=true;recNotice('Подбираем по категориям…');
  const box=$('recList');
  const advance=()=>feed.queries.some(query=>!query.ended);
  try{
    // Bound a single batch even when local filters reject many catalog entries.
    const pageLimit=!feed.nativeYears&&(feed.settings.yearMin||feed.settings.yearMax)?2:4;
    for(let i=0;i<pageLimit&&feed.pending.length<10&&advance();i++){
      const query=feed.queries.find(q=>!q.ended);
      const catalogFilters=query.year?{...feed.catalogFilters,year:query.year}:feed.catalogFilters;
      const {rows,nextMarker}=await fetchCategoryPage({...query,catalogFilters,excludes:feed.excludes});
      if(!active())return;
      const matches=await categoryMatches(rows,feed,active);
      if(!active())return;
      for(const row of matches)if(!feed.seen.has(row.id)){feed.seen.add(row.id);feed.pending.push(row);}
      query.page++;query.ended=!nextMarker||!rows.length;
      feed.queries.push(...feed.queries.splice(feed.queries.indexOf(query),1));
    }
    const before=box.childElementCount;
    for(const r of feed.pending.splice(0,10)){
      const image=new Image();image.alt='';image.loading='lazy';
      if(r.cover)image.src=hintImageUrl(r.cover,shi.ref);
      image.onerror=()=>image.replaceWith(text('span',r.title.slice(0,1),'missingCover'));
      const update=makeStoryCard(box,{...r,useCatalogScore:true,hintCover:hintImageUrl(r.cover,shi.ref),description:'Загружаем описание…'},image);
      const card=box.lastElementChild;card.hydrate=()=>hydrateCatalogCard(r,card,update);
    }
    const more=advance()||feed.pending.length>0;
    sortCategoryCards();const count=box.childElementCount;
    recNotice(count?'Показано · '+count:more?'На этих страницах совпадений пока нет.':'По выбранным фильтрам ничего не найдено.');
    $('categoryMore').textContent=count>before?'Ещё 10':'Искать дальше';
    $('categoryMore').hidden=!more;
  }catch{
    if(active()){recNotice('Не удалось загрузить подборку · '+message(e));$('categoryMore').textContent='Повторить';$('categoryMore').hidden=false;}
  }finally{feed.busy=false;}
}
$('categoryMore').onclick=nextCategoryBatch;
new IntersectionObserver(entries=>{
  if(entries.some(e=>e.isIntersecting)&&!$('categoryMore').hidden&&$('categoryMore').textContent==='Ещё 10')nextCategoryBatch();
}).observe($('categoryMore'));
const profileCacheKey='readingProfilesScaleV1';
let profiles=[];
try{const rows=JSON.parse(localStorage.getItem(profileCacheKey)||'[]');if(Array.isArray(rows))profiles=rows;}catch{}
const validVote=v=>Number.isFinite(v)&&v>0&&v<=10;
function preferRating(best,next){
  if(best && (next.scale===10)!==(best.scale===10))return next.scale===10?next:best;
  if(!best||next.rank>best.rank||next.rank===best.rank&&(next.count>best.count||next.count===best.count&&next.source.localeCompare(best.source)<0))return next;
  return best;
}
function profileFor(t){
  const names=titles(t).map(normalizeTitle);
  return profiles.find(row=>row.names.some(n=>names.includes(n)))||{};
}
function saveProfile(t,data){
  const old=profileFor(t),names=strings([...titles(t).map(normalizeTitle),...(old.names||[])]);
  const row={...old,...data,names,at:Date.now()};
  profiles=[row,...profiles.filter(p=>p!==old)].slice(0,400);
  try{localStorage.setItem(profileCacheKey,JSON.stringify(profiles));}catch{}
  return row;
}
function firstScore(tasks){
  return new Promise(resolve=>{
    let left=tasks.length;
    for(const task of tasks)task.then(resolve,()=>{if(--left===0)resolve(null);});
  });
}
const profileJobs=new Map();
async function collectProfile(t){
  const cached=profileFor(t);
  if(validVote(t.catalogScore)&&!t.guideId&&!cached.verified)return {...cached,score:t.catalogScore};
  if(cached.at&&Date.now()-cached.at<(validVote(cached.score)?86400000:600000))return cached;
  const key=normalizeTitle(t.title);
  if(profileJobs.has(key))return profileJobs.get(key);
  const task=(async()=>{
    const keys=new Set(titles(t).map(normalizeTitle));
    const facts=publication(t.year,t.format);
    // Catalogue suggestions already include ratings; no chapter or image probes on list screens.
    // Use the known reading edition directly for curated entries.
    let best=null;
    if(t.guideId){
      try{
        if(t.guideId.startsWith(shi.ref+'/')){
          const page=await html(t.guideId,shi.ref);
          Object.assign(facts,shiPublication(page));const vote=shiVote(page);best={score:vote.rating,scale:vote.ratingScale};
        }else{
          const data=(await json(libAPI+'/'+enc(t.guideId)+'?fields%5B%5D=rating',lib.ref,'1')).data;
          Object.assign(facts,publication(data.releaseDate||data.release_date,data.type));best={scale:Number(data.rating?.bestRating??data.rating?.max??10),score:tenPointRating(data.rating?.average,data.rating?.bestRating??data.rating?.max??10,data.rating?.votes)};
        }
      }catch{}
    }
    if(!validVote(best?.score)){
      try{
        best=await firstScore([lib,desu].map(async source=>{
          const hits=await lookup(source,t.title);
          const hit=hits.find(h=>validVote(h.rating)&&titles(h).some(n=>keys.has(normalizeTitle(n))));
          if(!hit)throw Error('Оценка отсутствует');
          Object.assign(facts,publication(hit.year,hit.format));return {score:hit.rating,scale:hit.ratingScale??10};
        }));
      }catch{}
    }
    const newer=profileFor(t);if(newer.verified&&newer.at!==cached.at)return newer;
    return saveProfile(t,{...facts,verified:false,scale:best?.scale??10,score:best?.score??t.catalogScore??null});
  })().finally(()=>profileJobs.delete(key));
  profileJobs.set(key,task);return task;
}
const storyQueue=new Set();
let storyWorkers=0;
async function drainStories(){
  if(storyWorkers>=2)return;
  storyWorkers++;
  try{
    while(storyQueue.size){
      const card=storyQueue.values().next().value;storyQueue.delete(card);
      if(!card.isConnected||card.closest('main')?.hidden)continue;
      if(card.hydrate){const load=card.hydrate;card.hydrate=null;await load();}
      await collectProfile(card.story);
      if(card.isConnected){card.refreshProfile();sortCategoryCards();}
    }
  }finally{storyWorkers--;}
}
const storyObserver=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(isIntersecting){storyQueue.add(target);target.refreshProfile();}else storyQueue.delete(target);
  }
  drainStories();drainStories();
},{rootMargin:'120px'});

let topFeed=null;
async function moreTop(){
  const feed=topFeed;
  if(!feed||feed.busy||feed.shown>=100)return;
  feed.busy=true;$('topMore').hidden=true;
  try{
    while(feed.pending.length<10&&!feed.ended){
      const {rows,nextMarker}=await fetchCategoryPage({tags:[],sort:'popular',page:feed.page});
      for(const row of rows){
        const names=titles(row).map(normalizeTitle);
        if(names.some(n=>feed.seen.has(n)))continue;
        names.forEach(n=>feed.seen.add(n));feed.pending.push(row);
      }
      feed.page++;feed.ended=!nextMarker||!rows.length;
    }
    for(const row of feed.pending.splice(0,Math.min(10,100-feed.shown))){
      const img=new Image();img.alt='';img.loading='lazy';if(row.cover)img.src=hintImageUrl(row.cover,shi.ref);
      const box=$('topList'),update=makeStoryCard(box,row,img),card=box.lastElementChild;
      card.hydrate=()=>hydrateCatalogCard(row,card,update);
      feed.shown++;
    }
    $('topStatus').textContent=feed.shown?'':'Пока нет произведений.';
    $('topMore').textContent='Ещё 10';$('topMore').hidden=feed.shown>=100||feed.ended&&!feed.pending.length;
  }catch{$('topStatus').textContent='Каталог не ответил.';$('topMore').textContent='Повторить';$('topMore').hidden=false;}
  finally{feed.busy=false;}
}
async function hydrateCatalogCard(row,card,update){
  try{
    const details=row.catalogDetails||await readCatalogStory(row);
    for(const field of ['year','format','releaseStatus'])if(details[field])card.story[field]=details[field];
    card.story.catalogScore??=details.rating;card.refreshProfile();
    sortCategoryCards();update(details.description||'Описание пока отсутствует.');
  }catch{update('Не удалось загрузить описание.');}
}
async function readCatalogStory(row){
  const page=await html(row.id,shi.ref);
  return {...shiPublication(page),rating:shiScore(page),
    description:page.doc.querySelector('[x-ref="descDesktop"],[x-ref="descMobile"]')?.textContent.trim()};
}
async function loadTop(){
  show('top');
  if(topFeed)return;
  topFeed={shown:0,page:1,seen:new Set(),pending:[],ended:false,busy:false};
  $('topStatus').textContent='Загружаем подборку…';await moreTop();
}
$('topToggle').onclick=loadTop;$('topMore').onclick=moreTop;
new IntersectionObserver(entries=>{if(screen==='top'&&!$('topMore').hidden&&$('topMore').textContent==='Ещё 10'&&entries.some(e=>e.isIntersecting))moreTop();}).observe($('topMore'));

function openInfo(title,fill){
  const dialog=$('infoDialog'),body=$('dialogBody');
  $('dialogTitle').textContent=title;body.replaceChildren();fill(body);
  dialog.showModal();body.scrollTop=0;
}
$('dialogClose').onclick=()=>$('infoDialog').close();
$('infoDialog').onclick=e=>{
  const box=e.currentTarget.getBoundingClientRect();
  if(e.target===e.currentTarget&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))e.currentTarget.close();
};
for(const button of document.querySelectorAll('.faqButton')){
  button.onclick=()=>{
    const home=button.closest('main').id==='home';
    openInfo(home?'О МангаЛенте':'Откуда берутся подборки и оценки?',body=>{
      const paragraphs=home?[
        'Я сделал МангаЛенту для себя, чтобы находить мангу на разных сайтах и продолжать чтение с нужной главы. Для самой МангаЛенты аккаунт не нужен. Закладки, история и место чтения сохраняются на твоём устройстве.',
        'Похожие тайтлы, подборка для новичков и Топ 100 помогают выбрать, что почитать. Они опираются на данные сторонних каталогов. Оценки отражают мнение читателей этих сайтов.',
        'приложение является локальным поисковым инструментом и браузером, не хранит файлы и не размещает контент. Все материалы загружаются напрямую с открытых сторонних ресурсов по запросу пользователя.'
      ]:[
        'МангаЛента собирает сведения из разных каталогов. Подборка для новичков знакомит с популярными историями, «Что почитать» помогает найти похожие тайтлы, а Топ 100 помогает ориентироваться среди популярных произведений стороннего каталога.',
        'Оценка — средний балл читателей выбранного сайта. МангаЛента приводит его к шкале от 1 до 10. У одного произведения оценки на разных сайтах могут отличаться. Используй их как ориентир при выборе.'
      ];
      for(const paragraph of paragraphs)body.append(text('p',paragraph));
    });
  };
}

const installedRelease='1.1.0';
let releaseChecked=0,releasePending=null,releaseDigest=null,releaseBytes=0;
function newerRelease(tag){
  const parse=v=>/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/.exec(v)?.slice(1).map(n=>Number(n||0));
  const next=parse(tag),current=parse(installedRelease);
  if(!next)return false;
  for(let i=0;i<3;i++)if(next[i]!==current[i])return next[i]>current[i];
  return false;
}
async function checkRelease(){
  if(releasePending||Date.now()-releaseChecked<30*60*1000)return;
  releaseChecked=Date.now();
  try{
    const result=await fetchOne('https://api.github.com/repos/gamelifeinfo/MangaLenta/releases/latest');
    const release=JSON.parse(result.body),version=release.tag_name;
    if(release.draft||release.prerelease||!newerRelease(version))return;
    const asset=release.assets?.find(a=>a.name==='MangaLenta-'+version.replace(/^v/,'')+'.apk');
    if(asset&&Number.isSafeInteger(asset.size)&&asset.size>0&&/^sha256:[0-9a-f]{64}$/i.test(asset.digest||'')){
      releaseDigest=asset.digest.slice(7);releaseBytes=asset.size;
      releasePending='https://github.com/gamelifeinfo/MangaLenta/releases/download/'+encodeURIComponent(version)+'/'+encodeURIComponent(asset.name);
      $('releaseUpdate').hidden=false;
      $('releaseUpdate').setAttribute('aria-label','Скачать обновление '+version);
    }
  }catch{releaseChecked=Date.now()-29*60*1000;}
}
function updateStatus(label,busy){
  const button=$('releaseUpdate');button.textContent=label;button.disabled=busy;
  button.setAttribute('aria-label',label);
}
$('releaseUpdate').onclick=()=>{
  if(!releasePending)return;
  updateStatus('0 %',true);
  App.installRelease(releasePending,releaseDigest,releaseBytes);
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkRelease();});
setTimeout(checkRelease,1200);
let mihonSourcesReady=false;
const mihonReady=initMihonSources().finally(()=>{mihonSourcesReady=true;});
$('extensionsToggle').onclick=openMihon;
$('mihonInstalledTab').onclick=()=>setMihonTab('installed');
$('mihonCatalogTab').onclick=()=>setMihonTab('catalog');
$('mihonBrowsePopular').onclick=()=>openMihonBrowse(mihonBrowseState?.source);
$('mihonBrowseLatest').onclick=()=>openMihonBrowse(mihonBrowseState?.source,true);
$('mihonBrowseMore').onclick=loadMihonBrowsePage;
$('mihonRepoForm').onsubmit=event=>{
  event.preventDefault();
  const url=$('mihonRepoUrl').value;if(url.trim())mihonTask(()=>addMihonRepository(url));
};
$('mihonRepoRefresh').onclick=()=>mihonTask(refreshMihonCatalog);
$('mihonCatalogQuery').oninput=renderMihonCatalog;
for(const id of ['mihonLanguage','mihonContent','mihonAvailability'])$(id).onchange=renderMihonCatalog;
for(const link of document.querySelectorAll('[data-home-link]'))link.onclick=()=>$(link.dataset.homeLink).click();
renderHomeReading();
renderHomePicks();
if(tourIndex>=0)positionTour();
updateChapterCount();
function refreshVisibleUpdates(){if(!document.hidden)refreshChapterUpdates();}
document.addEventListener('visibilitychange',refreshVisibleUpdates);
setInterval(refreshVisibleUpdates,chapterRefreshInterval);
refreshVisibleUpdates();
