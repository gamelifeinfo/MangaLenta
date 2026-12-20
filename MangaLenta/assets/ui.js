'use strict';
// Short confirmations stay outside lists that are rebuilt after a change.
function actionFeedback(kind,label,anchor){
  document.getElementById('actionFeedback')?.remove();
  const badge=document.createElement('div');
  badge.id='actionFeedback';
  badge.className='feedback '+kind;
  badge.setAttribute('role','status');
  const icon=text('span','','feedbackIcon');
  icon.setAttribute('aria-hidden','true');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  const paths={
    star:'M12 2 15 8.5 22 9.5 17 14.5 18.2 22 12 18.4 5.8 22 7 14.5 2 9.5 9 8.5Z',
    book:'M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20',
    down:'M12 3V15M7 10L12 15 17 10M4 16V20H20V16',
    check:'M4 12L9 17 20 6',
    error:'M12 5V13M12 18V19'
  };
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',paths[kind]);svg.append(path);icon.append(svg);
  if(kind==='star'||kind==='book'){
    for(let i=0;i<8;i++){
      const ray=document.createElement('i');
      ray.style.setProperty('--angle',i*45+'deg');icon.append(ray);
    }
    if(kind==='book')icon.append(text('b','✓'));
  }
  badge.append(icon,text('span',label));
  const host=document.querySelector('dialog[open]')||document.body;
  host.append(badge);
  if(anchor){
    anchor.classList.add('justSaved');
    setTimeout(()=>anchor.classList.remove('justSaved'),550);
  }
  const r=anchor?.isConnected?anchor.getBoundingClientRect():null;
  if(r&&r.width&&r.bottom>0&&r.top<innerHeight&&host===document.body){
    const x=Math.max(12,Math.min(innerWidth-badge.offsetWidth-12,r.left+(r.width-badge.offsetWidth)/2));
    badge.style.left=x+'px';
    badge.style.top=(r.top>88?r.top-72:r.bottom+14)+'px';
  }
  setTimeout(()=>badge.remove(),1900);
}


// Animate only the changed surface. Reader geometry is also used to save the page.
const readerMotion=(()=>{
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const active=new Map();
  const ease='cubic-bezier(.2,.75,.22,1)';
  function play(el,frames,duration,delay=0){
    if(!el?.animate||reduce.matches||document.hidden)return;
    const old=active.get(el);
    if(old)old.cancel();
    const animation=el.animate(frames,{duration,delay,easing:ease,fill:'backwards'});
    active.set(el,animation);
    animation.onfinish=animation.oncancel=()=>{if(active.get(el)===animation)active.delete(el);};
  }
  function stop(){
    for(const animation of active.values())animation.cancel();
    active.clear();
  }
  reduce.addEventListener?.('change',stop);
  addEventListener('resize',stop);
  const groups=['home','saved history trophy','updates','recommend top guide extensions mihonBrowse'];
  const group=id=>groups.findIndex(names=>names.split(' ').includes(id));
  const pill='.appNavItem[aria-current="page"] .navPill';
  const tabs='.libTab[aria-selected="true"],.exploreTab[aria-selected="true"]';
  function position(el){
    if(!el)return null;
    return (el.querySelector('.movingPlate')||el).getBoundingClientRect();
  }
  function glide(from,el){
    if(!from?.width||!el||!el.animate||reduce.matches)return;
    const to=el.getBoundingClientRect();
    const x=from.left-to.left,y=from.top-to.top;
    if(!to.width||Math.abs(x)+Math.abs(y)<2||Math.abs(y)>innerHeight*.65||from.bottom<0||from.top>innerHeight)return;
    let plate=el.querySelector('.movingPlate');
    if(!plate){
      plate=document.createElement('span');plate.className='movingPlate';
      plate.setAttribute('aria-hidden','true');el.append(plate);
    }
    play(plate,[{transform:'translate('+x+'px,'+y+'px) scaleX('+from.width/to.width+')'},{transform:'none'}],245);
  }
  function before(from,to){
    if(reduce.matches||document.hidden||from===to||from==='reader'||to==='reader')return;
    const a=group(from),b=group(to),same=a===b&&a>=0;
    const oldTab=same?position($(from).querySelector(tabs)):null;
    const oldNav=position(document.querySelector(pill));
    const direction=same?Math.sign(groups[a].indexOf(to)-groups[a].indexOf(from)):Math.sign(b-a);
    return ()=>{
      glide(oldNav,document.querySelector(pill));
      glide(oldTab,$(to).querySelector(tabs));
      const target=$(to);
      const vertical=from==='settings'||to==='settings'||from==='details'||to==='details';
      const offset=vertical?'0 '+(to==='settings'||to==='details'?10:-8)+'px':(direction*12)+'px 0';
      // Do not transform main: it may contain fixed overlays and scroll anchors.
      const content=Array.from(target.children).filter(el=>!el.hidden&&
        !el.matches('header, .libTabs, .exploreTabs, .pageHead, h1, .trophyHeading, dialog, script, template'));
      for(const el of content.slice(0,8)){
        play(el,[{opacity:.42,translate:offset},{opacity:1,translate:'0 0'}],185);
      }
    };
  }
  function shelf(changeMode){
    const list=$('savedList');
    if(reduce.matches||screen!=='saved')return;
    const old=changeMode?Array.from(list.children).slice(0,12).map(el=>el.getBoundingClientRect()):[];
    return ()=>{
      const cards=Array.from(list.children).slice(0,12);
      const rects=cards.map(el=>el.getBoundingClientRect());
      cards.forEach((card,i)=>{
        const rect=rects[i],start=old[i];
        if(rect.top>innerHeight||rect.bottom<0)return;
        const x=start?Math.max(-64,Math.min(64,start.left-rect.left)):0;
        const y=start?Math.max(-42,Math.min(42,start.top-rect.top)):10;
        play(card,[{opacity:.24,translate:x+'px '+y+'px',scale:.975},{opacity:1,translate:'0 0',scale:1}],220,Math.min(i,5)*22);
      });
    };
  }
  return {before,shelf,stop};
})();


let navigationVersion=0;
const $=id=>document.getElementById(id);
function store(key,value){
  try{vault.setItem(key,value);return true;}
  catch{storageWarning();return false;}
}
function svgIcon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.classList.add('ic');svg.setAttribute('aria-hidden','true');
  const use=document.createElementNS('http://www.w3.org/2000/svg','use');
  use.setAttribute('href','#'+name);
  svg.append(use);return svg;
}
function setTheme(dark,initial=false){
  if(!initial)readerMotion.stop();
  if(!initial){
    document.documentElement.classList.add('theme-switching');
    void document.documentElement.offsetHeight;
  }
  document.documentElement.dataset.theme=dark?'dark':'light';
  $('themeGlyph').replaceChildren(svgIcon(dark?'ic-sun':'ic-moon'));
  $('themeLabel').textContent=dark?'Светлая тема':'Тёмная тема';
  $('theme').setAttribute('aria-label',dark?'Включить светлую тему':'Включить тёмную тему');
  window.App?.theme?.(dark);
  if(!initial)window.scheduleReadingWidget?.();
  if(!initial)requestAnimationFrame(()=>document.documentElement.classList.remove('theme-switching'));
}
const preference=vault.getItem('theme');
setTheme(preference?preference==='dark':true,true);
$('theme').onclick=()=>{const dark=document.documentElement.dataset.theme!=='dark';setTheme(dark);vault.setItem('theme',dark?'dark':'light');closeMenu(true);};
let savedTitles=[];
try{const data=JSON.parse(vault.getItem('savedTitles')||'[]');if(Array.isArray(data))savedTitles=data.filter(v=>v&&typeof v.title==='string');}catch{}

const thumbnailJobs=new WeakMap();

const pendingTotals=new WeakMap();

const savedThumbObserver=thumbnailObserver(),historyThumbObserver=thumbnailObserver(),updatesThumbObserver=thumbnailObserver();

const completedShelf='Прочитано';
const shelves=['Читаю','Буду читать',completedShelf,'Дроп',...JSON.parse(vault.getItem('customShelves')||'[]')];
let selectedShelf=shelves[0];
let savedViewMode=vault.getItem('savedView')==='list'?'list':'grid';
let savedRenderToken=0;

$('savedViewToggle')?.addEventListener('click',()=>{
  const animate=readerMotion.shelf(true);
  savedViewMode=savedViewMode==='grid'?'list':'grid';
  store('savedView',savedViewMode);
  syncSavedViewButton();
  renderSaved();animate?.();
});

$('savedFilter')?.addEventListener('input',()=>{if(screen==='saved')renderSaved();});
$('savedToggle').onclick=()=>{selectedShelf=shelves[0];if($('savedFilter'))$('savedFilter').value='';renderSaved();show('saved');};
const trophyFormats=new Map([
  ['all','Все'],['манга','Манга'],['манхва','Манхва'],['маньхуа','Маньхуа'],['комикс','Комиксы'],['other','Другое']
]);
const trophyObserver=thumbnailObserver();
let trophyFormat='all',trophyWidth=0,trophyPick=null;

// Корешок: ширина от числа глав, высота чуть гуляет, цвет — из обложки (картинка под тонировкой)

// Выбранная книга — объёмная, обложкой к зрителю. Манга переплетена справа, остальное — слева

