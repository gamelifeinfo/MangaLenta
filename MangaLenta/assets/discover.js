'use strict';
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
  const picks=personalPicks(library,savedTitles);
  $('homeCollectionsHeading').textContent=picks.some(p=>p.reason)?'По вашим интересам':'Рекомендуем';
  $('homePicks').replaceChildren(...picks.map(({story,index,reason})=>{
    const title=catalogueTitle(story);
    const pick=action('',()=>searchStory(title),'homePick');
    const image=posters[index].cloneNode(true);
    image.loading='eager';
    const overlay=text('span','','posterOverlay');
    const sub=reason||[story.format,story.year].filter(Boolean).join(' · ')||'Популярное';
    overlay.append(text('strong',title.title),text('small',sub));
    pick.append(image,overlay);
    if(story.catalogScore)pick.append(text('span','★ '+story.catalogScore.toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1}),'posterRating'));
    return pick;
  }));
}
function makeStoryCard(box,raw,image){
    const t=catalogueTitle(raw);
    const open=()=>raw.discoverySource?openTitle(raw.discoverySource,{...t},null,[],'recommend'):searchStory(t,screen==='recommend'&&box===$('recList'));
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
      meta.textContent=[metaLine(t),t.discoverySource?.name,Number.isInteger(t.chapterCount)?t.chapterCount+' гл.':''].filter(Boolean).join(' · ');meta.hidden=!meta.textContent;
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
    return (description,expandable=true)=>{
      teaser.textContent=full.textContent=description;
      toggle.hidden=!description||!expandable;
      if(toggle.hidden)full.hidden=true;
      teaser.hidden=!description||!full.hidden;
    };
}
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
      if(enabledSources().includes(lib)){
        const hits=await lookup(lib,q).catch(()=>[]);
        if(!recActive(v))return;
        if(hits.length){
          recNotice('Выбери произведение');
          for(const h of hits.slice(0,8)){
            const b=action(h.title,()=>similarLib(h));
            addHintLabel(b,{...h,hintCover:hintImageUrl(h.cover,lib.ref)},h.title,h.names?.find(n=>n!==h.title));
            $('recHints').append(b);
          }
          return;
        }
      }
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
        addHintLabel(b,{title:recTitle(h),names:[h.name],...publication(h.aired_on,h.kind),hintCover:hintImageUrl(h.image?.original||h.image?.preview,recHost)},recTitle(h),h.name!==recTitle(h)?h.name:null);
        $('recHints').append(b);
      }
    }catch{if(recActive(v)){recNotice('Не удалось загрузить каталог.');$('recHints').append(action('Повторить',()=>searchRecommendations(true)));}}
  },immediate?0:350);
}
async function similarLib(seed){
  clearTimeout(recTimer);const v=++recVersion;
  resetCategoryFeed();setRecMode('similar');$('recQuery').value=seed.title;$('recQuery').blur();
  $('recHints').replaceChildren();$('recList').replaceChildren();recNotice('Подбираем похожие произведения…');
  try{
    const story=await libDetails(seed);
    if(!recActive(v))return;
    const genres=(story.genres||[]).filter(g=>!g.adult||adultSourcesEnabled()).slice(0,3);
    if(!genres.length)throw Error('Нет жанров');
    const tags=genres.map(g=>({id:'lib-genres-'+g.id,label:g.name,mode:'include'}));
    const settings={format:[],tags};
    categoryFeed={settings,catalogFilters:{},excludes:[],queries:[...new Set([tags.slice(0,2).map(t=>t.id).join(','),...tags.map(t=>t.id)])].map(key=>({tags:key.split(','),page:1})),
      nativeYears:false,seen:new Set([seed.id]),pending:[],busy:false,source:lib.name};
    nextCategoryBatch();
  }catch{if(recActive(v)){recNotice('Не удалось получить жанры.');$('recHints').append(action('Повторить',()=>similarLib(seed)));}}
}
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
const libTags=new Map();
const ageTag='tag-18plus';
function syncCategoryAge(){
  const allowed=adultSourcesEnabled();
  $('categoryAge').querySelector('[value="adult"]').disabled=!allowed;
  if(!allowed&&$('categoryAge').value==='adult')$('categoryAge').value='';
  if(allowed)categoryTags.set(ageTag,'18+');else categoryTags.delete(ageTag);
  categoryChoices.delete(ageTag);
  if($('categoryAge').value)categoryChoices.set(ageTag,{id:ageTag,label:'18+',mode:$('categoryAge').value==='adult'?'include':'exclude'});
}
function renderCategoryTags(){
  syncCategoryAge();
  const query=$('categoryTagQuery').value.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
  const mode=$('categoryTagAction').value;
  const selected=[...categoryChoices.values()];
  $('categoryTagCount').textContent=selected.length?' · '+selected.length:'';
  $('categorySelectedTags').replaceChildren(...selected.map(({id,label,mode})=>{
    const button=action((mode==='exclude'?'− ':'+ ')+label,()=>{
      if(id===ageTag)$('categoryAge').value='';categoryChoices.delete(id);renderCategoryTags();$('categoryTagQuery').focus();
    },'categoryTag');
    button.type='button';
    button.setAttribute('aria-label','Убрать тег «'+label+'»');return button;
  }));
  const matches=[...categoryTags].filter(([id,label])=>id===ageTag?
    ['','18','18+','+18','1'].includes(query):label.toLocaleLowerCase('ru').replaceAll('ё','е').includes(query));
  matches.sort(([a],[b])=>Number(b===ageTag)-Number(a===ageTag));
  $('categoryTags').replaceChildren(...matches.map(([id,label])=>{
    const pressed=categoryChoices.get(id)?.mode===mode;
    const button=action(label,()=>{
      if(id===ageTag)$('categoryAge').value=pressed?'':mode==='include'?'adult':'safe';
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
async function loadLibTags(){
  if(libTags.size)return;
  const {data}=await json('https://api.cdnlibs.org/api/constants?fields%5B%5D=genres&fields%5B%5D=tags',lib.ref,'1');
  const existing=new Set([...categoryTags.values()].map(normalizeTitle));
  for(const kind of ['genres','tags'])for(const item of data[kind]||[]){
    if(!item.name||!item.site_ids?.includes(1)||item.adult&&!adultSourcesEnabled())continue;
    const label=item.name.trim(),key=normalizeTitle(label);
    if(!key||libTags.has(key)||key==='18')continue;
    const id='lib-'+kind+'-'+item.id;
    libTags.set(key,{kind,id:item.id});
    if(!existing.has(key))categoryTags.set(id,label);
  }
  if(!libTags.size)throw Error('Теги не найдены');
}
async function loadCategoryTags(){
  if(categoryTagsLoaded||categoryTagsLoading)return;
  categoryTagsLoading=true;$('categoryTagRetry').hidden=true;renderCategoryTags();
  try{
    if(enabledSources().includes(lib))try{await loadLibTags();categoryTagsLoaded=true;return;}catch{}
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
  return {...Object.fromEntries(data),format:data.getAll('format'),tags:[...categoryChoices.values()].filter(t=>t.id!==ageTag)};
}
function categorySettingsError(settings){
  if(settings.age==='adult'&&!adultSourcesEnabled())return 'Включи «Источники 18+» в настройках.';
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
    if(!/^(?:tag-[\da-f]+|lib-(?:genres|tags)-\d+)$/i.test(tag?.id)||typeof tag.label!=='string'||!['include','exclude'].includes(tag.mode))continue;
    categoryTags.set(tag.id,tag.label);categoryChoices.set(tag.id,tag);
  }
  renderCategoryTags();
}
const libFormats={MANGA:1,MANHWA:5,MANHUA:6,WESTERN:9,RUMANGA:8};
function ageMatches(row,age){
  if(age==='adult')return adultSourcesEnabled()&&matureTitle(row);
  return !matureTitle(row)||age!=='safe'&&adultSourcesEnabled();
}
async function libCategoryPage(feed){
  const settings=feed.settings||{},filters=feed.catalogFilters||{},provider=feed.provider||lib;
  const params=new URLSearchParams({'site_id[]':provider.site||'1',page:String(feed.page),
    sort_by:({rating:'rate_avg',year:'releaseDate',updated:'last_chapter_at'})[filters.sort]||'views',sort_type:'desc'});
  for(const fmt of settings.format||[])if(libFormats[fmt])params.append('types[]',libFormats[fmt]);
  const status={ONGOING:1,COMPLETED:2,HIATUS:4}[filters.status];
  if(status)params.append('status[]',status);
  if(feed.tags.length||feed.excludes?.length)await loadLibTags();
  for(const tag of settings.tags||[]){
    if(!feed.tags.includes(tag.id)&&!feed.excludes?.includes(tag.id))continue;
    const item=libTags.get(normalizeTitle(tag.label));
    if(!item)throw Error('Недоступен тег «'+tag.label+'»');
    params.append(item.kind+(tag.mode==='exclude'?'_exclude':'')+'[]',item.id);
  }
  const {data,meta}=await json(libAPI+'?'+params,provider.ref,provider.site||'1');
  if(!Array.isArray(data))throw Error('Не удалось получить каталог MangaLib');
  const rows=[];
  for(const x of data){
    const fmt=Object.keys(libFormats).find(k=>libFormats[k]===x.type?.id);
    const title=x.rus_name||x.name;
    if(!title||!x.slug_url||excludedTitle(title)||!ageMatches(provider.mature?{mature:true}:x,settings.age))continue;
    if(x.site&&String(x.site.id??x.site)!==String(provider.site||1))continue;
    const year=parseInt(x.releaseDateString);
    if((settings.yearMin&&!(year>=Number(settings.yearMin)))||(settings.yearMax&&!(year<=Number(settings.yearMax))))continue;
    rows.push(catalogueTitle({id:x.slug_url,title,names:strings([x.name,x.eng_name]),catalogSource:provider.name,hintSource:provider.name,mature:!!provider.mature,
      contentRating:x.ageRestriction?.label,catalogFormat:fmt,cover:x.cover?.original||x.cover?.high||x.cover?.default||x.cover?.md,
      catalogScore:tenPointRating(x.rating?.average,10,x.rating?.votes),...publication(year,x.type,x.status)}));
  }
  return {rows,nextMarker:!!meta?.has_next_page,source:provider.name};
}
function sortCategoryCards(){
  if(!categoryFeed||screen!=='recommend')return;
  const key={year:'year',rating:'score',chapters:'chapters',updated:'updated'}[categoryFeed.settings.sort];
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
  const v=++recVersion;
  if(enabledSources().includes(lib)){
    const names=titles(story).map(normalizeTitle);
    const seed=(await lookup(lib,story.title).catch(()=>[])).find(h=>titles(h).some(n=>names.includes(normalizeTitle(n))));
    if(v!==recVersion)return;
    if(seed)return similarLib(seed);
  }
  const hit=await findShiki(story);
  if(v!==recVersion)return;
  if(hit){recommendFor(hit);$('recQuery').value=story.title;}else searchRecommendations(true);
}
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
