'use strict';
function refreshDiscoverySources(){
  const field=$('categorySource'),old=field.value;
  field.replaceChildren(new Option('Все включённые источники',''),
    ...enabledSources().map(s=>new Option(s.name,s.name)));
  if([...field.options].some(o=>o.value===old))field.value=old;
}
function chapterFilter(settings){
  return !!(settings.hasChapters||settings.chapters_min||settings.chapters_max||
    settings.freshness||['updated','chapters'].includes(settings.sort));
}
function chapterMatch(row,s){
  if(!chapterFilter(s))return true;
  const n=row.chapterCount;
  if(!Number.isInteger(n)||n<0)return false;
  if(n<Math.max(s.hasChapters?1:0,Number(s.chapters_min||0)))return false;
  if(s.chapters_max!==''&&s.chapters_max!=null&&n>Number(s.chapters_max))return false;
  if(s.freshness||s.sort==='updated'){
    if(!Number.isFinite(row.chapterAge)||row.chapterAge<0)return false;
    if(s.freshness&&row.chapterAge>Number(s.freshness))return false;
  }
  return true;
}
function discoveryTags(row,s){
  if(!s.tags.length||row.tagsChecked)return true;
  const available=new Set((row.tagNames||[]).filter(Boolean).map(normalizeTitle));
  if(!available.size)return false;
  const has=t=>available.has(normalizeTitle(t.label));
  if(s.tags.some(t=>t.mode==='exclude'&&has(t)))return false;
  const wanted=s.tags.filter(t=>t.mode==='include');
  return !wanted.length||(s.tagMatch==='any'?wanted.some(has):wanted.every(has));
}
function discoveryMatch(row,s){
  const format=row.catalogFormat||Object.keys(categoryFormatLabels).find(k=>categoryFormatLabels[k]===row.format)||
    (row.format==='комикс'?'WESTERN':'');
  return row.id&&row.title&&!excludedTitle(row.title)&&ageMatches(row,s.age)&&
    (!s.format.length||s.format.includes(format))&&
    (!s.status||row.releaseStatus===s.status.toLowerCase())&&
    (!s.yearMin||row.year>=Number(s.yearMin))&&(!s.yearMax||row.year<=Number(s.yearMax))&&
    (!Number(s.ratingMin)||row.catalogScore>=Number(s.ratingMin))&&
    discoveryTags(row,s)&&matchesCategoryLibrary(row,s.library);
}
function daysSince(timestamp){
  const time=typeof timestamp==='number'?timestamp:Date.parse(timestamp);
  return time>0?Math.max(0,(Date.now()-time)/86400000):null;
}
const discoveryCounts=new Map();
async function discoverChapters(source,row){
  const key=JSON.stringify([source.name,row.id]);
  const cached=discoveryCounts.get(key);
  if(cached&&Date.now()-cached.at<300000){Object.assign(row,cached.data);return;}
  const chapters=await source.chapters(row);
  if(!Array.isArray(chapters))throw Error('Не получен список глав');
  const ids=new Set();
  let newest=0;
  for(const c of chapters){
    const number=String(c.n??'').trim();
    ids.add(number?JSON.stringify([c.v||'',number]):c.id);
    newest=Math.max(newest,Number(c.date)||0);
  }
  const data={chapterCount:ids.size,chapterAge:daysSince(newest)??row.chapterAge,
    format:row.format,releaseStatus:row.releaseStatus,contentRating:row.contentRating};
  if(discoveryCounts.size>=300)discoveryCounts.delete(discoveryCounts.keys().next().value);
  discoveryCounts.set(key,{at:Date.now(),data});
  Object.assign(row,data);
}
function discoveryGroups(s){
  const tags=s.tags.filter(t=>t.mode==='include').map(t=>t.id);
  return s.tagMatch==='any'&&tags.length>1?tags.map(id=>[id]):[tags];
}
async function discoveryPage(feed,state){
  const {source:s,page}=state,f=feed.settings;
  const cursor=page-1;
  if(s.mihonKey){
    const data=await mihonRequest('browse',{source:s.mihonKey,page,latest:!!s.mihonLatest&&!!(f.freshness||f.sort==='updated')});
    return {rows:data.items,more:data.more};
  }
  if(s===lib||s===hentaiLib||s===shi){
    const groups=discoveryGroups(f),tags=groups[cursor%groups.length],excludes=f.tags.filter(t=>t.mode==='exclude').map(t=>t.id);
    const catalogFilters={sort:f.sort};
    if(f.status)catalogFilters.status=f.status;
    if(f.format.length===1)catalogFilters.type=f.format[0];
    if(f.age==='safe'||!adultSourcesEnabled())catalogFilters.age_rating='sfw';
    const query={source:s.name,provider:s,settings:f,catalogFilters,tags,excludes,page:1+Math.floor(cursor/groups.length)};
    if(s===shi&&[...tags,...excludes].some(id=>!id.startsWith('tag-')))return discoveryLookup(feed,state);
    const result=await (s===shi?fetchCategoryPage(query):libCategoryPage(query));
    return {rows:result.rows.map(r=>({...r,tagsChecked:true})),more:result.nextMarker||cursor%groups.length<groups.length-1};
  }
  if(s===re){
    const data=await json(remAPI+'/titles/?ordering=-rating&page='+page,s.ref);
    const rows=data.titles.filter(t=>t.dir&&!excludedFormat(t)).map(t=>({
      id:t.dir,title:t.main_name,names:strings([t.secondary_name,t.another_name]),cover:metadata(t,s.ref).cover,
      chapterCount:t.count_chapters,contentRating:t.is_erotic?'18+':undefined,
      catalogScore:tenPointRating(t.avg_rating,10),...publication(t.issue_year,t.type,t.status)
    }));
    return {rows,more:data.titles.length>=20};
  }
  if(s===astraManga){
    const data=await json(astraAPI+'/titles?page='+page+'&page_size=20',s.ref);
    return {rows:data.data.filter(t=>t.slug&&!excludedFormat(t)).map(t=>({
      id:s.ref+'/manga/'+enc(t.slug),...s.titleData(t),chapterCount:t.chapter_count,
      chapterAge:daysSince(t.last_chapter_at),catalogScore:tenPointRating(t.rating,10),
      contentRating:t.is_erotic?'18+':undefined,tagNames:[...t.genres||[],...t.tags||[]].map(g=>g.name)
    })),more:page<data.meta?.pages};
  }
  if(s===mangaDex||s===mangaDexAdult){
    const params=new URLSearchParams({'availableTranslatedLanguage[]':'ru','includes[]':'cover_art',limit:'32',offset:String(cursor*32),
      [f.sort==='updated'?'order[latestUploadedChapter]':'order[followedCount]']:'desc'});
    const data=await json(mangaDexAPI+'/manga?'+params+s.ratingQuery(),s.ref);
    return {rows:s.parseCatalog(data.data),more:page*32<data.total};
  }
  if(s===yomiha){
    const data=await json(s.ref+'/api/comics/?page='+page,s.ref);
    return {rows:data.results.filter(t=>t.age_limit_type==='AGE_18'&&t.is_active&&t.slug&&!excludedFormat(t)).map(t=>({
      id:t.slug,title:t.title,cover:abs(t.image,s.ref),description:plainDescription(t.description),
      catalogScore:tenPointRating(t.statistic?.ratings,10),tagNames:[...t.genres||[],...t.tags||[]].map(g=>g.name),
      ...publication(t.publication_date,t.type,t.publication_status)
    })),more:!!data.next};
  }
  return discoveryLookup(feed,state);
}
// Search-only adapters resolve a candidate by exact alias, retaining their own chapter list.
async function discoveryLookup(feed,state){
  const {source,page}=state;
  const seeds=[...feed.seeds,...starterTitles].filter(t=>!feed.settings.format.length||
    feed.settings.format.some(k=>categoryFormatLabels[k]===t.format||t.catalogFormat===k));
  if(!seeds.length)return {rows:[],more:false};
  const seed=seeds[(page-1+state.index)%seeds.length];
  const keys=new Set(titles(seed).map(canonicalName));
  const hits=await lookup(source,seed.title);
  const rows=hits.filter(t=>titles(t).some(n=>keys.has(canonicalName(n)))&&(!t.year||!seed.year||Number(t.year)===Number(seed.year)))
    .map(t=>({...t,year:t.year||seed.year,format:t.format||seed.format,releaseStatus:t.releaseStatus||seed.releaseStatus,
      tagsChecked:seed.tagsChecked,tagNames:seed.tagNames,catalogScore:t.rating||seed.catalogScore}));
  return {rows,more:page<seeds.length};
}

