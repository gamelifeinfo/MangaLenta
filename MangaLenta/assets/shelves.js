'use strict';
function savedIndex(t){
  const names=new Set(titles(t).map(canonicalName));
  return savedTitles.findIndex(item=>titles(item).some(n=>names.has(canonicalName(n))));
}
// The previous 84 px JPEG is only a last resort for offline titles.
const coverCacheName='manga-posters-v2';
const coverRequests=new Map();
function originalCover(t){
  const names=titles(t).map(normalizeTitle);
  const saved=savedTitles[savedIndex(t)],history=viewed.find(v=>names.includes(v.key));
  return [t.cover,t.savedCover,saved?.cover,history?.cover,t.hintCover].find(url=>url?.startsWith('/page?'))||'';
}
function localCover(t){
  const names=titles(t).map(normalizeTitle);
  const guide=guideLookup(names);
  if(guide>=0)return $('guidePosters').content.children[guide].src;
  for(const name of names){
    const cached=vault.getItem('thumb:'+name);if(cached)return cached;
  }
  return '';
}
async function loadPoster(url){
  const full=fullPosterUrl(url);
  if(full!==url){
    const poster=await loadPoster(full);
    if(poster)return poster;
  }
  if(!url)return null;
  if(coverRequests.has(url))return coverRequests.get(url);
  const task=(async()=>{
    let cache;
    if(url.startsWith('/page?')&&window.caches)try{
      cache=await caches.open(coverCacheName);
      const entry=await cache.match(url);
      if(entry)return await entry.text();
    }catch{}
    const img=new Image();img.decoding='async';img.src=url;
    try{await img.decode();}catch{return null;}
    if(!cache||!img.naturalWidth)return url;
    // Keep the original aspect ratio. Store a bounded copy separately from library data.
    try{
      const scale=Math.min(1,600/img.naturalWidth,900/img.naturalHeight);
      const canvas=document.createElement('canvas');
      canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(img.naturalHeight*scale);
      const ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/webp',.94);
      if(data.length<480000){
        await cache.put(url,new Response(data));
        const keys=await cache.keys();
        if(keys.length>96)await Promise.all(keys.slice(0,keys.length-96).map(k=>cache.delete(k)));
      }
    }catch{}
    return url;
  })().finally(()=>coverRequests.delete(url));
  coverRequests.set(url,task);return task;
}


