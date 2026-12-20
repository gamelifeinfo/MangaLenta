'use strict';
const offlineDB=new Promise((resolve,reject)=>{
  const req=indexedDB.open('offline',2);
  req.onupgradeneeded=()=>{
    for(const store of ['books','pages','queue'])if(!req.result.objectStoreNames.contains(store))req.result.createObjectStore(store);
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
async function offlineTx(mode,op){
  const db=await offlineDB;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['books','pages','queue'],mode);
    tx.onabort=()=>reject(tx.error||Error('Не удалось сохранить главу'));
    try{
      const req=op(tx.objectStore('books'),tx.objectStore('pages'),tx.objectStore('queue'));
      tx.oncomplete=()=>resolve(req?.result);
    }catch(e){tx.abort();reject(e);}
  });
}
const offlineKey=(s,t,c)=>JSON.stringify([s.name,t.id,c.id]);
const jobs=new Map(), liveSources=new Map();
let downloadRunning=false;
const queueReady=offlineTx('readonly',(_,__,q)=>q.getAll()).then(rows=>{
  for(const row of rows.sort((a,b)=>a.created-b.created))jobs.set(row.key,row);
});
const pageRange=key=>IDBKeyRange.bound([key,0],[key,Number.MAX_SAFE_INTEGER]);
const persistJob=job=>offlineTx('readwrite',(_,__,q)=>q.put(job,job.key));
async function enqueueChapter(s,t,c){
  await queueReady;
  const key=offlineKey(s,t,c);
  if(jobs.has(key)||await offlineTx('readonly',b=>b.count(key)))return false;
  if(jobs.has(key))return false;
  const job={key,source:s.name,sourceKey:s.mihonKey||'',t:{id:t.id,title:titleName(t)},c:JSON.parse(JSON.stringify(c)),
    created:Date.now(),done:0,count:0,size:0,paused:false,error:''};
  liveSources.set(key,s);jobs.set(key,job);
  try{await persistJob(job);}catch(e){jobs.delete(key);liveSources.delete(key);throw e;}
  runDownloads();return true;
}
let activeDownload=null;
async function controlJob(job,command){
  if(jobs.get(job.key)!==job)return;
  job.paused=command!=='resume';job.error='';
  if(activeDownload?.job===job)activeDownload.controller.abort();
  if(command==='cancel'){
    await offlineTx('readwrite',(b,p,q)=>{
      const test=b.count(job.key);
      test.onsuccess=()=>{if(!test.result)p.delete(pageRange(job.key));q.delete(job.key);};
    });
    jobs.delete(job.key);liveSources.delete(job.key);
  }else await offlineTx('readwrite',(_,__,q)=>{
    const get=q.get(job.key);
    get.onsuccess=()=>{
      if(get.result)q.put({...get.result,paused:job.paused,error:''},job.key);
    };
  });
  runDownloads();
}
async function runDownloads(){
  if(downloadRunning||!navigator.onLine)return;
  downloadRunning=true;
  try{
    while(navigator.onLine){
      const job=[...jobs.values()].find(x=>!x.paused&&!x.error);
      if(!job)break;
      const {key,c}=job,controller=new AbortController();
      activeDownload={job,controller};
      const stopped=()=>controller.signal.aborted||jobs.get(key)!==job||job.paused;
      try{
        const s=liveSources.get(key)||sources.find(x=>job.sourceKey?x.mihonKey===job.sourceKey:x.name===job.source);
        if(!s)throw Error('Источник не подключён');
        const urls=await s.pages(c);
        if(stopped())continue;
        if(!urls?.length)throw Error('Нет страниц');
        if(job.count&&job.count!==urls.length){
          await offlineTx('readwrite',(_,p)=>p.delete(pageRange(key)));
          job.done=job.size=0;
        }
        job.count=urls.length;
        while(job.done<job.count&&!stopped()){
          const i=job.done;
          const timer=setTimeout(()=>controller.abort('timeout'),60000);
          let blob;
          try{
            const r=await fetch(readerImageUrl(c,urls[i],s),{signal:controller.signal});
            if(!r.ok)throw Error('HTTP '+r.status);
            blob=await r.blob();
            if(!blob.size||!blob.type.startsWith('image/'))throw Error('Неверный формат страницы '+(i+1));
          }finally{clearTimeout(timer);}
          if(stopped())break;
          const progress={...job,done:i+1,size:job.size+blob.size};
          await offlineTx('readwrite',(b,p,q)=>{
            p.put(blob,[key,i]);
            if(progress.done===job.count){
              b.put({key,source:job.source,t:job.t,c,count:job.count,size:progress.size},key);
              q.delete(key);
            }else q.put(progress,key);
          });
          job.done=progress.done;job.size=progress.size;
          queueMicrotask(()=>updateJobUI(job,job.done===job.count));
        }
        if(job.done===job.count){jobs.delete(key);liveSources.delete(key);}
      }catch(e){
        if(jobs.get(key)===job&&!job.paused&&(!stopped()||controller.signal.reason==='timeout')){
          job.error=controller.signal.aborted?'Время ожидания истекло':String(e.message||e);
          await persistJob(job).catch(storageWarning);
          queueMicrotask(()=>updateJobUI(job));
        }
      }finally{activeDownload=null;}
    }
  }finally{downloadRunning=false;}
}
addEventListener('online',()=>{for(const job of jobs.values())if(!job.paused)job.error='';runDownloads();});
Promise.all([queueReady,mihonReady]).then(runDownloads).catch(storageWarning);
const offlineUrls=new Set();
function releaseOffline(){
  for(const url of offlineUrls)URL.revokeObjectURL(url);
  offlineUrls.clear();
}
async function offlinePage(key,i,img,token){
  try{
    const blob=await offlineTx('readonly',(_,pages)=>pages.get([key,i]));
    if(token!==session)return;
    const url=URL.createObjectURL(blob);offlineUrls.add(url);img.src=url;
  }catch{if(token===session)img.onerror();}
}
function showJob(button,job,complete=false){
  const icon=button.querySelector('.jobIcon')||text('span','','jobIcon');
  icon.setAttribute('aria-hidden','true');
  const stopped=job.error||job.paused||!navigator.onLine;
  icon.className='jobIcon'+(complete?' complete':!stopped&&!job.count?' waiting':'');
  if(job.count)icon.style.setProperty('--done',100*job.done/job.count+'%');
  icon.textContent=complete?'✓':job.error?'!':stopped?'Ⅱ':'↓';
  const state=complete?'Скачано':job.error?'Ошибка · '+job.error:job.paused?'Пауза':!navigator.onLine?'Нет сети':job.count?job.done+' / '+job.count:'В очереди';
  button.classList.add('jobButton');
  if(!icon.isConnected)button.replaceChildren(icon,text('span',''));
  button.lastElementChild.textContent=state+' · '+button.dataset.chapter;
}
function updateJobUI(job,complete=false){
  const dialog=$('infoDialog');
  if(dialog.open){
    const b=dialog.querySelector('button[data-job="'+CSS.escape(job.key)+'"]');
    if(b){
      showJob(b,job,complete);
      if(complete)b.firstElementChild.classList.add('justDone');
    }
  }
  if(complete||job.error){
    const visible=dialog.open&&dialog.querySelector('.jobButton');
    if(visible||screen!=='reader'||vault.getItem('autoDownload')!=='true')
      actionFeedback(complete?'check':'error',(complete?'Скачано · ':'Ошибка загрузки · ')+job.c.label);
  }
}


