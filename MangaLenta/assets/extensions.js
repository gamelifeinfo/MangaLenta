'use strict';

const mihonAdapters=new Map();
let mihonInstalled=[];
let mihonRepositories=[];
let mihonListings=[];
let mihonBusy=false;
let mihonCatalogLoaded=false;
let mihonTab='installed';
let mihonBrowseState=null;

function mihonStorage(key,fallback){
  try{return JSON.parse(vault.getItem(key))??fallback;}catch{return fallback;}
}

function mihonRequest(action,fields={}){
  if(typeof window.App?.extensionAction!=='function')return Promise.reject(Error('Рантайм расширений недоступен'));
  const id=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('Операция с расширением заняла слишком много времени'));},55000);
    pending.set(id,{timer,chunks:[],reject,resolve:({body})=>{
      try{resolve(JSON.parse(body));}catch{reject(Error('Не удалось прочитать ответ расширения'));}
    }});
    try{App.extensionAction(id,JSON.stringify({action,...fields}));}
    catch(error){pending.delete(id);clearTimeout(timer);reject(error);}
  });
}

// 401/403 from an extension usually means the site wants a signed-in session (or a passed
// anti-bot check). Mark it so the reader offers «Залогиниться»: the in-app WebView shares
// CookieManager with the extension's OkHttp cookie jar, so the retry goes out signed in.
function markMihonLogin(error){
  // Extensions also say it themselves («Авторизуйтесь в WebView», «Log in via WebView») with other codes.
  if(!error.access&&/\bHTTP (error )?40[13]\b|WebView/i.test(error.message))
    Object.assign(error,{access:'login',message:'Сайт открывает это после входа. Залогинься и повтори'});
  return error;
}
function mihonLoginGate(error){throw markMihonLogin(error);}

function updateMihonSources(data){
  mihonInstalled=data.installed;
  const names=mihonStorage('mihonSourceNames',{});
  const known=new Set(sources.filter(s=>!s.mihonKey).map(s=>s.name));
  const keep=new Set();
  for(const entry of mihonInstalled)for(const row of entry.sources){
    keep.add(row.key);
    let adapter=mihonAdapters.get(row.key);
    if(!adapter){
      const label=row.name+' · '+(row.lang||'Mihon').toUpperCase();
      const proposed=typeof names[row.key]==='string'?names[row.key]:label+' (Mihon)';
      const name=known.has(proposed)?label+' · '+entry.packageName:proposed;
      names[row.key]=name;
      adapter={
        name,ref:row.ref,mihonKey:row.key,
        async search(query){
          const results=await mihonRequest('search',{source:row.key,query});
          return results.filter(t=>t.id&&t.title&&!excludedTitle(t.title)).map(t=>({...t,names:[t.title]}));
        },
        async chapters(title){
          const data=await mihonRequest('chapters',{source:row.key,titleId:title.id,title:title.title}).catch(mihonLoginGate);
          for(const field of ['description','cover','releaseStatus','url'])if(data[field])title[field]=data[field];
          const rows=data.rows.filter(c=>c.id).map(c=>({...chapter(c.id,c.n,'',c.label),date:c.date,team:c.team,url:c.url}));
          return ordered(unique(rows,c=>c.id));
        },
        async pages(chapter){
          return mihonRequest('pages',{source:row.key,chapterId:chapter.id,label:chapter.label}).catch(mihonLoginGate);
        },
        chapterUrl:c=>c.url||null,
        siteOnRestrictedChapter:true, // search card offers the site sign-in when chapters need it

      };
      mihonAdapters.set(row.key,adapter);sources.push(adapter);
    }
    known.add(adapter.name);
    Object.assign(adapter,{ref:row.ref,mature:row.mature,mihonEnabled:row.enabled,mihonLabel:row.name,mihonLatest:row.latest});
  }
  for(const [key,adapter] of mihonAdapters)if(!keep.has(key)){
    const position=sources.indexOf(adapter);
    if(position>=0)sources.splice(position,1);
    mihonAdapters.delete(key);
    for(const cached of searchCache.keys())if(cached.startsWith(adapter.name+'|'))searchCache.delete(cached);
  }
  store('mihonSourceNames',JSON.stringify(names));
  if(typeof refreshDiscoverySources==='function')refreshDiscoverySources();
}

