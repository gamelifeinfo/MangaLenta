const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ui=fs.readFileSync(__dirname+'/../MangaLenta/assets/ui.js','utf8');
function setup(){
  const sent=[],images=[];
  const App={setFoldCover:value=>sent.push(value)};
  const chapterReader={settings:{foldCover:'on'}};
  class Image{
    constructor(){images.push(this);this.naturalWidth=2000;this.naturalHeight=3200;}
  }
  const document={createElement:()=>({
    getContext(){return {drawImage:img=>this.src=img.src};},
    toDataURL(){assert.ok(this.width<=1248&&this.height<=1972);return 'data:image/jpeg;base64,'+this.src;}
  })};
  const sync=new Function('window','App','chapterReader','Image','document',`
    const savedTitles=[],viewed=[],savedIndex=()=>-1,hintCover=t=>t.thumb,
      hintImageUrl=url=>url,titleName=t=>t.title,normalizeTitle=t=>t;
    ${ui.slice(ui.indexOf('let foldRequest='),ui.indexOf('function show(id)'))}
    return syncFoldCover;
  `)({App},App,chapterReader,Image,document);
  return {sync,sent,images,settings:chapterReader.settings};
}
const book=id=>({s:{name:'source'},t:{id,title:id,cover:id,thumb:'small'}});
test('Fold — запоздавшая обложка не заменяет новый тайтл',()=>{
  const {sync,sent,images}=setup();
  sync(book('A'));sync(book('B'));sync(book('B'));
  images[1].onload();images[0].onload();
  assert.deepEqual(sent,['','','B']);
  assert.equal(images.length,2);
  sync(null);assert.equal(sent.at(-1),'');
});
test('Fold — выключение отменяет загрузку, повторное включение разрешает резервную миниатюру',()=>{
  const {sync,sent,images,settings}=setup();
  sync(book('A'));settings.foldCover='off';sync(book('A'));images[0].onload();
  sync(book('B'));assert.equal(images.length,1);assert.deepEqual(sent,['','']);
  settings.foldCover='on';sync(book('B'));images[1].onerror();images[2].onload();
  assert.equal(sent.at(-1),'small');
});