$('trophyToggle').onclick=openTrophy;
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
function metaLine(t){return [t.year,t.format,matureTitle(t)?'18+':''].filter(Boolean).join(', ');}
const releaseLabels={ongoing:'Выходит',completed:'Завершён',hiatus:'На паузе',cancelled:'Прекращён'};
let releaseStatusPriority=-1;
function displayReleaseStatus(element,value){
  element.textContent=releaseLabels[publicationStatus(value)]||'';
  element.hidden=!element.textContent;
}
function setSeriesMeta(t,priority=1){
  const el=$('seriesMeta');if(t.year)el.dataset.year=t.year;if(t.format)el.dataset.format=t.format;
  if(matureTitle(t))el.dataset.contentRating='18+';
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
    if($('poster').hidden){$('poster').src=poster;$('poster').hidden=false;setHeroBackdrop(poster);}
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
function setHeroBackdrop(url){
  const ov=$('overview');
  const bg=url?'url("'+url.replace(/"/g,'\\"')+'")':'';
  const hero=ov.querySelector('.heroBackdrop');if(hero)hero.style.backgroundImage=bg;
  const aura=ov.querySelector('.posterAura');if(aura)aura.style.backgroundImage=bg;
}
function clearOverview(){
  $('relatedTitles').hidden=true;$('relatedTitles').replaceChildren();
  setHeroBackdrop('');
  titleSourcePool.clear();currentSearchEntry=null;
  delete $('seriesMeta').dataset.contentRating;
  releaseStatusPriority=-1;delete $('seriesMeta').dataset.releaseStatus;
  delete $('seriesMeta').dataset.year;delete $('seriesMeta').dataset.format;setSeriesMeta({});setDescriptionExpanded(false);$('storyToggle').hidden=true;catalogueTask=null;$('storyFull').textContent='';$('storyFull').hidden=$('storyTeaser').hidden=true;$('rating').textContent='';$('poster').onload=$('poster').onerror=null;
  bestCoverScore=-1;testedCovers.clear();$('savedContinue').hidden=true;$('savedContinue').disabled=false;if($('openChaptersBtn'))$('openChaptersBtn').hidden=true;if($('sourcesAccordion')){$('sourcesAccordion').hidden=true;$('sourcesAccordion').open=false;}
  $('rating').hidden=true;overviewKey='';overviewToken++;coverBatch=0;clearTimeout(coverTimer);covers.clear();$('overview').hidden=true;$('poster').hidden=true;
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
      setHeroBackdrop(best.url);
      const visit=viewed.find(v=>v.key===key||normalizeTitle(v.title)===key);
      if(visit&&visit.cover!==best.url){visit.cover=best.url;store('viewedTitles',JSON.stringify(viewed));}
      const i=savedIndex({title:series,names:titles(t)});
      if(i>=0&&savedTitles[i].cover!==best.url){savedTitles[i].cover=best.url;store('savedTitles',JSON.stringify(savedTitles));}
      window.scheduleReadingWidget?.();
      if(screen==='reader'&&!foldKey)syncFoldCover();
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
try{mark=JSON.parse(vault.getItem('bookmark'));}catch(e){}
let library=[];
try{library=JSON.parse(vault.getItem('readingHistory')||'[]');if(!Array.isArray(library))library=[];}catch(e){}
const followed=[];
try{
  const data=JSON.parse(vault.getItem('chapterSubscriptions')||'[]');
  if(Array.isArray(data))followed.push(...data.filter(t=>t?.s&&t.id&&Array.isArray(t.known)&&Array.isArray(t.unread)));
}catch{}
let viewed=[];
try{const list=JSON.parse(vault.getItem('viewedTitles')||'[]');if(Array.isArray(list))viewed=list;}catch{}
function trackView(title,names){
  const key=normalizeTitle(knownTitle(title)?.title||title);
  let row=viewed.find(v=>v.key===key);
  if(!row){row={key,title,names};viewed.push(row);}
  row.time=Date.now();
  if(viewed.length>200){viewed.sort((a,b)=>(b.time||0)-(a.time||0));viewed.length=200;}
  store('viewedTitles',JSON.stringify(viewed));
}
function remember(snap){
  const canonical=normalizeTitle(knownTitle(snap.title)?.title||snap.title);
  const related=library.find(x=>x.key===canonical||x.snap.s===snap.s&&x.snap.id===snap.id||selected?.historyKey&&x.key===selected.historyKey);
  const key=related?.key||canonical;
  let entry=related;
  const previous=entry&&{...entry,chapters:[...entry.chapters]};
  if(!entry){entry={key,chapters:[],snap};library.push(entry);}
  const chapterKey=(snap.v||'')+'|'+(snap.n||snap.c);
  if(entry.snap.v==null&&entry.snap.c===snap.c&&entry.snap.s===snap.s)entry.chapters=entry.chapters.map(k=>k==='|'+(snap.n||snap.c)?chapterKey:k);
  if(!entry.chapters.includes(chapterKey))entry.chapters.push(chapterKey);
  entry.snap=snap;entry.time=Date.now();
  try{
    vault.batch(nativeStorage?{entry:JSON.stringify(entry),bookmark:JSON.stringify(snap)}:
      {readingHistory:JSON.stringify(library),bookmark:JSON.stringify(snap)});
  }catch{if(previous)Object.assign(entry,previous);else library.pop();storageWarning();return false;}
  window.scheduleReadingWidget?.();
  if(selected?.commitSwitch&&selected.s.name===snap.s&&selected.t.id===snap.id){selected.commitSwitch();delete selected.commitSwitch;}
  markFollowedChapter(snap);
  return true;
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
    if(!store('readingHistory',value))throw Error('Не удалось записать историю');
    if(!nativeStorage&&vault.getItem('readingHistory')!==value)throw Error('Не удалось сохранить историю на устройстве');
    library=next;
  }
  return {titles:touched.size,chapters};
}
const same=(a,b)=>a?.toLocaleLowerCase('ru').trim()===b?.toLocaleLowerCase('ru').trim();
function setReadingMode(hide){
  $('reader').classList.toggle('immersive',hide);window.App?.readingMode?.(hide);
  updateReaderHud();
}
function updateReaderHud(){
  const hud=$('readerHud');if(!hud)return;
  const hide=screen!=='reader'||!$('reader').classList.contains('immersive')||chapterReader.settings.hud==='off'||!selected;
  hud.hidden=hide;if(hide)return;
  const c=selected.rows?.[currentIndex];
  const chText=c?(c.n!=null&&c.n!==''?'Гл. '+c.n:c.label):'';
  let posText='';
  if(chapterReader.active&&chapterReader.pages.length){
    posText=(chapterReader.index+1)+' / '+chapterReader.pages.length;
  }else if(!chapterReader.active){
    const chPages=[...strip.querySelectorAll('.page')].filter(p=>Number(p.dataset.i)===currentIndex);
    if(chPages.length){
      const firstRect=chPages[0].getBoundingClientRect(),lastRect=chPages[chPages.length-1].getBoundingClientRect();
      const totalH=Math.max(1,lastRect.bottom-firstRect.top);
      const pct=Math.max(0,Math.min(100,Math.round(((readerTop()-firstRect.top)/totalH)*100)));
      posText=pct+'%';
    }
  }
  const timeStr=new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  hud.textContent=[chText,posText,timeStr].filter(Boolean).join(' · ');
}
let readerToastTimer=0;
function showReaderToast(msg){
  const el=$('readerToast');if(!el)return;
  clearTimeout(readerToastTimer);el.textContent=msg;el.hidden=false;
  readerToastTimer=setTimeout(()=>{el.hidden=true;},2400);
}

// Scroll zoom (vertical strip)
let scrollZoom=1,scrollPinch=null;
function setScrollZoom(nextZoom,clientX=innerWidth/2,clientY=innerHeight/2){
  const stage=$('readerStage');if(!stage||(chapterReader.active&&nextZoom!==1))return;
  let z=Math.max(1,Math.min(3,nextZoom));if(z<1.03)z=1;
  const prevZ=scrollZoom;
  const rect=strip.getBoundingClientRect();
  const relX=rect.width?(clientX-rect.left)/rect.width:0.5;
  const docY=window.scrollY+clientY-strip.offsetTop;
  scrollZoom=z;
  if(z<=1){
    strip.style.removeProperty('--scroll-zoom');stage.classList.remove('scrollZoomed');stage.scrollLeft=0;
  }else{
    strip.style.setProperty('--scroll-zoom',String(z));stage.classList.add('scrollZoomed');
  }
  if(prevZ!==z){
    const targetY=Math.max(0,strip.offsetTop+docY*(z/prevZ)-clientY);
    window.scrollTo(0,targetY);
    if(z>1)stage.scrollLeft=Math.max(0,relX*strip.offsetWidth-clientX);
  }
}
function resetScrollZoom(){
  chapterReader.cancelTap();scrollPinch=null;setScrollZoom(1);
}

// Autoscroll (vertical strip)
const autoScrollSpeeds=[0.5,1,1.5,2.5,4];
let autoScrollIdx=1,autoScrollActive=false,autoScrollTouching=false,autoScrollPausedUntil=0,autoScrollFrame=0,autoScrollLastTs=0,autoScrollCarry=0;
function syncAutoScrollUi(){
  const btn=$('autoScrollToggle'),bar=$('autoScrollBar'),sp=$('autoScrollSpeed');
  if(btn)btn.setAttribute('aria-pressed',String(autoScrollActive));
  if(bar)bar.hidden=!autoScrollActive||chapterReader.active||screen!=='reader';
  if(sp)sp.textContent=autoScrollSpeeds[autoScrollIdx].toFixed(1)+'×';
}
function stopAutoScroll(){
  autoScrollActive=false;cancelAnimationFrame(autoScrollFrame);autoScrollFrame=0;autoScrollCarry=0;syncAutoScrollUi();
}
function startAutoScroll(){
  if(chapterReader.active||screen!=='reader')return;
  autoScrollActive=true;autoScrollLastTs=0;autoScrollCarry=0;syncAutoScrollUi();
  const tick=ts=>{
    if(!autoScrollActive||chapterReader.active||screen!=='reader'){stopAutoScroll();return;}
    if(autoScrollLastTs&&!autoScrollTouching&&!$('textLens').open&&ts>=autoScrollPausedUntil){
      const dt=Math.min(100,ts-autoScrollLastTs);
      autoScrollCarry+=(75*autoScrollSpeeds[autoScrollIdx]*dt)/1000;
      if(autoScrollCarry>=1){const px=Math.floor(autoScrollCarry);autoScrollCarry-=px;window.scrollBy(0,px);}
    }
    autoScrollLastTs=ts;
    autoScrollFrame=requestAnimationFrame(tick);
  };
  autoScrollFrame=requestAnimationFrame(tick);
}
$('autoScrollToggle')?.addEventListener('click',()=>{if(autoScrollActive)stopAutoScroll();else startAutoScroll();});
$('autoScrollSlower')?.addEventListener('click',()=>{autoScrollIdx=Math.max(0,autoScrollIdx-1);syncAutoScrollUi();});
$('autoScrollFaster')?.addEventListener('click',()=>{autoScrollIdx=Math.min(autoScrollSpeeds.length-1,autoScrollIdx+1);syncAutoScrollUi();});
$('autoScrollStop')?.addEventListener('click',stopAutoScroll);

let down=null;
const strip=$('strip');
const chapterReader=new ChapterReader((event,delta)=>{
  if(event==='page'){resetCaptionTour();scheduleCaptions();save();updateReaderHud();}
  if(event==='chapter')stepChapter(delta);
  if(event==='chrome')setReadingMode(!$('reader').classList.contains('immersive'));
  if(event==='settings')changeReaderSettings();
});
function bindPanelHold(target,reader,active,toggle){
  let press=null;
  const cancel=()=>{clearTimeout(press?.timer);press=null;};
  target.addEventListener('pointerdown',e=>{
    cancel();
    const lens=Number(reader.settings.textLens)>0&&reader.settings.panelGesture!=='hold'&&reader.settings.zoomGesture!=='hold';
    if(!active()||!e.isPrimary||e.button!==0||(!lens&&reader.settings.panelGesture!=='hold'&&reader.settings.zoomGesture!=='hold')||e.target.closest('button,a,input,select'))return;
    const edge=reader.active?Number(reader.settings.tapWidth||24)/100:.15;
    const x=e.clientX/innerWidth;
    if(!lens&&(x<=edge||x>=1-edge))return;
    const start={x:e.clientX,y:e.clientY,id:e.pointerId};
    press=start;
    start.timer=setTimeout(()=>{
      if(press!==start||!active())return;
      cancel();reader.lastTap=null;reader.pointer=null;reader.panDrag=null;
      clearTimeout(reader.tapTimer);
      toggle(start.x,start.y,lens);
    },Number(reader.settings.holdDelay)||500);
  },true);
  target.addEventListener('pointermove',e=>{
    if(press&&(press.id!==e.pointerId||Math.hypot(e.clientX-press.x,e.clientY-press.y)>10))cancel();
  },true);
  for(const name of ['pointerup','pointercancel','lostpointercapture'])target.addEventListener(name,cancel,true);
  target.addEventListener('contextmenu',e=>{if(!e.target.closest('button,a'))e.preventDefault();});
  return cancel;
}
const cancelPanelHold=bindPanelHold(strip,chapterReader,()=>screen==='reader'&&!document.hidden,(x,y,lens)=>{
  down=null;chapterReader.cancelTap();
  if(lens){showTextLens(x,y);return;}
  if(chapterReader.settings.zoomGesture==='hold'){chapterReader.togglePageZoom(x,y);return;}
  setReadingMode(!$('reader').classList.contains('immersive'));
});
document.addEventListener('visibilitychange',cancelPanelHold);
addEventListener('resize',cancelPanelHold);
strip.addEventListener('touchstart',e=>{
  if(chapterReader.active)return;
  autoScrollTouching=true;
  if(e.touches.length===2){
    chapterReader.cancelTap();down=null;
    const [a,b]=e.touches;
    scrollPinch={dist:Math.max(10,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)),zoom:scrollZoom};
  }
},{passive:true});
strip.addEventListener('touchmove',e=>{
  if(chapterReader.active||!scrollPinch||e.touches.length!==2)return;
  e.preventDefault();
  const [a,b]=e.touches;
  const dist=Math.max(10,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY));
  setScrollZoom(scrollPinch.zoom*(dist/scrollPinch.dist),(a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2);
},{passive:false});
strip.addEventListener('touchend',e=>{
  if(e.touches.length<2)scrollPinch=null;
  if(e.touches.length===0){autoScrollTouching=false;autoScrollPausedUntil=performance.now()+550;}
},{passive:true});
strip.addEventListener('touchcancel',()=>{scrollPinch=null;autoScrollTouching=false;autoScrollPausedUntil=performance.now()+550;},{passive:true});
strip.addEventListener('pointerdown',e=>{
  if(chapterReader.active)return;
  autoScrollTouching=true;
  if(!e.isPrimary||e.target.closest('button,a')||scrollPinch){down=null;return;}
  down={x:e.clientX,y:e.clientY,t:performance.now()};
});
strip.addEventListener('pointercancel',()=>{down=null;autoScrollTouching=false;autoScrollPausedUntil=performance.now()+550;});
strip.addEventListener('pointerup',e=>{
  autoScrollTouching=false;autoScrollPausedUntil=performance.now()+550;
  const t=performance.now(),x=e.clientX,y=e.clientY;
  if(scrollPinch||!down||!e.isPrimary||t-down.t>320||Math.hypot(x-down.x,y-down.y)>15){down=null;return;}
  down=null;
  if(x>innerWidth*.15&&x<innerWidth*.85)chapterReader.centerTap(x,y);
});
function closeMenu(){}
const adultSourcesToggle=$('adultSourcesToggle');
adultSourcesToggle.checked=adultSourcesEnabled();
let adultSourcesAtSettingsOpen=false,settingsAccountChanged=false;
adultSourcesToggle.onchange=()=>{
  store('adultSources',String(adultSourcesToggle.checked));
  generation++;hideHints();closeSourceSearch();currentHints=[];searchCache.clear();shikiHits.clear();
  topFeed=null;$('topList').replaceChildren();resetCategoryFeed();$('recList').replaceChildren();
  categoryTagsLoaded=false;libTags.clear();
  for(const key of categoryTags.keys())if(key.startsWith('lib-'))categoryTags.delete(key);
  renderCategoryTags();
};
$('settingsToggle').onclick=()=>{
  adultSourcesAtSettingsOpen=adultSourcesToggle.checked;settingsAccountChanged=false;
  refreshYomihaAccountLabel();refreshLibAccountLabels();
  try{const r=JSON.parse(vault.getItem('lastOpenTime'));if(r){
    const sec=n=>(n/1000).toLocaleString('ru',{maximumFractionDigits:2})+' с';
    $('resumeStats').hidden=false;$('resumeStats').querySelector('p').textContent=r.source+' · '+r.title+' · До картинки '+sec(r.total)+' · Адреса страниц '+sec(r.pages)+' · Картинка '+sec(r.image)+(r.list==null?'':' · Оглавление '+sec(r.list));
  }}catch{}
  show('settings');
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
$('support')?.addEventListener('click',()=>App.openSupport());
let detailsParent='home';
let recommendationScroll=null;
function returnToRecommendations(){
  const y=recommendationScroll;
  goHome();show('recommend');scrollTo(0,y||0);
}
$('backToRecommendations').onclick=returnToRecommendations;
let foldRequest=0,foldKey='';
function fullPosterUrl(url){
  if(!url?.startsWith('/page?'))return url;
  const params=new URLSearchParams(url.slice(6)),raw=params.get('u');
  const prefix='https://manga-shi.org/media/covers/thumbnails/thumb_';
  return raw?.startsWith(prefix)?hintImageUrl(raw.replace('/thumbnails/thumb_','/'),params.get('ref')):url;
}
function syncFoldCover(book=screen==='reader'?selected:null){
  if(!window.App?.setFoldCover)return;
  const enabled=chapterReader.settings.foldCover==='on';
  const key=book&&enabled?JSON.stringify([book.s.name,book.t.id,book.t.title]):'';
  if(key===foldKey)return;
  foldKey=key;
  const token=++foldRequest;
  App.setFoldCover('');
  if(!key)return;
  const {s,t}=book;
  const candidates=[...new Set([
    hintImageUrl(t.cleanCover||t.cover,s.ref),t.hintCover,
    savedTitles[savedIndex(t)]?.cover,
    viewed.find(v=>v.key===(book.seriesKey||normalizeTitle(titleName(t))))?.cover,
    hintCover(t)
  ].filter(Boolean))];
  let best=0;
  const improve=async()=>{
    if(best>=1000||s.mature||s.mihonKey||s===senkuro||!enabledSources().includes(senkuro))return;
    const names=new Set(titles(t).map(normalizeTitle).filter(Boolean));
    const guide=guideLookup([...names]);
    if(t.contentRating==='18+'&&guide<0)return;
    const matches=(await lookup(senkuro,guide>=0?starterTitles[guide].title:titleName(t))).filter(hit=>
      hit.cover&&titles(hit).some(name=>names.has(normalizeTitle(name))));
    if(token!==foldRequest||matches.length!==1)return;
    const url=hintImageUrl(matches[0].cover,senkuro.ref);
    if(url&&url!==currentUrl)load(url,true);
  };
  let currentUrl='';
  const load=(url,upgrade=false)=>{
    if(token!==foldRequest)return;
    if(!url){if(!best)foldKey='';return;}
    currentUrl=url;
    const img=new Image();
    const fallback=()=>{if(!upgrade)load(candidates.shift());};
    img.onerror=fallback;
    img.onload=()=>{
      if(token!==foldRequest)return;
      try{
        const quality=Math.min(img.naturalWidth,img.naturalHeight*1248/1972);
        if(quality<=best)return;
        const canvas=document.createElement('canvas');
        const factor=Math.min(1,1248/img.naturalWidth,1972/img.naturalHeight);
        canvas.width=Math.round(img.naturalWidth*factor);
        canvas.height=Math.round(img.naturalHeight*factor);
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        App.setFoldCover(canvas.toDataURL('image/png').split(',')[1]);
        best=quality;
        if(!upgrade)improve().catch(()=>{});
      }catch{fallback();}
    };
    const full=fullPosterUrl(url);
    if(full!==url)img.onerror=()=>{img.onerror=fallback;img.src=url;};
    img.src=full;
  };
  if(candidates.length)load(candidates.shift());
  else improve().catch(()=>{}).finally(()=>{if(token===foldRequest&&!currentUrl)foldKey='';});
}
function show(id){
  window.resetCaptionTour?.(true);
  if($('textLens').open)$('textLens').close();
  const enter=readerMotion.before(screen,id);
  cancelPanelHold();chapterReader.cancelTap();
  navigationVersion++;
  if(screen==='recommend'&&id==='details'&&detailsParent==='recommend'&&categoryFeed?.multi)categoryFeed.scroll=scrollY;
  else if(screen==='recommend'&&id!=='recommend'&&recommendationScroll===null){
    clearCategories();$('recQuery').value='';searchRecommendations();
  }
  if(typeof releaseAnchor==='function')releaseAnchor();
  if(id!=='reader'){
    if(screen==='reader')releaseOffline();
    stopAutoScroll();resetScrollZoom();
    cancelWarm();chapterReader.reset();
    if(chapterReader.dialog.open)chapterReader.dialog.close();
  }
  closeMenu();
  down=null;
  if(id!=='reader'&&$('reader').classList.contains('immersive'))setReadingMode(false);
  if(id==='home'){
    $('saveOverview').refresh?.();
    if(!$('welcome').hidden){renderHomeReading();renderHomePicks();}
  }
  screen=id;for(const s of ['home','details','reader','history','saved','trophy','guide','recommend','top','updates','settings','extensions','mihonBrowse'])$(s).hidden=s!==id;
  if($('appNav'))$('appNav').hidden=id==='reader';
  const navTab={home:'home',saved:'library',history:'library',trophy:'library',updates:'updates',recommend:'catalog',top:'catalog',guide:'catalog',extensions:'catalog',mihonBrowse:'catalog'}[id]||'';
  for(const item of document.querySelectorAll('.appNavItem')){
    if(item.dataset.nav===navTab)item.setAttribute('aria-current','page');
    else item.removeAttribute('aria-current');
  }
  syncFoldCover();
  window.App?.setVolumeKeys?.(id==='reader'&&(chapterReader.settings.volumeKeys==='on'||chapterReader.settings.autoLens==='on'));
  if(id==='recommend')refreshDiscoverySources();
  if(id==='updates')renderChapterUpdates();
  scrollTo(0,id==='recommend'?categoryFeed?.scroll||0:0);
  enter?.();
}
function back(){
  if(captionTour.seek){interruptCaptionSeek();return;}
  if($('textLens').open){$('textLens').close();return;}
  if(chapterReader.dialog.open){chapterReader.dialog.close();return;}
  if($('infoDialog').open){$('infoDialog').close();return;}
  if(!$('walkthrough').hidden){advanceTour();return;}
  if(screen==='settings'){
    show('home');
    if((settingsAccountChanged||adultSourcesAtSettingsOpen!==adultSourcesToggle.checked)&&$('query').value.trim()&&!$('resultsHeading').hidden)$('search').requestSubmit();
    $('settingsToggle').focus({preventScroll:true});
    return;
  }
  if(screen==='reader'){save();session++;$('strip').replaceChildren();show('details');updateChapterList();}
  else if(screen==='details'){session++;show(detailsParent);if(detailsParent==='history')resume();}
  else if(screen==='mihonBrowse')show('extensions');
  else if(['history','saved','trophy','guide','recommend','top','updates','extensions'].includes(screen))show('home');
  else if(screen==='home'&&!$('sourceSearch').hidden)goHome();
  else if(screen==='home'&&recommendationScroll!==null)returnToRecommendations();
  else if(screen==='home'&&$('welcome').hidden)goHome();
  else App.closeApp();
}
for(const b of document.querySelectorAll('.back'))b.onclick=back;
$('openReaderCard').onclick=()=>{if(selected)openTitleCard(selected.t);};

let preferredList=null;

const chapterRefreshInterval=15*60*1000;
let chapterRefresh=null;
const chapterUpdateErrors=new Map();

// Titles from Mihon extensions are also checked natively in the background (ChapterUpdateJob).

$('updatesToggle').onclick=openChapterUpdates;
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
    const list=readingList(s,t).then(rows=>{report.list=Math.round(performance.now()-listAt);if(report.total!=null&&JSON.parse(vault.getItem('lastOpenTime')||'null')?.started===report.started)vault.setItem('lastOpenTime',JSON.stringify(report));return rows;}).catch(()=>null);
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
  const books=new Map(viewed.map(t=>[t.key,{t,time:t.time}]));
  for(const entry of library){
    const key=entry.snap.seriesKey&&books.has(entry.snap.seriesKey)?entry.snap.seriesKey:entry.key;
    const row=books.get(key);
    books.set(key,{t:row?.t||entry.snap,snap:entry.snap,time:Math.max(row?.time||0,entry.time||0)});
  }
  if($('clearHistory'))$('clearHistory').hidden=!books.size;
  if(!books.size)box.append(text('p','Здесь появятся открытые тобой произведения.','note'));
  for(const [key,{t,snap}] of [...books.entries()].sort((a,b)=>b[1].time-a[1].time)){
    const line=text('div','','historyLine');
    const button=action('',()=>searchStory(t),'savedRow');
    const label=text('span',catalogueTitle(t).title);const facts=metaLine({...t,...profileFor(t)});if(facts)label.append(text('small',facts,'publication'));label.append(text('small',snap?bookmarkPosition(snap):'Открыта карточка','savedCount'));
    button.append(titleThumbnail(savedTitles[savedIndex(t)]||t,historyThumbObserver),label);
    line.append(button);
    if(snap&&readingSource(snap)){
      const play=action('',()=>resumeAt(snap,'history'),'savedPlay');
      play.replaceChildren(svgIcon('ic-play'));
      play.setAttribute('aria-label','Продолжить · '+catalogueTitle(t).title+' · '+snap.label);
      line.append(play);
    }
    const del=action('',()=>{
      const names=new Set(titles(t).map(normalizeTitle).concat(key));
      viewed=viewed.filter(v=>!names.has(v.key));
      window.scheduleReadingWidget?.();
      library=library.filter(e=>!names.has(e.key)&&!names.has(e.snap?.seriesKey));
      store('viewedTitles',JSON.stringify(viewed));
      store('readingHistory',JSON.stringify(library));
      resume();
    },'historyDelete');
    del.replaceChildren(svgIcon('ic-trash'));
    del.setAttribute('aria-label','Удалить из истории · '+catalogueTitle(t).title);
    line.append(del);
    box.append(line);
  }
}
$('clearHistory')?.addEventListener('click',()=>{
  openInfo('Очистить историю?',body=>{
    body.append(text('p','Удалить все записи истории просмотров и чтения? Закладки сохранятся.'));
    const confirm=action('Очистить историю',()=>{
      viewed=[];library=[];mark=null;window.scheduleReadingWidget?.();
      store('viewedTitles','[]');store('readingHistory','[]');vault.removeItem('bookmark');
      $('infoDialog').close();resume();
    },'mihonAction');
    body.append(confirm);
  });
});
function openHistory(){resume();show('history');}
$('historyToggle').onclick=openHistory;
const homeThumbObserver=thumbnailObserver();
async function openRecentSnap(snap,title){
    const version=navigationVersion;
    try{
      const cached=await offlineTx('readonly',books=>books.get(JSON.stringify([snap.s,snap.id,snap.c])));
      if(version!==navigationVersion)return;
      if(cached)return openOffline(cached);
    }catch{}
    if(version===navigationVersion)readingSource(snap)?resumeAt(snap,'home'):searchStory(title);
}
function renderHomeReading(){
  const area=$('homeRecent');
  homeThumbObserver.disconnect();
  const recent=library.filter(row=>row?.snap?.title&&row.snap.c)
    .sort((a,b)=>(b.time||0)-(a.time||0)).slice(0,8);
  if(!recent.length){
    area.replaceChildren(text('p','Здесь появятся главы, которые ты начнёшь читать.','homeReadingEmpty'));
    return;
  }
  const first=recent[0];
  const firstTitle=viewed.find(row=>row.key===first.snap.seriesKey||row.key===first.key)||first.snap;
  const firstSource=savedTitles[savedIndex(firstTitle)]||firstTitle;
  const heroBg=text('div','','homeHeroBg');
  const heroThumb=titleThumbnail(firstSource,homeThumbObserver,false,src=>{
    heroBg.style.backgroundImage='url("'+src.replace(/"/g,'\\"')+'")';
  });
  const heroPoster=text('div','','homeHeroPoster');heroPoster.append(heroThumb);
  const heroBody=text('div','','homeHeroBody');
  const pos=[readableChapter(first.snap)];
  if(!first.snap.web&&Number.isInteger(first.snap.page))pos.push('Стр. '+(first.snap.page+1));

  heroBody.append(text('span','Сейчас читаю','heroTag'),text('h3',catalogueTitle(firstTitle).title),text('p',pos.join(' · '),'homeHeroMeta'));
  const firstFrac=readingFraction(first.snap);
  if(firstFrac!==null){
    const track=text('div','','progressTrack');
    const fill=text('span','','progressFill');
    fill.style.width=Math.round(firstFrac*100)+'%';
    track.append(fill);heroBody.append(track);
  }
  const cta=text('span','','heroCta');
  cta.append(svgIcon('ic-play'),text('span','Продолжить'));
  heroBody.append(cta);
  const hero=action('',()=>openRecentSnap(first.snap,firstTitle),'homeHeroCard');
  hero.append(heroBg,heroPoster,heroBody);
  area.replaceChildren(hero,action('Найти похожую мангу',()=>openSimilar(firstTitle),'actionPill'));
  if(recent.length>1){
    const strip=text('div','','homeRecentStrip');
    for(const {snap,key} of recent.slice(1)){
      const title=viewed.find(row=>row.key===snap.seriesKey||row.key===key)||snap;
      const tile=action('',()=>openRecentSnap(snap,title),'homeRecentTile');
      const thumb=titleThumbnail(savedTitles[savedIndex(title)]||title,homeThumbObserver);
      const overlay=text('span','','posterOverlay');
      const shortPos=chapterCaption(snap);
      overlay.append(text('strong',catalogueTitle(title).title),text('small',shortPos));
      tile.append(thumb,overlay);
      const frac=readingFraction(snap);
      if(frac!==null){
        const track=text('span','','progressTrack posterProgress');
        const fill=text('span','','progressFill');
        fill.style.width=Math.round(frac*100)+'%';
        track.append(fill);tile.append(track);
      }
      strip.append(tile);
    }
    area.append(strip);
  }
}
function searchStory(t,fromRecommendations=false){
  goHome(fromRecommendations);
  chosen={...t,names:strings([t.names,titles(knownTitle(t.title)||t)])};
  $('query').value=t.title;syncClear();$('search').requestSubmit();
}
function openTitleCard(t){
  searchStory({title:titleName(t),names:strings([titleName(t),titles(t)])});
}
let preferredSources={};
try{preferredSources=JSON.parse(vault.getItem('preferredSourceByTitle')||'{}')||{};}catch{}
function setPreferredSource(seriesKey,sourceName){
  if(!seriesKey||!sourceName)return;
  preferredSources[seriesKey]=sourceName;
  store('preferredSourceByTitle',JSON.stringify(preferredSources));
}
const titleSourcePool=new Map();
let currentSearchEntry=null;

function goHome(fromRecommendations=false){
  recommendationScroll=fromRecommendations===true?scrollY:null;
  $('backToRecommendations').hidden=recommendationScroll===null;
  if(screen==='reader')save();
  closeSourceSearch();
  revealTitlePanel();$('titlePanel').classList.remove('revealed');
  $('results').classList.remove('waitingResults');preferredList=null;generation++;session++;selected=null;returnFromSite=null;siteTitle=null;hideHints();chosen=null;currentHints=[];
  clearOverview();$('query').value='';syncClear();$('query').blur();$('strip').replaceChildren();$('results').replaceChildren();
  $('welcome').hidden=false;$('resultsHeading').hidden=true;if($('sourcesAccordion')){$('sourcesAccordion').hidden=true;$('sourcesAccordion').open=false;}show('home');
}
for(const brand of document.querySelectorAll('button.brand'))brand.onclick=goHome;
let hintsVersion=0,hintsTimer,chosen=null,currentHints=[];
const primaryHintSources=[lib,re,senkuro];
function hideHints(){++hintsVersion;clearTimeout(hintsTimer);$('suggestions').hidden=true;}
function hintCover(t){
  return originalCover(t)||localCover(t)||t.hintCover;
}
function updateHintCover(slot,t){
  const url=hintCover(t);
  if(!url||slot.dataset.cover===url)return;
  slot.dataset.cover=url;
  const image=new Image();image.alt='';image.decoding='async';
  image.onload=()=>{if(slot.dataset.cover===url)slot.replaceChildren(image);};
  const full=fullPosterUrl(url);
  if(full!==url)image.onerror=()=>{image.onerror=null;image.src=url;};
  image.src=full;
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
  const merged=[],keysByTitle=new Map();
  const sourceOrder=new Map(sources.map((s,i)=>[s.name,i]));
  for(const raw of [...entries].sort((a,b)=>(sourceOrder.get(a.hintSource)??-1)-(sourceOrder.get(b.hintSource)??-1))){
    const item=catalogueTitle(raw);
    if(!item.title||excludedTitle(item.title))continue;
    const names=item.names,keys=names.map(canonicalName);
    const matches=merged.filter(t=>
      (!t.year||!item.year||String(t.year)===String(item.year))&&
      (!t.format||!item.format||t.format===item.format)&&
      keys.some(key=>keysByTitle.get(t).has(key)));
    const sources=new Set([raw.hintSource||'known']),pos=raw.hintPos??0;
    if(!matches.length){
      const row={...item,names,hintSources:sources,hintPos:pos};
      keysByTitle.set(row,new Set(keys));merged.push(row);continue;
    }
    const first=matches[0];
    if(matureTitle(item))first.mature=true;
    first.year||=item.year;first.format||=item.format;first.names=strings([matches.map(titles),names]);first.hintCover||=item.hintCover||matches.find(x=>x.hintCover)?.hintCover;
    for(const m of matches){for(const s of m.hintSources||[])sources.add(s);first.hintPos=Math.min(first.hintPos??pos,m.hintPos??pos,pos);}
    first.hintSources=sources;
    keysByTitle.set(first,new Set(first.names.map(canonicalName)));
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
  if(box.querySelector(':active')){setTimeout(()=>displayHints(items,q,version),120);return;}
  const term=normalizeTitle(q);
  // Каталоги отвечают в разном порядке: ранжируем всё собранное, иначе первый ответ занимает все 8 мест
  const rank=t=>Math.min(...t.names.map(normalizeTitle).map(n=>{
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
    .sort((a,b)=>(a.r===5)-(b.r===5)||(a.r>0)-(b.r>0)||b.votes-a.votes||b.confirmed-a.confirmed||a.p-b.p||a.r-b.r||a.t.title.localeCompare(b.t.title,'ru')||a.i-b.i).map(x=>x.t);
  currentHints=choices;
  const kept=[];
  for(const t of choices.slice(0,8)){
    const existing=[...box.children].find(b=>b.hint&&!kept.includes(b)&&b.hint.title===t.title&&metaLine(b.hint)===metaLine(t)&&b.dataset.term===term);
    if(existing){existing.hint=t;updateHintCover(existing.firstElementChild,t);kept.push(existing);continue;}
    const names=titles(t),label=names.find(n=>normalizeTitle(n)===term)||names.find(n=>normalizeTitle(n).startsWith(term))||t.title;
    const b=action(label,()=>{recommendationScroll=null;$('backToRecommendations').hidden=true;chosen=b.hint;$('query').value=label;syncClear();$('search').requestSubmit();});b.hint=t;b.dataset.term=term;
    const others=names.filter(n=>normalizeTitle(n)!==normalizeTitle(label));
    const alt=others.find(n=>/[а-яё]/i.test(n))||others[0];
    addHintLabel(b,t,label,alt);kept.push(b);
  }
  for(const b of [...box.children])if(b.hint&&!kept.includes(b))b.remove();
  kept.forEach((b,i)=>{if(box.children[i]!==b)box.insertBefore(b,box.children[i]||null);});
  if(box.childElementCount&&box.hidden)box.hidden=false;
}
function closeSourceSearch(){
  $('sourceSearch').hidden=true;$('sourceGroups').replaceChildren();$('searchScope').onchange=null;
}
async function searchAllSources(query){
  hideHints();$('query').blur();chosen=null;recommendationScroll=null;$('backToRecommendations').hidden=true;
  const token=++generation;
  clearOverview();revealTitlePanel();$('results').replaceChildren();$('resultsHeading').hidden=true;
  $('welcome').hidden=false;
  const panel=$('sourceSearch'),scope=$('searchScope'),groups=$('sourceGroups'),progress=$('sourceProgress');
  const previous=panel.hidden?'':scope.value;scope.onchange=null;
  panel.hidden=false;groups.replaceChildren();progress.textContent='Подключаем источники…';
  if(!mihonSourcesReady)await Promise.race([mihonReady,pause(1200)]);
  if(token!==generation||panel.hidden)return;
  let pins=new Set();
  try{pins=new Set(JSON.parse(vault.getItem('sourcePins')||'[]'));}catch{}
  const active=enabledSources().sort((a,b)=>Number(pins.has(b.name))-Number(pins.has(a.name)));
  scope.replaceChildren(new Option('Все источники',''),...active.map(s=>new Option(s.name,s.name)));
  if(active.some(s=>s.name===previous))scope.value=previous;
  let revision=0;
  async function run(){
    const id=++revision,live=()=>token===generation&&id===revision&&!panel.hidden;
    const queue=active.filter(s=>!scope.value||s.name===scope.value);
    const total=queue.length;
    groups.replaceChildren();
    if(!total){progress.textContent='Нет источников';groups.append(action('Настроить источники',openMihon));return;}
    let done=0,found=0;
    const progressText=()=>{progress.textContent=done+' из '+total+' · найдено '+found;};
    progressText();
    const waiting=text('div','','sourceWaiting');
    groups.append(waiting);
    async function worker(){
      while(live()&&queue.length){
        const source=queue.shift();
        let hits=[],error;
        try{
          const rows=await lookup(source,query);
          hits=unique(rows.filter(t=>t.id&&!excludedTitle(t.title)),t=>t.id);
        }catch(e){error=e;}
        if(!live())return;
        done++;found+=hits.length;progressText();
        const section=document.createElement('details');section.className='sourceGroup';
        const summary=text('summary',source.name);
        summary.append(text('small',error?'Ошибка':hits.length?String(hits.length):'Нет совпадений'));
        section.append(summary);
        if(hits.length){
          const list=text('div','','sourceMatches');section.append(list);
          const paint=()=>{
            if(!section.open||list.childElementCount)return;
            for(const t of hits){
              const b=action('',()=>openTitle(source,{...t},null));
              addHintLabel(b,{...t,hintCover:hintImageUrl(t.cleanCover||t.cover,source.ref)},t.title);
              list.append(b);
            }
          };
          section.ontoggle=paint;section.open=!!scope.value||groups.firstChild===waiting;paint();
          groups.insertBefore(section,waiting);
        }else{
          if(error)section.append(text('p',message(error),'note'),action('Повторить',()=>{scope.value=source.name;run();}));
          else section.append(text('p','Ничего не найдено','note'));
          waiting.append(section);
        }
      }
    }
    await Promise.all(Array.from({length:Math.min(8,total)},worker));
  }
  scope.onchange=run;
  run();
}
$('query').addEventListener('input',()=>{
  clearTimeout(hintsTimer);const version=++hintsVersion;
  if(!$('sourceSearch').hidden){generation++;closeSourceSearch();}
  syncClear();chosen=null;currentHints=[];
  const q=$('query').value.trim(),box=$('suggestions');
  if(!normalizeTitle(q)){hideHints();box.replaceChildren();return;}
  let literal=box.querySelector('.literalSearch');
  if(!literal){
    literal=action('',()=>$('search').requestSubmit(),'literalSearch');
    literal.type='button';box.append(literal);
  }
  literal.textContent='Искать «'+q+'» по источникам';
  const items=[...knownSeries];
  displayHints(items,q,version);
  hintsTimer=setTimeout(()=>{
    const active=enabledSources();
    const hints=[...primaryHintSources,desu,shi,astraManga,...active.filter(s=>s.mature&&!s.mihonKey)];
    if(!hints.some(s=>active.includes(s)))hints.push(...active);
    let redraw=0;
    for(const source of new Set(hints.filter(s=>active.includes(s))))lookup(source,q).then(rows=>{
      if(version!==hintsVersion)return;
      items.push(...rows.map((t,i)=>({...t,hintSource:source.name,hintPos:i,hintCover:hintImageUrl(t.cleanCover||t.cover,source.ref)})));
      if(!redraw)redraw=setTimeout(()=>{redraw=0;displayHints(items,q,version);},140);
    },()=>{});
  },350);
});
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#search,#suggestions'))hideHints();});
$('query').addEventListener('focus',()=>{if($('suggestions').hidden&&$('query').value.trim())$('query').dispatchEvent(new Event('input'));});
$('query').addEventListener('keydown',e=>{if(e.key==='Escape')hideHints();});
$('search').onsubmit=async ev=>{
  ev.preventDefault();const input=$('query').value.trim();if(!input)return;
  if(!normalizeTitle(input))return;
  if(!chosen)return searchAllSources(input);
  closeSourceSearch();
  chosen=catalogueTitle(chosen);
  const known=knownTitle(chosen.title);
  if(known)chosen={...chosen,...known,names:strings([titles(known),titles(chosen)])};
  const q=known||input.includes(' / ')?chosen.title:input;$('query').value=q;
  hideHints();clearOverview();prepareTitlePanel();$('query').blur();const token=++generation;
  if(!mihonSourcesReady){await Promise.race([mihonReady,pause(350)]);if(token!==generation)return;}
  const activeSources=enabledSources();
  if(!activeSources.length){
    $('support').hidden=$('welcome').hidden=true;if($('sourcesAccordion')){$('sourcesAccordion').hidden=false;$('sourcesAccordion').open=true;}$('resultsHeading').hidden=false;
    $('count').classList.remove('searching');$('count').textContent='Выбери источники для поиска';
    $('results').classList.remove('waitingResults');
    $('results').replaceChildren(action('Источники и расширения',openMihon));
    revealTitlePanel();return;
  }
  const activeSourceByName=new Map(activeSources.map(s=>[s.name,s]));
  const entry=chosen;
  const catalogHit=typeof entry.id==='string'&&entry.id.startsWith(shi.ref+'/manga/')?entry:null;
  const hintedSource=activeSourceByName.get(entry.hintSource);
  const preferredExtension=(hintedSource?.mihonKey||entry.catalogSource===lib.name&&hintedSource===lib)&&entry.id?hintedSource:null;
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
  currentSearchEntry={entry,q,last};
  let pins=new Set();
  try{pins=new Set(JSON.parse(vault.getItem('sourcePins')||'[]'));}catch{}
  function syncTitlePrimaryActions(isDone=false){
    const sKey=overviewKey||normalizeTitle(entry?.title||q);
    const prefName=preferredSources[sKey];
    const lastActive=last&&activeSources.includes(readingSource(last))?last:null;
    const candidates=[...titleSourcePool.values()].filter(c=>c.rank>=2||c.rows?.length||c.size>0);
    candidates.sort((a,b)=>Number(a.source.name===prefName&&a.rank>=2?0:1)-Number(b.source.name===prefName&&b.rank>=2?0:1)
      ||Number(Boolean(lastActive&&b.source.name===lastActive.s&&b.rank>=2))-Number(Boolean(lastActive&&a.source.name===lastActive.s&&a.rank>=2))
      ||Number(b.rank===3)-Number(a.rank===3)
      ||Number(pins.has(b.source.name))-Number(pins.has(a.source.name))
      ||b.rank-a.rank||b.size-a.size);
    const primary=candidates[0]||null;
    const working=candidates.filter(c=>c.rank>=2||c.size>0);
    const primaryEl=$('sourceSummaryPrimary'),extraEl=$('sourceSummaryExtra');
    if(primaryEl&&extraEl){
      if(primary){
        primaryEl.textContent='Источник: '+primary.source.name+(primary.size?' · '+primary.size+' гл.':'');
        extraEl.textContent=working.length>1?'ещё '+(working.length-1):(isDone?'других нет':'проверяем…');
      }else{
        primaryEl.textContent=isDone?'Доступные источники не найдены':'Ищем лучший источник…';
        extraEl.textContent=isDone?'подробнее':'';
        if(isDone&&$('sourcesAccordion'))$('sourcesAccordion').open=true;
      }
    }
    const button=$('savedContinue'),chBtn=$('openChaptersBtn');
    if(button){
      button.hidden=false;
      const usePref=prefName&&(!lastActive||lastActive.s!==prefName)&&primary&&primary.source.name===prefName;
      if(lastActive&&!usePref){
        button.disabled=false;
        button.textContent=lastActive.n!=null&&lastActive.n!==''?'Продолжить · Гл. '+lastActive.n:'Продолжить';
        button.onclick=()=>resumeAt(lastActive,'home');
      }else if(primary){
        button.disabled=false;
        button.textContent=last?(last.n!=null&&last.n!==''?'Продолжить · Гл. '+last.n:'Продолжить'):(primary.rank===2?'Читать на сайте':'Читать');
        button.onclick=()=>startFromCandidate(primary,last,button);
      }else{
        button.disabled=true;
        button.textContent=isDone?'Главы не найдены':'Ищем главы…';
        button.onclick=null;
      }
    }
    if(chBtn){
      const chCand=primary||(lastActive?{source:readingSource(lastActive),t:{id:lastActive.id,title:lastActive.title},rows:null,versions:[],size:lastActive.total||0}:null);
      if(chCand){
        chBtn.hidden=false;
        chBtn.textContent=chCand.size?'Главы · '+chCand.size:'Главы';
        chBtn.onclick=()=>{
          if(chCand.siteAccess){openAccessSite(chCand.source,chCand.t,chCand.siteAccess.chapter,chCand.siteAccess.gate,()=>$('search').requestSubmit());return;}
          openTitle(chCand.source,chCand.t,chCand.rows,chCand.versions);
        };
      }else chBtn.hidden=true;
    }
  }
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
  const aliasLookup=Promise.all([lib,re].filter(source=>activeSources.includes(source)).map(expandAliases));
  let done=0,found=0,failed=0;
  const results=$('results');
  $('support').hidden=true;$('welcome').hidden=true;if($('sourcesAccordion')){$('sourcesAccordion').hidden=false;$('sourcesAccordion').open=false;}$('resultsHeading').hidden=false;
  let cache=[];
  try{const stored=JSON.parse(vault.getItem('titleResultsScaleV1')||'[]');if(Array.isArray(stored))cache=stored;}catch{}
  // Снимок берём, только если сохранённые в нём тайтлы и есть искомый: раньше чужое имя прилипало к записи
  // (запрос «ван пис» оказался в записи «Хоримии») и поиск показывал результаты другого произведения
  const queryKey=normalizeTitle(q),ownNames=new Set([queryKey,...titles(entry||{title:q}).map(normalizeTitle)]);
  const sameRecord=r=>titles(r.best||{}).some(n=>ownNames.has(normalizeTitle(n)));
  const activeMatches=item=>Object.entries(item.matches||{}).filter(([name,r])=>{
    const source=activeSourceByName.get(name);
    return source&&(adultSourcesEnabled()||!matureTitle(r.best))&&sameRecord(r)&&(!source.ratings||source.ratings.includes(r.best?.contentRating))&&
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
    if(!refreshed.size){if(snapshot&&!failed){try{vault.setItem('titleResultsScaleV1',JSON.stringify(cache.filter(x=>x!==cachedItem)));}catch{}}return;}
    // Введённый текст пишем в имена, только если он и есть название выбранного тайтла
    const entryNames=new Set(titles(entry||{title:q}).map(normalizeTitle));
    const names=[...new Set([...keys.filter(k=>k!==queryKey||entryNames.has(k)),...Array.from(refreshed.values()).map(record=>normalizeTitle(record.best?.title)).filter(Boolean),...(snapshot?.names||[])])];
    const item={names,at:Date.now(),matches:Object.fromEntries(refreshed)};
    const entries=[item,...cache.filter(x=>x!==cachedItem)].slice(0,32);
    try{vault.setItem('titleResultsScaleV1',JSON.stringify(entries));}catch{}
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
      titleSourcePool.set(name,{source,t:{...match},rows:null,versions:[],rank:record.rank,size:record.size});
      if(!overviewKey||overviewKey===normalizeTitle(entry?.title||q))overview({name,ref:source.ref},match,entry?.title||q);
    }
  }
  syncTitlePrimaryActions(false);
  if(snapshot&&results.childElementCount)requestAnimationFrame(()=>{if(token===generation)revealReadyPanel();});
  async function checkSource(s,previous){
    if(previous){previous.remove();for(const key of searchCache.keys())if(key.startsWith(s.name+'|'))searchCache.delete(key);}
    const card=text('section','','card');card.dataset.source=s.name;
    card.append(text('b',s.name));
    const pin=action('',()=>{
      if(pins.has(s.name))pins.delete(s.name);else pins.add(s.name);
      vault.setItem('sourcePins',JSON.stringify([...pins]));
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
    for(const term of hits.length?[]:terms.slice(0,3)){
      tried.add(term);
      if(token!==generation)return;
      try{hits.push(...await lookup(s,term));}
      catch(e){lookupFailed=true;lookupError=e;if(!hits.length)failed++;if(e.mirrorsDown||e.sourceUnavailable||e.access||/HTTP 40[13]|UnknownHost/.test(e.message))break;}
      if(hits.some(exact))break;
    }
    if(token!==generation)return;
    if(!hits.some(exact)&&!lookupError?.access&&!lookupError?.sourceUnavailable&&!lookupError?.mirrorsDown){
      await Promise.race([aliasLookup,pause(650)]);
      if(token!==generation)return;
      for(const term of terms.filter(n=>!tried.has(n)).slice(0,Math.max(0,3-tried.size))){
        try{hits.push(...await lookup(s,term));}catch{break;}
        if(token!==generation)return;
        if(hits.some(exact))break;
      }
    }
    hits.sort((a,b)=>Number(exact(b))-Number(exact(a)));
    for(const t of hits){
      if(token!==generation)return;
      if(!t.id||!t.title||!adultSourcesEnabled()&&matureTitle(t)||excludedTitle(t.title)||seen.has(t.id)||(entry&&!exact(t)))continue;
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
        titleSourcePool.set(s.name,{source:s,t:best.best.t,rows:best.best.rows,versions:best.versions,rank:best.rank,size:best.size,siteAccess:best.best.siteAccess});
      }else if(lookupFailed&&saved)refreshed.set(s.name,saved);
      else if(!shown&&!lookupFailed){titleSourcePool.delete(s.name);for(const el of results.children){if(el.dataset.cached===s.name){el.remove();break;}}}
      if(!previous)done++;$('count').textContent=(done<activeSources.length?'Ищу главы… ':'')+done+' из '+activeSources.length;
      syncTitlePrimaryActions(done===activeSources.length);
      if(done===activeSources.length){clearTimeout(batchTimer);flushCards();$('count').classList.remove('searching');}
    }
  }
  const priority=preferredExtension||(catalogHit?shi:last&&readingSource(last));
  const run=async s=>{
    if(priority&&s!==priority)await pause(260);
    if(token!==generation)return;
    try{await checkSource(s,null);}
    catch(error){
      if(token!==generation)return;
      console.warn('Ошибка поиска',s.name,message(error));failed++;done++;
      if(done===activeSources.length){flushCards();$('count').classList.remove('searching');syncTitlePrimaryActions(true);}
    }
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
  if(/timeout|timed out/i.test(m))return 'Источник не ответил вовремя. Повторите позже';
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
  if($('switchSourceDetails')){$('switchSourceDetails').textContent=s.name+' ▾';$('switchSourceDetails').onclick=null;}
  if($('openCard'))$('openCard').onclick=()=>openTitleCard(t);
  if($('bookmarkLabel'))$('bookmarkLabel').hidden=true;
  if($('chapterSearch'))$('chapterSearch').value='';
  $('downloadPick').hidden=true;
  if($('chapterToolbar'))$('chapterToolbar').hidden=true;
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
let chapterSortAsc=true;
function renderChapters(s,t,rows){
  configureChapters(s,t,rows);
  $('name').textContent=titleName(t);
  displayReleaseStatus($('detailsStatus'),t.releaseStatus||profileFor(t).releaseStatus);
  bindSave($('saveDetails'),{title:titleName(t),names:strings([titleName(t),titles(t)])});
  bindChapterFollow(s,t,selected?.loadingChapterList?[]:rows);
  // из «Продолжить» и истории карточки тайтла (описание, источники, похожее, связанные) раньше было не достать
  $('openCard').onclick=()=>openTitleCard(t);
  if($('switchSourceDetails')){$('switchSourceDetails').textContent=s.name+' ▾';$('switchSourceDetails').onclick=()=>openSourceSwitcher('details');}
  if($('readerSourceBtn')){$('readerSourceBtn').textContent=s.name+' ▾';$('readerSourceBtn').onclick=()=>openSourceSwitcher('reader');}
  $('source').textContent=s.name+(normalizeTitle(titleName(t))!==normalizeTitle(t.title)?' · «'+t.title+'»':'')+' · Глав в списке: '+rows.length;
  if($('chapterToolbar'))$('chapterToolbar').hidden=rows.length<2;
  renderChapterRows(s,t,rows);
}
function renderChapterRows(s,t,rows){
  const box=$('chapters');
  const existingSelect=box.querySelector('select');
  box.replaceChildren(...(existingSelect?[existingSelect]:[]));
  if(!rows.length){box.append(text('p','Главы не найдены','note'));updateChapterList();return;}
  const filter=($('chapterSearch')?.value||'').trim().toLocaleLowerCase('ru');
  const names=new Set(strings([titleName(t),titles(t)]).map(normalizeTitle));
  const hist=library.find(e=>names.has(e.key)||names.has(e.snap?.seriesKey)||names.has(normalizeTitle(e.snap?.title)));
  const readSet=new Set(hist?.chapters||[]);
  const indexed=rows.map((c,i)=>({c,i})).filter(({c})=>!$('teamSelect').value||c.team===$('teamSelect').value);
  if(!chapterSortAsc)indexed.reverse();
  const visible=filter?indexed.filter(({c})=>{
    const hay=((c.v?'Том '+c.v+' ':'')+c.label+' '+(c.team||'')).toLocaleLowerCase('ru');
    return hay.includes(filter);
  }):indexed;
  if(!visible.length){box.append(text('p','Главы по фильтру не найдены','note'));updateChapterList();return;}
  for(const {c,i} of visible){
    const b=action((c.v?'Том '+c.v+' · ':'')+c.label,()=>start(i));
    b.dataset.chapterIndex=i;
    const chKey=(c.v||'')+'|'+(c.n||c.id);
    if(readSet.has(chKey)||readSet.has('|'+(c.n||c.id)))b.classList.add('read');
    const meta=[];
    if(c.team)meta.push(c.team);
    if(c.date){const d=Number(c.date);if(d>0)meta.push(new Date(d).toLocaleDateString('ru-RU'));}
    if(meta.length)b.append(text('small',meta.join(' · '),'chapterMeta'));
    box.append(b);
  }
  updateChapterList();
}
$('chapterSearch')?.addEventListener('input',()=>{if(selected&&screen==='details')renderChapterRows(selected.s,selected.t,selected.rows);});
$('chapterSort')?.addEventListener('click',()=>{
  chapterSortAsc=!chapterSortAsc;
  const label=$('chapterSort').querySelector('span');
  if(label)label.textContent=chapterSortAsc?'По порядку':'Сначала новые';
  if(selected&&screen==='details')renderChapterRows(selected.s,selected.t,selected.rows);
});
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
  updateReaderHud();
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
  if(!putOnShelf(selected.t,completedShelf))return;
  actionFeedback('book','Прочитано',$('finishTitle'));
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
let liveScrollAnchor=null,lastReaderWidth=0;
function followScroll(){
  if(screen!=='reader'||chapterReader.active)return;
  const y=readerTop();
  const n=document.elementFromPoint(innerWidth/2,y)?.closest('[data-i]');
  if(n)setCurrent(Number(n.dataset.i));
  const box=scrollPage();
  if(box?.offsetHeight){
    liveScrollAnchor={box,fraction:Math.max(0,Math.min(0.99,(y-box.getBoundingClientRect().top)/box.offsetHeight))};
  }
  updateReaderHud();
  if(!pruneFrame)pruneFrame=requestAnimationFrame(pruneScrollChapters);
}
new ResizeObserver(()=>{
  const w=$('reader').clientWidth;
  if(screen==='reader'&&!chapterReader.active&&lastReaderWidth>0&&Math.abs(w-lastReaderWidth)>24&&liveScrollAnchor?.box?.isConnected){
    const anchor=liveScrollAnchor;
    requestAnimationFrame(()=>{
      if(screen==='reader'&&!chapterReader.active&&anchor.box.isConnected){
        const delta=anchor.box.getBoundingClientRect().top+anchor.box.offsetHeight*anchor.fraction-readerTop();
        if(Math.abs(delta)>1)window.scrollBy(0,delta);
      }
    });
  }
  if(w>0)lastReaderWidth=w;
}).observe($('reader'));
function stepChapter(delta){
  save();followScroll();const i=currentIndex+delta;
  if(i>=0&&i<selected.rows.length)start(i);
}
$('previousChapter').onclick=()=>stepChapter(-1);$('nextChapter').onclick=()=>stepChapter(1);
addEventListener('scroll',followScroll,{passive:true});
function changeReaderSettings(){
  resetCaptionTour();
  const wasBook=chapterReader.active;
  save();
  stopAutoScroll();
  resetScrollZoom();
  const box=wasBook?chapterReader.current:scrollPage();
  const fraction=!wasBook&&box?.offsetHeight?Math.max(0,(readerTop()-box.getBoundingClientRect().top)/box.offsetHeight):0;
  releaseAnchor?.();
  chapterReader.stopTurn();
  chapterReader.storeSettings();
  syncFoldCover();
  const smart=chapterReader.settings.fill==='smart';
  for(const im of strip.querySelectorAll('.page.loaded img'))window.applySmartCropToImage?.(im,smart);
  if($('autoScrollToggle'))$('autoScrollToggle').hidden=chapterReader.active;
  syncAutoScrollUi();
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
  updateReaderHud();
}

let autoShapeChecked=false;

let returnFromSite=null,siteTitle=null;

let siteOpenSequence=0;

var warm=null;

$('more').onclick=()=>{blocked=false;appendChapter();};
addEventListener('online',()=>{
  if(screen==='reader')for(const retry of $('reader').querySelectorAll('[data-network-retry]'))retry.click();
});

new IntersectionObserver(checkNext,{rootMargin:'650px'}).observe($('more'));
addEventListener('scroll',checkNext,{passive:true});
let timer;

let savedReaderSession=-1,lastSavedPosition='';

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
    if(!remember(mark))return;
    savedReaderSession=session;lastSavedPosition=serialized;
  }
  setCurrent(Number(node.dataset.i));
}
addEventListener('scroll',queueSave,{passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)save();});

$('guideToggle').onclick=()=>{show('guide');renderGuide();};
// Shikimori переехал: shikimori.one и .me с ноября 2026 не отвечают (таймаут 22 с), API живёт на .io
const recHost='https://shikimori.io';
const recDetails=new Map();
let recVersion=0,recTimer;
const recActive=v=>v===recVersion&&(screen==='recommend'||recommendationScroll!==null)&&!$('titleMode').hidden;
const comicKind=r=>['manga','manhwa','manhua','one_shot','doujin'].includes(r.kind);
const recTitle=r=>r.russian||r.name;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

let similarFeed=null;

$('similarMore').onclick=nextSimilarBatch;
new IntersectionObserver(entries=>{
  if(entries.some(e=>e.isIntersecting)&&!$('similarMore').hidden&&$('similarMore').textContent==='Ещё 10')nextSimilarBatch();
}).observe($('similarMore'));
$('recClear').onclick=()=>{clearCategories();$('recQuery').value='';searchRecommendations();$('recQuery').focus();};
let categoryFeed=null;
const categoryForm=$('categoryFilters');
$('categoryAge').onchange=renderCategoryTags;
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
  const saved=JSON.parse(vault.getItem(categoryPresetKey)||'[]');
  if(Array.isArray(saved))categoryPresets=saved.filter(p=>typeof p?.name==='string'&&p.settings&&Array.isArray(p.settings.tags));
}catch{}
let categoryTagsLoaded=false,categoryTagsLoading=false;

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

// «Похожее» с карточки тайтла: находим тайтл на Shikimori по названиям и сразу открываем подборку похожих;
// не нашли точно — показываем варианты, как в «Что почитать»
// Тайтл на Shikimori по всем его названиям: русское там часто другое («Система всемогущего дизайнера»)
const shikiHits=new Map();

// «Связанные» под карточкой тайтла: только то, что читается в приложении (без аниме и ранобэ)
const relationOrder=['prequel','sequel','side_story','spin_off','alternative_version','alternative_setting','parent_story','summary','full_story','other'];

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
        const candidates=exact.length?exact:c.v?[]:matches;
        let added=false;
        for(const row of candidates.slice(0,4)){
          if(!active())return;
          try{await probeChapter(s,row);}catch{continue;}
          if(!active())return;
          panel.append(action(s.name+' · '+(row.v?'Том '+row.v+' · ':'')+row.label,()=>{
            save();migrateToSource(s,hit,rows,row,'reader');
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
const tourSteps=[['appNav','Разделы приложения'],['search','Поиск по всем источникам'],['homeCollectionsHeading','Популярные подборки'],['settingsToggle','Настройки и тема']];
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
    tourIndex=-1;$('walkthrough').hidden=true;$('home').inert=false;scrollTo(0,0);$('query').focus({preventScroll:true});return;
  }
  const [target,label]=tourSteps[tourIndex];
  $(target).scrollIntoView({block:'nearest',behavior:'instant'});
  $('tourLabel').textContent=label;$('tourCount').textContent=(tourIndex+1)+' / '+tourSteps.length;
  $('walkthrough').classList.toggle('firstStep',tourIndex===0);positionTour();
}
if(!vault.getItem('menuTourV1')&&!['readingHistory','savedTitles','theme','sourcePins','bookmark'].some(key=>vault.getItem(key)!==null)){
  vault.setItem('menuTourV1','1');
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
  startDiscovery(settings);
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
  if(feed.source===lib.name)return libCategoryPage(feed);
  if(!feed.source&&enabledSources().includes(lib)){
    try{return await libCategoryPage(feed);}
    catch(e){if(feed.settings?.age==='adult'||feed.settings?.tags?.some(t=>t.id.startsWith('lib-')))throw e;}
  }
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
    const contentRating=/18\s*\+/.test(a.textContent)?'18+':undefined;
    if(!ageMatches({contentRating},feed.settings?.age))continue;
    rows.push(catalogueTitle({id,title,contentRating,catalogScore,catalogFormat,chapterAge:catalogChapterAge(a),
      ...publication(feed.catalogFilters?.year,format==='западный комикс'?'комикс':format),
      cover:abs(img?.getAttribute('src'),page.url)}));
  }
  const nextMarker=[...grid.querySelectorAll('[hx-vals]'),...page.doc.querySelectorAll('[hx-trigger*="prefetch"][hx-vals]')].some(el=>{
    try{return Number(JSON.parse(el.getAttribute('hx-vals')).page)===feed.page+1;}catch{return false;}
  });
  return {rows,nextMarker,source:shi.name};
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
  if(feed.source===lib.name||nativeYears||!(settings.yearMin||settings.yearMax))return matches;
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
  if(feed?.multi)return moreDiscovery(feed);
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
      const {rows,nextMarker,source}=await fetchCategoryPage({...query,catalogFilters,excludes:feed.excludes,source:feed.source,settings:feed.settings});
      feed.source=source;
      if(!active())return;
      const matches=await categoryMatches(rows,feed,active);
      if(!active())return;
      for(const row of matches)if(!feed.seen.has(row.id)){feed.seen.add(row.id);feed.pending.push(row);}
      query.page++;query.ended=!nextMarker;
      feed.queries.push(...feed.queries.splice(feed.queries.indexOf(query),1));
    }
    const before=box.childElementCount;
    for(const r of feed.pending.splice(0,10)){
      const image=new Image();image.alt='';image.loading='lazy';
      const hintCover=hintImageUrl(r.cover,r.catalogSource===lib.name?lib.ref:shi.ref);
      if(hintCover)image.src=hintCover;
      image.onerror=()=>image.replaceWith(text('span',r.title.slice(0,1),'missingCover'));
      const update=makeStoryCard(box,{...r,useCatalogScore:true,hintCover,description:'Загружаем описание…'},image);
      const card=box.lastElementChild;card.hydrate=()=>hydrateCatalogCard(r,card,update);
    }
    const more=advance()||feed.pending.length>0;
    sortCategoryCards();const count=box.childElementCount;
    recNotice(count?'Показано · '+count+' · '+feed.source:more?'На этих страницах совпадений пока нет.':'По выбранным фильтрам ничего не найдено.');
    $('categoryMore').textContent=count>before?'Ещё 10':'Искать дальше';
    $('categoryMore').hidden=!more;
  }catch(e){
    if(active()){recNotice('Не удалось загрузить подборку · '+message(e));$('categoryMore').textContent='Повторить';$('categoryMore').hidden=false;}
  }finally{feed.busy=false;}
}
$('categoryMore').onclick=nextCategoryBatch;
new IntersectionObserver(entries=>{
  if(!categoryFeed?.multi&&entries.some(e=>e.isIntersecting)&&!$('categoryMore').hidden&&$('categoryMore').textContent==='Ещё 10')nextCategoryBatch();
}).observe($('categoryMore'));
const profileCacheKey='readingProfilesScaleV1';
let profiles=[];
try{const rows=JSON.parse(vault.getItem(profileCacheKey)||'[]');if(Array.isArray(rows))profiles=rows;}catch{}
const validVote=v=>Number.isFinite(v)&&v>0&&v<=10;

const profileJobs=new Map();

const storyQueue=new Set();
let storyWorkers=0;

const storyObserver=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(isIntersecting){storyQueue.add(target);target.refreshProfile();}else storyQueue.delete(target);
  }
  drainStories();drainStories();
},{rootMargin:'120px'});

let topFeed=null;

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
    const home=['home','settings'].includes(button.closest('main')?.id);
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

const installedRelease=window.App?.releaseVersion?.()||'1.3.0';
$('settingsAbout').textContent='О приложении · '+installedRelease+(window.App?.isPreview?.()?' Preview':window.App?.isLab?.()?' Lab':'');
let releaseChecked=0,releasePending=null,releaseDigest=null,releaseBytes=0;
function newerRelease(tag){
  const parse=v=>/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/.exec(v)?.slice(1).map(n=>Number(n||0));
  const next=parse(tag),current=parse(installedRelease);
  if(!next)return false;
  for(let i=0;i<3;i++)if(next[i]!==current[i])return next[i]>current[i];
  return false;
}
async function checkRelease(){
  if(window.App?.isPreview?.()||window.App?.isLab?.()||releasePending||Date.now()-releaseChecked<30*60*1000)return;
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
$('mihonBrowseFilters').onsubmit=submitMihonFilters;
$('mihonFiltersReset').onclick=resetMihonFilters;
$('mihonRepoForm').onsubmit=event=>{
  event.preventDefault();
  const url=$('mihonRepoUrl').value;if(url.trim())mihonTask(()=>addMihonRepository(url));
};
$('mihonRepoRefresh').onclick=()=>mihonTask(refreshMihonCatalog);
$('mihonCatalogQuery').oninput=renderMihonCatalog;
for(const id of ['mihonLanguage','mihonContent','mihonAvailability'])$(id).onchange=renderMihonCatalog;
let pruneFrame=0;
function pruneScrollChapters(){
  pruneFrame=0;
  if(captionTour.seek)return;
  if(chapterReader.active||screen!=='reader')return;
  const nearby=[],distant=[];
  for(const box of strip.querySelectorAll('.page.loaded,.page[data-sleeping]')){
    const rect=box.getBoundingClientRect();
    if(rect.bottom < -innerHeight*4||rect.top>innerHeight*5)distant.push(box);
    else if(box.dataset.sleeping)nearby.push(box);
  }
  for(const box of distant)box.unloadPage?.();
  for(const box of nearby)box.loadPage();
}
window.handleVolumeKey=delta=>{
  if(screen!=='reader')return;
  stepCaption(delta);
};
for(const item of document.querySelectorAll('.appNavItem')){
  item.onclick=()=>{
    const tab=item.dataset.nav;
    if(tab==='home')goHome();
    else if(tab==='library')$('savedToggle').click();
    else if(tab==='updates')openChapterUpdates();
    else if(tab==='catalog')$('recToggle').click();
  };
}
for(const tab of document.querySelectorAll('[data-lib-tab]')){
  tab.onclick=()=>{
    const id=tab.dataset.libTab;
    if(id==='saved')$('savedToggle').click();
    else if(id==='history')openHistory();
    else if(id==='trophy')openTrophy();
  };
}
$('exportBackup')?.addEventListener('click',async()=>{
  const data=JSON.stringify({
    v:2,settings:backupSettings(),
    exportedAt:new Date().toISOString(),
    savedTitles,
    readingHistory:library,
    chapterSubscriptions:followed,
    mihonRepositories
  },null,2);
  const status=$('backupStatus');
  try{
    await navigator.clipboard.writeText(data);
    status.textContent='Резервная копия скопирована в буфер обмена.';
  }catch{
    openInfo('Экспорт библиотеки',body=>{
      body.append(text('p','Скопируй JSON ниже и сохрани в надёжном месте:'));
      const area=document.createElement('textarea');area.className='backupTextarea';area.readOnly=true;area.value=data;
      body.append(area);
      area.focus();area.select();
    });
  }
});
$('importBackup')?.addEventListener('click',()=>{
  openInfo('Восстановление из JSON',body=>{
    body.append(text('p','Вставь сохранённый JSON резервной копии. Существующие записи дополнятся без потери прогресса.'));
    const area=document.createElement('textarea');area.className='backupTextarea';area.placeholder='{"v":1,...}';
    const err=text('p','','note error');
    const apply=action('Восстановить',()=>{
      try{
        restoreLibrary(JSON.parse(area.value));
        location.reload();
      }catch(e){err.textContent='Ошибка: '+(e.message||'некорректный JSON');}
    },'mihonAction');
    body.append(area,err,apply);
  });
});
for(const tab of document.querySelectorAll('[data-explore-tab]')){
  tab.onclick=()=>{
    const id=tab.dataset.exploreTab;
    if(id==='recommend')$('recToggle').click();
    else if(id==='top')$('topToggle').click();
    else if(id==='guide')$('guideToggle').click();
    else if(id==='extensions')$('extensionsToggle').click();
  };
}
for(const link of document.querySelectorAll('[data-home-link]'))link.onclick=()=>$(link.dataset.homeLink).click();
renderHomeReading();
renderHomePicks();
if(tourIndex>=0)positionTour();
updateChapterCount();
function refreshVisibleUpdates(){if(!document.hidden)refreshChapterUpdates();}
document.addEventListener('visibilitychange',refreshVisibleUpdates);
setInterval(refreshVisibleUpdates,chapterRefreshInterval);
refreshVisibleUpdates();
// Work in source pixels: even a two-page spread can have a much smaller CSS box.
function pageAtPoint(x,y){
  for(const img of strip.querySelectorAll('.page.loaded .pageImage')){
    const r=img.getBoundingClientRect();
    if(!img.naturalWidth||!r.width||x<r.left||x>r.right||y<r.top||y>r.bottom)continue;
    const style=getComputedStyle(img),nw=img.naturalWidth,nh=img.naturalHeight;
    const crop=img.dataset.smartCropped&&CSS.supports('object-view-box','inset(1%)')?img._smartCrop:null;
    const l=(crop?.l||0)*nw,t=(crop?.t||0)*nh;
    const w=nw-l-(crop?.r||0)*nw,h=nh-t-(crop?.b||0)*nh;
    let sx=r.width/w,sy=r.height/h;
    if(style.objectFit==='cover')sx=sy=Math.max(sx,sy);
    else if(style.objectFit==='contain')sx=sy=Math.min(sx,sy);
    const [px,py]=style.objectPosition.split(' ').map(v=>parseFloat(v)/100);
    const ix=(x-r.left-(r.width-w*sx)*px)/sx,iy=(y-r.top-(r.height-h*sy)*py)/sy;
    if(ix>=0&&iy>=0&&ix<=w&&iy<=h)return {img,x:l+ix,y:t+iy,sx,sy};
  }
  return null;
}

// Find similarly sized ink components, then grow the nearest line into a text block.
// Only the local patch is sampled. No OCR, network request or full-page scan.
function locateCaption(hit){
  const {img,x,y}=hit;
  const scale=Math.min(1,1260/img.naturalWidth);
  const w=Math.min(640,Math.floor(img.naturalWidth*scale)),h=Math.min(470,Math.floor(img.naturalHeight*scale));
  const ax=Math.max(0,Math.min(img.naturalWidth-w/scale,x-w/(2*scale)));
  const ay=Math.max(0,Math.min(img.naturalHeight-h/scale,y-h/(2*scale)));
  const tx=(x-ax)*scale,ty=(y-ay)*scale;
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(img,ax,ay,w/scale,h/scale,0,0,w,h);
  const rgba=ctx.getImageData(0,0,w,h).data;
  const lum=new Uint8Array(w*h),mask=new Uint8Array(w*h),stack=new Int32Array(w*h);
  let dark=0,samples=0;
  for(let i=0;i<lum.length;i++){
    const p=i*4;
    lum[i]=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;
    if(Math.abs(i%w-tx)<18&&Math.abs((i/w|0)-ty)<18){samples++;if(lum[i]<112)dark++;}
  }
  const inverted=dark>samples*.58;
  for(let i=0;i<mask.length;i++)mask[i]=inverted?lum[i]>162:lum[i]<138;
  for(let i=0;i<w;i++)mask[i]=mask[mask.length-w+i]=0;
  for(let i=0;i<h;i++)mask[i*w]=mask[i*w+w-1]=0;
  const offsets=[-1,1,-w,w,-w-1,-w+1,w-1,w+1];
  const glyphs=[];
  for(let i=w;i<mask.length-w;i++){
    if(!mask[i])continue;
    let top=1,l=w,r=0,t=h,b=0,n=0;
    stack[0]=i;mask[i]=0;
    while(top){
      const k=stack[--top],cx=k%w,cy=k/w|0;
      n++;l=Math.min(l,cx);r=Math.max(r,cx);t=Math.min(t,cy);b=Math.max(b,cy);
      for(let j=0;j<8;j++){
        const next=k+offsets[j];if(mask[next]){mask[next]=0;stack[top++]=next;}
      }
    }
    const gh=b-t+1,gw=r-l+1;
    if(gh<4||gh>55||gw>gh*3.4||gw<2||n<6||n<gw*gh*.09||n>gw*gh*.94)continue;
    const dist=Math.hypot(Math.max(l-tx,tx-r,0),Math.max(t-ty,ty-b,0));
    glyphs.push({l,r,t,b,gh,dist});
  }
  if(glyphs.length<3||glyphs.length>1900)return null;
  const nearby=glyphs.filter(g=>g.dist<54).sort((a,b)=>a.dist-b.dist);
  for(const seed of nearby.slice(0,10)){
    const size=seed.gh;
    const words=glyphs.filter(g=>g.gh>=size*.53&&g.gh<=size*1.65);
    const cluster=[seed],seen=new Set(cluster);
    let {l,r,t,b}=seed;
    for(let i=0;i<cluster.length&&cluster.length<250;i++){
      const a=cluster[i];
      for(const g of words){
        if(seen.has(g))continue;
        const dx=Math.max(a.l-g.r,g.l-a.r,0),dy=Math.max(a.t-g.b,g.t-a.b,0);
        // Allow wider spacing between lines when the letters align vertically.
        const unit=Math.max(size,a.gh,g.gh);
        if(dx>size*1.04||dy>unit*1.45||(dx+dy)>unit*1.53)continue;
        seen.add(g);cluster.push(g);
        l=Math.min(l,g.l);r=Math.max(r,g.r);t=Math.min(t,g.t);b=Math.max(b,g.b);
      }
    }
    if(cluster.length<3||cluster.length>=250||r-l<size*1.4||r-l>w*.88||b-t>h*.87)continue;
    if(cluster.length*size*size/((r-l+1)*(b-t+1))<.17)continue;
    const pad=Math.max(9,size*.92);
    return {x:ax+(l+r)/2/scale,y:ay+(t+b)/2/scale,w:(r-l+2*pad)/scale,h:(b-t+2*pad)/scale};
  }
  return null;
}
function showTextLens(x,y,entry=null){
  const hit=entry?.hit||pageAtPoint(x,y);
  if(!hit)return;
  const dialog=$('textLens'),canvas=$('lensImage'),ctx=canvas.getContext('2d');
  let box=entry?.box;
  if(!box)try{box=locateCaption(hit);}catch{}
  clearTimeout(dialog.controlsTimer);
  const minimal=chapterReader.settings.lensControls==='hide';
  dialog.classList.toggle('minimalLens',minimal);
  dialog.dataset.auto=String(!!entry);
  $('lensNav').hidden=!entry;
  const maxW=Math.max(140,Math.min(innerWidth-44,hit.strip?820:510));
  const maxH=Math.min(hit.strip?innerHeight*.74:Math.min(300,innerHeight*.46),innerHeight-(entry?148:94));
  const pref=Number(chapterReader.settings.textLens)||2.5;
  let zoom=box?Math.max(hit.strip?1:1.4,Math.min(pref,maxW/(box.w*hit.sx),maxH/(box.h*hit.sy))):pref;
  let cx=box?.x??hit.x,cy=box?.y??hit.y;
  // Keep the focused area tight so neighbouring replies aren't shown twice.
  const width=Math.min(maxW,Math.max(entry&&minimal?135:215,box?box.w*hit.sx*zoom:290));
  const height=Math.min(maxH,Math.max(entry?88:152,box?(box.h+20)*hit.sy*zoom:152));
  const dpr=Math.min(3,devicePixelRatio||1);
  canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
  canvas.style.width=width+'px';canvas.style.height=height+'px';
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  function paint(){
    const iw=hit.img.naturalWidth||hit.img.width,ih=hit.img.naturalHeight||hit.img.height;
    const sw=Math.min(iw,width/(zoom*hit.sx)),sh=Math.min(ih,height/(zoom*hit.sy));
    cx=clamp(cx,sw/2,iw-sw/2);cy=clamp(cy,sh/2,ih-sh/2);
    const dw=sw*zoom*hit.sx*dpr,dh=sh*zoom*hit.sy*dpr;
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingQuality='high';
    ctx.drawImage(hit.img,cx-sw/2,cy-sh/2,sw,sh,(canvas.width-dw)/2,(canvas.height-dh)/2,dw,dh);
    $('lensScale').textContent=String(+zoom.toFixed(1)).replace('.',',')+'×';
    $('lensLess').disabled=zoom<=(hit.strip?1:1.25);$('lensMore').disabled=zoom>=5;
  }
  $('lensLess').onclick=()=>{zoom=Math.max(hit.strip?1:1.25,zoom-.5);paint();};
  $('lensMore').onclick=()=>{zoom=Math.min(5,zoom+.5);paint();};
  let drag;
  canvas.onpointerdown=e=>{
    drag={x:e.clientX,y:e.clientY,cx,cy};canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if(!drag)return;
    cx=drag.cx-(e.clientX-drag.x)/(hit.sx*zoom);cy=drag.cy-(e.clientY-drag.y)/(hit.sy*zoom);paint();
  };
  canvas.onpointerup=e=>{
    if(minimal&&drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<7){
      dialog.classList.toggle('minimalLens');positionLens();
      hideControlsLater();
    }
    drag=null;
  };
  canvas.onpointercancel=()=>{drag=null;};
  dialog.dataset.mode=box?'text':'area';
  paint();
  if(!dialog.open)dialog.showModal();
  else if(!matchMedia('(prefers-reduced-motion: reduce)').matches)canvas.animate([{opacity:.55},{opacity:1}],{duration:130});
  function positionLens(){
    dialog.style.left=clamp(x-dialog.offsetWidth/2,10,innerWidth-dialog.offsetWidth-10)+'px';
    dialog.style.top=clamp(y-dialog.offsetHeight/2,10,innerHeight-dialog.offsetHeight-10)+'px';
  }
  function hideControlsLater(){
    clearTimeout(dialog.controlsTimer);
    if(minimal&&!dialog.classList.contains('minimalLens')){
      dialog.controlsTimer=setTimeout(()=>{dialog.classList.add('minimalLens');positionLens();},3500);
    }
  }
  positionLens();
  dialog.onpointerup=hideControlsLater;
  dialog.onclose=()=>{
    if(dialog.open)return;
    clearTimeout(dialog.controlsTimer);dialog.onpointerup=null;
    canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=null;
    $('lensLess').onclick=$('lensMore').onclick=null;canvas.width=canvas.height=1;
  };
}
$('lensClose').onclick=()=>$('textLens').close();
$('textLens').onpointerdown=e=>{
  const r=e.currentTarget.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.currentTarget.close();
};
addEventListener('resize',()=>{if($('textLens').open)$('textLens').close();});

// Scan once per visible spread or settled scroll position. A dismissed window stays dismissed.
const captionTour={list:[],index:-1,key:'',timer:0,back:false,worker:null,serial:0};
function resetCaptionTour(clearDirection=false){
  const tour=captionTour;
  cancelCaptionSeek();tour.restY=null;tour.windowY=null;
  if(clearDirection)tour.back=false;
  clearTimeout(tour.timer);tour.timer=0;tour.worker?.terminate();tour.worker=null;
  tour.serial++;tour.key='';tour.list=[];tour.index=-1;
  if($('textLens').open&&$('textLens').dataset.auto==='true')$('textLens').close();
}
function scheduleCaptions(){
  if(captionTour.seek||captionTour.restY!=null&&Math.abs(scrollY-captionTour.restY)<2)return;
  captionTour.restY=null;
  clearTimeout(captionTour.timer);
  if(screen==='reader'&&chapterReader.settings.autoLens==='on'){
    captionTour.timer=setTimeout(scanCaptions,270);
  }
}
function captionFrame(img){
  const r=img.getBoundingClientRect();
  const left=Math.max(0,r.left),right=Math.min(innerWidth,r.right);
  const top=Math.max(0,r.top),bottom=Math.min(innerHeight,r.bottom);
  if(right-left<32||bottom-top<32)return;
  const x=(left+right)/2,y=(top+bottom)/2;
  const hit=pageAtPoint(x,y);
  if(!hit||hit.img!==img)return;
  const {sx,sy}=hit,ox=x-hit.x*sx,oy=y-hit.y*sy;
  const ax=Math.max(0,(left-ox)/sx),ay=Math.max(0,(top-oy)/sy);
  const width=Math.min(img.naturalWidth,(right-ox)/sx)-ax,height=Math.min(img.naturalHeight,(bottom-oy)/sy)-ay;
  const scale=Math.min(1,1700/width,1950/height,Math.sqrt(2300000/(width*height)));
  return {hit,ox,oy,ax,ay,width,height,scale};
}
// A webtoon is a continuous strip. Include the neighbouring image slices and
// enough margin to measure a balloon before its centre enters the viewport.
function stripCaptionFrame(offset=0){
  if(scrollZoom!==1)return;
  const pages=Array.from(strip.querySelectorAll('.page.loaded .pageImage'),img=>({img,r:img.getBoundingClientRect()}))
    .filter(({img,r})=>img.naturalWidth&&r.width>0&&r.height>0);
  for(const page of pages){
    const {left,width,height,top,bottom}=page.r;
    page.r={left,width,height,top:top-offset,bottom:bottom-offset};
  }
  const anchor=pages.find(({r})=>r.bottom>0&&r.top<innerHeight);
  if(!anchor)return;
  const ox=anchor.r.left,displayWidth=anchor.r.width;
  const padding=Math.min(innerHeight*.65,displayWidth*.52);
  const slices=pages.filter(({r})=>r.bottom>-padding&&r.top<innerHeight+padding);
  const ratio=Math.min(880/displayWidth,Math.max(...slices.map(({img,r})=>img.naturalWidth/r.width)),
    Math.sqrt(2380000/(displayWidth*(innerHeight+padding*2))));
  const width=Math.round(displayWidth*ratio),height=Math.round((innerHeight+2*padding)*ratio);
  const img=document.createElement('canvas');
  img.width=width;img.height=height;
  const ctx=img.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#888';ctx.fillRect(0,0,width,height);
  for(const {img:source,r} of slices){
    const from=Math.max(r.top,-padding),to=Math.min(r.bottom,innerHeight+padding);
    const top=Math.round((from+padding)*ratio),bottom=Math.round((to+padding)*ratio);
    if(bottom<=top)continue;
    ctx.drawImage(source,0,(from-r.top)*source.naturalHeight/r.height,source.naturalWidth,(to-from)*source.naturalHeight/r.height,
      Math.round((r.left-ox)*ratio),top,Math.round(r.width*ratio),bottom-top);
  }
  const key=slices.map(({img,r})=>[img.currentSrc,Math.round(r.top),Math.round(r.width)]);
  return {hit:{img,sx:1/ratio,sy:1/ratio,strip:true},ox,oy:-padding,ax:0,ay:0,width,height,scale:1,key};
}


function scanCaptions(){
  const tour=captionTour;tour.timer=0;
  if(screen!=='reader'||chapterReader.settings.autoLens!=='on'||document.hidden||
    document.querySelector('dialog[open]')||chapterReader.zoom>1||chapterReader.turn)return;
  const vertical=!chapterReader.active;
  const frames=vertical?[stripCaptionFrame()].filter(Boolean):
    [...strip.querySelectorAll('.page.loaded .pageImage')].map(captionFrame).filter(Boolean);
  if(!frames.length)return;
  if(chapterReader.active&&strip.querySelector('.page[data-visible]:not(.loaded):not(.error)')&&!tour.waited){
    tour.waited=true;tour.timer=setTimeout(scanCaptions,550);return;
  }
  tour.waited=false;
  const key=JSON.stringify(frames.map(f=>f.key||[f.hit.img.currentSrc,f.hit.img.closest('.page').dataset.i,
    Math.round(f.oy/8),Math.round(f.ox),Math.round(f.width),Math.round(f.height)]));
  if(tour.key===key)return;
  const old=tour.list;
  resetCaptionTour();tour.key=key;
  const serial=tour.serial,items=[],startY=scrollY;
  let worker;
  try{worker=tour.worker=new Worker('captions.js');}catch{return;}
  const stop=()=>{worker.terminate();if(tour.worker===worker)tour.worker=null;};
  worker.onerror=stop;
  function next(){
    if(tour.serial!==serial)return;
    if(!chapterReader.active&&Math.abs(scrollY-startY)>6){stop();tour.key='';scheduleCaptions();return;}
    const frame=frames.shift();
    if(!frame){
      stop();
      if(screen!=='reader'||document.querySelector('dialog[open]')||document.hidden||chapterReader.turn)return;
      tour.list=items;tour.windowY=startY;
      if(items.length)displayCaption(tour.back?items.length-1:0);
      tour.back=false;return;
    }
    const {hit,ax,ay,ox,oy,width,height,scale}=frame;
    const canvas=vertical?hit.img:document.createElement('canvas');
    const w=Math.round(width*scale),h=Math.round(height*scale);
    if(!vertical){canvas.width=w;canvas.height=h;}
    worker.onmessage=({data})=>{
      for(const a of data){
        const box={x:ax+a.x/scale,y:ay+a.y/scale,w:a.w/scale,h:a.h/scale};
        const x=ox+box.x*hit.sx,y=oy+box.y*hit.sy;
        const docY=y+startY;
        if(vertical){
          const readY=oy+(a.readY??a.y)*hit.sy;
          if(readY<0||readY>=innerHeight)continue;
          if(old.some(item=>Math.abs(item.docY-docY)<box.h*hit.sy*.4&&Math.abs(item.x-x)<box.w*hit.sx*.45))continue;
        }
        items.push({hit,x,y,docY,box,frame:a.frame});
      }
      next();
    };
    try{
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      if(!vertical)ctx.drawImage(hit.img,ax,ay,width,height,0,0,w,h);
      const data=ctx.getImageData(0,0,w,h).data;
      worker.postMessage({w,h,data,vertical,cssScale:hit.sy/scale,rtl:chapterReader.rtl},[data.buffer]);
    }catch{next();}
  }
  next();
}
function displayCaption(index){
  const tour=captionTour,entry=tour.list[index];
  if(!entry||(!entry.hit.strip&&!entry.hit.img.isConnected))return false;
  tour.index=index;
  showTextLens(entry.x,entry.y,entry);
  $('lensCount').textContent=(index+1)+' / '+tour.list.length;
  return true;
}
// Volume navigation in webtoons scans neighbouring windows without moving
// the viewport. Only the final destination is animated.
function cancelCaptionSeek(){
  const tour=captionTour,job=tour.seek;
  if(!job)return;
  tour.seek=null;
  job.controller.abort();
  job.worker?.terminate();
  clearTimeout(job.notice);
  if($('readerToast').textContent===job.message)$('readerToast').hidden=true;
}
function scrollToCaptionY(y,signal){
  const from=scrollY,to=Math.max(0,Math.min(document.documentElement.scrollHeight-innerHeight,y));
  const distance=to-from;
  if(Math.abs(distance)<2||matchMedia('(prefers-reduced-motion: reduce)').matches){
    scrollTo({top:to,behavior:'instant'});return Promise.resolve();
  }
  const duration=Math.min(1100,300+230*Math.sqrt(Math.abs(distance)/innerHeight));
  return new Promise(resolve=>{
    const start=performance.now();
    function tick(now){
      if(signal.aborted){resolve();return;}
      const t=Math.max(0,Math.min(1,(now-start)/duration));
      scrollTo({top:from+distance*(t*t*(3-2*t)),behavior:'instant'});
      if(t<1)requestAnimationFrame(tick);else resolve();
    }
    requestAnimationFrame(tick);
  });
}
async function loadCaptionWindow(origin,delta,signal){
  const waitUntil=performance.now()+15000;
  while(!signal.aborted){
    const top=origin-scrollY,margin=Math.min(innerHeight*.65,innerWidth*.52);
    const boxes=[...strip.querySelectorAll('.page')];
    if(!boxes.length||origin+innerHeight<=0)return false;
    const end=boxes.at(-1).getBoundingClientRect().bottom;
    const pending=boxes.filter(box=>{
      if(box.classList.contains('loaded'))return false;
      const r=box.getBoundingClientRect();
      return r.bottom>top-margin&&r.top<top+innerHeight+margin;
    });
    if(!pending.length){
      if(top<end)return true;
      if(delta<0||!selected||blocked||$('more').hidden)return false;
      if(!busy)await appendChapter();
    }else{
      for(const box of pending){
        if(box.querySelector('.pageError'))throw Error('page');
        box.loadPage?.();
        const img=box.querySelector('.pageImage');
        if(img)img.loading='eager';
      }
    }
    if(performance.now()>waitUntil)throw Error('timeout');
    await pause(70);
  }
  return false;
}
function detectStripWindow(frame,worker,signal){
  const canvas=frame.hit.img,{width:w,height:h}=canvas;
  const data=canvas.getContext('2d').getImageData(0,0,w,h).data;
  return new Promise((resolve,reject)=>{
    const abort=()=>resolve([]);
    signal.addEventListener('abort',abort,{once:true});
    worker.onmessage=e=>{signal.removeEventListener('abort',abort);resolve(e.data);};
    worker.onerror=()=>{signal.removeEventListener('abort',abort);reject(Error('worker'));};
    worker.postMessage({data,w,h,vertical:true,cssScale:frame.hit.sy},[data.buffer]);
  });
}
async function seekCaption(delta){
  const tour=captionTour;
  if(tour.seek)return;
  const job=tour.seek={controller:new AbortController(),message:delta>0?'Ищу следующую реплику…':'Ищу предыдущую реплику…'};
  const signal=job.controller.signal;
  clearTimeout(tour.timer);tour.timer=0;
  releaseAnchor?.();
  if(autoScrollActive)stopAutoScroll();
  if($('textLens').open)$('textLens').close();
  let list=tour.list,index=tour.index+delta;
  let origin=tour.windowY??(scrollY-delta*innerHeight);
  job.notice=setTimeout(()=>showReaderToast(job.message),480);
  try{
    if(!list[index]){
      job.worker=new Worker('captions.js');
      while(!signal.aborted){
        origin+=delta*innerHeight;
        if(!await loadCaptionWindow(origin,delta,signal)){
          if(signal.aborted)return;
          const boundary=delta>0?strip.getBoundingClientRect().bottom+scrollY-innerHeight:0;
          await scrollToCaptionY(boundary,signal);
          if(!signal.aborted){
            tour.restY=scrollY;
            tour.windowY=origin;
            tour.list=[];tour.index=-1;
            showReaderToast(delta>0?'Дальше реплик не найдено':'Это начало ленты');
          }
          return;
        }
        if(signal.aborted)return;
        const frame=stripCaptionFrame(origin-scrollY);
        if(!frame)continue;
        const boxes=await detectStripWindow(frame,job.worker,signal);
        if(signal.aborted)return;
        list=[];
        for(const box of boxes){
          const {hit,ox,oy}=frame;
          const x=ox+box.x*hit.sx,y=oy+box.y*hit.sy,docY=origin+y;
          const readY=oy+(box.readY??box.y)*hit.sy;
          if(readY<0||readY>=innerHeight)continue;
          if(tour.list.some(a=>Math.abs(a.docY-docY)<box.h*hit.sy*.42&&Math.abs(a.x-x)<box.w*hit.sx*.45))continue;
          list.push({hit,x,y,docY,box,frame:box.frame});
        }
        if(list.length){index=delta>0?0:list.length-1;break;}
      }
    }
    if(signal.aborted)return;
    const target=list[index];
    clearTimeout(job.notice);
    if($('readerToast').textContent===job.message)$('readerToast').hidden=true;
    await scrollToCaptionY(target.docY-innerHeight*.5,signal);
    if(signal.aborted)return;
    tour.windowY=origin;tour.list=list;tour.restY=scrollY;
    for(const entry of list)entry.y=entry.docY-scrollY;
    displayCaption(index);
  }catch{
    if(!signal.aborted)showReaderToast('Не удалось проверить страницу. Попробуйте ещё раз.');
  }finally{
    if(tour.seek===job){
      cancelCaptionSeek();
      pruneScrollChapters();
    }
  }
}
function interruptCaptionSeek(){
  if(!captionTour.seek)return;
  cancelCaptionSeek();
  captionTour.restY=scrollY;captionTour.key='';
  captionTour.list=[];captionTour.index=-1;captionTour.windowY=null;
}
addEventListener('pointerdown',interruptCaptionSeek,true);
addEventListener('wheel',interruptCaptionSeek,{passive:true,capture:true});


function stepCaption(delta){
  if(chapterReader.dialog.open||chapterReader.turn||document.querySelector('dialog[open]:not(#textLens)'))return;
  const tour=captionTour;
  if(chapterReader.settings.autoLens==='on'){
    if(tour.worker||tour.timer&&chapterReader.active&&tour.key==='')return;
    if(!chapterReader.active&&scrollZoom===1){
      seekCaption(delta);return;
    }
    if(displayCaption(tour.index+delta))return;
    tour.back=delta<0;
    if($('textLens').open)$('textLens').close();
  }
  if(chapterReader.active)chapterReader.step(delta);
  else window.scrollBy({top:delta*Math.round(innerHeight*.78),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
$('lensPrev').onclick=()=>stepCaption(-1);
$('lensNext').onclick=()=>stepCaption(1);
chapterReader.dialog.addEventListener('close',scheduleCaptions);
strip.addEventListener('load',scheduleCaptions,true);
addEventListener('scroll',()=>{if(!chapterReader.active)scheduleCaptions();},{passive:true});
addEventListener('resize',()=>{resetCaptionTour();scheduleCaptions();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelCaptionSeek();else scheduleCaptions();});