function initMihonSources(){
  const saved=mihonStorage('mihonRepositories',[]);
  if(Array.isArray(saved))mihonRepositories=saved.filter(row=>row&&typeof row.url==='string'&&typeof row.name==='string');
  if(typeof window.App?.extensionAction!=='function')return Promise.resolve();
  return mihonRequest('list').then(data=>{updateMihonSources(data);syncFollowedExtensions();}).catch(error=>mihonNotice(error.message,true));
}

function mihonNotice(message,error=false){
  const status=$('mihonStatus');
  status.textContent=message;
  status.classList.toggle('error',error);
}

function mihonTask(task){
  if(mihonBusy)return;
  mihonBusy=true;$('extensions').setAttribute('aria-busy','true');
  return Promise.resolve().then(task).catch(error=>mihonNotice(error.message||'Ошибка расширения',true)).finally(()=>{
    mihonBusy=false;$('extensions').removeAttribute('aria-busy');renderMihon();
  });
}

function saveMihonRepositories(){store('mihonRepositories',JSON.stringify(mihonRepositories));}
function setMihonTab(tab){
  mihonTab=tab;renderMihon();
  if(tab==='catalog'&&!mihonCatalogLoaded&&mihonRepositories.length)mihonTask(refreshMihonCatalog);
}

async function addMihonRepository(value){
  let entered,url;
  try{
    entered=new URL(value.trim());
    url=['mihon:','tachiyomi:'].includes(entered.protocol)&&entered.hostname==='add-repo'
      ?new URL(entered.searchParams.get('url')):entered;
  }catch{throw Error('Введи корректную HTTPS-ссылку на репозиторий');}
  if(url.protocol!=='https:'||url.username||url.password)throw Error('Введи HTTPS-ссылку на репозиторий');
  if(mihonRepositories.some(row=>row.url===url.href))throw Error('Этот репозиторий уже подключён');
  mihonNotice('Загружаем репозиторий…');
  const result=await mihonRequest('repository',{url:url.href});
  mihonRepositories.push({url:url.href,name:result.name});saveMihonRepositories();
  mihonListings.push(...result.extensions.map(item=>({...item,url:url.href})));
  mihonCatalogLoaded=true;$('mihonRepoUrl').value='';mihonTab='catalog';
  mihonNotice('Репозиторий подключён');
}

async function refreshMihonCatalog(){
  mihonNotice('Обновляем список расширений…');
  const results=await Promise.allSettled(mihonRepositories.map(async row=>{
    const result=await mihonRequest('repository',{url:row.url});
    return result.extensions.map(item=>({...item,url:row.url}));
  }));
  mihonListings=results.flatMap((result,index)=>result.status==='fulfilled'?result.value:
    mihonListings.filter(item=>item.url===mihonRepositories[index].url));
  mihonCatalogLoaded=true;
  const failed=results.filter(result=>result.status==='rejected').length;
  mihonNotice(failed?'Не ответили репозитории: '+failed:'',Boolean(failed));
}

function confirmMihon(title,description,label,detail=''){
  return new Promise(resolve=>{
    let accepted=false;
    openInfo(title,body=>{
      body.append(text('p',description));
      if(detail)body.append(text('code',detail,'mihonFingerprint'));
      const button=action(label,()=>{accepted=true;$('infoDialog').close();},'mihonAction');
      body.append(button);
    });
    $('infoDialog').addEventListener('close',()=>resolve(accepted),{once:true});
  });
}

