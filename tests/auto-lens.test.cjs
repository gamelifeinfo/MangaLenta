const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../MangaLenta/assets/captions.js','utf8');
const detect=new Function('self',source+'\nreturn captions;')({});
function sample({inverse=false,cssScale=.5,empty=false}={}){
  const w=340,h=220,data=new Uint8ClampedArray(w*h*4).fill(inverse?0:255);
  function stroke(x,y,dx,dy){
    for(let i=y;i<y+dy;i++)for(let j=x;j<x+dx;j++)
      data.fill(inverse?255:0,(i*w+j)*4,(i*w+j+1)*4);
  }
  if(!empty)for(const start of [20,200])for(const y of [42,68,94])for(let i=0;i<8;i++){
    const x=start+i*11;
    stroke(x,y,2,10);stroke(x+6,y,2,10);stroke(x,y+4,8,2);
  }
  return detect({data,w,h,cssScale});
}
test('Автолупа объединяет строки и разделяет соседние реплики',()=>{
  const results=sample();
  assert.equal(results.length,2);
  assert.ok(results.every(b=>b.h>60&&b.w<140));
  assert.ok(results[1].x-results[0].x>150);
});
test('Автолупа видит светлый текст на тёмном фоне',()=>{
  assert.equal(sample({inverse:true}).length,2);
});
test('Автолупа пропускает крупный шрифт и пустые страницы',()=>{
  assert.deepEqual(sample({cssScale:2}),[]);
  assert.deepEqual(sample({empty:true}),[]);
});
test('Сначала все реплики одного кадра, затем соседнего в выбранном направлении',()=>{
  const w=500,h=320,data=new Uint8ClampedArray(w*h*4).fill(255);
  function rect(x,y,width,height){
    for(let i=y;i<y+height;i++)data.fill(0,(i*w+x)*4,(i*w+x+width)*4);
  }
  rect(238,0,5,h);rect(257,0,5,h);
  for(const start of [50,330])for(const top of [38,204])for(let i=0;i<8;i++){
    for(const y of [top,top+18]){
      const x=start+i*11;
      rect(x,y,2,10);rect(x+6,y,2,10);rect(x,y+4,8,2);
    }
  }
  for(const rtl of [true,false]){
    const boxes=detect({w,h,data,cssScale:.5,rtl});
    assert.deepEqual(boxes.map(b=>b.x>250),[rtl,rtl,!rtl,!rtl]);
    assert.ok(boxes[0].y<boxes[1].y);
  }
});
test('Штриховка без текста не открывает лупу',()=>{
  const w=480,h=320,data=new Uint8ClampedArray(w*h*4).fill(255);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if((x+y)%11<2)data.fill(0,(y*w+x)*4,(y*w+x)*4+3);
  }
  assert.deepEqual(detect({w,h,data,cssScale:.4}),[]);
});

function enclosedLines(groups){
  const w=540,h=420,data=new Uint8ClampedArray(w*h*4).fill(255);
  function rect(x,y,width,height){
    for(let i=y;i<y+height;i++)data.fill(0,(i*w+x)*4,(i*w+x+width)*4);
  }
  for(const [top,bottom,lines] of groups){
    rect(120,top,160,2);rect(120,bottom,160,2);
    rect(120,top,2,bottom-top);rect(278,top,2,bottom-top);
    for(const [y,num] of lines)for(let i=0;i<num;i++){
      const x=200-num*6+i*12;
      rect(x,y,2,10);rect(x+6,y,2,10);rect(x,y+4,8,2);
    }
  }
  return detect({data,w,h,cssScale:.45,rtl:true});
}
test('Два абзаца в общей рамке открываются один раз',()=>{
  const results=enclosedLines([[80,220,[[102,8],[119,6],[162,8],[179,6]]]]);
  assert.equal(results.length,1);
  assert.ok(results[0].h>=85);
});
test('Короткие ответы в разных рамках остаются разными репликами',()=>{
  const results=enclosedLines([[80,144,[[107,5]]],[150,214,[[177,5]]]]);
  assert.equal(results.length,2);
  assert.ok(results[0].y<results[1].y);
});
test('Регулярная сетка из точек не считается репликой',()=>{
  const w=480,h=320,data=new Uint8ClampedArray(w*h*4).fill(255);
  for(let y=44;y<190;y+=15)for(let x=45;x<240;x+=13)
    for(let k=0;k<6;k++)data.fill(0,4*((y+k)*w+x),4*((y+k)*w+x+6));
  assert.deepEqual(detect({data,w,h,cssScale:.4}),[]);
});

