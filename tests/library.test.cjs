const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=f=>fs.readFileSync(__dirname+'/../MangaLenta/assets/'+f+'.js','utf8');
const ui=read('switching');
const match=new Function(ui.slice(ui.indexOf('function matchChapterInRows'),ui.indexOf('async function startFromCandidate'))+';return matchChapterInRows')();
const base={v:2,savedTitles:[],readingHistory:[],chapterSubscriptions:[],mihonRepositories:[],settings:{}};
const memory=new Map();
const local={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
function setup(App,storage=local){
  return new Function('window','App','localStorage','normalizeTitle',read('storage')+';return {vault,mergeBackup}')({App},App,storage,s=>s.toLowerCase());
}
test('Другая нумерация тома не подходит',()=>assert.equal(match([{v:1,n:5}],{v:2,n:5}),null));
test('Неоднозначный перевод требует выбора',()=>assert.equal(match([{n:5},{n:5}],{n:5}),null));
test('Десятичные номера с запятой',()=>assert.equal(match([{v:1,n:'5.5',id:7}],{v:1,n:'5,5'}).id,7));
test('Повреждённая подписка отклоняется до записи',()=>{
  const {mergeBackup}=setup();
  assert.throws(()=>mergeBackup(base,{...base,chapterSubscriptions:[{s:'site',id:'1'}]}));
  assert.deepEqual(base.chapterSubscriptions,[]);
});
test('Объединение сохраняет более новую позицию',()=>{
  const {mergeBackup}=setup();
  const entry={key:'x',snap:{title:'X',page:4},time:2,chapters:['2']};
  const merged=mergeBackup({...base,readingHistory:[entry]},{...base,v:1,readingHistory:[{...entry,time:1,snap:{title:'X',page:0},chapters:['1']}]});
  assert.equal(merged.readingHistory[0].snap.page,4);
  assert.deepEqual(merged.readingHistory[0].chapters,['2','1']);
});
test('Миграция переносит только отсутствующие ключи',()=>{
  memory.set('savedTitles','[]');memory.set('bookmark','old');
  let written;
  setup({readState:k=>k==='bookmark'?'new':null,writeState:s=>{written=JSON.parse(s);return true;}});
  assert.deepEqual(written,{savedTitles:'[]'});memory.clear();
});
test('Сбой SQLite передаётся вызывающему коду',()=>{
  const {vault}=setup({readState:()=>null,writeState:()=>false});
  assert.throws(()=>vault.setItem('savedTitles','[]'));
});
test('Переполнение отменяет частичную запись',()=>{
  const {vault}=setup(null,{...local,setItem(k,v){if(k==='b')throw Error('quota');local.setItem(k,v);}});
  assert.throws(()=>vault.batch({a:'new',b:'other'}));assert.equal(memory.has('a'),false);
});
test('Восстановление не принимает неверный тип настроек',()=>{
  const {mergeBackup}=setup();
  assert.throws(()=>mergeBackup(base,{...base,settings:{readingStats:{today:'oops'}}}));
});
test('Одинаковые полки не дублируются',()=>{
  const {mergeBackup}=setup();
  const data={...base,settings:{customShelves:['Избранное']},savedTitles:[{title:'Book'}]};
  const result=mergeBackup(data,data);
  assert.equal(result.savedTitles.length,1);assert.deepEqual(result.settings.customShelves,['Избранное']);
});
test('Локальные ресурсы HTML присутствуют',()=>{
  const dir=__dirname+'/../MangaLenta/assets/';
  const html=fs.readFileSync(dir+'index.html','utf8');
  for(const [,file] of html.matchAll(/(?:src|href)="([\w.-]+\.(?:webp|css|js))"/g))assert.ok(fs.existsSync(dir+file),file);
});
test('Повторная проверка не объявляет уже известную главу новой',async()=>{
  let result;
  const checks=new Function('sources','App',read('checks')+';return checkBuiltins')(
    [{name:'Demo',chapters:async()=>[{id:'1',v:1,n:'2,5',label:'old'},{id:'2',v:1,n:3,label:'new'}]}],
    {finishChecks:s=>{result=JSON.parse(s);}});
  await checks(JSON.stringify([{s:'Demo',id:'1',known:['chapter:1|2.5']}]));
  assert.deepEqual(result[0].labels,['new']);
});
const vm=require('node:vm');
test('Сценарии интерфейса не дублируют глобальные объявления',()=>{
  const html=fs.readFileSync(__dirname+'/../MangaLenta/assets/index.html','utf8');
  const scripts=[...html.matchAll(/<script src="([\w-]+)\.js"/g)].map(m=>read(m[1]));
  new vm.Script(scripts.join('\n;\n'));
});
function catalog(){
  const env=vm.createContext({vault:{getItem:()=>null},URL});
  vm.runInContext(read('sources')+'\n'+read('catalog'),env);
  return env;
}
test('Псевдонимы из разных каталогов приводятся к общему имени',()=>{
  const env=catalog();
  assert.equal(env.canonicalName('Solo Leveling'),env.canonicalName('Поднятие уровня в одиночку'));
  assert.notEqual(env.canonicalName('Solo Leveling 2'),env.canonicalName('Solo Leveling'));
});
test('Одинаковые названия разных лет не объединяются',()=>{
  const env=catalog(),src=read('ui');
  vm.runInContext('function excludedTitle(){return false;}\n'+src.slice(src.indexOf('function mergeHints'),src.indexOf('function isOneEditAway')),env);
  assert.equal(env.mergeHints([{title:'Solo Leveling',year:2018},{title:'Поднятие уровня в одиночку',year:2018}]).length,1);
  assert.equal(env.mergeHints([{title:'X',year:2001},{title:'X',year:2021}]).length,2);
});
test('Рекомендации исключают прочитанное и учитывают предпочтения',()=>{
  const env=catalog();
  const pick=title=>env.personalPicks([{snap:{title},chapters:['1','2'],time:1}],[]);
  const a=pick('Solo Leveling'),b=pick('Хоримия');
  assert.equal(a.length,8);assert.ok(a[0].reason);
  assert.ok(a.every(p=>p.index!==0));
  assert.notEqual(a[0].index,b[0].index);
});
test('Ограничение региона не превращается в пустую выдачу',async()=>{
  const env=catalog();
  vm.runInContext("request=async()=>({body:'Сайт недоступен в вашем регионе'});class DOMParser{parseFromString(s){return {body:{textContent:s}};}}",env);
  await assert.rejects(env.html('https://example.org',''),e=>e.sourceUnavailable===true);
});
test('Панели открываются только при удержании в центре, без прокрутки и второго пальца',()=>{
  const code=read('ui');
  const handlers={},timers=new Set();
  const env=vm.createContext({innerWidth:1000,setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)});
  vm.runInContext(code.slice(code.indexOf('function bindPanelHold'),code.indexOf('const cancelPanelHold')),env);
  const target={addEventListener:(name,fn)=>handlers[name]=fn};
  let toggles=0;
  const reader={settings:{panelGesture:'hold'}};
  const cancel=env.bindPanelHold(target,reader,()=>true,()=>toggles++);
  const touch={clientX:500,clientY:100,pointerId:1,isPrimary:true,button:0,target:{closest:()=>false}};
  const tick=()=>[...timers].forEach(fn=>fn());
  handlers.pointerdown(touch);handlers.pointerup(touch);tick();
  handlers.pointerdown(touch);handlers.pointermove({...touch,clientY:150});tick();
  handlers.pointerdown(touch);handlers.pointerdown({...touch,isPrimary:false,pointerId:2});tick();
  handlers.pointerdown({...touch,clientX:32});tick();
  handlers.pointerdown(touch);cancel();tick();
  assert.equal(toggles,0);handlers.pointerdown(touch);tick();assert.equal(toggles,1);
  reader.settings.panelGesture='tap';handlers.pointerdown(touch);tick();assert.equal(toggles,1);
});
test('Зум читалки отделён от масштаба WebView',()=>{
  const root=__dirname+'/../MangaLenta/';
  assert.match(fs.readFileSync(root+'src/ru/lenta/reader/Reader.java','utf8'),/web\.getSettings\(\).setSupportZoom\(false\)/);
  assert.match(fs.readFileSync(root+'assets/index.html','utf8'),/maximum-scale=1,user-scalable=no/);
  assert.match(read('reader'),/this\.zoom = 2\.1/);assert.match(read('reader'),/setScrollZoom\(scrollZoom/);
});
test('Двойное касание выполняет ровно одно назначенное действие',()=>{
  let now=0;
  const timers=new Set(),env=vm.createContext({performance:{now:()=>now},setTimeout:f=>{timers.add(f);return f;},clearTimeout:f=>timers.delete(f)});
  const src=read('reader');
  const prototype=vm.runInContext('(class Controls{'+src.slice(src.indexOf('  cancelTap(){'),src.indexOf('  pageLayout('))+'}).prototype',env);
  for(const [panel,zoom,expected] of [['double','pinch','chrome'],['hold','double','zoom'],['tap','double','zoom'],['hold','pinch',''],['double','hold','chrome']]){
    const events=[];
    const c=Object.assign(Object.create(prototype),{root:{hidden:false},settings:{panelGesture:panel,zoomGesture:zoom,doubleDelay:'300'},onChange:e=>events.push(e),togglePageZoom:()=>events.push('zoom')});
    c.centerTap(200,100);now+=170;c.centerTap(203,102);
    for(const f of timers)f();timers.clear();
    assert.equal(events.join(','),expected);
  }
});
test('Касания по краям можно отключить',()=>{
  const src=read('reader'),scope=vm.createContext({});
  const c=vm.runInContext('(class Controls{'+src.slice(src.indexOf('  handleTap(event)'),src.indexOf('  pageLayout('))+'}).prototype',scope);
  let pages=0;Object.assign(c,{root:{getBoundingClientRect:()=>({left:0,width:400})},settings:{edgeAction:'off'},zoom:1,step:()=>pages++});
  c.handleTap({clientX:10});assert.equal(pages,0);c.settings.edgeAction='page';c.handleTap({clientX:10});assert.equal(pages,1);
});