async function installMihon(item){
  const language=$('mihonLanguage').value||'ru';
  mihonNotice('Скачиваем '+item.name+'…');
  const candidate=await mihonRequest('prepare',{url:item.url,packageName:item.packageName});
  if(!candidate.trusted&&!await confirmMihon('Установка '+candidate.name,
    'Расширение выполняет код внутри МангаЛенты. Подтверди, что доверяешь его разработчику и подписи.',
    'Доверять и установить',candidate.fingerprint)){
    await mihonRequest('cancel',{ticket:candidate.ticket});mihonNotice('Установка отменена');return;
  }
  mihonNotice('Подключаем '+item.name+'…');
  updateMihonSources(await mihonRequest('install',{ticket:candidate.ticket,language}));
  mihonNotice(item.name+' установлен');
}

function mihonToggle(label,checked,change){
  const row=text('label','','mihonToggle');
  const control=document.createElement('input');control.type='checkbox';control.checked=checked;
  control.onchange=()=>{
    const value=control.checked;
    control.checked=!value;
    if(!mihonBusy)change(value);
  };
  row.append(control,text('span',label));return row;
}

function renderMihon(){
  $('mihonInstalledTab').setAttribute('aria-pressed',String(mihonTab==='installed'));
  $('mihonCatalogTab').setAttribute('aria-pressed',String(mihonTab==='catalog'));
  $('mihonInstalled').hidden=mihonTab!=='installed';
  $('mihonCatalog').hidden=mihonTab!=='catalog';
  renderMihonInstalled();renderMihonCatalog();
}

function renderMihonInstalled(){
  const box=$('mihonInstalledList');
  box.replaceChildren();
  if(!mihonInstalled.length)box.append(text('p','Установленные расширения появятся здесь.','note'));
  for(const entry of mihonInstalled){
    const card=text('section','','mihonCard');
    const head=text('div','','mihonCardHead');
    head.append(text('h2',entry.name),action('Удалить',()=>mihonTask(async()=>{
      if(!await confirmMihon('Удалить '+entry.name+'?','Источник исчезнет из общего поиска. Записи в истории и библиотеке сохранятся.','Удалить'))return;
      updateMihonSources(await mihonRequest('remove',{packageName:entry.packageName}));
      mihonNotice('Расширение удалено');
    }),'mihonAction'));
    card.append(head);
    if(entry.error)card.append(text('p',entry.error,'note error'));
    for(const source of entry.sources){
      const row=text('div','','mihonSourceRow');
      const toggle=mihonToggle(source.name+' · '+source.lang.toUpperCase(),source.enabled,value=>mihonTask(async()=>{
        updateMihonSources(await mihonRequest('enable',{source:source.key,enabled:value}));
        mihonNotice('');
      }));
      const browse=action('Каталог',()=>openMihonBrowse(mihonAdapters.get(source.key)),'mihonAction');
      browse.dataset.mihonBrowse=source.key;
      browse.disabled=source.mature&&!adultSourcesEnabled();
      row.append(toggle,browse);
      card.append(row);
    }
    if(entry.sources.some(s=>s.mature)&&!adultSourcesEnabled())card.append(text('p','Включи «Источники 18+» в настройках для поиска по этому расширению.','note'));
    box.append(card);
  }
  const builtins=$('mihonBuiltins');
  builtins.replaceChildren(...sources.filter(s=>!s.mihonKey&&(adultSourcesEnabled()||!s.mature)).map(source=>
    mihonToggle(source.name,!disabledBuiltInSources.has(source.name),value=>{
      if(value)disabledBuiltInSources.delete(source.name);else disabledBuiltInSources.add(source.name);
      store('disabledBuiltInSources',JSON.stringify([...disabledBuiltInSources]));renderMihonInstalled();
    })));
}

