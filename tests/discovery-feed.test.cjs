const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function setup(){
  const env=vm.createContext({vault:{getItem:()=>null},URL,URLSearchParams,setTimeout,clearTimeout});
  for(const name of ['sources','catalog','discover','discovery-feed'])vm.runInContext(fs.readFileSync(__dirname+'/../MangaLenta/assets/'+name+'.js','utf8'),env);
  return env;
}
test('Диапазон включает обе границы, неизвестное число глав не считается нулём',()=>{
  const {chapterMatch}=setup();
  const s={chapters_min:'10',chapters_max:'20'};
  for(const n of [10,15,20])assert.ok(chapterMatch({chapterCount:n},s));
  for(const n of [9,21,null,undefined])assert.ok(!chapterMatch({chapterCount:n},s));
  assert.ok(chapterMatch({chapterCount:0},{chapters_max:'0'}));
  assert.ok(!chapterMatch({chapterCount:0},{hasChapters:true}));
});
test('Разные сайты и переводы одной главы не складываются',async()=>{
  const {discoverChapters}=setup();
  const a={id:'a'},b={id:'a'};
  await discoverChapters({name:'one',chapters:async()=>[{id:'1',n:1},{id:'2',n:'1'},{id:'3',n:2}]},a);
  await discoverChapters({name:'two',chapters:async()=>[{id:'x',n:5}]},b);
  assert.equal(a.chapterCount,2);assert.equal(b.chapterCount,1);
});
test('Для свежести нужна дата выпуска, граница включается',()=>{
  const {chapterMatch}=setup();
  for(const age of [null,undefined,8])assert.equal(chapterMatch({chapterCount:9,chapterAge:age},{freshness:'7'}),false);
  assert.ok(chapterMatch({chapterCount:9,chapterAge:7},{freshness:'7'}));
});
test('Поиск по жанрам учитывает режим и исключения',()=>{
  const {discoveryTags}=setup();
  const s={tags:[{label:'Драма',mode:'include'},{label:'Боевик',mode:'include'},{label:'Юмор',mode:'exclude'}]};
  const row={tagNames:['Драма']};
  assert.equal(discoveryTags(row,s),false);s.tagMatch='any';
  assert.ok(discoveryTags(row,s));row.tagNames.push('Юмор');
  assert.equal(discoveryTags(row,s),false);
});