test('В ленте одинаковые реплики видны на обоих экранах Fold и идут сверху вниз',()=>{
  const w=540,h=780,data=new Uint8ClampedArray(w*h*4).fill(255);
  function stroke(x,y,dx,dy){
    for(let i=y;i<y+dy;i++)data.fill(0,(i*w+x)*4,(i*w+x+dx)*4);
  }
  for(const [x,y] of [[70,100],[290,340],[90,580]]){
    stroke(x,y,170,3);stroke(x,y+128,170,3);
    stroke(x,y,3,128);stroke(x+167,y,3,128);
    for(let j=0;j<3;j++)for(let i=0;i<7;i++){
      const left=x+24+i*18,top=y+22+j*30;
      stroke(left,top,3,17);stroke(left+10,top,3,17);stroke(left,top+7,13,3);
    }
  }
  for(const cssScale of [.7,1.7]){
    const boxes=detect({w,h,data,vertical:true,rtl:true,cssScale});
    assert.equal(boxes.length,3);
    assert.deepEqual(boxes.map(b=>Math.round(b.y/100)),[2,4,6]);
  }
});
test('В общей белой области два столбца реплик читаются в порядке книги',()=>{
  const w=680,h=550,data=new Uint8ClampedArray(w*h*4).fill(255);
  function line(x,y,width,height){
    for(let i=y;i<y+height;i++)data.fill(0,(i*w+x)*4,(i*w+x+width)*4);
  }
  line(120,100,390,3);line(120,280,390,3);line(120,100,3,180);line(507,100,3,180);
  for(const x of [154,350])for(let row=0;row<3;row++)for(let i=0;i<7;i++){
    const left=x+i*18,top=148+row*32;
    line(left,top,3,17);line(left+10,top,3,17);line(left,top+7,13,3);
  }
  for(const rtl of [true,false]){
    const boxes=detect({w,h,data,rtl,cssScale:.4});
    assert.equal(boxes.length,2);
    assert.equal(boxes[0].x>boxes[1].x,rtl);
  }
});

test('Узкая наклонная граница отделяет высокий кадр от двух соседних',()=>{
  const w=540,h=620,data=new Uint8ClampedArray(w*h*4).fill(255);
  function stroke(x,y,dx,dy){
    for(let i=y;i<y+dy;i++)data.fill(0,(i*w+x)*4,(i*w+x+dx)*4);
  }
  for(let y=0;y<h;y++){
    const x=230+Math.round(y*.083);
    stroke(x,y,4,1);stroke(x+7,y,4,1);
  }
  stroke(0,294,255,4);stroke(0,306,255,4);
  for(const [x,y] of [[56,75],[62,358],[350,45],[326,488]]){
    for(let j=0;j<2;j++)for(let i=0;i<8;i++){
      const left=x+i*14,top=y+j*20;
      stroke(left,top,2,11);stroke(left+7,top,2,11);stroke(left,top+5,9,2);
    }
  }
  for(const rtl of [true,false]){
    const boxes=detect({w,h,data,rtl,cssScale:.5});
    assert.deepEqual(boxes.map(b=>b.x>280),[rtl,rtl,!rtl,!rtl]);
    assert.ok(boxes[0].y<boxes[1].y&&boxes[2].y<boxes[3].y);
  }
});
const order=new Function('self',source+';return captionOrder')({});
test('Длинная реплика начинается выше короткой, хотя её центр ниже',()=>{
  const boxes=[{x:210,y:150,w:100,h:180,s:10},{x:55,y:110,w:80,h:40,s:10}];
  const sorted=order(boxes,[],[],false,true);
  assert.deepEqual(sorted.map(a=>a.x),[210,55]);
  assert.ok(sorted[0].readY<sorted[1].readY);
});
test('Небольшое смещение границ не меняет порядок рядов',()=>{
  const frames=[[200,0,400,199],[200,199,400,400],[0,0,200,202],[0,202,200,400]]
    .map(([l,t,r,b])=>({l,t,r,b,contains:(x,y)=>x>=l&&x<r&&y>=t&&y<b}));
  const boxes=frames.map(({l,t})=>({x:l+70,y:t+80,w:48,h:35,s:9}));
  assert.deepEqual(order(boxes,frames,[],true,false).map(a=>a.frame),[0,2,1,3]);
});