function renderMihonCatalog(){
  const repos=$('mihonRepoList');
  repos.replaceChildren(...mihonRepositories.map(repo=>{
    const row=text('div','','mihonCardHead');
    row.append(text('span',repo.name),action('Отключить',()=>{
      if(mihonBusy)return;
      mihonRepositories=mihonRepositories.filter(r=>r!==repo);
      mihonListings=mihonListings.filter(item=>item.url!==repo.url);
      saveMihonRepositories();renderMihon();
    },'mihonAction'));
    return row;
  }));
  $('mihonRepoRefresh').disabled=!mihonRepositories.length||mihonBusy;
  const languageSelect=$('mihonLanguage'),language=languageSelect.value;
  const languages=[...new Set(['ru',...mihonListings.flatMap(item=>item.languages).filter(Boolean)])];
  const label=code=>{
    if(code==='all')return 'Многоязычные';
    try{return new Intl.DisplayNames(['ru'],{type:'language'}).of(code)||code;}catch{return code;}
  };
  languages.sort((a,b)=>a==='ru'?-1:b==='ru'?1:label(a).localeCompare(label(b),'ru'));
  languageSelect.replaceChildren(new Option('Любой язык',''),...languages.map(code=>new Option(label(code),code)));
  languageSelect.value=languages.includes(language)?language:'';
  const query=$('mihonCatalogQuery').value.trim().toLocaleLowerCase('ru');
  const content=$('mihonContent').value,availability=$('mihonAvailability').value;
  const contentLabels={safe:'Для всех',mixed:'Смешанный',adult:'18+',unknown:'Без маркировки'};
  // One card per package: the same repository can be added under two addresses, or two repositories can ship one package.
  const byPackage=new Map();
  for(const item of mihonListings){
    const seen=byPackage.get(item.packageName);
    const fromInstalled=mihonInstalled.find(entry=>entry.packageName===item.packageName)?.repository===item.url;
    if(!seen||item.version>seen.version||item.version===seen.version&&fromInstalled)byPackage.set(item.packageName,item);
  }
  const catalog=[...byPackage.values()].map(item=>{
    const current=mihonInstalled.find(entry=>entry.packageName===item.packageName);
    const supported=['1.4','1.6'].includes(item.api);
    const installed=current&&current.version>=item.version;
    const canInstall=supported&&!installed&&(!current||current.repository===item.url);
    return {item,current,supported,installed,canInstall};
  });
  const box=$('mihonAvailable');box.replaceChildren();
  const matches=catalog.filter(({item,current,canInstall})=>
    (!language||item.languages.some(lang=>lang===language||lang.startsWith(language+'-')))
    &&(adultSourcesEnabled()||item.content!=='adult')
    &&(!content||content===(item.content||'unknown'))
    &&(!query||item.name.toLocaleLowerCase('ru').includes(query)||item.packageName.toLowerCase().includes(query))
    &&(availability!=='available'||canInstall&&!current)
    &&(availability!=='installed'||current)
    &&(availability!=='update'||current&&canInstall));
  // Catalogues made for the chosen language first, multilingual aggregators after them.
  if(language)matches.sort((a,b)=>(a.item.languages.length>1)-(b.item.languages.length>1)||a.item.name.localeCompare(b.item.name,'ru'));
  const resultLimit=80;
  for(const {item,current,supported,installed,canInstall} of matches.slice(0,resultLimit)){
    const card=text('section','','mihonCard');
    const head=text('div','','mihonCardHead');
    const button=action(!supported?'API '+(item.api||'?'):installed?'Установлено':current?'Обновить':'Установить',
      ()=>mihonTask(()=>installMihon(item)),'mihonAction');
    button.disabled=mihonBusy||!canInstall;
    head.append(text('h2',item.name),button);card.append(head);
    const details=[item.languages.filter(Boolean).join(', '),contentLabels[item.content||'unknown'],item.versionName].filter(Boolean).join(' · ');
    if(details)card.append(text('small',details,'note'));
    box.append(card);
  }
  if(content==='adult'&&!adultSourcesEnabled())box.append(text('p','Категория 18+ доступна после включения источников 18+ в настройках.','note'));
  else if(!matches.length&&mihonCatalogLoaded&&mihonRepositories.length)box.append(text('p','Подходящие расширения не найдены.','note'));
  if(matches.length>resultLimit)box.append(text('p','Показаны первые '+resultLimit+' из '+matches.length+'. Уточни название.','note'));
}