function ensureThumbnail(t){
  if(thumbnailJobs.has(t))return thumbnailJobs.get(t);
  const job=(async()=>{
    const tried=new Set();
    async function fetchThumb(url){
      if(!url?.startsWith('/page?')||tried.has(url))return null;
      tried.add(url);
      const image=await loadPoster(url);
      if(image&&savedTitles.includes(t)&&t.cover!==url){
        t.cover=url;store('savedTitles',JSON.stringify(savedTitles));
        window.scheduleReadingWidget?.();
      }
      return image;
    }
    const original=originalCover(t);
    let image=await fetchThumb(original);
    if(image)return image;
    const fallback=localCover(t);
    if(guideLookup(titles(t).map(normalizeTitle))>=0)return fallback;
    const names=titles(t).map(normalizeTitle);
    const subscription=followed.find(row=>row===t||names.includes(normalizeTitle(row.title)));
    if(!subscription&&!savedTitles.includes(t)&&!viewed.includes(t)&&!library.some(e=>e.snap===t))return fallback;
    const enabled=enabledSources();
    const provider=enabled.find(s=>s.name===(subscription?.s||t.s));
    for(const source of new Set([provider,lib,shi,desu,senkuro].filter(s=>enabled.includes(s)))){
      try{
        const hit=(await lookup(source,t.title)).find(h=>titles(h).some(n=>names.includes(normalizeTitle(n))));
        if(!hit)continue;
        let cover=hit.cleanCover||hit.cover;
        if(!cover&&source===lib){
          const r=await json(libAPI+'/'+enc(hit.id)+'?fields%5B%5D=summary',lib.ref,'1');
          cover=metadata(r.data,lib.ref).cover;
        }
        if(cover){
          const url=hintImageUrl(cover,source.ref);
          image=await fetchThumb(url);
          if(image){
            if(subscription&&subscription.cover!==url){
              subscription.cover=url;store('chapterSubscriptions',JSON.stringify(followed));
            }
            return image;
          }
        }
      }catch{}
    }
    return fallback;
  })().finally(()=>thumbnailJobs.delete(t));
  thumbnailJobs.set(t,job);return job;
}
function putOnShelf(t,shelf){
  const i=savedIndex(t);
  const previous=i>=0?{...savedTitles[i]}:null;
  const format=t.format||profileFor(t).format||knownTitle(t.title)?.format;
  if(i>=0){
    const item=savedTitles[i];
    if(shelf===completedShelf&&item.shelf!==shelf)item.completedAt=Date.now();
    item.shelf=shelf;item.names=strings([titles(item),titles(t)]);
    if(format)item.format=format;
  }
  else{
    const poster=titles(t).some(n=>normalizeTitle(n)===overviewKey)?$('poster').getAttribute('src'):null;
    const item={title:t.title,names:titles(t),shelf,format,cover:(poster?.startsWith('/page?')?poster:null)||t.savedCover||null};
    if(shelf===completedShelf)item.completedAt=Date.now();
    savedTitles.unshift(item);
  }
  if(!store('savedTitles',JSON.stringify(savedTitles))){
    if(previous)savedTitles[i]=previous;else savedTitles.shift();
    return false;
  }
  if(!previous)ensureThumbnail(savedTitles[0]);
  return true;
}
function bindSave(button,t){
  button.refresh=()=>bindSave(button,t);
  const active=savedIndex(t)>=0;
  button.hidden=false;button.textContent=active?'✓ '+(savedTitles[savedIndex(t)].shelf||shelves[0]):'+ В закладки';button.setAttribute('aria-pressed',String(active));
  button.setAttribute('aria-label',active?'Изменить группу закладки':'Добавить в закладки');
  button.title=button.getAttribute('aria-label');
  button.onclick=()=>{
    const i=savedIndex(t);
    const before=savedTitles[i]?.shelf;
    openInfo(i<0?'Добавить в закладки':'Группа закладки', body=>{
      for(const shelf of shelves){
        const choice=action(shelf,()=>{
          if(putOnShelf(t,shelf))finish(shelf);
        },'shelfChoice');
        choice.setAttribute('aria-pressed',String(i>=0&&(savedTitles[i].shelf||shelves[0])===shelf));
        body.append(choice);
      }
      body.append(action('＋ Создать полку',()=>{
        const field=document.createElement('input');field.placeholder='Название полки';field.maxLength=36;
        body.append(field,action('Сохранить',()=>{
          const name=field.value.trim();if(!name||shelves.includes(name))return;
          if(!store('customShelves',JSON.stringify([...shelves.slice(4),name])))return;
          shelves.push(name);if(putOnShelf(t,name))finish(name);
        },'shelfChoice'));field.focus();
      },'shelfChoice'));
      if(i>=0)body.append(action('Убрать из закладок',()=>{
        const [item]=savedTitles.splice(i,1);
        if(!store('savedTitles',JSON.stringify(savedTitles))){savedTitles.splice(i,0,item);return;}
        finish();
      },'shelfRemove'));
      function finish(shelf){
        $('infoDialog').close();bindSave(button,t);
        if(!shelf||before===shelf)return;
        if(shelf===completedShelf)actionFeedback('book',i<0?'В закладках · Прочитано':'Прочитано',button);
        else actionFeedback('star',i<0?'В закладках':'Полка изменена',button);
      }
    });
  };
}
function latestReading(t){
  const names=strings([titles(t).map(normalizeTitle),titles(t).map(canonicalName)]);
  return library.filter(e=>names.includes(e.key)||names.includes(e.snap.seriesKey)||names.includes(normalizeTitle(e.snap.title)))
    .sort((a,b)=>b.time-a.time)[0]?.snap;
}
function bookmarkPosition(snap){
  if(!snap)return 'Чтение не начато';
  const chapter=snap.n!=null&&snap.n!==''?'Глава '+snap.n:snap.label;
  return [chapter,!snap.web&&Number.isInteger(snap.page)?'стр. '+(snap.page+1):'',snap.s].filter(Boolean).join(' · ');
}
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
function titleThumbnail(t,observer,sharp,onReady,eager=false){
  const thumb=text('span',t.title.slice(0,1),'savedThumb');
  thumb.setAttribute('aria-hidden','true');
  thumb.thumbObserver=observer;
  thumb.loadThumbnail=()=>{
    const img=new Image();img.alt='';
    img.onload=()=>{thumb.replaceChildren(img);onReady?.(img.src);};
    ensureThumbnail(t).then(url=>{if(url)img.src=url;});
  };
  if(eager){
    // Use the on-device poster while the full cover is still decoding.
    const preview=localCover(t);
    if(preview&&!preview.startsWith('/page?')&&(preview.startsWith('data:image/')||preview.includes('poster-'))){
      const img=new Image();img.alt='';img.src=preview;
      img.onerror=()=>{if(thumb.contains(img))thumb.textContent=t.title.slice(0,1);};
      thumb.replaceChildren(img);
      if(!originalCover(t)&&!preview.startsWith('data:'))return thumb;
    }
  }
  observer.observe(thumb);
  return thumb;
}
function readableChapter(snap){
  if(snap.n!=null&&snap.n!=='')return (snap.v?'Том '+snap.v+' · ':'')+'Глава '+snap.n;
  return snap.label||'Продолжить чтение';
}
function chapterCaption(snap){
  const chapter=snap.n!=null&&snap.n!==''?'Гл. '+snap.n:snap.label;
  return chapter+(!snap.web&&Number.isInteger(snap.page)?' · стр. '+(snap.page+1):'');
}
function readingFraction(snap){
  if(!snap?.total)return null;
  const n=parseFloat(String(snap.n||'').replace(',','.'));
  if(!Number.isFinite(n)||n<=0||n>snap.total)return null;
  return Math.max(0.03,Math.min(1,n/snap.total));
}
function syncSavedViewButton(){
  const btn=$('savedViewToggle');
  if(!btn)return;
  btn.replaceChildren(svgIcon(savedViewMode==='grid'?'ic-list':'ic-grid'));
  btn.setAttribute('aria-label',savedViewMode==='grid'?'Показать списком':'Показать сеткой постеров');
}
function renderSaved(){
  const token=++savedRenderToken;
  syncSavedViewButton();
  const tabs=$('shelves');tabs.replaceChildren();
  for(const shelf of shelves){
    const count=savedTitles.filter(t=>(t.shelf||shelves[0])===shelf).length;
    const tab=action(shelf+(count?' · '+count:''),()=>{
      if(selectedShelf===shelf)return;
      const animate=readerMotion.shelf(false);
      selectedShelf=shelf;renderSaved();animate?.();
    },'shelfTab');
    tab.setAttribute('aria-pressed',String(selectedShelf===shelf));tabs.append(tab);
  }
  const filter=($('savedFilter')?.value||'').trim().toLocaleLowerCase('ru');
  const visible=savedTitles.filter(t=>(t.shelf||shelves[0])===selectedShelf&&(!filter||catalogueTitle(t).title.toLocaleLowerCase('ru').includes(filter)));
  savedThumbObserver.disconnect();
  const box=$('savedList');
  box.classList.toggle('savedGrid',savedViewMode==='grid');
  box.replaceChildren();
  $('shelfPanel').replaceChildren();
  if(!visible.length){box.append(text('p',filter?'По фильтру ничего не найдено.':'В этой группе пока нет закладок.','note'));return;}
  const queue=[];
  for(const t of visible){
    const searchSaved=()=>{goHome();chosen=t;$('query').value=t.title;syncClear();$('search').requestSubmit();};
    const preview=()=>{
      for(const row of box.children)row.classList.toggle('isPreview',row===slot);

      const panel=$('shelfPanel');
      panel.replaceChildren(text('h2',t.title),text('p',bookmarkPosition(snap),'note'));
      if(snap&&readingSource(snap))panel.append(action('Продолжить',()=>resumeAt(snap,'saved')));
      panel.append(action('Найти главы',searchSaved),action('Похожие произведения',()=>openSimilar(t)));
    };
    const openTitleSearch=()=>innerWidth>=600?preview():searchSaved();
    const thumb=titleThumbnail(t,savedThumbObserver);
    const snap=latestReading(t);
    let slot;
    if(savedViewMode==='grid'){
      const card=text('div','','savedGridCard');
      const openBtn=action('',openTitleSearch,'savedGridOpen');
      const overlay=text('span','','posterOverlay');
      const shortPos=snap?chapterCaption(snap):'Не начато';
      overlay.append(text('strong',catalogueTitle(t).title),text('small',shortPos));
      openBtn.append(thumb,overlay);
      card.append(openBtn);
      const frac=readingFraction(snap);
      if(frac!==null){
        const track=text('span','','progressTrack posterProgress');
        const fill=text('span','','progressFill');
        fill.style.width=Math.round(frac*100)+'%';
        track.append(fill);card.append(track);
      }
      if(snap&&readingSource(snap)){
        const play=action('',()=>resumeAt(snap,'saved'),'posterPlay');
        play.replaceChildren(svgIcon('ic-play'));
        play.setAttribute('aria-label','Продолжить · '+t.title+' · '+snap.label);
        card.append(play);
      }
      if(snap)queue.push({snap,card,overlay,grid:true});
      box.append(card);slot=card;
    }else{
      const row=action('',openTitleSearch,'savedRow');
      const label=text('span',catalogueTitle(t).title);const facts=metaLine({...t,...profileFor(t)});if(facts)label.append(text('small',facts,'publication'));
      const note=text('small',bookmarkPosition(snap),'savedCount');
      label.append(note);
      if(snap)queue.push({snap,note,label,grid:false});
      row.append(thumb,label);
      const line=text('div','','savedLine');line.append(row);
      if(snap&&readingSource(snap)){
        const play=action('',()=>resumeAt(snap,'saved'),'savedPlay');
        play.replaceChildren(svgIcon('ic-play'));
        play.setAttribute('aria-label','Продолжить · '+t.title+' · '+snap.label);line.append(play);
      }
      box.append(line);slot=line;
    }
    if(t===visible[0]&&innerWidth>=600)preview();
  }
  const worker=async()=>{
    while(queue.length&&token===savedRenderToken){
      const item=queue.shift();
      const delta=await loadSavedTotal(item.snap);
      if(token!==savedRenderToken)return;
      if(item.grid){
        const pos=item.overlay.querySelector('small');
        if(pos)pos.textContent=chapterCaption(item.snap);
        if(delta>0&&!item.card.querySelector('.posterBadge'))item.card.append(text('span','+'+delta,'posterBadge'));
      }else{
        item.note.textContent=bookmarkPosition(item.snap);
        if(delta>0)item.label.append(text('small','+'+delta+' '+({one:'новая глава',few:'новые главы'}[new Intl.PluralRules('ru').select(delta)]||'новых глав'),'newChapters'));
      }
    }
  };
  for(let i=0;i<Math.min(3,queue.length);i++)worker();
}
function trophyBookFormat(t){
  return publication(null,t.format||profileFor(t).format||knownTitle(t.title)?.format).format||'other';
}
function titleHash(t){let h=0;for(const c of normalizeTitle(t.title))h=(h*31+c.codePointAt(0))>>>0;return h;}
function trophySpine(book,selected,eager){
  const hash=titleHash(book),chapters=latestReading(book)?.total||0;
  const spine=action('',()=>pickTrophy(book),'spine');spine.book=book;
  spine.type='button';spine.setAttribute('aria-pressed',String(selected));
  spine.setAttribute('aria-label',catalogueTitle(book).title);
  spine.style.setProperty('--w',Math.round(chapters?Math.min(46,28+chapters/10):30+hash%9)+'px');
  spine.style.setProperty('--h',(160+hash%22)+'px');
  spine.style.setProperty('--hue',hash%360);
  const art=text('span','','spineArt');art.append(titleThumbnail(book,trophyObserver,true,null,eager));
  spine.append(art,text('b',catalogueTitle(book).title));
  if(chapters)spine.append(text('i',String(chapters)));
  return spine;
}
function trophyFeature(book){
  const box=text('section','','trophyFeature');box.setAttribute('aria-live','polite');
  const volume=text('span','',trophyBookFormat(book)==='манга'?'trophyVolume rtl':'trophyVolume');
  const snap=latestReading(book),chapters=snap?.total||0;
  volume.style.setProperty('--book-depth',Math.round(Math.min(34,Math.max(16,12+chapters/8)))+'px');
  const cover=text('span','','bookCover');cover.append(titleThumbnail(book,trophyObserver,true,null,true));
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
  if(trophyPick===book)return;
  trophyPick=book;
  const room=$('trophyRoom'),feature=trophyFeature(book);
  room.querySelector('.trophyFeature').replaceWith(feature);
  for(const spine of room.querySelectorAll('.spine'))spine.setAttribute('aria-pressed',String(spine.book===book));
  if(feature.getBoundingClientRect().top<0)feature.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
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
  for(const [i,book] of books.entries()){
    const spine=trophySpine(book,book===trophyPick,i<16),w=parseFloat(spine.style.getPropertyValue('--w'))+2;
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
