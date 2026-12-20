'use strict';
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
  try{vault.setItem(profileCacheKey,JSON.stringify(profiles));}catch{}
  return row;
}
function firstScore(tasks){
  return new Promise(resolve=>{
    let left=tasks.length;
    for(const task of tasks)task.then(resolve,()=>{if(--left===0)resolve(null);});
  });
}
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
async function drainStories(){
  if(storyWorkers>=2)return;
  storyWorkers++;
  try{
    while(storyQueue.size){
      const card=storyQueue.values().next().value;storyQueue.delete(card);
      if(!card.isConnected||card.closest('main')?.hidden)continue;
      if(card.hydrate){const load=card.hydrate;card.hydrate=null;await load();}
      if(!card.story.discoverySource)await collectProfile(card.story);
      if(card.isConnected){card.refreshProfile();sortCategoryCards();}
    }
  }finally{storyWorkers--;}
}
async function moreTop(){
  const feed=topFeed;
  if(!feed||feed.busy||feed.shown>=100)return;
  feed.busy=true;$('topMore').hidden=true;
  try{
    while(feed.pending.length<10&&!feed.ended){
      const {rows,nextMarker,source}=await fetchCategoryPage({tags:[],sort:'popular',page:feed.page,source:feed.source});
      feed.source=source;if(topFeed!==feed)return;
      for(const row of rows){
        const names=titles(row).map(normalizeTitle);
        if(names.some(n=>feed.seen.has(n)))continue;
        names.forEach(n=>feed.seen.add(n));feed.pending.push(row);
      }
      feed.page++;feed.ended=!nextMarker;
    }
    for(const row of feed.pending.splice(0,Math.min(10,100-feed.shown))){
      const img=new Image();img.alt='';img.loading='lazy';if(row.cover)img.src=hintImageUrl(row.cover,row.catalogSource===lib.name?lib.ref:shi.ref);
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
    sortCategoryCards();update(details.description||'Описание пока отсутствует.',!!details.description);
  }catch{update('Не удалось загрузить описание.',false);}
}
async function libDetails(row){
  const source=row.discoverySource||lib;
  const r=await json(libAPI+'/'+enc(row.id)+'?fields%5B%5D=summary&fields%5B%5D=genres&fields%5B%5D=tags',source.ref,source.site);
  return r.data;
}
async function readCatalogStory(row){
  if(row.catalogSource===lib.name||row.catalogSource===hentaiLib.name){
    const data=await libDetails(row);
    return {...metadata(data,row.discoverySource?.ref||lib.ref),...publication(parseInt(data.releaseDateString),data.type,data.status)};
  }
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