function openMihon(){
  show('extensions');mihonNotice('');renderMihon();
  if(mihonTab==='catalog'&&!mihonCatalogLoaded&&mihonRepositories.length)mihonTask(refreshMihonCatalog);
}

// Source filters (genres, sort, status…) come from the extension's FilterList as JSON. The form keeps a reader
// per field and sends the same tree back with the chosen states; the host applies it by position.
const mihonFilterCache=new Map();
let mihonFilterForm=null;
function mihonFilterFields(filters){
  const root=document.createDocumentFragment(),readers=[];
  for(const f of filters){
    const base={type:f.type,name:f.name};
    let read=()=>base;
    if(f.type==='header')root.append(text('p',f.name,'note'));
    else if(f.type==='select'||f.type==='sort'){
      const select=document.createElement('select');
      if(f.type==='sort')select.append(new Option('По умолчанию',''));
      f.values.forEach((value,i)=>select.append(new Option(value,String(i))));
      select.value=f.type==='sort'?(f.state?String(f.state.index):''):String(f.state);
      const label=text('label',f.name);label.append(select);root.append(label);
      let ascending;
      if(f.type==='sort'){
        ascending=document.createElement('input');ascending.type='checkbox';ascending.checked=Boolean(f.state?.ascending);
        const check=text('label','','mihonCheck');check.append(ascending,'По возрастанию');root.append(check);
      }
      read=()=>({...base,state:f.type==='sort'?(select.value===''?null:{index:Number(select.value),ascending:ascending.checked}):Number(select.value)});
    }else if(f.type==='text'){
      const input=document.createElement('input');input.type='text';input.value=f.state||'';
      const label=text('label',f.name);label.append(input);root.append(label);
      read=()=>({...base,state:input.value});
    }else if(f.type==='checkbox'||f.type==='tristate'){
      // Chip: tap cycles off → on (→ excluded for tri-state).
      const chip=action(f.name,()=>{
        const next=(Number(chip.dataset.state)+1)%(f.type==='tristate'?3:2);
        chip.dataset.state=String(next);chip.setAttribute('aria-pressed',String(next===1));
        chip.textContent=(next===2?'− ':'')+f.name;
      },'mihonChip');
      const state=f.type==='checkbox'?Number(Boolean(f.state)):f.state||0;
      chip.dataset.state=String(state);chip.setAttribute('aria-pressed',String(state===1));chip.textContent=(state===2?'− ':'')+f.name;
      root.append(chip);
      read=()=>({...base,state:f.type==='checkbox'?chip.dataset.state==='1':Number(chip.dataset.state)});
    }else if(f.type==='group'){
      // Long groups (hundreds of tags, years) start folded so the panel stays scannable.
      const set=document.createElement('details'),inner=mihonFilterFields(f.filters||[]);
      set.className='mihonFilterGroup';set.open=(f.filters||[]).length<=12;
      const body=text('div','','mihonFilterGroupBody');body.append(inner.root);
      set.append(text('summary',f.name),body);root.append(set);
      read=()=>({...base,filters:inner.read()});
    }
    readers.push(read);
  }
  return {root,read:()=>readers.map(read=>read())};
}
async function loadMihonFilters(source){
  const form=$('mihonBrowseFilters'),fields=$('mihonFilterFields');
  form.dataset.source=source.mihonKey;form.elements.query.value='';fields.replaceChildren();mihonFilterForm=null;
  try{
    if(!mihonFilterCache.has(source.mihonKey))mihonFilterCache.set(source.mihonKey,(await mihonRequest('filters',{source:source.mihonKey})).filters);
    if(form.dataset.source!==source.mihonKey)return;
    mihonFilterForm=mihonFilterFields(mihonFilterCache.get(source.mihonKey));
    fields.replaceChildren(mihonFilterForm.root);
  }catch(error){
    if(form.dataset.source===source.mihonKey)fields.replaceChildren(text('p',error.message||'Фильтры источника недоступны','note error'));
  }
}
function submitMihonFilters(event){
  event.preventDefault();
  const source=mihonBrowseState?.source;if(!source)return;
  $('mihonBrowseFiltersBox').open=false;
  const query=event.target.elements.query.value.trim();
  openMihonBrowse(source,false,{query,filters:mihonFilterForm?.read()??null});
}
function resetMihonFilters(){
  const source=mihonBrowseState?.source;if(!source)return;
  $('mihonBrowseFilters').dataset.source='';openMihonBrowse(source);
}

