'use strict';
const nativeStorage=!!window.App?.writeState;
const backupKeys=['readerSettings','readerTitleSettings','preferredSourceByTitle','customShelves','sourcePins','readingStats','teamChoices','foldProfiles'];
const durableKeys=new Set([...backupKeys,'savedTitles','readingHistory','chapterSubscriptions','bookmark','mihonRepositories','snapshot','beforeImport','checkHours']);
function storageWarning(){
  const warn=document.getElementById('storageWarning')||document.createElement('button');
  warn.id='storageWarning';warn.textContent='Не удалось сохранить данные. Освободите место и повторите попытку.';
  warn.onclick=()=>warn.remove();document.body.append(warn);
}
const vault={
  getItem(key){
    if(nativeStorage&&durableKeys.has(key)){
      const value=App.readState(key);
      if(value!=null)return value;
    }
    return localStorage.getItem(key);
  },
  setItem(key,value){this.batch({[key]:String(value)});},
  removeItem(key){
    if(nativeStorage&&durableKeys.has(key))this.setItem(key,'null');
    localStorage.removeItem(key);
  },
  batch(changes){
    if(nativeStorage&&Object.keys(changes).every(k=>durableKeys.has(k)||k==='entry')){
      if(!App.writeState(JSON.stringify(changes)))throw Error('Не удалось записать библиотеку');
      return;
    }
    const previous=Object.keys(changes).map(k=>[k,localStorage.getItem(k)]);
    try{
      for(const [k,v] of Object.entries(changes)){
        try{localStorage.setItem(k,v);}
        catch{
          for(const key of Object.keys(localStorage))if(key.startsWith('thumb:'))localStorage.removeItem(key);
          localStorage.setItem(k,v);
        }
      }
    }catch(error){
      for(const [k,v] of previous.reverse())if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);
      throw error;
    }
  }
};
if(nativeStorage){
  const legacy={};
  for(const key of durableKeys){
    const value=localStorage.getItem(key);
    if(value!=null&&App.readState(key)==null)legacy[key]=value;
  }
  try{if(Object.keys(legacy).length)vault.batch(legacy);}
  catch{storageWarning();throw Error('Миграция не завершена');}
}
function backupSettings(){
  const out={};
  for(const key of backupKeys){
    const raw=vault.getItem(key);
    if(raw!=null)out[key]=JSON.parse(raw);
  }
  return out;
}
function snapshot(){
  return {v:2,exportedAt:new Date().toISOString(),savedTitles,readingHistory:library,
    chapterSubscriptions:followed,mihonRepositories,settings:backupSettings()};
}
function mergeBackup(base,incoming){
  const invalid=()=>{throw Error('Повреждённая или неподдерживаемая копия');};
  const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
  const name=x=>typeof x==='string'&&x.trim().length>0;
  if(![1,2].includes(incoming?.v))invalid();
  const next=JSON.parse(JSON.stringify(base));
  const tests={
    savedTitles:x=>name(x.title)&&(!x.names||Array.isArray(x.names)&&x.names.every(name)),
    readingHistory:x=>name(x.key)&&name(x.snap?.title)&&Array.isArray(x.chapters)&&x.chapters.every(name),
    chapterSubscriptions:x=>name(x.s)&&x.id&&Array.isArray(x.known)&&x.known.every(name)&&Array.isArray(x.unread)&&x.unread.every(r=>object(r)&&r.id),
    mihonRepositories:x=>name(x.name)&&name(x.url)&&new URL(x.url).protocol==='https:'
  };
  for(const [field,test] of Object.entries(tests)){
    const rows=incoming[field];
    if(!Array.isArray(rows)||!rows.every(r=>object(r)&&test(r)))invalid();
    const key=x=>field==='savedTitles'?normalizeTitle(x.title):field==='chapterSubscriptions'?JSON.stringify([x.s,x.id]):field==='readingHistory'?x.key:x.url;
    const index=new Map(next[field].map(x=>[key(x),x]));
    for(const row of rows){
      const cur=index.get(key(row));
      if(!cur)index.set(key(row),row);
      else if(field==='readingHistory'){
        const latest=Number(row.time)>Number(cur.time)?row:cur;
        index.set(key(row),{...latest,chapters:[...new Set([...cur.chapters,...row.chapters])]});
      }
    }
    next[field]=[...index.values()];
  }
  if(incoming.v===2){
    if(!object(incoming.settings))invalid();
    for(const k of backupKeys){
      if(!(k in incoming.settings))continue;
      const v=incoming.settings[k];
      if(['customShelves','sourcePins'].includes(k)){
        if(!Array.isArray(v)||!v.every(name))invalid();
        next.settings[k]=[...new Set([...(next.settings[k]||[]),...v])];
      }else{
        if(!object(v))invalid();
        if(k==='readingStats'&&!Object.values(v).every(n=>Number.isFinite(n)&&n>=0))invalid();
        if(['readerSettings','preferredSourceByTitle','teamChoices'].includes(k)&&!Object.values(v).every(x=>typeof x==='string'))invalid();
        if(k==='readerTitleSettings'&&!Object.values(v).every(x=>object(x)&&Object.values(x).every(a=>typeof a==='string')))invalid();
        next.settings[k]={...v,...next.settings[k]};
      }
    }
  }
  return next;
}
function restoreLibrary(data){
  const base=snapshot(),next=mergeBackup(base,data);
  const {savedTitles,readingHistory,chapterSubscriptions,mihonRepositories,settings}=next;
  const bookmark=readingHistory.reduce((a,b)=>!a||b.time>a.time?b:a,null)?.snap||null;
  const changes={savedTitles,readingHistory,chapterSubscriptions,mihonRepositories,bookmark,...settings,beforeImport:base};
  vault.batch(Object.fromEntries(Object.entries(changes).map(([k,v])=>[k,JSON.stringify(v)])));
}