async function inspectDiscoveryRow(feed,source,raw){
  const f=feed.settings;
  const row=catalogueTitle({...raw,discoverySource:source,mature:!!source.mature||matureTitle(raw),
    catalogScore:raw.catalogScore??raw.rating,rating:raw.rating??raw.catalogScore});
  if(!row.id||!row.title||excludedTitle(row.title))return;
  if(source===re&&(f.tags.length||f.age||!adultSourcesEnabled())){
    const r=await json(remAPI+'/titles/'+enc(row.id)+'/',source.ref);
    const info=r.results??r.content??r.data??r;
    row.contentRating=info.age_limit?.name||row.contentRating;
    row.tagNames=(info.genres||[]).map(g=>g.name);
    row.description=plainDescription(info.description);
  }
  if(categoryFeed!==feed)return;
  const needsInfo=source===senkuro||source===senkognito||source.mihonKey;
  if(!discoveryMatch(row,f)&&!(needsInfo&&(f.format.length||f.status)&&!f.tags.length))return;
  if((chapterFilter(f)&&(!Number.isInteger(row.chapterCount)||((f.freshness||f.sort==='updated')&&row.chapterAge==null)))||
    (needsInfo&&(f.format.length&&!row.format||f.status&&!row.releaseStatus))){
    await discoverChapters(source,row);
  }
  if(!discoveryMatch(row,f)||!chapterMatch(row,f))return;
  return row;
}
function startDiscovery(settings){
  const active=enabledSources().filter(s=>(!settings.source||s.name===settings.source)&&
    !(s.mature&&settings.age==='safe')&&!(s===mangaDex&&settings.age==='adult'));
  const states=active.map((source,index)=>({source,index,page:1,queue:[],seen:new Set(),more:true}));
  categoryFeed={multi:true,settings,states,seeds:[],shown:new Set(),pending:new Map(),busy:false,limit:0,errors:new Set()};
  moreDiscovery(categoryFeed);
}
function displayDiscovery(feed){
  if(categoryFeed!==feed)return;
  const box=$('recList'),sort=feed.settings.sort;
  const score=r=>({rating:r.catalogScore,year:r.year,chapters:r.chapterCount,updated:-(r.chapterAge??Infinity)})[sort]||0;
  const candidates=[...feed.pending.entries()].sort((a,b)=>score(b[1])-score(a[1]));
  for(const [key,r] of candidates){
    if(feed.shown.size>=feed.limit)break;
    feed.pending.delete(key);feed.shown.add(key);
    const source=r.discoverySource;
    const hintCover=hintImageUrl(r.cover,source.ref);
    const image=hintCover?new Image():text('span',r.title.slice(0,1),'missingCover');
    if(hintCover){
      image.alt='';image.loading='lazy';image.src=hintCover;
      image.onerror=()=>image.replaceWith(text('span',r.title.slice(0,1),'missingCover'));
    }
    const hydrate=[lib,hentaiLib,shi].includes(source);
    const update=makeStoryCard(box,{...r,useCatalogScore:true,hintCover,description:r.description||(hydrate?'Загружаем описание…':'')},image);
    const card=box.lastElementChild;
    card.dataset.chapters=r.chapterCount??'';
    card.dataset.updated=-(r.chapterAge??999999);
    if(hydrate)card.hydrate=()=>hydrateCatalogCard(r,card,update);
  }
  sortCategoryCards();
  const more=feed.pending.size||feed.states.some(st=>st.more||st.queue.length);
  const title=feed.shown.size?'Показано · '+feed.shown.size:feed.busy?'Проверяем каталоги…':more?'Совпадений пока нет':'Ничего не найдено';
  recNotice(title+' · источников '+feed.done+' из '+feed.states.length+
    (feed.errors.size?' · с ошибками '+feed.errors.size:''));
  $('categoryMore').hidden=feed.busy||!more;
  $('categoryMore').textContent=feed.pending.size?'Ещё 10':'Искать дальше';
}
async function discoveryTimeout(task,ms){
  let timer;
  try{return await Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Таймаут')),ms);})]);}
  finally{clearTimeout(timer);}
}
async function moreDiscovery(feed){
  if(categoryFeed!==feed||feed.busy)return;
  feed.busy=true;feed.done=0;feed.limit=feed.shown.size+10;
  displayDiscovery(feed);
  if(feed.shown.size>=feed.limit){feed.busy=false;feed.done=feed.states.length;displayDiscovery(feed);return;}
  const live=()=>categoryFeed===feed;
  const perSource=feed.states.length===1?20:feed.states.length<=4?10:4;
  async function visit(state){
    const source=state.source;
    if(!state.queue.length&&state.more){
      const result=await discoveryTimeout(discoveryPage(feed,state),10000);
      if(!live())return;
      state.page++;state.more=!!result.more;
      for(const row of result.rows){
        if(!row.id||state.seen.has(row.id))continue;
        state.seen.add(row.id);state.queue.push(row);
        if((source===lib||source===re)&&row.title&&feed.seeds.length<180)feed.seeds.push(row);
      }
    }
    const limit=Math.min(state.queue.length,perSource);
    for(let i=0;i<limit;i++){
      const raw=state.queue.shift();
      if(!live())return;
      let row;
      try{row=await discoveryTimeout(inspectDiscoveryRow(feed,source,raw),7000);}
      catch{feed.errors.add(source.name);if(feed.states.length>1)break;continue;}
      if(!live()||!row)continue;
      const key=canonicalName(row.title);
      if(feed.shown.has(key))continue;
      const old=feed.pending.get(key);
      if(!old||(row.chapterCount||0)>(old.chapterCount||0))feed.pending.set(key,row);
      if(feed.shown.size<feed.limit)displayDiscovery(feed);
      if(feed.shown.size>=feed.limit&&feed.states.length===1&&feed.settings.sort==='popular')break;
    }
  }
  async function process(queue,parallel){
    async function worker(){
      while(live()&&queue.length){
        const state=queue.shift();
        try{await visit(state);}
        catch{state.more=false;feed.errors.add(state.source.name);}
        if(!live())return;
        feed.done++;displayDiscovery(feed);
      }
    }
    await Promise.all(Array.from({length:Math.min(parallel,queue.length)},worker));
  }
  const main=[lib,re,astraManga,hentaiLib,mangaDex,mangaDexAdult,yomiha,shi];
  await Promise.all([process(feed.states.filter(s=>main.includes(s.source)),5),
    process(feed.states.filter(s=>s.source.mihonKey),6),
    process(feed.states.filter(s=>!main.includes(s.source)&&!s.source.mihonKey),4)]);
  if(live()){feed.busy=false;displayDiscovery(feed);}
}