function openMihonBrowse(source,latest=false,search=null){
  if(!source||source.mature&&!adultSourcesEnabled())return;
  mihonBrowseState={source,latest,search,page:1,more:true,busy:false,seen:new Set()};
  if($('mihonBrowseFilters').dataset.source!==source.mihonKey)loadMihonFilters(source);
  $('mihonBrowseTitle').textContent=source.mihonLabel;
  $('mihonBrowseTabs').hidden=!source.mihonLatest&&!search;
  $('mihonBrowsePopular').setAttribute('aria-pressed',String(!latest&&!search));
  $('mihonBrowseLatest').setAttribute('aria-pressed',String(latest&&!search));
  $('mihonBrowseList').replaceChildren();
  show('mihonBrowse');
  return loadMihonBrowsePage();
}

async function loadMihonBrowsePage(){
  const state=mihonBrowseState;
  if(!state||state.busy||!state.more)return;
  const {source,latest,page,search}=state;
  const status=$('mihonBrowseStatus'),more=$('mihonBrowseMore'),list=$('mihonBrowseList');
  const active=()=>state===mihonBrowseState;
  state.busy=true;
  more.hidden=true;
  status.classList.remove('error');
  $('mihonBrowse').querySelector('.mihonBrowseLogin')?.remove();
  status.textContent='Получаем каталог…';
  try{
    const data=await mihonRequest('browse',{source:source.mihonKey,page,latest,...(search?{query:search.query,filters:search.filters}:{})});
    if(!active())return;
    for(const title of data.items){
      if(typeof title.id!=='string'||!title.title||excludedTitle(title.title)||state.seen.has(title.id))continue;
      state.seen.add(title.id);
      const button=action(title.title,()=>openTitle(source,title,null,[],'mihonBrowse'),'mihonBrowseItem');
      const cover=hintImageUrl(title.cover,source.ref);
      if(cover){
        const image=new Image();
        image.alt='';image.loading='lazy';image.src=cover;
        image.onerror=()=>image.remove();
        button.prepend(image);
      }
      list.append(button);
    }
    state.page++;
    state.more=Boolean(data.more&&data.items.length);
    status.textContent=list.childElementCount?'':search?'По этим условиям ничего не найдено.':'В каталоге пока нет произведений.';
    more.textContent='Ещё';
  }catch(error){
    if(!active())return;
    markMihonLogin(error);
    status.classList.add('error');
    status.textContent=error.message||'Не удалось загрузить каталог.';
    if(error.access==='login'){
      const btn=accessButton(source,null,null,'login',()=>loadMihonBrowsePage());
      btn.classList.add('mihonBrowseLogin');
      status.after(btn);
    }
    more.textContent='Повторить';
  }finally{
    state.busy=false;
    if(active())more.hidden=!state.more;
  }
}
new IntersectionObserver(entries=>{
  if(screen==='mihonBrowse'&&!$('mihonBrowseMore').hidden&&$('mihonBrowseMore').textContent==='Ещё'&&entries.some(e=>e.isIntersecting))loadMihonBrowsePage();
}).observe(document.getElementById('mihonBrowseMore'));
