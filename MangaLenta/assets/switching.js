'use strict';
function matchChapterInRows(rows,target){
  if(!target||!rows?.length)return null;
  const normNum=v=>String(v??'').trim().replace(',','.');
  const extractNum=lbl=>String(lbl||'').match(/(?:глава|chapter|гл\.?|ch\.?)\s*(\d+(?:[.,]\d+)?)/i)?.[1]?.replace(',','.');
  const tNum=normNum(target.n!=null&&target.n!==''?target.n:extractNum(target.label));
  const tVol=normNum(target.v);
  if(tNum){
    const withVol=rows.filter(r=>normNum(r.n)===tNum&&normNum(r.v)===tVol);
    if(withVol.length)return withVol.length===1?withVol[0]:null;
    if(tVol)return null;
    const byNum=rows.filter(r=>normNum(r.n)===tNum);
    if(byNum.length)return byNum.length===1?byNum[0]:null;
    const byLbl=rows.filter(r=>extractNum(r.label)===tNum);
    return byLbl.length===1?byLbl[0]:null;
  }
  return null;
}
async function startFromCandidate(cand,lastSnap=null,triggerBtn=null){
  if(!cand)return;
  if(cand.siteAccess){openAccessSite(cand.source,cand.t,cand.siteAccess.chapter,cand.siteAccess.gate,()=>$('search').requestSubmit());return;}
  if(triggerBtn)triggerBtn.setAttribute('aria-busy','true');
  try{
    const rows=cand.rows||await readingList(cand.source,cand.t);
    if(!rows?.length){openTitle(cand.source,cand.t,rows,cand.versions);return;}
    const matched=lastSnap?((lastSnap.s===cand.source.name&&rows.find(c=>c.id===lastSnap.c))||matchChapterInRows(rows,lastSnap)):null;
    if(lastSnap&&!matched){details(cand.source,cand.t,rows);return;}
    const idx=matched?rows.indexOf(matched):0;
    detailsParent='home';
    selected={s:cand.source,t:cand.t,rows,seriesKey:overviewKey||normalizeTitle(titleName(cand.t))};
    renderChapters(cand.source,cand.t,rows);
    start(Math.max(0,idx));
  }catch(e){
    openTitle(cand.source,cand.t,null,cand.versions);
  }finally{
    triggerBtn?.removeAttribute('aria-busy');
  }
}
function openSourceSwitcher(fromScreen){
  if(!selected)return;
  const orig=selected;
  const currentChap=fromScreen==='reader'?orig.rows?.[currentIndex]:(latestReading(orig.t)||null);
  const sKey=orig.seriesKey||normalizeTitle(titleName(orig.t));
  const savedItem=savedTitles[savedIndex(orig.t)];
  const viewedItem=viewed.find(v=>v.key===sKey||normalizeTitle(v.title)===sKey||titles(v).some(n=>normalizeTitle(n)===sKey));
  let cachedMatches={};
  const extraNames=[];
  try{
    const cache=JSON.parse(vault.getItem('titleResultsScaleV1')||'[]');
    const baseKeys=new Set(strings([titleName(orig.t),titles(orig.t),savedItem&&titles(savedItem),viewedItem&&titles(viewedItem),sKey]).map(normalizeTitle));
    const hit=Array.isArray(cache)&&cache.find(item=>item.names?.some(n=>baseKeys.has(n)));
    if(hit){
      cachedMatches=hit.matches||{};
      extraNames.push(...(hit.names||[]),...Object.values(cachedMatches).flatMap(r=>titles(r.best||{})));
    }
  }catch{}
  const aliases=strings([titleName(orig.t),titles(orig.t),titles(knownTitle(titleName(orig.t))||orig.t),savedItem&&titles(savedItem),viewedItem&&titles(viewedItem),extraNames,sKey]);
  const keys=new Set(aliases.map(normalizeTitle));
  const seenAliases=new Set();
  const tryExpand=src=>lookup(src,titleName(orig.t)).then(hits=>{
    const m=hits.filter(h=>titles(h).some(n=>keys.has(normalizeTitle(n))));
    if(m.length!==1)return;
    for(const n of titles(m[0])){
      const k=normalizeTitle(n);
      if(!keys.has(k)){keys.add(k);aliases.push(n);}
    }
  }).catch(()=>{});

  let statusEl,listEl;
  const rendered=new Map();
  const sortList=()=>{
    if(!listEl)return;
    const cards=[...listEl.children];
    cards.sort((a,b)=>Number(b.dataset.cur)-Number(a.dataset.cur)
      ||Number(b.dataset.matched)-Number(a.dataset.matched)
      ||Number(a.dataset.web)-Number(b.dataset.web)
      ||Number(b.dataset.size)-Number(a.dataset.size)
      ||a.dataset.name.localeCompare(b.dataset.name,'ru'));
    listEl.append(...cards);
  };
  const putOption=(s,hit,rows,rankHint=3)=>{
    const matched=currentChap?matchChapterInRows(rows,currentChap):null;
    const isCur=s.name===orig.s.name;
    const isWeb=Boolean(hit.webReader||s.siteReader||rankHint===2);
    const card=action('',()=>migrateToSource(s,hit,rows,matched,fromScreen),isCur?'sourceSwitchCard isCurrent':'sourceSwitchCard');
    card.dataset.name=s.name;
    card.dataset.cur=isCur?'1':'0';
    card.dataset.matched=(!currentChap||matched)?'1':'0';
    card.dataset.web=isWeb?'1':'0';
    card.dataset.size=String(rows.length);
    const left=text('span','','sourceSwitchInfo');
    const head=text('span',s.name,'sourceSwitchName');
    if(isCur)head.append(text('small','Текущий','sourceSwitchTag'));
    else if(isWeb)head.append(text('small','На сайте','sourceSwitchTag web'));
    else head.append(text('small','В приложении','sourceSwitchTag app'));
    const subText=rows.length+' гл.'+(currentChap?(matched?' · '+matched.label+' ✓':' · нет '+(currentChap.label||'главы')):'');
    left.append(head,text('small',subText,'note'));
    const dot=text('span','','sourceSwitchDot');
    dot.dataset.ok=String(Boolean(!currentChap||matched));
    card.append(left,dot);
    const prev=rendered.get(s.name);
    if(prev)prev.replaceWith(card);else listEl.append(card);
    rendered.set(s.name,card);
    sortList();
  };

  openInfo('Источник чтения',body=>{
    statusEl=text('p','Ищем в других источниках…','note');
    listEl=text('div','','sourceSwitchList');
    body.append(statusEl,listEl);
    putOption(orig.s,orig.t,orig.rows||[],orig.t.webReader||orig.s.siteReader?2:3);
    for(const cand of titleSourcePool.values()){
      if(cand.source!==orig.s&&cand.rows?.length&&titles(cand.t).some(n=>keys.has(normalizeTitle(n)))){
        putOption(cand.source,cand.t,cand.rows,cand.rank);
      }
    }
  });

  // Запускаем поиск ПОСЛЕ openInfo, когда #infoDialog.showModal() уже открыт!
  const alive=()=>listEl.isConnected&&$('infoDialog').open;
  const active=enabledSources();
  const expandTask=Promise.all([lib,shi].filter(s=>active.includes(s)).map(tryExpand));
  const others=active.filter(s=>s!==orig.s&&!rendered.has(s.name));
  let left=others.length;
  if(!left){
    statusEl.textContent=rendered.size>1?'Найдено источников: '+rendered.size+' — нажми для переключения':'Других активных источников не найдено';
    return;
  }
  const updateStatus=()=>{
    if(!alive())return;
    statusEl.textContent=left>0
      ?'Ищем в других источниках… найдено '+rendered.size+' (осталось '+left+')'
      :(rendered.size>1?'Найдено источников: '+rendered.size+' — нажми для переключения':'Других совпадений не найдено');
  };
  updateStatus();
  Promise.all(others.map(async s=>{
    try{
      const cached=cachedMatches[s.name];
      const cachedHits=(cached?.hits||[cached?.best]).filter(h=>h?.id);
      let hit=null,rows=null;
      for(const ch of cachedHits){
        if(!alive())return;
        try{
          const r=await s.chapters(ch);
          if(r?.length){hit=ch;rows=r;break;}
        }catch{}
      }
      if(!rows){
        for(let pass=0;pass<2&&!hit;pass++){
          if(pass===1)await expandTask;
          for(const name of [...aliases]){
            if(!alive())return;
            if(seenAliases.has(s.name+'|'+name))continue;
            seenAliases.add(s.name+'|'+name);
            const res=await lookup(s,name);
            hit=res.find(h=>titles(h).some(n=>keys.has(normalizeTitle(n))));
            if(hit)break;
          }
        }
        if(hit&&alive())rows=await s.chapters(hit);
      }
      if(hit&&rows?.length&&alive())putOption(s,hit,rows,s.siteReader||hit.webReader?2:3);
    }catch{}finally{
      left--;
      updateStatus();
    }
  }));
}
async function migrateToSource(newSource,newHit,newRows,matchedChap,fromScreen){
  const orig=selected;if(!orig)return;
  let progressRatio=0;
  if(fromScreen==='reader'){
    if(chapterReader.active&&chapterReader.pages.length>1){
      progressRatio=chapterReader.index/(chapterReader.pages.length-1);
    }else if(!chapterReader.active){
      const node=scrollPage();
      const chPages=[...strip.querySelectorAll('.page')].filter(p=>Number(p.dataset.i)===currentIndex);
      const frac=node?.offsetHeight?Math.max(0,Math.min(0.99,(readerTop()-node.getBoundingClientRect().top)/node.offsetHeight)):0;
      if(chPages.length&&node)progressRatio=(Math.max(0,chPages.indexOf(node))+frac)/chPages.length;
    }
  }
  const sKey=orig.seriesKey||normalizeTitle(titleName(orig.t));
  newHit={...newHit,shownTitle:titleName(orig.t)};
  const targetChap=matchedChap||(fromScreen==='reader'?null:matchChapterInRows(newRows,latestReading(orig.t)));
  if(!targetChap){
    openInfo('Выберите главу · '+newSource.name,body=>{
      body.append(text('p','Точного совпадения нет. Позиция сохранится после открытия страницы.'));
      for(const row of newRows)body.append(action((row.v?'Том '+row.v+' · ':'')+row.label+(row.team?' · '+row.team:''),()=>{
        migrateToSource(newSource,newHit,newRows,row,'reader');
      },'mihonAction'));
    });
    return;
  }
  const sub=followedTitle(orig.s.name,orig.t.id);
  const commitSwitch=()=>{
    setPreferredSource(sKey,newSource.name);
    if(sub&&followed.includes(sub)&&!followedTitle(newSource.name,newHit.id)){
      const known=followedChapterList(newRows).map(followedChapterKey);
      const unread=sub.unread.map(row=>matchChapterInRows(newRows,row));
      if(unread.some(row=>!row))return;
      Object.assign(sub,{s:newSource.name,id:newHit.id,title:titleName(newHit),web:Boolean(newHit.webReader||newSource.siteReader),known,unread,checkedAt:Date.now()});
      chapterUpdateErrors.delete(sub);persistFollowed();
    }
  };
  $('infoDialog').close();
  const previous=latestReading(orig.t);
  selected={s:newSource,t:newHit,rows:newRows,seriesKey:sKey,commitSwitch,historyKey:library.find(x=>x.snap===previous)?.key};
  renderChapters(newSource,newHit,newRows);
  if(fromScreen==='reader')await start(newRows.indexOf(targetChap),{seriesKey:sKey,progressRatio});
}
