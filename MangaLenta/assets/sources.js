'use strict';
const pending=new Map();
let seq=0;
const accessLabels={
  rights:'Удалено по требованию правообладателя',
  ageLogin:'Для чтения войди на сайт и подтверди возраст 18+',
  login:'Для чтения нужна авторизация на сайте',
  age:'Сайт запрашивает подтверждение возраста 18+'
};
function accessError(kind){return Object.assign(Error(accessLabels[kind]),{access:kind});}
function checkAccess(raw,url=''){
  let value=raw||'';
  if(value.trimStart().startsWith('<')){
    const doc=new DOMParser().parseFromString(value,'text/html');
    doc.querySelectorAll('script,style,footer,nav,header,aside,[hidden],.comments,#comments,.reviewList').forEach(el=>el.remove());
    if(doc.querySelector('.error_with_login .errorPanel'))throw accessError(/возраст|18\s*\+/.test(doc.querySelector('.errorPanel').textContent)?'ageLogin':'login');
    value=doc.body.textContent;
  }
  value=value.replace(/\s+/g,' ');
  if(/(?:удален|удалён|убран|заблокирован|ограничен|недоступ|скрыт|снят).{0,85}(?:правообладател|лицензиат)|(?:по (?:требованию|просьбе|запросу) (?:издател|правообладател|лицензиат))|removed.{0,50}copyright/i.test(value))throw accessError('rights');
  const login=/для (?:чтения|просмотра|доступа).{0,50}(?:войд|войти|авториз|зарегистр)|(?:войдите|авторизуйтесь).{0,60}(?:прочитать|чтения|читать|возраст)|только (?:для )?(?:авторизованных|зарегистрированных)|authentication required|not authenticated/i.test(value)||/\/(?:login|sign-in)(?:\/|[?#]|$)/i.test(url);
  const age=/подтверди.{0,40}(?:возраст|18)|(?:мне|вам) (?:уже )?(?:есть |исполнилось )?18|мне больше 18|достиг.{0,20}18.{0,8}лет/i.test(value);
  if(login||age)throw accessError(login?(age||/18\s*\+/.test(value)?'ageLogin':'login'):'age');
}
function replyPart(id,text){pending.get(id)?.chunks.push(text);}
function reply(id,body,url,error){
  const job=pending.get(id); if(!job)return; pending.delete(id);
  clearTimeout(job.timer);
  const content=job.chunks.join('')+body;
  if(error){
    try{checkAccess(content,url);}catch(e){job.reject(e);return;}
    job.reject(/HTTP 401\b/.test(error)?accessError('login'):Error(error));
  }else job.resolve({body:content,url});
}
const mirrorOrigins=[
  ['https://desu.uno','https://desu.me'],
  // readmanga.live/.me с ноября 2026 не отвечают; 3.readmanga.ru — рабочее зеркало (поиск и главы проверены)
  ['https://readmanga.live','https://3.readmanga.ru','https://readmanga.me'],
  ['https://api.cdnlibs.org','https://api.lib.social']
];
// Рабочее зеркало помним между запусками: иначе первый запрос каждый раз ждёт таймаута мёртвого основного домена
const activeOrigins=new Map((()=>{try{const v=JSON.parse(vault.getItem('activeOrigins')||'[]');return Array.isArray(v)?v.filter(p=>mirrorOrigins.some(g=>g[0]===p[0]&&g.includes(p[1]))):[];}catch{return [];}})());
function rememberOrigin(primary,host){if(host)activeOrigins.set(primary,host);else activeOrigins.delete(primary);try{vault.setItem('activeOrigins',JSON.stringify([...activeOrigins]));}catch{}}
function onOrigin(url,origin){const u=new URL(url);return origin+u.pathname+u.search+u.hash;}
function usesGroupReader(name){return name==='ReadManga';}
function workingUrl(url){
  if(!url)return url;
  const primary=new URL(url).origin,active=activeOrigins.get(primary);
  return active?onOrigin(url,active):url;
}
async function request(url,ref='',site=''){
  const origin=new URL(url).origin,group=mirrorOrigins.find(g=>g.includes(origin));
  if(!group)return fetchOne(url,site==='image-check'?ref:workingUrl(ref),site);
  const primary=group[0],active=activeOrigins.get(primary);
  const preferred=active||origin;
  const attempts=[preferred,...group.filter(v=>v!==preferred)];
  let last,missing;
  for(const host of attempts){
    const referer=ref&&group.includes(new URL(ref).origin)?onOrigin(ref,host):workingUrl(ref);
    try{
      const response=await fetchOne(onOrigin(url,host),referer,site);
      if(primary==='https://readmanga.live'&&isMissingPage(response.body))throw Error('HTTP 404');
      response.finalUrl=response.url;
      if(response.url&&group.includes(new URL(response.url).origin))response.url=onOrigin(response.url,primary);
      rememberOrigin(primary,host);return response;
    }catch(e){
      const transient=/UnknownHost|ConnectException|Socket(?:Timeout)?Exception|IOException|Timeout|SSL|Время ожидания|HTTP (?:408|500|502|503|504)\b/i.test(e.message);
      if(e.access){rememberOrigin(primary,host);throw e;}
      if(primary==='https://readmanga.live'&&/HTTP 404\b/.test(e.message)){missing=e;continue;}
      if((/HTTP \d{3}/.test(e.message)&&!/HTTP (?:408|500|502|503|504)\b/.test(e.message))||!transient)throw e;
      last=e;
    }
  }
  if(missing)throw missing;
  rememberOrigin(primary,null);
  throw Object.assign(Error('Не удалось подключиться: '+attempts.map(x=>new URL(x).hostname).join(', ')),{mirrorsDown:true,cause:last});
}
function fetchOne(url,ref='',site='',senkuroBody){
  return new Promise((resolve,reject)=>{
    const id=++seq;
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('Время ожидания истекло · '+new URL(url).hostname));},45000);
    pending.set(id,{resolve,reject,timer,chunks:[]});
    if(senkuroBody)App.fetchSenkuro(id,senkuroBody,ref==='https://senkognito.com');else App.fetch(id,url,ref,site);
  });
}
const enc=encodeURIComponent;
function metadata(x,base){
  const path=x.cover?.original||x.cover?.high||x.cover?.default||x.cover?.md||x.cover?.mid||x.img?.high||x.img?.mid||x.img?.medium;
  const cover=typeof path==='string'?abs(path,base):null;
  return {cover,cleanCover:abs(x.cover?.textless||x.cover?.clean,base),description:plainDescription(x.summary||x.description)};
}
function plainDescription(value){
  if(typeof value!=='string')return '';
  const doc=new DOMParser().parseFromString(value,'text/html');
  return doc.body.textContent.replace(/\s+/g,' ').trim();
}
function tenPointRating(value,maximum,count){
  const numeric=x=>Number(String(x??'').trim().replace(',','.'));
  const score=numeric(value),scale=numeric(maximum);
  if(!Number.isFinite(score)||!Number.isFinite(scale)||score<=0||scale<=0||score>scale||(count!=null&&numeric(count)<=0))return null;
  return 10*score/scale;
}
function publicationStatus(value){
  const label=String(value?.label||value?.name||value||'').trim().toLowerCase().replace(/ё/g,'е');
  if(/^(?:ongoing|releasing|publishing|serializing|выходит|выпускается|онгоинг)(?:\s+с\s+\d{4}(?:\s+г\.?)?)?$/.test(label))return 'ongoing';
  if(/^(?:completed|complete|finished|released|ended|завершен[ао]?|закончен[ао]?|издан[ао]?|выпущен[ао]?|выпуск завершен)$/.test(label))return 'completed';
  if(/^(?:hiatus|paused|приостановлен[ао]?|на паузе)$/.test(label))return 'hiatus';
  if(/^(?:cancelled|canceled|отменен[ао]?|прекращен[ао]?)$/.test(label))return 'cancelled';
}
function publication(year,kind,status){
  const y=String(year||'').match(/^(?:18|19|20)\d{2}(?=$|[-./])/);
  const raw=String(kind?.label||kind?.name||kind||'').toLowerCase().trim();
  const type={manga:'манга',manhwa:'манхва',manhua:'маньхуа',comic:'комикс',oel:'комикс',манга:'манга',манхва:'манхва',маньхуа:'маньхуа',комикс:'комикс'}[raw];
  const releaseStatus=publicationStatus(status);
  return {...(y?{year:Number(y[0])}:{}),...(type?{format:type}:{}),...(releaseStatus?{releaseStatus}:{})};
}
function matureTitle(t){
  return t?.mature===true||['18+','erotica','pornographic','rx','r_plus'].includes(t?.contentRating||t?.ageRestriction?.label||t?.ratingLabel);
}
function catalogueTitle(t){
  const names=strings([t.title,t.names||[]].flat(Infinity).filter(v=>typeof v==='string').flatMap(v=>v.split(/\s+\/\s+/)));
  return {...t,title:names[0]||t.title,names};
}
function documentMeta(p){
  const field=key=>p.doc.querySelector('meta[property="'+key+'"]')?.content;
  let cover=null,rating=null,ratingScale=null,facts={};
  for(const script of p.doc.querySelectorAll('script[type="application/ld+json"]')){
    let data;
    try{data=JSON.parse(script.textContent);}catch{continue;}
    const works=[data].flat().flatMap(node=>node?.['@graph']||node||[]);
    const work=works.find(node=>[node['@type']].flat().some(type=>['Book','ComicSeries','ComicStory','CreativeWorkSeries','Manga'].includes(type)));
    if(!work)continue;
    const image=[work.image].flat()[0];
    cover=abs(image?.url||image?.contentUrl||image,p.url);
    facts=publication(work.datePublished,work.bookFormat,work.creativeWorkStatus);
    const r=work.aggregateRating;
    if(r){ratingScale=Number(r.bestRating??5);rating=tenPointRating(r.ratingValue,ratingScale,r.ratingCount);}
    break;
  }
  if(!cover)cover=abs(p.doc.querySelector('img[itemprop="image"]')?.getAttribute('src'),p.url);
  if(ratingScale!==10||rating==null){
    const value=p.doc.querySelector('[itemprop="ratingValue"]');
    const scope=value?.closest('[itemtype*="AggregateRating"]')||value?.parentElement;
    const prop=key=>{const el=scope?.querySelector('[itemprop="'+key+'"]');return el?.getAttribute('content')??el?.textContent;};
    const scale=Number(prop('bestRating')??5);
    const candidate=tenPointRating(prop('ratingValue'),scale,prop('ratingCount'));
    if(candidate!=null&&(rating==null||scale===10)){rating=candidate;ratingScale=scale;}
  }
  const description=p.doc.querySelector('[itemprop="description"]')?.textContent||field('og:description')||p.doc.querySelector('meta[name="description"]')?.content;
  return {...facts,...(cover?{cover}:{}),...(rating!=null?{rating,ratingScale}:{}),description:plainDescription(description)};
}
async function json(url,ref='',site=''){
  const response=await request(url,ref,site),body=response.body;
  if(body.trimStart().startsWith('<')){checkAccess(body,response.url);throw Error('Сайт вернул веб-страницу вместо данных');}
  const data=JSON.parse(body);
  if(data?.error||data?.detail||data?.message)checkAccess(JSON.stringify([data.error,data.detail,data.message]));
  return data;
}
function chapter(id,n,v='',label=''){
  // Сайты кладут в текст ссылки «Читать <название> - Том 1. Глава 1», а том мы и так пишем отдельно («Том 1 · …»)
  let name=String(label||'').trim().replace(/^читать\s.*?\s[-–—]\s+(?=(?:том|глава)\s)/i,'');
  if(v!=null&&v!=='')name=name.replace(new RegExp('^том\\s*'+String(v).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\d.,]*\\d)\\s*[.,:·-]?\\s*','i'),'');
  return {id:String(id),n:n==null?'':String(n),v:v==null?'':String(v),label:name||('Глава '+(n??'без номера'))};
}
function ordered(a){
  const coll=new Intl.Collator('ru',{numeric:true});
  return a.sort((x,y)=>Number(x.v||0)-Number(y.v||0)||parseFloat(x.n)-parseFloat(y.n)||coll.compare(x.label,y.label));
}
function unique(items,key){const seen=new Set();return items.filter(x=>{let k=key(x);if(seen.has(k))return false;seen.add(k);return true;});}
function cleanChapters(a){return ordered(unique(a,x=>x.n?x.v+'|'+x.n:x.id));}
function excludedFormat(x){
  const formats=[x.type,x.kind,x.media_type,x.content_type,x.category].flatMap(v=>typeof v==='object'&&v?[v.name,v.label,v.slug,v.title]:[v]);
  return formats.some(v=>typeof v==='string'&&/раноб[эе]|новелл|дорам|сериал|аниме|novel|dorama|anime|live.action|tv.series|^drama$/i.test(v));
}
function excludedTitle(title){return /[(\[]\s*(?:раноб[эе]|новелла|дорама|аниме|роман|novel|light novel|tv series)\s*[)\]]/i.test(title||'');}
function requireComic(info){
  if(excludedFormat(info))throw Object.assign(Error('Другой тип произведения'),{excluded:true});
}
const libAPI='https://api.cdnlibs.org/api/manga';
function libChapterUrl(base,n,v,branch){
  return base+'/chapter?number='+enc(n)+'&volume='+enc(v)+(branch?'&branch_id='+enc(branch):'');
}
const lib={name:'MangaLib',ref:'https://mangalib.me/',site:'1',
  async search(q){let r=await json(libAPI+'?site_id%5B%5D='+this.site+'&q='+enc(q),this.ref,this.site);return r.data.filter(x=>!excludedFormat(x)&&String(x.site_id??x.site?.id??this.site)===this.site).map(x=>({id:x.slug_url,contentRating:x.ageRestriction?.label,...publication(x.releaseDate||x.release_date||parseInt(x.releaseDateString),x.type,x.status),ratingScale:Number(x.rating?.bestRating??x.rating?.max??10),rating:tenPointRating(x.rating?.average,x.rating?.bestRating??x.rating?.max??10,x.rating?.votes),count:x.chapters_count,title:x.rus_name||x.name,cover:x.cover?.original||x.cover?.high||x.cover?.default||x.cover?.md,names:strings([x.name,x.eng_name,x.otherNames,x.other_names])}));},
  async chapters(t){let base=libAPI+'/'+enc(t.id);let r=await json(base+'/chapters',this.ref,this.site);
    if(!t.rating&&r.data.length)try{
      const info=(await json(base+'?fields%5B%5D=rating',this.ref,this.site)).data;
      if(info){const score=tenPointRating(info.rating?.average,info.rating?.bestRating??info.rating?.max??10,info.rating?.votes);
        if(score){t.rating=score;t.ratingScale=Number(info.rating?.bestRating??info.rating?.max??10);}Object.assign(t,publication(info.releaseDate||info.release_date,info.type,info.status));}
    }catch{}
    return cleanChapters(r.data.map(x=>{let b=x.branches?.find(b=>!b.is_locked)||x.branches?.[0];
      return {...chapter(libChapterUrl(base,x.number,x.volume,b?.branch_id),x.number,x.volume),date:Date.parse(b?.created_at)||0};
    }));
  },
  async pages(c){let r=await json(c.id,this.ref,this.site);return (r.data?.pages||[]).map(p=>/^https:\/\//.test(p.url)?p.url:'https://img3.cdnlibs.org/'+p.url.replace(/^\/+/,''));}
};
async function loadMangaLibHistory(){
  const rows=[];
  const seen=new Set();
  for(let page=1;;page++){
    const result=await json('https://api.cdnlibs.org/api/user/chapters/history?page='+page,lib.ref,lib.site);
    if(!Array.isArray(result.data))throw Error('MangaLib вернул неизвестный формат истории');
    for(const entry of result.data){
      const {media,item,view_at}=entry||{};
      if(String(media?.site?.id??media?.site??media?.site_id??lib.site)!==lib.site)continue;
      const id=media?.slug_url,title=media?.rus_name||media?.name||media?.eng_name;
      const n=item?.number,v=item?.number_secondary??item?.volume;
      const time=Date.parse(view_at);
      if(!id||!title||n==null||v==null||!Number.isFinite(time))continue;
      const rowKey=[id,v,n,time].join('|');
      if(seen.has(rowKey))continue;
      seen.add(rowKey);
      const branch=item.branch_id??item.branch?.id;
      const c=branch?libChapterUrl(libAPI+'/'+enc(id),n,v,branch):'';
      rows.push({time,snap:{s:lib.name,id,title,c,n:String(n),v:String(v),label:'Глава '+n,page:0,fraction:0}});
    }
    if(!result.data.length||!(result.meta?.has_next_page||result.links?.next||page<result.meta?.last_page))return rows;
    if(page>=1000||Number(result.meta?.current_page??page)!==page)throw Error('MangaLib не удалось дочитать историю');
  }
}
const hentaiLib={...lib,name:'HentaiLib',ref:'https://hentailib.me/',site:'4',mature:true,siteOnRestrictedChapter:true,
  titleUrl(id){return this.ref+'ru/manga/'+enc(id);},
  chapterUrl(c){
    const api=new URL(c.id),slug=api.pathname.match(/^\/api\/manga\/([^/]+)\/chapter$/)?.[1];
    if(!slug)return null;
    const branch=api.searchParams.get('branch_id');
    return this.ref+'ru/'+slug+'/read/v'+enc(c.v)+'/c'+enc(c.n)+(branch?'?bid='+enc(branch):'');
  },
  async pages(c){
    try{
      const pages=await lib.pages.call(this,c);
      if(pages.length)return pages;
    }catch(e){
      if(e.access||!/HTTP 403\b/.test(e.message))throw e;
    }
    throw accessError('ageLogin');
  }
};
const remAPI='https://api.remanga.org/api/v2';
const re={name:'ReManga',ref:'https://remanga.org/',
  async search(q){let r=await json(remAPI+'/search/?query='+enc(q)+'&count=12&field=titles',this.ref);
    let data=r.content??r.results??r.data;let rows=Array.isArray(data)?data:data?.titles??data?.results??data?.items;
    if(!Array.isArray(rows))throw Error('Не распознан список ReManga');
    return rows.map(x=>x.title&&typeof x.title==='object'?x.title:x).filter(x=>!excludedFormat(x)).map(x=>({id:x.dir||x.slug,contentRating:x.age_limit?.name||(x.is_erotic?'18+':undefined),cover:metadata(x,this.ref).cover,...publication(x.issue_year,x.type,x.status),count:x.count_chapters||x.chapters_count,title:x.main_name||x.rus_name||x.en_name,names:strings([x.rus_name,x.en_name,x.another_name])}));},
  async chapters(t){
    let raw=await json(remAPI+'/titles/'+enc(t.id)+'/',this.ref);let info=raw.content??raw.results??raw.data??raw;
    t.contentRating=info.age_limit?.name==='18+'?'18+':'other';
    if(t.contentRating==='18+'&&!adultSourcesEnabled())throw Object.assign(Error('Включи источники 18+ в настройках'),{excluded:true});
    requireComic(info);Object.assign(t,metadata(info,this.ref),publication(info.issue_year,info.type,info.status));if(info.avg_rating){t.ratingScale=Number(info.bestRating??info.max_rating??10);t.rating=tenPointRating(info.avg_rating,t.ratingScale);}let branch=info.branches?.[0];if(!branch)throw Error('Не получена ветка перевода');
    let all=[],seen=new Set();
    for(let page=1;page<=250;page++){let r=await json(remAPI+'/titles/chapters/?branch_id='+branch.id+'&ordering=index&count=100&page='+page,this.ref);
      let rows=r.content??r.results??r.data;if(!Array.isArray(rows))throw Error('Не распознан список');
      const fresh=rows.filter(x=>!seen.has(x.id));for(const x of fresh){seen.add(x.id);all.push({...chapter(x.id,x.chapter,x.tome,x.is_paid?'Глава '+x.chapter+' · платная':''),date:Date.parse(x.pub_date||x.upload_date)||0});}
      const next=Object.hasOwn(r,'next')?r.next:r.props?.next;
      if(!fresh.length||(next===undefined?rows.length<100:!next))break;
    }return cleanChapters(all);
  },
  async pages(c){
    const path='/titles/chapters/'+enc(c.id)+'/';
    for(const base of [remAPI,'https://api.remanga.org/api']){
      let r;
      try{r=await json(base+path,this.ref);}
      catch(e){if(base===remAPI&&/HTTP 404\b/.test(e.message))continue;throw e;}
      const d=r.content??r.results??r.data??r;
      const urls=Array.isArray(d.pages)?d.pages.flat(Infinity).map(x=>abs(typeof x==='string'?x:x?.link||x?.url,this.ref)).filter(Boolean):[];
      if(urls.length)return urls;
      // Платная глава приходит без страниц; раньше шли на старый API и показывали «HTTP 404»
      if(d.is_paid)throw Error('Глава платная на ReManga');
    }
    throw Error('Страницы главы не найдены');
  }
};
async function html(url,ref){
  const r=await request(url,ref);const doc=new DOMParser().parseFromString(r.body,'text/html');
  if(r.body.length<12000&&/сайт недоступен в вашем регионе/i.test(doc.body.textContent))throw Object.assign(Error('Сайт недоступен в вашем регионе'),{sourceUnavailable:true});
  if(/just a moment|проверка браузера|access denied|ddos.guard/i.test(doc.title))throw Error('Сайт запрашивает проверку браузера');
  return {doc,url:r.url,finalUrl:r.finalUrl||r.url,base:abs(doc.querySelector('base[href]')?.getAttribute('href'),r.url)||r.url,body:r.body};
}
function isMissingPage(text){
  return /^(?:error\s+)?(?:404(?:\s*[.:–—-]\s*|\s+))?(?:not found(?: in the address)?|(?:глава|страница|произведение) не найден[ао]?)[.!]?$/i.test(text.trim().replace(/\s+/g,' '))||/^404$/.test(text.trim());
}
async function checkedSitePage(url,ref){
  const page=await html(url,ref);
  const heading=page.doc.querySelector('main h1,h1');
  if((new URL(url).pathname!=='/'&&new URL(page.finalUrl).pathname==='/')||
    [page.doc.title,heading?.textContent||'',page.doc.body.textContent].some(isMissingPage))throw Error('HTTP 404');
  checkAccess(page.body,page.finalUrl||page.url);
  return page;
}
function abs(s,base){if(typeof s!=='string'||!s.trim())return null;try{const u=new URL(s,base);return u.protocol==='https:'?u.href:null;}catch(e){return null;}}
function titleLinks(page,selector,pattern){
  let list=[];for(const a of page.doc.querySelectorAll(selector)){
    const id=abs(a.getAttribute('href'),page.url);
    if(!id||new URL(id).host!==new URL(page.url).host||!pattern.test(new URL(id).pathname))continue;
    const title=(a.getAttribute('title')||a.textContent.trim()||a.querySelector('img')?.alt||'').trim();
    if(title&&!/^(новинки!?|случайная манга|каталог|читать|подробнее)$/i.test(title))list.push({id,title});
  }return unique(list,x=>x.id);
}
function htmlSource(name,ref,path,list,pattern,chapterPattern){
  return {name,ref,
    async search(q){const p=await html(ref+path+enc(q),ref);
      let hits=titleLinks(p,list,pattern);
      if(!hits.length && !/ничего не найдено|нет результатов|по вашему запросу|совпадений не найдено/i.test(p.doc.body.textContent))throw Error('Не удалось разобрать выдачу сайта');
      const words=normalizeTitle(q).split(' ').filter(w=>w.length>1);
      return hits.filter(h=>words.every(w=>normalizeTitle(h.title).includes(w)));
    },
    async chapters(t){const p=await html(t.id,ref);checkAccess(p.body,p.url);Object.assign(t,documentMeta(p));let out=[];
      for(const a of p.doc.querySelectorAll('a[href]')){
        const url=abs(a.getAttribute('href'),p.base);if(!url||!chapterPattern.test(new URL(url).pathname))continue;
        let label=(a.title||a.textContent).trim().replace(/\s+/g,' ');
        const pair=label.match(/^(\d+)\s*[-–—]\s*(\d+(?:[.,]\d+)?)/);
        const n=label.match(/(?:глава|выпуск|chapter|главу|гл\.)\s*[№#]?\s*(\d+(?:[.,]\d+)?)/i)?.[1]||pair?.[2]||new URL(url).pathname.match(/\/(?:c)?([\d.]+)\/?$/)?.[1];
        if(n)out.push(chapter(url,n,label.match(/том\s*(\d+)/i)?.[1]||pair?.[1]||'',label));
      }
      if(!out.length)throw Error('Список глав недоступен');
      return cleanChapters(out);
    },
    async pages(c){const p=await html(c.id,ref);
      if(usesGroupReader(name))c.readerRef=p.finalUrl||p.url;
      if(name==='Desu'){
        const config=p.body.match(/window\.MangaReader\s*=\s*(\{[^\n]+\})\s*;/);
        if(config){
          const reader=JSON.parse(config[1]);
          if(/^\d+$/.test(reader.manga?.id)&&/^\d+$/.test(reader.chapter?.id)){
            const data=await json(ref+'/api/manga/'+reader.manga.id+'/chapters/'+reader.chapter.id,p.url);
            const ch=data.chapter;
            if(ch?.is_readable===false){checkAccess(ch.reason||ch.message||'');throw Error('Сайт ограничил доступ к главе');}
            const pages=(ch?.pages||[]).map(x=>abs(x.url,p.base)).filter(Boolean);
            if(pages.length)return pages;
          }
        }
      }
      let nodes=p.doc.querySelectorAll('.reader__pages img,.reader img,.reading-content img,.page-break img,#manga-reader img,#reader img,img#mainImage,.reader__item img,.chapter-container img');
      let urls=Array.from(nodes,img=>img.dataset.original||img.dataset.src||img.dataset.url||img.getAttribute('src')).filter(Boolean).map(u=>abs(u,p.url)).filter(Boolean);
      for(const script of p.doc.scripts){
        const group=script.textContent.match(/(?:rm_h|rm_y)\s*\.\s*(readerInit|init)\s*\(\s*(?:chapterInfo\s*,\s*)?(\[\s*\[[\s\S]*?\]\s*,?\s*\])/);
        if(!group)continue;
        const normalized=group[2].replace(/'((?:\\.|[^'\\])*)'/g,(_,v)=>JSON.stringify(v.replace(/\\(['\\/])/g,'$1'))).replace(/,\s*]/g,']');
        let rows;
        try{rows=JSON.parse(normalized);}catch(e){continue;}
        const images=rows.filter(x=>Array.isArray(x)&&typeof x[2]==='string').map(([a,b,path])=>{
          const prefix=group[1]==='readerInit'?a:(b||'')+(a||'');
          return abs((prefix+path).replace(/^http:/,'https:'),p.url);
        }).filter(Boolean);
        if(images.length){urls=images;break;}
      }
      if(usesGroupReader(name))urls=urls.filter(url=>!/^\/static\/deleted\d*(?:[-.])/i.test(new URL(url).pathname));
      if(!urls.length&&usesGroupReader(name)){
        const view=p.doc.cloneNode(true);
        view.querySelectorAll('template,[aria-hidden="true"],.modal:not(.show):not(.in),dialog:not([open]),[style*="display:none"],[style*="display: none"]').forEach(el=>el.remove());
        checkAccess(view.documentElement.outerHTML,p.url);
        const reader=view.querySelector('#reader,.reader,#manga-reader,#mangaBox,#rm_reader')||
          [...p.doc.scripts].some(el=>/readerInit|rm_[hy]\s*\.|\/(?:manga[-.]?)?reader[./-]/i.test(el.src+' '+el.textContent));
        if(reader)throw Object.assign(Error('Глава открывается в читалке сайта'),{siteReader:true});
      }else if(!urls.length)checkAccess(p.body,p.url);
      if(!urls.length)throw Error('Страницы не найдены');return [...new Set(urls)];
    }
  };
}
function group(name,ref){
  const source=htmlSource(name,ref,'/search/advanced?q=','.tile h3 a,.tiles h3 a,.tile a.title-link',/^\/[^/]+\/?$/,/\/vol[^/]+\/[^/]+/);
  source.chapters=async t=>{
    const page=await html(t.id,ref);
    const declared=page.doc.querySelector('[itemprop="bookFormat"],meta[property="book:format"]');
    requireComic({type:declared?.getAttribute('content')||declared?.textContent});
    if(excludedTitle(page.doc.title)||/^(?:читать\s+)?(?:раноб[эе]|новелла|дорама|аниме)\s/i.test(page.doc.title)||/librebook|doramatv|findanime|selflib/i.test(new URL(page.url).hostname))requireComic({type:'novel'});
    checkAccess(page.body,page.url);
    Object.assign(t,documentMeta(page));
    const byNumber=new Map();
    // A shortcut to the first chapter can precede its actual table row.
    const tableLinks=page.doc.querySelectorAll('.chapters a[href],table a[href]');
    const links=[...tableLinks,...page.doc.querySelectorAll('a[href]')];
    for(const a of links){
      const id=abs(a.getAttribute('href'),page.url);
      if(!id||new URL(id).origin!==new URL(page.url).origin)continue;
      const path=new URL(id).pathname;
      const route=path.match(/\/vol(\d+(?:[.,]\d+)?)\/(?:ch)?(\d+(?:[.,]\d+)?)(?:\/|$)/i);
      if(!/\/vol[^/]+\/[^/]+/i.test(path))continue;
      const text=a.textContent.trim().replace(/\s+/g,' ');
      const pair=text.match(/^(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)(?=\s|$|[:(])/);
      const explicit=text.match(/глав[ау]\s*[№#]?\s*(\d+(?:[.,]\d+)?)/i);
      const n=pair?.[2]??explicit?.[1]??route?.[2];
      if(n===undefined)continue;
      const v=pair?.[1]??text.match(/том\s*(\d+)/i)?.[1]??route?.[1]??'';
      const num=n.replace(',','.'),vol=v.replace(',','.'),key=vol+'|'+num;
      const suffix=(pair||explicit)?text.slice((pair||explicit).index+(pair||explicit)[0].length).trim():'';
      const label='Глава '+num+(suffix&&!/переводчик/i.test(suffix)?' · '+suffix:'');
      const priority=pair||explicit?2:1;
      if((byNumber.get(key)?.priority||0)<priority)byNumber.set(key,{priority,row:chapter(id,num,vol,label)});
    }
    if(!byNumber.size)throw Error('Список глав недоступен');
    return ordered(Array.from(byNumber.values(),x=>x.row));
  };
  const searchHtml=source.search;
  source.search=async q=>{
    try{
      const r=await json(ref+'/search/suggestion?query='+enc(q),ref);
      const allowed=new Set([new URL(ref).hostname,...(name==='ReadManga'?['readmanga.me','3.readmanga.ru','a.zazaza.me']:[])]);
      return r.suggestions.filter(x=>x.link&&x.value&&!excludedFormat(x)&&!excludedTitle(x.value)).map(x=>({id:abs(x.link,ref),title:x.value,names:x.names||[]}))
        .filter(t=>t.id&&allowed.has(new URL(t.id).hostname)&&/^\/[^/]+\/?$/.test(new URL(t.id).pathname));
    }catch(e){if(e.mirrorsDown||e.sourceUnavailable||e.access)throw e;return searchHtml(q);}
  };return source;
}
const normalizeTitle=s=>String(s||'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function strings(items){return unique(items.flat(Infinity).filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()),normalizeTitle);}
function titles(t){return catalogueTitle(t).names;}
const knownSeries=[
  {title:'Младший сын мастера меча',names:['Младший сын мечника','Swordmaster’s Youngest Son','Swordmaster’s Youngest Child','Geomsulmyeong-ga Magnaeadeul']},
  {title:'Я стал графским ублюдком',names:["Trash of the Count's Family","Lout of Count’s Family","Lout of Count's Family","Отброс графской семьи"]},
  {title:'Поднятие уровня в одиночку',names:['Solo Leveling','Только я возьму новый уровень','Я поднимаю уровень в одиночку','I Alone Level Up']},
  {title:'Получеловек',format:'манга',names:['Ajin','Ajin: Demi-Human'],ambiguousNames:['Нелюдь']},
  {title:'Фогленд',names:['Fog Land','Fogland']}
];
function knownTitle(q){return knownSeries.find(t=>titles(t).some(n=>normalizeTitle(n)===normalizeTitle(q)));}
const desu=htmlSource('Desu','https://desu.uno','/search/search?title_only=1&keywords=','a[href*="/manga/"],a[href^="manga/"]',/^\/manga\/[^/]+\.\d+\/?$/,/\/vol[^/]+\/ch[^/]+\/rus(?:\/|$)/i);
const desuPublicSearch=desu.search;
desu.search=async function(q){
  try{
    const data=await json(this.ref+'/manga/search/?q='+enc(q)+'&type=manga&_xfResponseType=json',this.ref);
    if(typeof data.templateHtml==='string'){
      const doc=new DOMParser().parseFromString(data.templateHtml,'text/html');
      const hits=Array.from(doc.querySelectorAll('.AniMangaSearchCard__link'),a=>({
        id:abs(a.getAttribute('href'),this.ref+'/'),
        ...publication(a.querySelector('.AniMangaSearchCard__facts span:nth-child(2)')?.textContent,a.querySelector('.AniMangaSearchCard__facts span')?.textContent),rating:tenPointRating(a.querySelector('.is-score')?.textContent,10),title:a.querySelector('.AniMangaSearchCard__title')?.textContent.trim(),
        names:strings([a.querySelector('.AniMangaSearchCard__subtitle')?.textContent.trim()]),
        cover:abs(a.querySelector('img')?.getAttribute('src'),this.ref+'/')
      })).filter(t=>t.title&&t.id&&new URL(t.id).origin===this.ref&&/^\/manga\//.test(new URL(t.id).pathname));
      if(hits.length)return hits;
      if(doc.querySelector('.AniMangaSearchEmpty'))return desuIndexMatches(q);
    }
  }catch(e){if(e.access||e.mirrorsDown)throw e;}
  try{
    const r=await json(this.ref+'/api/manga?search='+enc(q),this.ref);
    const rows=[r.data?.items,r.data?.response,r.data,r.response,r.items,r].find(Array.isArray);
    if(rows){
      const matches=rows.filter(x=>!excludedFormat(x)).map(x=>{
        const names=strings([x.russian,x.name_ru,x.name,x.name_en,x.english,x.title]);
        let id=abs(x.url||x.link||('manga/'+(x.slug||x.id)+'/'),this.ref+'/');
        return {title:names[0],names,id};
      }).filter(t=>t.title&&t.id&&new URL(t.id).host==='desu.uno'&&titles(t).some(n=>normalizeTitle(n).includes(normalizeTitle(q))));
      if(matches.length)return matches;
    }
  }catch(e){/* Use the site's public search when the API is unavailable. */}
  let hits=[];
  try{hits=await desuPublicSearch(q);}catch(e){/* Search the public site index below. */}
  if(hits.length)return hits;
  return desuIndexMatches(q);
};
async function desuIndexMatches(q){
  const known=knownTitle(q);
  const compact=n=>normalizeTitle(n).replace(/ /g,'');
  const keys=(known?titles(known):[q]).filter(n=>/[a-z]/i.test(n)).map(compact);
  if(!keys.length)return [];
  const entries=await desuIndex();
  return entries.filter(t=>keys.some(key=>compact(t.title).includes(key))).slice(0,10).map(t=>
    known&&keys.includes(compact(t.title))?{...t,title:known.title,names:strings([t.title,known.names])}:t);
}
let desuIndexPromise;
function desuIndex(){
  if(!desuIndexPromise)desuIndexPromise=(async()=>{
    const read=async url=>{
      const {body}=await request(url,desu.ref);
      const doc=new DOMParser().parseFromString(body,'application/xml');
      if(doc.querySelector('parsererror'))throw Error('Карта каталога Desu недоступна');
      return {index:doc.documentElement.localName==='sitemapindex',urls:Array.from(doc.getElementsByTagName('loc'),n=>n.textContent.trim()).filter(u=>u.startsWith(desu.ref+'/'))};
    };
    const root=await read(desu.ref+'/sitemap.php');let urls=root.urls;
    if(root.index){
      urls=[];for(const u of root.urls.filter(u=>/manga/i.test(u)).concat(root.urls.filter(u=>!/manga/i.test(u))).slice(0,8)){
        try{urls.push(...(await read(u)).urls);}catch(e){continue;}
      }
    }
    const list=[];
    for(const id of urls){const match=new URL(id).pathname.match(/^\/manga\/([^/]+)\.\d+\/?$/);if(match)list.push({id,title:decodeURIComponent(match[1]).replace(/-/g,' ')});}
    if(!list.length)throw Error('Не удалось прочитать каталог Desu');
    return unique(list,t=>t.id);
  })().catch(e=>{desuIndexPromise=null;throw e;});
  return desuIndexPromise;
}
const poisk={name:'МангаПоиск',ref:'https://mangapoisk.me',
  async search(q){
    const p=await html(this.ref+'/search?q='+enc(q),this.ref);
    return titleLinks(p,'a[title][href^="/manga/"]',/^\/manga\/[^/]+$/);
  },
  async props(url){
    const p=await html(url,this.ref),data=p.doc.querySelector('[data-page]')?.dataset.page;
    if(!data){checkAccess(p.body,p.url);throw Error('Сайт изменил формат страницы');}
    return JSON.parse(data).props;
  },
  async chapters(t){
    let url=t.id+'?tab=chapters',rows=[];const seen=new Set();
    while(url&&!seen.has(url)&&new URL(url).origin===this.ref){
      seen.add(url);
      const p=await this.props(url),m=p.manga.data,list=p.chapters;
      t.count=m.chapters_count;t.description=plainDescription(m.description);
      t.cover=abs(m.poster?.url||m.poster?.medium,this.ref);
      if(!Array.isArray(list?.data))throw Error('Список глав недоступен');
      for(const c of list.data)rows.push(chapter(abs(c.link,this.ref),c.number,c.volume));
      url=abs(list.links?.next,this.ref);
    }
    return cleanChapters(rows);
  },
  async pages(c){const p=await this.props(c.id);return (p.chapter?.data?.pages||[]).map(x=>abs(x.link,c.id)).filter(Boolean);}
};
function flightArray(doc,key){
  for(const script of doc.scripts){
    const payload=script.textContent.match(/self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/);
    if(!payload)continue;
    const line=JSON.parse(payload[1]),start=line.indexOf('"'+key+'":[');
    if(start<0)continue;
    const from=start+key.length+3,items=line.slice(from).match(/^\[(?:[^"\[\]]|"(?:\\.|[^"\\])*")*\]/);
    if(items)return JSON.parse(items[0]);
  }
  return [];
}
const tl={name:'MangaTL',ref:'https://mangatl.app',
  async search(q){
    const p=await html(this.ref+'/search?q='+enc(q),this.ref),hits=[];
    for(const a of p.doc.querySelectorAll('a[href^="/manga/"]')){
      const u=new URL(a.getAttribute('href'),p.url),title=a.querySelector('img')?.alt||u.searchParams.get('q');
      if(!title||!/^\/manga\/[^/]+$/.test(u.pathname))continue;
      if(normalizeTitle(title).includes(normalizeTitle(q)))hits.push({title,id:this.ref+u.pathname});
    }
    const aliases=new Set();
    for(const hit of hits){
      const alias=hit.id.replace(/\/manga\/\d+--/,'/manga/');
      if(alias!==hit.id)aliases.add(alias);
    }
    return unique(hits.filter(hit=>!aliases.has(hit.id)),x=>x.id);
  },
  async chapters(t){
    let p;
    try{p=await html(t.id,this.ref);}
    catch(error){
      if(!/HTTP 404\b/.test(error.message)||/\/manga\/\d+--/.test(t.id))throw error;
      const match=(await this.search(t.title)).find(hit=>hit.id.replace(/\/manga\/\d+--/,'/manga/')===t.id);
      if(!match||match.id===t.id)throw error;
      p=await html(match.id,this.ref);
      t.id=match.id;
    }
    Object.assign(t,documentMeta(p));
    const chapters=flightArray(p.doc,'chapters');
    const rows=[...chapters.filter(x=>x.source==='mangabuff'),...chapters.filter(x=>x.source==='mangalib')];
    if(!rows.length){checkAccess(p.body,p.url);throw Error('Список глав недоступен');}
    return cleanChapters(rows.map(x=>chapter(t.id+'/'+enc(x.volume)+'/'+enc(x.number),x.number,x.volume)));
  },
  async pages(c){
    const p=await html(c.id,this.ref),first=p.doc.querySelector('img[data-mtl-gen]')?.getAttribute('src');
    const imgs=flightArray(p.doc,'images');
    if(!first||!imgs.length){checkAccess(p.body,p.url);throw Error('Страницы не найдены');}
    return imgs.map(src=>{const u=new URL(first,p.url);if(u.pathname==='/api/img'){u.searchParams.set('u',src);return u.href;}return abs(src,p.url);}).filter(Boolean);
  }
};
const mango={name:'Mango Lite',ref:'https://mangolite.org',siteReader:true,
  async search(q){
    const rows=await json(this.ref+'/api/search?q='+enc(q),this.ref);
    return rows.filter(x=>!excludedFormat(x)&&/^[\w-]+$/.test(x.slug)&&(!x.content_type||/^(?:manga|manhwa|manhua|comic|webtoon)$/i.test(x.content_type)))
      .map(x=>{const names=strings([x.title?.split(/\s+\/\s+/)]);return {id:this.ref+'/manhwa/'+enc(x.slug),title:names[0],names,cover:abs(x.cover,this.ref)};});
  },
  async chapters(t){
    const p=await html(t.id,this.ref);
    const allowed=new URL(t.id).pathname+'/chapter/';
    Object.assign(t,documentMeta(p));
    const rows=flightArray(p.doc,'chapters').filter(c=>c.num!=null).map(c=>
      chapter(this.ref+allowed+enc(c.num),c.num,c.volume,c.title));
    if(!rows.length){checkAccess(p.body,p.url);throw Error('Список глав недоступен');}
    return cleanChapters(rows);
  }
};
const acomics={name:'Авторский Комикс',ref:'https://acomics.ru',
  async search(q){
    const p=await html(this.ref+'/search?keyword='+enc(q),this.ref);
    return Array.from(p.doc.querySelectorAll('.serial-card'),card=>{
      const a=card.querySelector('.title a[href]'),image=card.querySelector('.cover img');
      return {id:abs(a?.getAttribute('href'),this.ref),title:a?.textContent.trim(),count:parseInt(card.querySelector('.issue-count')?.textContent,10),
        description:card.querySelector('.about')?.textContent,cover:abs(image?.dataset.realSrc,this.ref)};
    }).filter(t=>t.title&&t.id&&new URL(t.id).origin===this.ref&&/^\/~[^/]+$/.test(new URL(t.id).pathname));
  },
  async chapters(t){
    const p=await html(t.id+'/1',this.ref);checkAccess(p.body,p.url);
    const path=new URL(t.id).pathname+'/';
    const numbers=Array.from(p.doc.querySelectorAll('a[href]'),a=>{
      const u=new URL(a.getAttribute('href'),p.url),suffix=u.pathname.slice(path.length);
      return u.pathname.startsWith(path)&&/^\d+$/.test(suffix)?Number(suffix):0;
    });
    const last=Math.max(t.count||0,...numbers);
    if(!last||!p.doc.querySelector('img.issue'))throw Error('Список выпусков недоступен');
    return Array.from({length:last},(_,i)=>chapter(t.id+'/'+(i+1),i+1,'','Выпуск '+(i+1)));
  },
  async pages(c){const p=await html(c.id,this.ref);checkAccess(p.body,p.url);return Array.from(p.doc.querySelectorAll('img.issue'),i=>abs(i.getAttribute('src'),p.url)).filter(Boolean);}
};
function shiVote(p){
  const scales=[...p.doc.querySelectorAll('span')].map(el=>el.textContent.trim().match(/^(\d+(?:[.,]\d+)?)\s*\/\s*(10|5)$/)).filter(Boolean);
  const choice=scales.find(match=>match[2]==='10')||scales[0];
  if(!choice)return documentMeta(p);
  const ratingScale=Number(choice[2]);
  return {rating:tenPointRating(choice[1],ratingScale),ratingScale};
}
function shiScore(p){return shiVote(p).rating??null;}
function shiPublication(page){
  const spans=[...page.doc.querySelectorAll('span')];
  const year=spans.find(el=>/^год\s*:$/i.test(el.textContent.trim()))?.nextElementSibling?.textContent.trim();
  const kind=spans.find(el=>el.classList.contains('tracking-widest')&&publication(null,el.textContent).format)?.textContent;
  const status=spans.find(el=>/^статус(?: тайтла)?\s*:$/i.test(el.textContent.trim()))?.nextElementSibling?.textContent;
  return publication(year,kind,status);
}
const shi={name:'Manga-Shi',ref:'https://manga-shi.org',
  async search(q){
    const p=await html(this.ref+'/api/search/suggest/?q='+enc(q),this.ref);
    const box=p.doc.querySelector('#search-suggest-root');
    if(!box){checkAccess(p.body,p.url);throw Error('Не удалось разобрать подсказки Manga-Shi');}
    const hits=[];
    for(const a of box.querySelectorAll('a[data-search-suggest-item][href]')){
      const id=abs(a.getAttribute('href'),p.url);
      if(!id||new URL(id).origin!==this.ref||!/^\/manga\/[^/]+\/$/.test(new URL(id).pathname))continue;
      const image=a.querySelector('img');
      const title=a.querySelector('.text-white.truncate')?.textContent.trim()||image?.alt;
      if(!title)continue;
      const names=strings(title.split(/\s+\/\s+/));
      hits.push({id,title:names[0],names,cover:abs(image?.getAttribute('src'),p.url),count:Number(a.textContent.match(/(\d+)\s*гл\./i)?.[1])||0});
    }
    return unique(hits,t=>t.id);
  },
  async chapters(t){
    const p=await html(t.id,this.ref);
    const cover=abs(p.doc.querySelector('img[alt^="Обложка манги"]')?.getAttribute('src'),p.url);
    if(cover)t.cover=cover;
    Object.assign(t,documentMeta(p),shiPublication(p),shiVote(p));
    if(!p.doc.querySelector('.chapter-title'))checkAccess(p.body,p.url);
    const menu=await html(new URL('reader-chapters/',t.id).href,t.id);
    const rows=[];
    for(const a of menu.doc.querySelectorAll('a[data-search][href]')){
      const id=abs(a.getAttribute('href'),menu.url);
      if(!id||!id.startsWith(t.id))continue;
      const label=(a.querySelector('span.truncate')?.textContent||a.textContent).replace(/\s+/g,' ').trim();
      const number=label.match(/глава\s*([\d]+(?:[.,]\d+)?)/i)?.[1];
      const volume=label.match(/том\s*(\d+)/i)?.[1];
      rows.push(chapter(id,number?.replace(',','.'),volume,label));
    }
    if(!rows.length){checkAccess(menu.body,menu.url);throw Error('Список глав недоступен');}
    return cleanChapters(rows);
  },
  async pages(c){
    const p=await html(c.id,this.ref);
    const urls=[...p.doc.querySelectorAll('.reader-pages img.reader-image')].map(img=>
      abs(img.getAttribute('data-src')||img.getAttribute('src'),p.url)).filter(Boolean);
    if(!urls.length){checkAccess(p.body,p.url);throw Error('Не удалось получить страницы главы');}
    return [...new Set(urls)];
  }
};
const hub={name:'MangaHub',ref:'https://mangahub.cc',
  async search(q){
    const search=async term=>{
      const p=await html(this.ref+'/search?q='+enc(term),this.ref);
      const hits=[];
      for(const a of p.doc.querySelectorAll('.horizontal_titles_place a[href^="/manga/"]')){
        const names=strings((a.querySelector('.horizontal_title_info_title_name')?.textContent||'').split(/\s+\/\s+/).map(x=>x.trim()));
        const id=abs(a.getAttribute('href'),this.ref);
        if(names.length&&id&&/^\/manga\/[^/]+$/.test(new URL(id).pathname))hits.push({id,title:names[0],names,cover:abs(a.querySelector('.title_image')?.dataset.src,this.ref)});
      }
      return hits;
    };
    const key=normalizeTitle(q);
    const hits=(await search(q)).filter(t=>titles(t).some(n=>normalizeTitle(n).includes(key)));
    if(hits.length)return hits;
    const word=key.split(' ').find(w=>w.length>=4);
    if(!word||word===key)return [];
    return (await search(word)).filter(t=>titles(t).some(n=>normalizeTitle(n).includes(key)));
  },
  async chapters(t){
    const p=await html(t.id,this.ref),box=p.doc.querySelector('.chapters_container');
    if(!box){checkAccess(p.body,p.url);throw Error('Список глав недоступен');}
    Object.assign(t,documentMeta(p));
    const rows=[];
    for(const a of box.querySelectorAll('a[href]')){
      const id=abs(a.getAttribute('href'),p.url);
      if(!id||!id.startsWith(t.id+'/'))continue;
      const parts=new URL(id).pathname.match(/\/v([\d.]+)\/c([\d.]+)\/?$/);
      if(parts)rows.push(chapter(id,parts[2],parts[1]));
    }
    if(!rows.length&&box.querySelector('a[href="/user/login"]'))throw accessError('login');
    return cleanChapters(rows);
  },
  async pages(c){
    const p=await html(c.id,this.ref);
    const pages=[...p.doc.querySelectorAll('img.chapter_page_image')].map(img=>abs(img.dataset.src||img.getAttribute('src'),p.url)).filter(Boolean);
    if(!pages.length)checkAccess(p.body,p.url);
    return [...new Set(pages)];
  }
};

async function senkuroQuery(query,variables,field){
  const url='https://api.'+new URL(this.ref).hostname+'/graphql';
  const response=await fetchOne(url,this.ref,'',JSON.stringify({query,variables}));
  const result=JSON.parse(response.body),value=field?result.data?.[field]:result.data;
  if(value!=null)return value;
  const reason=result.errors?.[0]?.message||this.name+' не вернул данные';
  checkAccess(reason);
  throw Error(reason);
}
const senkuro={name:'Senkuro',ref:'https://senkuro.com',query:senkuroQuery,
  titleUrl(id){return this.ref+'/manga/'+enc(id.split(',,')[1]);},
  chapterUrl(c){
    const [,title,,chapterSlug]=c.id.split(',,');
    return this.ref+'/manga/'+enc(title)+'/chapters/'+enc(chapterSlug);
  },
  async search(q){
    const result=await this.query(
      'query Find($q:String){mangaTachiyomiSearch(query:$q){mangas{id slug titles{lang content} alternativeNames{content} cover{original{url}}}}}',
      {q},'mangaTachiyomiSearch');
    return (result.mangas||[]).filter(t=>t.id&&/^[\w-]+$/.test(t.slug)).map(t=>{
      const russian=t.titles?.find(n=>n.lang?.toLowerCase()==='ru')?.content;
      const names=strings([russian,t.titles?.map(n=>n.content),t.alternativeNames?.map(n=>n.content)]);
      return {id:t.id+',,'+t.slug,title:names[0],names,cover:abs(t.cover?.original?.url,this.ref)};
    }).filter(t=>t.title&&!excludedTitle(t.title));
  },
  async chapters(t){
    const [mangaId]=t.id.split(',,');
    const data=await this.query(
      'query Chapters($mangaId:ID!){info:mangaTachiyomiInfo(mangaId:$mangaId){type status} mangaTachiyomiChapters(mangaId:$mangaId){message chapters{id slug name number volume}}}',
      {mangaId});
    const result=data.mangaTachiyomiChapters;
    if(!result)throw Error(this.name+' не вернул список глав');
    Object.assign(t,publication(null,data.info?.type,data.info?.status));
    if(!result.chapters?.length&&result.message){checkAccess(result.message);throw Error(result.message);}
    return cleanChapters((result.chapters||[]).filter(c=>c.id&&/^[\w-]+$/.test(c.slug)&&c.number!=null).map(c=>
      chapter(t.id+',,'+c.id+',,'+c.slug,c.number,c.volume,c.name?'Глава '+c.number+' · '+c.name:'')));
  },
  async pages(c){
    const [mangaId,,chapterId]=c.id.split(',,');
    const result=await this.query(
      'query Pages($mangaId:ID!,$chapterId:ID!){mangaTachiyomiChapterPages(mangaId:$mangaId,chapterId:$chapterId){pages{url}}}',
      {mangaId,chapterId},'mangaTachiyomiChapterPages');
    c.readerRef=this.chapterUrl(c);
    return (result.pages||[]).map(p=>abs(p.url,this.ref)).filter(Boolean);
  }
};
const senkognito={...senkuro,name:'Senkognito',ref:'https://senkognito.com',mature:true,
  async search(q){
    const result=await this.query(
      'query Search($q:String!){search(query:$q,type:MANGA,first:50){edges{node{... on SearchManga{id slug rating originalName titles{lang content} cover{main:resize(width:300,height:420,format:WEBP){url}}}}}}}',
      {q},'search');
    return (result.edges||[]).map(e=>e.node).filter(t=>t?.rating==='EXPLICIT'&&t.id&&/^[\w-]+$/.test(t.slug)).map(t=>{
      const title=t.titles?.find(n=>n.lang==='RU')?.content;
      if(!title||excludedTitle(title))return null;
      const names=strings([title,t.originalName,t.titles.map(n=>n.content)]);
      return {id:t.id+',,'+t.slug,title,names,cover:abs(t.cover?.main?.url,this.ref)};
    }).filter(Boolean);
  },
  async pages(c){
    const [,,,slug]=c.id.split(',,');
    c.readerRef=this.chapterUrl(c);
    const result=await this.query(
      'query Chapter($slug:String!){mangaChapter(slug:$slug){pages{number image{original{url}}}}}',
      {slug},'mangaChapter');
    return (result.pages||[]).slice().sort((a,b)=>a.number-b.number)
      .map(p=>abs(p.image?.original?.url,this.ref)).filter(Boolean);
  }
};
const mangaPoisk={
  name:'МангаПоиск',ref:'https://mangapoisk.me',
  async search(q){
    if(q.length<3)return [];
    const p=await html(this.ref+'/search?q='+enc(q),this.ref);
    checkAccess(p.body,p.url);
    return unique([...p.doc.querySelectorAll('article.card')].map(card=>{
      const link=card.querySelector('a.card-about[href]');
      const id=abs(link?.getAttribute('href'),p.url);
      if(!id||new URL(id).origin!==this.ref||!/^\/manga\/[^/]+\/?$/.test(new URL(id).pathname))return null;
      const names=strings([card.querySelector('.card-title,.entry-title')?.textContent.split(/\s*\/\s*/)]);
      const image=card.querySelector('a img');
      const cover=abs(image?.getAttribute('data-src')||image?.getAttribute('src'),p.url);
      return names.length?{id,title:names[0],names,cover}:null;
    }).filter(t=>t&&!excludedTitle(t.title)),t=>t.id);
  },
  async chapters(t){
    const title=new URL(t.id);
    title.searchParams.set('tab','chapters');
    const p=await checkedSitePage(title.href,this.ref);
    Object.assign(t,documentMeta(p));
    const status=[...p.doc.querySelectorAll('span')].map(el=>el.textContent.trim())
      .find(value=>/^статус\s*:\s*\S/i.test(value));
    Object.assign(t,publication(null,null,status?.replace(/^статус\s*:\s*/i,'')));
    const list=t.id.replace(/\/$/,'')+'/chaptersList';
    const first=await checkedSitePage(list,p.url);
    const rows=[];
    const collect=page=>{
      for(const item of page.doc.querySelectorAll('.chapter-item')){
        const link=item.querySelector('a[href]');
        const id=abs(link?.getAttribute('href'),page.url);
        const label=item.querySelector('.chapter-title')?.textContent.trim()||'';
        if(!id||new URL(id).origin!==this.ref||!label)continue;
        const n=label.match(/глава\s*([\d.,]+)/i)?.[1];
        const v=label.match(/том\s*(\d+)/i)?.[1];
        rows.push(chapter(id,n,v,label));
      }
    };
    collect(first);
    const pageNumbers=[...first.doc.querySelectorAll('li.page-item')].map(item=>Number(item.textContent.trim()));
    const last=Math.max(1,...pageNumbers.filter(Number.isInteger));
    for(let index=2;index<=last;index++)collect(await checkedSitePage(list+'?page='+index,p.url));
    if(!rows.length)throw Error('Список глав недоступен');
    return cleanChapters(rows);
  },
  async pages(c){
    const p=await checkedSitePage(c.id,this.ref);
    c.readerRef=p.finalUrl;
    return [...new Set([...p.doc.querySelectorAll('img.page-image')].map(img=>
      abs(img.getAttribute('data-src')||img.getAttribute('src'),p.url)).filter(Boolean))];
  }
};
const astraAPI='https://api.astramanga.org/api/v1';
const astraManga={
  name:'AstraManga',ref:'https://astramanga.org',
  titleData(t){
    const path=t.cover_image||t.cover_versions?.mid||t.cover_versions?.high;
    const cover=path?abs(path,this.ref+'/media/'):null;
    return {title:t.name,names:strings([t.secondary_name,t.alternative_names]),cover,
      description:plainDescription(t.description),...publication(t.year,t.type==='comics'?'comic':t.type,t.status)};
  },
  async search(q){
    const r=await json(astraAPI+'/search?query='+enc(q)+'&page=1&page_size=20',this.ref);
    if(!Array.isArray(r.data?.titles))throw Error('Не удалось разобрать выдачу AstraManga');
    return r.data.titles.filter(t=>/^[\w-]+$/.test(t.slug)&&t.name&&!excludedFormat(t)&&!excludedTitle(t.name))
      .map(t=>({id:this.ref+'/manga/'+enc(t.slug),...this.titleData(t)}));
  },
  async chapters(t){
    const slug=new URL(t.id).pathname.match(/^\/manga\/([\w-]+)\/?$/)?.[1];
    if(!slug)throw Error('Некорректный адрес тайтла AstraManga');
    const info=(await json(astraAPI+'/titles/'+enc(slug),this.ref)).data;
    if(!info?.id)throw Error('Тайтл не найден');
    requireComic(info);Object.assign(t,this.titleData(info));
    const data=await json(astraAPI+'/titles/'+enc(info.id)+'/branches',t.id);
    const branches=(data.data?.branches||[]).slice().sort((a,b)=>(b.count_chapters||0)-(a.count_chapters||0));
    const rows=[];
    const pageSize=250;
    for(const branch of branches){
      for(let page=1;;page++){
        const r=await json(astraAPI+'/branches/'+enc(branch.id)+'/chapters?page='+page+'&page_size='+pageSize,t.id);
        const items=r.data?.items;
        if(!Array.isArray(items))throw Error('Не удалось получить список глав AstraManga');
        for(const item of items){
          if(!item.id||item.number==null)continue;
          const id=this.ref+'/manga/'+enc(slug)+'/read/'+enc(item.number)+'?chapterId='+enc(item.id);
          const name=item.name&&!/^глава\s+[\d.,]+$/i.test(item.name)?'Глава '+item.number+' · '+item.name:'';
          rows.push(chapter(id,item.number,item.volume_number,name));
        }
        if(items.length<pageSize||page*pageSize>=branch.count_chapters)break;
      }
    }
    return cleanChapters(rows);
  },
  async pages(c){
    const id=new URL(c.id).searchParams.get('chapterId');
    if(!/^\d+$/.test(id||''))throw Error('Некорректный адрес главы AstraManga');
    const result=await json(astraAPI+'/chapters/'+enc(id)+'/pages',c.id);
    return (result.data?.pages||[]).map(p=>abs(p.image_url,this.ref)).filter(Boolean);
  }
};
const mangaDexAPI='https://api.mangadex.org';
const mangaDex={
  name:'MangaDex (RU)',ref:'https://mangadex.org',
  ratings:['safe','suggestive'],
  ratingQuery(){return this.ratings.map(r=>'&contentRating%5B%5D='+r).join('');},
  async search(q){
    const suffix='&availableTranslatedLanguage%5B%5D=ru&includes%5B%5D=cover_art&limit=12';
    const response=await json(mangaDexAPI+'/manga?title='+enc(q)+suffix+this.ratingQuery(),this.ref);
    if(!Array.isArray(response.data))throw Error('Не удалось разобрать выдачу MangaDex');
    return this.parseCatalog(response.data);
  },
  parseCatalog(items){
    return items.filter(t=>this.ratings.includes(t.attributes?.contentRating)).map(({id,attributes:a,relationships})=>{
      const alternative=a.altTitles||[];
      const russian=a.title?.ru||alternative.find(t=>t.ru)?.ru;
      const names=strings([russian,Object.values(a.title||{}),alternative.flatMap(t=>Object.values(t))]);
      const file=relationships?.find(r=>r.type==='cover_art')?.attributes?.fileName;
      const cover=file?'https://uploads.mangadex.org/covers/'+enc(id)+'/'+enc(file)+'.256.jpg':null;
      return {id:this.ref+'/title/'+id,title:names[0],names,cover,contentRating:a.contentRating,description:plainDescription(a.description?.ru),
        tagNames:(a.tags||[]).map(t=>t.attributes?.name?.ru||t.attributes?.name?.en),
        ...publication(a.year,({ja:'manga',ko:'manhwa',zh:'manhua','zh-hk':'manhua'})[a.originalLanguage],a.status)};
    }).filter(t=>t.title&&!excludedTitle(t.title));
  },
  async chapters(t){
    const id=new URL(t.id).pathname.match(/^\/title\/([a-f\d-]{36})\/?$/i)?.[1];
    if(!id)throw Error('Некорректный адрес тайтла MangaDex');
    // Feed ratings are explicit because the API defaults omit pornographic titles.
    const base=mangaDexAPI+'/manga/'+id+'/feed?translatedLanguage%5B%5D=ru&limit=100&includeExternalUrl=0&includeEmptyPages=0&includeFutureUpdates=0&order%5Bvolume%5D=asc&order%5Bchapter%5D=asc'+mangaDexAdult.ratingQuery()+mangaDex.ratingQuery()+'&offset=';
    const rows=[];
    for(let offset=0;;offset+=100){
      const response=await json(base+offset,this.ref);
      if(!Array.isArray(response.data))throw Error('Не удалось получить список глав MangaDex');
      for(const {id,attributes:a} of response.data){
        if(a.translatedLanguage!=='ru'||a.externalUrl||!a.pages)continue;
        const label=a.title&&a.chapter!=null?'Глава '+a.chapter+' · '+a.title:a.title;
        rows.push({...chapter(this.ref+'/chapter/'+id,a.chapter,a.volume,label),date:Date.parse(a.publishAt)||0});
      }
      if(response.data.length<100||offset+response.data.length>=response.total)break;
    }
    return cleanChapters(rows);
  },
  async pages(c){
    const id=new URL(c.id).pathname.match(/^\/chapter\/([a-f\d-]{36})\/?$/i)?.[1];
    if(!id)throw Error('Некорректный адрес главы MangaDex');
    const result=await json(mangaDexAPI+'/at-home/server/'+id,this.ref);
    if(!result.chapter?.hash||!result.baseUrl)return [];
    return (result.chapter.data||[]).map(file=>
      abs(result.baseUrl+'/data/'+enc(result.chapter.hash)+'/'+enc(file))).filter(Boolean);
  }
};
const mangaDexAdult={...mangaDex,name:'MangaDex 18+ (RU)',mature:true,ratings:['erotica','pornographic']};
const yomiha={name:'Yomiha 18+',ref:'https://yomiha.com',mature:true,siteOnRestrictedChapter:true,externalBrowser:true,
  titleUrl(id){return this.ref+'/manga/'+enc(id);},
  async search(q){
    const data=await json(this.ref+'/api/comics/?search='+enc(q),this.ref);
    return data.results.filter(t=>t.age_limit_type==='AGE_18'&&t.is_active&&t.slug&&t.title&&!excludedFormat(t)).map(t=>({
      id:t.slug,title:t.title,names:strings([t.title,t.title_en,t.title_another]),cover:abs(t.image,this.ref),
      rating:tenPointRating(t.statistic?.ratings,10),...publication(t.publication_date,t.type,t.publication_status)
    }));
  },
  async chapters(t){
    const data=await json(this.ref+'/api/comics/'+enc(t.id)+'/',this.ref);
    if(data.age_limit_type!=='AGE_18'||!data.is_active)return [];
    requireComic(data);
    Object.assign(t,{description:plainDescription(data.description),cover:abs(data.image,this.ref)},
      publication(data.publication_date,data.type,data.publication_status));
    return cleanChapters(data.chapters.filter(c=>c.is_active&&c.slug).map(c=>
      chapter(this.titleUrl(t.id)+'/'+enc(c.slug),String(c.chapter_number).replace(/(\.\d*?[1-9])0+$|\.0+$/,'$1'),c.volume)));
  },
  async pages(c){
    const slug=new URL(c.id).pathname.split('/').pop();
    const data=await json(this.ref+'/api/chapters/'+slug+'/',this.ref,'yomiha-chapter');
    if(data.is_access===false)throw accessError('login');
    c.readerRef=c.id;
    return (data.content||[]).slice().sort((a,b)=>a.number-b.number).map(p=>abs(p.image,this.ref)).filter(Boolean);
  }
};
const sources=[lib,re,group('ReadManga','https://readmanga.live'),mango,acomics,tl,desu,shi,hub,senkuro,mangaPoisk,astraManga,mangaDex,senkognito,hentaiLib,mangaDexAdult,yomiha];
const disabledBuiltInSources=new Set();
try{
  const saved=JSON.parse(vault.getItem('disabledBuiltInSources')||'[]');
  if(Array.isArray(saved))saved.forEach(name=>disabledBuiltInSources.add(name));
}catch{}
function adultSourcesEnabled(){return vault.getItem('adultSources')==='true';}
function enabledSources(){
  const adult=adultSourcesEnabled();
  return sources.filter(s=>(adult||!s.mature)&&(s.mihonKey?s.mihonEnabled:!disabledBuiltInSources.has(s.name)));
}
const searchCache=new Map();
function lookup(s,q){
  const key=s.name+'|'+normalizeTitle(q),now=Date.now(),hit=searchCache.get(key);
  if(hit&&now-hit.time<90000)return hit.promise.then(rows=>rows.map(t=>({...t})));
  const promise=Promise.resolve().then(()=>s.search(q)).then(rows=>{
    if(!Array.isArray(rows))throw Error('Не удалось разобрать выдачу');
    return rows.filter(t=>t?.title&&(adultSourcesEnabled()||!matureTitle(t)))
      .map(t=>({...t,...(s.mature?{mature:true}:{})}));
  }).catch(e=>{if(searchCache.get(key)?.promise===promise)searchCache.delete(key);throw e;});
  searchCache.set(key,{time:now,promise});
  if(searchCache.size>160)searchCache.delete(searchCache.keys().next().value);
  return promise.then(rows=>rows.map(t=>({...t})));
}
function publicTitle(s,t){
  if(s.mihonKey)return t.url||null;
  if(s.titleUrl)return s.titleUrl(t.id);
  if(s===lib)return 'https://mangalib.org/ru/manga/'+enc(t.id);
  if(s===re)return 'https://recomics.org/manga/'+enc(t.id)+'/main';
  return /^https:\/\//.test(t.id)?t.id:null;
}