function downloadManager(){
  openInfo('Скачанные главы',body=>{
    const status=text('p','Загрузка…','note');body.append(status);
    let timer;
    const refresh=async()=>{
      clearTimeout(timer);
      try{
        await queueReady;
        const books=await offlineTx('readonly',b=>b.getAll());
        if(!status.isConnected)return;
        status.textContent=books.length+' глав · '+(books.reduce((n,b)=>n+b.size,0)/1048576).toFixed(1)+' МБ';
        body.replaceChildren(status);
        for(const job of jobs.values()){
          const row=text('div','','offlineRow');
          const paused=job.paused||job.error;
          const control=cmd=>async()=>{try{await controlJob(job,cmd);refresh();}catch(e){status.textContent=e.message;}};
          row.append(action('',control(paused?'resume':'pause')),action('Отменить',control('cancel'),'shelfRemove'));
          const controlButton=row.firstElementChild;
          controlButton.dataset.job=job.key;
          controlButton.dataset.chapter=job.t.title+' · '+job.c.label+' · '+(paused?'Продолжить':'Пауза');
          showJob(controlButton,job);
          body.append(row);
        }
        for(const book of books){
          const row=text('div','','offlineRow');
          row.append(action(book.t.title+' · '+book.c.label+' · '+book.source,()=>{
            $('infoDialog').close();
            openOffline(book);
          }),action('Удалить',async()=>{
            await offlineTx('readwrite',(b,p)=>{b.delete(book.key);p.delete(IDBKeyRange.bound([book.key,0],[book.key,book.count]));});refresh();
          },'shelfRemove'));
          const open=row.firstElementChild;
          open.dataset.chapter=open.textContent;
          showJob(open,book,true);body.append(row);
        }
        if(jobs.size&&[...jobs.values()].some(j=>!j.paused&&!j.error))timer=setTimeout(()=>{if($('infoDialog').open&&status.isConnected)refresh();},750);
      }catch(e){status.textContent=e.message;}
    };
    refresh();
  });
}
$('downloads').onclick=downloadManager;
$('downloadPick').onclick=()=>{
  const {s,t,rows}=selected;
  openInfo('Скачать главы',body=>{
    body.append(action('Скачанные главы и очередь',downloadManager));
    const auto=action('',()=>{
      store('autoDownload',String(vault.getItem('autoDownload')!=='true'));update();
    });
    function update(){auto.textContent='Скачивать следующую при чтении · '+(vault.getItem('autoDownload')==='true'?'Да':'Нет');}
    update();body.append(auto);
    for(const c of rows.filter(c=>!$('teamSelect').value||c.team===$('teamSelect').value)){
      const b=action(c.label+(c.team?' · '+c.team:''),async()=>{
        b.disabled=true;
        try{
          const added=await enqueueChapter(s,t,c);
          const job=jobs.get(b.dataset.job);
          showJob(b,job||{},!job);
          if(added&&job&&!job.error&&b.isConnected&&$('infoDialog').open)actionFeedback('down','В очереди · '+c.label);
        }
        catch(e){b.disabled=false;b.textContent=e.message;}
      });
      b.dataset.job=offlineKey(s,t,c);
      b.dataset.chapter=b.textContent;
      const job=jobs.get(b.dataset.job);
      if(job){b.disabled=true;showJob(b,job);}
      body.append(b);
    }
    // Read keys only. Keep completed chapters visible when reopening the picker.
    offlineTx('readonly',books=>books.getAllKeys()).then(keys=>{
      if(!auto.isConnected)return;
      const saved=new Set(keys);
      for(const b of body.querySelectorAll('button[data-job]')){
        if(saved.has(b.dataset.job)){b.disabled=true;showJob(b,{},true);}
      }
    }).catch(storageWarning);
  });
};
