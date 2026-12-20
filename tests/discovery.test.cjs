const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const read=f=>fs.readFileSync(__dirname+'/../MangaLenta/assets/'+f+'.js','utf8');
function app(adult=true){
  const env=vm.createContext({vault:{getItem:k=>k==='adultSources'?String(adult):null},URL,URLSearchParams});
  const ui=read('ui');
  vm.runInContext(['sources','catalog','discover'].map(read).join('\n')+'\n'+ui.slice(ui.indexOf('function mergeHints'),ui.indexOf('function isOneEditAway')),env);
  return env;
}
test('Возрастной фильтр учитывает общий переключатель и метки разных источников',()=>{
  const on=app(),off=app(false);
  for(const row of [{ageRestriction:{label:'18+'}},{contentRating:'18+'},{contentRating:'erotica'},{mature:true}]){
    assert.equal(on.ageMatches(row,'adult'),true);
    assert.equal(on.ageMatches(row,'safe'),false);
    assert.equal(off.ageMatches(row,''),false);
    assert.equal(off.ageMatches(row,'adult'),false);
  }
  assert.equal(on.ageMatches({},'adult'),false);
});
test('Каталог манхвы фильтрует возраст, год и сохраняет следующую страницу',async()=>{
  const env=app();
  env.json=async url=>{
    assert.equal(new URL(url).searchParams.get('types[]'),'5');
    return {data:['16+','18+'].map(label=>({type:{id:5,label:'Манхва'},name:label,slug_url:label,ageRestriction:{label},releaseDateString:'2021 г.'})),meta:{has_next_page:true}};
  };
  const page=await env.libCategoryPage({settings:{format:['MANHWA'],age:'adult',yearMin:'2020'},page:1,tags:[]});
  assert.equal(page.rows.length,1);assert.equal(page.rows[0].contentRating,'18+');assert.equal(page.nextMarker,true);
});
test('Порядок ответов каталогов не меняет название и отметку 18+',()=>{
  const env=app(),items=[{title:'А',names:['Б'],hintSource:'ReManga',contentRating:'18+'},{title:'Б',hintSource:'MangaLib'}];
  const a=env.mergeHints(items),b=env.mergeHints(items.reverse());
  assert.equal(a.length,1);assert.equal(a[0].title,b[0].title);assert.equal(env.matureTitle(a[0]),true);
});
test('Поиск повторно использует ответ без переноса изменений главы в подсказки',async()=>{
  const env=app();let count=0;
  const src={name:'test',search:async()=>{count++;return [{title:'Ёж',id:'1'}]}};
  (await env.lookup(src,'Ёж'))[0].title='Ошибка';
  assert.equal((await env.lookup(src,'еж'))[0].title,'Ёж');assert.equal(count,1);
});
