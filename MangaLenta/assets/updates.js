'use strict';
function readingSource(snap){
    const legacy={'SelfManga':'https://1.selfmanga.live','MintManga':'https://2.mintmanga.one'};
    return sources.find(x=>x.name===snap.s)||(snap.s===poisk.name?poisk:null)||(legacy[snap.s]&&group(snap.s,legacy[snap.s]));
}
function readingList(s,t){
  const key=s.name+'|'+t.id;
  if(preferredList?.key===key)return preferredList.rows;
  return s.chapters(t);
}
function followedTitle(source,id){return followed.find(t=>t.s===source&&t.id===id);}
function followedChapterKey(row){
  if(row.n==null||row.n==='')return 'id:'+row.id;
  return 'chapter:'+String(row.v||'').replace(',','.')+'|'+String(row.n).replace(',','.');
}
function followedChapterList(rows){return unique(rows.filter(c=>c.id),followedChapterKey);}
function persistFollowed(){
  if(!store('chapterSubscriptions',JSON.stringify(followed)))return false;
  updateChapterCount();
  syncFollowedExtensions();
  return true;
}
function syncFollowedExtensions(){
  App.syncBuiltins?.(JSON.stringify(followed.filter(t=>sources.some(s=>s.name===t.s&&!s.mihonKey))
    .map(({s,id,title,known,web})=>({s,id,title,known,webReader:web}))));
  App.syncFollowed?.(JSON.stringify(followed.flatMap(t=>{
    const source=sources.find(s=>s.name===t.s);
    return source?.mihonKey?[{source:source.mihonKey,id:t.id,title:t.title,known:t.known}]:[];
  })));
}
function updateChapterCount(){
  window.scheduleReadingWidget?.();
  const count=followed.reduce((total,t)=>total+t.unread.length,0);
  const badge=$('homeUpdatesCount');
  if(badge){badge.textContent=count?String(count):'';badge.hidden=!count;}
  const navBadge=$('navUpdatesBadge');
  if(navBadge){
    navBadge.textContent=count?(count>99?'99+':String(count)):'';
    navBadge.hidden=!count;
  }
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
      App.requestNotifications?.();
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
  updatesThumbObserver.disconnect();
  const box=$('updatesList');
  box.replaceChildren();
  $('updatesStatus').textContent=chapterRefresh?'Проверяем источники…':
    followed.length?'':'Открой список глав тайтла и нажми «Отслеживать главы».';
  for(const target of followed){
    const hasUnread=target.unread.length>0;
    const error=chapterUpdateErrors.get(target);
    const isQuiet=!hasUnread&&!error;
    const card=text('section','',hasUnread?'updateTitle hasUnread':isQuiet?'updateTitle isQuiet':'updateTitle');
    const head=text('div','','updateCardHead');
    const saved=savedTitles[savedIndex({title:target.title,names:[]})];
    const thumb=titleThumbnail(saved||target,updatesThumbObserver);
    const heading=text('div','','updateTitleHeading');
    const title=text('div','','updateTitleMeta');
    const titleRow=text('div','','updateNameRow');
    titleRow.append(text('h2',target.title));
    if(hasUnread)titleRow.append(text('span','+'+target.unread.length,'updateBadge'));
    const sourceText=isQuiet?target.s+' · Нет новых глав':target.s;
    title.append(titleRow,text('small',sourceText,'updateSource'));
    const remove=action('Отписаться',()=>removeChapterFollow(target),'updateUnsub');
    remove.setAttribute('aria-label','Перестать отслеживать '+target.title);
    heading.append(title,remove);
    head.append(thumb,heading);
    card.append(head);
    if(error)card.append(text('p','Не удалось проверить главы · '+error,'note updateError'));
    if(hasUnread){
      const chaptersBox=text('div','','updateChapters');
      for(const c of [...target.unread].reverse()){
        chaptersBox.append(action((c.v?'Том '+c.v+' · ':'')+c.label,()=>resumeAt({
          s:target.s,id:target.id,title:target.title,web:target.web,c:c.id,n:c.n,v:c.v,label:c.label,page:0,fraction:0
        },'updates'),'updateChapter'));
      }
      const markRead=action('Отметить все просмотренными',()=>{
        const previous=target.unread;
        target.unread=[];
        if(!persistFollowed()){target.unread=previous;return;}
        renderChapterUpdates();
        actionFeedback('book','Все главы просмотрены');
      },'updateLink');
      card.append(chaptersBox,markRead);
    }
    box.append(card);
  }
}
function openChapterUpdates(){show('updates');refreshChapterUpdates();}
