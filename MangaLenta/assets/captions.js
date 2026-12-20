'use strict';
// Connected components on the visible part of a scan. Keep both ink polarities.
// Recursive cuts along continuous gutters, including slightly tilted borders.
// Prefer rows over columns when both cuts span a whole page.
function comicFrames(lum,w,h,rtl){
  const frames=[],unit=Math.max(2,Math.round(Math.min(w,h)/420));
  // A thin gutter can be only two pixels wide, tilted, or interrupted by a
  // caption. Vote for a line using the paired ink edges on each scanline.
  function narrowGutter(box,vertical){
    const from=vertical?box.l:box.t,to=vertical?box.r:box.b;
    const start=vertical?box.t:box.l,end=vertical?box.b:box.r;
    const min=Math.max(36,(vertical?w:h)*.11);
    if(to-from<min*2||end-start<70)return null;
    const maxGap=Math.max(8,Math.min(32,w*.022)),stride=vertical?1:w;
    const step=Math.max(2,Math.floor((end-start)/94)),mid=(start+end)/2;
    const samples=[];
    for(let j=start+step;j<end-step;j+=step){
      const offset=vertical?j*w:j,points=[];
      for(let x=from+2;x<to-2;x++){
        if(lum[offset+x*stride]<198||lum[offset+(x-1)*stride]>=198)continue;
        const left=x;
        while(x<to-2&&lum[offset+x*stride]>=198)x++;
        const width=x-left;
        if(width<2||width>maxGap||x>=to-2)continue;
        if(lum[offset+(left-2)*stride]>95||lum[offset+(x+1)*stride]>95)continue;
        points.push((x+left)/2);
      }
      samples.push({y:j-mid,points});
    }
    const tolerance=Math.max(2,Math.round(w*.0025)),votes=new Uint16Array(to-from+2*tolerance+2);
    let winner=null;
    const steps=Math.ceil(.16*(end-start)/tolerance);
    for(let k=-steps;k<=steps;k++){
      const slope=k*.16/steps;
      votes.fill(0);
      for(const {points,y} of samples){
        let last=-1;
        for(const x of points){
          const at=Math.round(x-from-slope*y);
          if(at<min||at>to-from-min)continue;
          for(let pos=Math.max(last+1,at);pos<=at+2*tolerance;pos++){
            const count=++votes[pos];
            if(!winner||count>winner.count)winner={at:pos+from-tolerance,count,slope};
          }
          last=at+2*tolerance;
        }
      }
    }
    if(!winner||winner.count<samples.length*.48)return null;
    const {at,slope}=winner;
    const hits=samples.filter(({points,y})=>points.some(x=>Math.abs(x-at-slope*y)<tolerance+1));
    if(hits.at(-1).y-hits[0].y<(end-start)*.65)return null;
    return {at,vertical,slope,score:1.13+winner.count/samples.length+(vertical?0:.32)};
  }
  function divider(box,vertical){
    const from=vertical?box.l:box.t,to=vertical?box.r:box.b;
    const start=vertical?box.t:box.l,end=vertical?box.b:box.r;
    const min=Math.max(30,(vertical?w:h)*.11);
    if(to-from<min*2||end-start<36)return null;
    let best=null;
    for(const slope of [0,-.005,.005,-.01,.01,-.015,.015,-.02,.02,-.03,.03,-.04,.04,-.05,.05,-.06,.06]){
      const mid=(end+start)/2,offsets=[];
      for(let j=start+unit;j<end-unit;j+=Math.max(unit,Math.floor((end-start)/155))){
        const off=Math.round((j-mid)*slope);
        offsets.push(vertical?j*w+off:j+off*w);
      }
      const stride=slope?2:1,step=vertical?1:w,profile=[];
      const pad=Math.ceil(Math.abs(slope)*(end-start)/2);
      for(let i=from+pad;i<to-pad;i+=stride){
        let light=0,dark=0;
        for(const offset of offsets){
          const v=lum[offset+i*step];
          if(v>=228)light++;else if(v<75)dark++;
        }
        profile.push({i,light:light/offsets.length,dark:dark/offsets.length});
      }
      for(let k=0;k<profile.length;){
        const first=profile[k],type=first.light>.94?'light':first.dark>.965?'dark':null;
        if(!type){k++;continue;}
        const begin=k++;
        while(k<profile.length&&profile[k][type]>.926)k++;
        const span=(k-begin)*stride,at=Math.round(first.i+span/2);
        if(at-from<min||to-at<min||span<3||begin===0||k===profile.length)continue;
        // A gutter must have evidence of a panel border on both sides.
        const edge=type==='light'?'dark':'light';
        const before=Math.max(...profile.slice(Math.max(0,begin-10),begin).map(p=>p[edge]));
        const after=Math.max(...profile.slice(k,k+10).map(p=>p[edge]));
        if(Math.min(before,after)<.18||before+after<.85)continue;
        const score=before+after+Math.min(span/16,.65)-Math.abs(slope)*5+(vertical?0:.28);
        if(!best||score>best.score)best={score,at,vertical,slope};
      }
      if(best&&best.score>1.8)break;
    }
    return best||narrowGutter(box,vertical);
  }
  function split(box,depth){
    const row=depth<6&&divider(box,false),column=depth<6&&divider(box,true);
    if(!row&&!column){frames.push(box);return;}
    if(row&&(!column||row.score>=column.score||row.score>=1.8&&row.score+.55>=column.score)){
      const above=(x,y)=>y<row.at+row.slope*(x-(box.l+box.r)/2);
      split({...box,b:row.at,contains:(x,y)=>box.contains(x,y)&&above(x,y)},depth+1);
      split({...box,t:row.at,contains:(x,y)=>box.contains(x,y)&&!above(x,y)},depth+1);
    }else{
      const before=(x,y)=>x<column.at+column.slope*(y-(box.t+box.b)/2);
      const left={...box,r:column.at,contains:(x,y)=>box.contains(x,y)&&before(x,y)};
      const right={...box,l:column.at,contains:(x,y)=>box.contains(x,y)&&!before(x,y)};
      split(rtl?right:left,depth+1);split(rtl?left:right,depth+1);
    }
  }
  split({l:0,t:0,r:w,b:h,contains:()=>true},0);
  return frames;
}
function captions({data,w,h,cssScale,rtl=false,vertical=false}){
  if(vertical)cssScale=155/w;
  const n=w*h,lum=new Uint8Array(n),ink=new Uint8Array(n),stack=new Int32Array(n);
  for(let i=0;i<n;i++){
    const p=i*4,v=(data[p]*77+data[p+1]*150+data[p+2]*29)>>8;
    lum[i]=v;ink[i]=v<142?1:v>163?2:0;
  }
  const frames=vertical?[{l:0,t:0,r:w,b:h}]:comicFrames(lum,w,h,rtl);
  const labels=new Int32Array(n),regions=[null];
  const glyphs=[],offsets=[-1,1,-w,w,-w-1,-w+1,w-1,w+1];
  for(let i=0;i<n;i++){
    const color=ink[i];if(!color)continue;
    const label=color===2?regions.length:0;
    let top=1,l=w,r=0,t=h,b=0,count=0;
    stack[0]=i;ink[i]=0;
    while(top){
      const k=stack[--top],x=k%w,y=k/w|0;
      if(label)labels[k]=label;
      count++;l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
      for(let j=0;j<(label?4:8);j++){
        if((x===0||x===w-1)&&Math.abs((k+offsets[j])%w-x)>1)continue;
        const a=k+offsets[j];if(ink[a]===color){ink[a]=0;stack[top++]=a;}
      }
    }
    const s=b-t+1,width=r-l+1;
    if(label){
      const size=s*width;
      regions.push(width>=24&&s>=18&&size>=1000&&size<n*.42&&count>size*.33?{l,r,t,b,count,rows:[],aligned:[]}:null);
    }
    if(s<4||s>52||s*cssScale>14||width<2||width>s*2.7||count<6||count<s*width*.12||count>s*width*.96)continue;
    glyphs.push({density:count/(s*width),l,r,t,b,s,color,y:(t+b)/2});
  }
  // Associate dark letters with the connected paper around them, not the holes inside them.
  for(const g of glyphs){
    if(g.color!==1)continue;
    const votes=new Map();
    function vote(i){
      const id=labels[i];
      if(regions[id])votes.set(id,(votes.get(id)||0)+1);
    }
    for(let x=g.l;x<=g.r;x+=2){vote((g.t-1)*w+x);vote((g.b+1)*w+x);}
    for(let y=g.t;y<=g.b;y+=2){vote(y*w+g.l-1);vote(y*w+g.r+1);}
    let best=2;
    for(const [id,count] of votes)if(count>best){best=count;g.id=id;}
  }
  // Grow words into lines using baseline, polarity, and letter height.
  glyphs.sort((a,b)=>a.l-b.l);
  const rows=[],open=[];
  for(const g of glyphs){
    let best=null,score=Infinity;
    for(let i=open.length-1;i>=0;i--){
      const line=open[i],dx=g.l-line.r,dy=Math.abs(g.y-line.y);
      if(dx>line.s*1.25){open.splice(i,1);continue;}
      if(g.id&&line.id&&g.id!==line.id||g.color!==line.color||dx< -line.s*.25||dy>line.s*.37||g.s<line.s*.57||g.s>line.s*1.65)continue;
      if(dy+dx*.2<score){best=line;score=dy+dx*.2;}
    }
    if(!best){const row={...g,num:1};rows.push(row);open.push(row);continue;}
    best.id||=g.id;
    best.t=Math.min(best.t,g.t);best.b=Math.max(best.b,g.b);best.r=Math.max(best.r,g.r);
    best.num++;best.y+=(g.y-best.y)/best.num;best.s+=(g.s-best.s)/best.num;
  }
  const lines=rows.filter(a=>a.num>=3&&a.r-a.l>a.s*1.32||a.id&&a.num>=2&&a.r-a.l>a.s).sort((a,b)=>a.t-b.t);
  const blocks=[];
  for(const line of lines){
    let best=null,score=Infinity;
    for(const a of blocks){
      const gap=line.t-a.b,s=Math.max(line.s,a.s);
      if(a.id&&line.id&&a.id!==line.id||gap< -s*.28||gap>s*1.38||line.color!==a.color||line.s/a.s<.6||line.s/a.s>1.6)continue;
      const overlap=Math.min(line.r,a.r)-Math.max(line.l,a.l);
      if(overlap<Math.min(line.r-line.l,a.r-a.l)*.3)continue;
      const dist=Math.abs(line.l+line.r-a.l-a.r)*.25+gap;
      if(dist<score){best=a;score=dist;}
    }
    if(!best){blocks.push({...line,lines:1});continue;}
    best.l=Math.min(best.l,line.l);best.r=Math.max(best.r,line.r);
    best.b=line.b;best.num+=line.num;best.lines++;
  }
  // A regular background around the glyphs distinguishes captions from hatching.
  const text=blocks.filter(a=>{
    let total=0,light=0,dark=0;
    const margin=Math.ceil(a.s*.5);
    for(let y=Math.max(0,a.t-margin);y<=Math.min(h-1,a.b+margin);y+=2){
      for(let x=Math.max(0,a.l-margin);x<=Math.min(w-1,a.r+margin);x+=2){
        const p=4*(y*w+x),v=(data[p]+2*data[p+1]+data[p+2])/4;
        total++;if(v>220)light++;else if(v<46)dark++;
      }
    }
    return (a.color===1?light:dark)>total*.59;
  });
  const merged=[];
  for(const a of text){
    const match=merged.find(b=>a.color===b.color&&!(a.id&&b.id&&a.id!==b.id)&&(
      (a.id&&a.id===b.id&&a.t-b.b<Math.max(a.s,b.s)*3.5&&
       Math.abs(a.l+a.r-b.l-b.r)<Math.max(a.r-a.l,b.r-b.l)*.88)||
      a.t-b.b<Math.max(a.s,b.s)*2.9&&
      a.t>=b.b-a.s*.3&&Math.abs(a.l+a.r-b.l-b.r)<Math.max(a.s,b.s)*4.5&&
      Math.min(a.r,b.r)-Math.max(a.l,b.l)>.45*Math.min(a.r-a.l,b.r-b.l)));
    if(!match){merged.push(a);continue;}
    match.l=Math.min(match.l,a.l);match.r=Math.max(match.r,a.r);
    match.b=a.b;match.lines+=a.lines;match.num+=a.num;match.s=Math.max(match.s,a.s);
  }
  function consistent(a){
    let uniform=0,blank=0,n=0;
    for(let y=a.t;y<=a.b;y++){
      let row=0;
      for(let x=a.l;x<=a.r;x++){
        const v=lum[y*w+x];
        if(a.color===1?v>=235:v<=30)uniform++;
        if(a.color===1?v<150:v>164)row++;
        n++;
      }
      if(row<=(a.r-a.l)*.03)blank++;
    }
    return uniform/n>.48&&(a.lines===1||blank>=a.lines-1);
  }
  // A bounded balloon can contain disconnected words or several paragraphs.
  // Collect its letters before ordering panels so line fragments cannot interleave.
  const balloons=[],claimed=new Set();
  for(const g of glyphs)if(g.id)regions[g.id].rows.push(g);
  for(const line of rows)if(line.id)regions[line.id].aligned.push(line);
  for(let id=1;id<regions.length;id++){
    const r=regions[id];if(!r||r.rows.length<3)continue;
    const rw=r.r-r.l+1,rh=r.b-r.t+1;
    if(r.count<rw*rh*.45||rw>w*.58||rh>h*.55||rw>rh*5)continue;
    const sizes=r.rows.map(g=>g.s).sort((a,b)=>a-b);
    const s=sizes[Math.floor(sizes.length*.60)];
    if(s*cssScale>11||rw<s*1.95||rh<s*1.45)continue;
    const letters=r.rows.filter(g=>g.s>=s*.52&&g.s<=s*1.6).sort((a,b)=>a.t-b.t);
    const parts=[];
    for(const g of letters){
      let part=parts.find(p=>g.t-p.b<s*2.35&&Math.max(g.l-p.r,p.l-g.r)<s*1.05);
      if(!part){part={l:g.l,r:g.r,t:g.t,b:g.b,color:1,id,s,num:0,lines:1};parts.push(part);}
      part.num++;part.l=Math.min(part.l,g.l);part.r=Math.max(part.r,g.r);
      part.t=Math.min(part.t,g.t);part.b=Math.max(part.b,g.b);
    }
    for(let i=parts.length-1;i>0;i--){
      const a=parts[i],b=parts.slice(0,i).find(b=>Math.max(a.l-b.r,b.l-a.r)<s*1.05&&Math.max(a.t-b.b,b.t-a.b)<s*2.35);
      if(b){
        b.num+=a.num;b.l=Math.min(a.l,b.l);b.r=Math.max(a.r,b.r);b.t=Math.min(a.t,b.t);b.b=Math.max(a.b,b.b);
        parts.splice(i,1);
      }
    }
    for(const a of parts){
      const width=a.r-a.l+1,height=a.b-a.t+1;
      const aligned=r.aligned.filter(line=>line.num>=3&&line.b>=a.t&&line.t<=a.b&&line.r>=a.l&&line.l<=a.r&&line.s>s*.65&&line.s<s*1.45);
      if(!aligned.length||height>2.6*s&&aligned.length<2||rw>width*5||rh>Math.max(height*7,s*28))continue;
      if(a.num<r.rows.length*.15||Math.abs(a.t+a.b-r.t-r.b)>rh*.68&&a.num<18)continue;
      if(a.num<3||width<s*1.25||a.num*s*s<width*height*.115||!consistent(a))continue;
      if(Math.abs(a.l+a.r-r.l-r.r)>rw*.59&&a.num<8)continue;
      if(a.num<6&&height>s*3.8)continue;
      balloons.push(a);claimed.add(id);
    }
  }
  // Connected letters can form a single ink component. For small, closed
  // balloons inspect horizontal ink runs between their white margins as well.
  for(let id=1;id<regions.length;id++){
    const r=regions[id];if(!r)continue;
    const rw=r.r-r.l+1,rh=r.b-r.t+1;
    if(rw<40||rh<40||rw>w*(vertical?.91:.42)||rh>h*(vertical?.72:.42)||r.count<rw*rh*.48||rw/rh>3.5||rh/rw>3.8)continue;
    if(r.l===0||r.r===w-1||r.t===0||r.b===h-1)continue;
    const bands=[];
    for(let y=r.t;y<=r.b;y++){
      let left=r.l,right=r.r;
      const base=y*w;
      while(left<right&&labels[base+left]!==id)left++;
      while(left<right&&labels[base+right]!==id)right--;
      let l=w,last=-1,strokes=0,ink=0;
      for(let x=left+1;x<right;x++){
        if(lum[base+x]>145)continue;
        if(last!==x-1)strokes++;
        l=Math.min(l,x);last=x;ink++;
      }
      if(ink<3||last-l<5)continue;
      let band=bands.at(-1);
      if(!band||y-band.b>2){band={l,r:last,t:y,b:y,ink:0,strokes:0};bands.push(band);}
      band.l=Math.min(l,band.l);band.r=Math.max(last,band.r);band.b=y;
      band.strokes=Math.max(band.strokes,strokes);band.ink+=ink;
    }
    const runs=bands.filter(b=>b.b-b.t>=4&&b.strokes>=4&&b.t>r.t+rh*.045&&b.b<r.b-rh*.045);
    if(!runs.length||runs.length>9)continue;
    const heights=runs.map(b=>b.b-b.t+1).sort((a,b)=>a-b);
    const s=heights[heights.length>>1];
    if(s*cssScale>11||s<6||s>48||heights[0]<s*.52||heights.at(-1)>s*1.65)continue;
    const l=Math.min(...runs.map(b=>b.l)),right=Math.max(...runs.map(b=>b.r)),t=runs[0].t,b=runs.at(-1).b;
    if(Math.abs(l+right-r.l-r.r)>rw*.24||Math.abs(t+b-r.t-r.b)>rh*.35||
      right-l<rw*.28||right-l>rw*.98||b-t>rh*.9||right-l<s*1.55)continue;
    if(runs.some((row,j)=>row.ink<(row.r-row.l)*s*.085||row.ink>(row.r-row.l)*s*.64||
        (j&&row.t-runs[j-1].b>s*2.7)))continue;
    if(runs.length===1&&(runs[0].strokes<5||r.rows.length<2))continue;
    const existing=balloons.filter(a=>a.id===id);
    if(existing.length>1&&existing.some(a=>Math.abs(a.l+a.r-l-right)>rw*.42))continue;
    for(const a of existing)balloons.splice(balloons.indexOf(a),1);
    balloons.push({id,l,r:right,t,b,s,num:r.rows.length,projected:true});claimed.add(id);
  }
  const detected=balloons.concat(merged.filter(a=>{
    if(claimed.has(a.id)&&balloons.some(b=>a.id===b.id&&Math.max(a.t-b.b,b.t-a.b)<a.s&&Math.max(a.l-b.r,b.l-a.r)<a.s))return false;
    const region=regions[a.id],width=a.r-a.l,height=a.b-a.t;
    const balloon=region&&region.r-region.l<Math.max(width*4.5,a.s*10)&&region.b-region.t<Math.max(height*7,a.s*24)&&
      region.count>(region.r-region.l)*(region.b-region.t)*.5;
    if(a.s*cssScale>11||!consistent(a)||a.num*a.s*a.s<width*height*.13)return false;
    if(!balloon){
      const aligned=lines.filter(g=>g.num>=4&&g.t>=a.t&&g.b<=a.b&&g.l>=a.l&&g.r<=a.r&&g.s>=a.s*.77&&g.s<=a.s*1.34);
      if(aligned.length<2&&(!region||a.num<12)||a.num*a.s*a.s>width*height*2.7)return false;
    }
    return balloon?a.num>=3&&width>=a.s*1.35:
      a.num>=7&&width>=a.s*2.2&&a.lines>=2&&height>=a.s*1.7&&a.num*a.s*a.s>width*height*.16;
  })).filter(a=>{
    const region=regions[a.id];
    if(!region)return true;
    const glyphs=region.rows.filter(g=>g.l>=a.l&&g.r<=a.r&&g.t>=a.t&&g.b<=a.b);
    if(a.projected)return (region.count>(region.r-region.l)*(region.b-region.t)*.61&&a.s>=7&&a.num>=2&&a.r-a.l>a.s*1.6)||region.aligned.some(g=>g.num>=3)||region.rows.length>=7&&region.aligned.filter(g=>g.num>=2).length>=2&&a.s<24;
    if(region.rows.length<3||a.s>27&&region.rows.length<9)return false;
    if(region.rows.length>35&&a.s>13&&a.num<18&&a.num<region.rows.length*.3&&region.r-region.l>(a.r-a.l)*2.8)return false;
    if(!glyphs.length)return false;
    const dense=glyphs.filter(g=>g.density>.58&&Math.abs(g.s-(g.r-g.l+1))<=1).length;
    const regular=glyphs.filter(g=>Math.abs(g.s-a.s)<a.s*.26).length;
    if(dense>glyphs.length*.48||regular<glyphs.length*.46&&a.num<18&&region.rows.length>a.num*1.6&&a.s<21)return false;
    if(a.num<=4&&(regular<3||region.rows.length<=3)&&a.s<20)return false;
    if(a.s>23&&a.num<=8&&regular<glyphs.length*.55)return false;
    return true;
  })
    .map(a=>({x:(a.l+a.r)/2,y:(a.t+a.b)/2,w:a.r-a.l+2.6*a.s,h:a.b-a.t+2.3*a.s,s:a.s,id:a.id,frame:frames.findIndex(f=>a.l+a.r>=2*f.l&&a.l+a.r<2*f.r&&a.t+a.b>=2*f.t&&a.t+a.b<2*f.b)}));
  // Recover short lines in jagged balloons and disconnected lobes that
  // didn't pass the paragraph-density test. Require aligned letters and
  // a clear margin instead of relaxing the filters on the artwork.
  for(let id=1;id<regions.length;id++){
    const r=regions[id];if(!r||r.rows.length<3||r.aligned.length<1)continue;
    const rw=r.r-r.l+1,rh=r.b-r.t+1;
    if(rw>w*(vertical?.86:.5)||rh>h*.65||r.count<rw*rh*.33)continue;
    const available=r.aligned.filter(g=>g.num>=2&&g.s>=6&&g.s*cssScale<=11&&g.r-g.l>g.s*1.35&&
      !detected.some(b=>Math.abs(g.y-b.y)<b.h*.54&&Math.abs(g.l+g.r-2*b.x)<b.w*1.06)).sort((a,b)=>a.t-b.t);
    const parts=[];
    for(const g of available){
      let a=parts.find(b=>g.t-b.b<g.s*2.7&&g.t>b.b-g.s*.3&&Math.abs(g.l+g.r-b.l-b.r)<g.s*4&&Math.abs(g.s-b.s)<g.s*.45);
      if(!a){a={...g,lines:1};parts.push(a);continue;}
      a.b=g.b;a.l=Math.min(a.l,g.l);a.r=Math.max(a.r,g.r);a.num+=g.num;a.lines++;
    }
    for(const a of parts){
      const x=(a.l+a.r)/2,y=(a.t+a.b)/2,s=a.s;
      const width=a.r-a.l,height=a.b-a.t;
      if(a.num<6||width<rw*.21||width<s*1.7||!consistent(a))continue;
      if(a.lines===1&&(a.num<5||r.count<rw*rh*.58||Math.abs(x*2-r.l-r.r)>rw*.23||Math.abs(y*2-r.t-r.b)>rh*.35))continue;
      if(r.rows.filter(g=>g.t>=a.t&&g.b<=a.b&&g.l>=a.l&&g.r<=a.r&&g.density<.75).length<a.num*.6)continue;
      if(detected.some(b=>Math.abs(x-b.x)<(width+b.w)*.42&&Math.abs(y-b.y)<(height+b.h)*.5))continue;
      detected.push({x,y,w:width+2.6*s,h:height+2.3*s,s,id,frame:frames.findIndex(f=>x>=f.l&&x<f.r&&y>=f.t&&y<f.b)});
    }
  }
  // Join paragraphs only within the same enclosure. A narrow neck between
  // stacked lobes indicates two balloons, even if the paper is connected.
  detected.sort((a,b)=>a.y-b.y);
  for(let i=0;i<detected.length;i++){
    const a=detected[i];if(!a.id)continue;
    for(let j=i+1;j<detected.length;j++){
      const b=detected[j],s=Math.max(a.s,b.s);
      if(a.id!==b.id||a.frame!==b.frame||Math.abs(a.x-b.x)>.28*Math.max(a.w,b.w))continue;
      if(b.y-a.y>(a.h+b.h)/2+2.6*s)continue;
      const r=regions[a.id];
      let neck=false;
      for(let y=Math.ceil(a.y+a.h/2-s);y<b.y-b.h/2+s;y++){
        let span=0;
        for(let x=r.l;x<=r.r;x++)if(labels[y*w+x]===a.id)span++;
        if(span<(r.r-r.l)*.35){neck=true;break;}
      }
      if(neck)continue;
      const left=Math.min(a.x-a.w/2,b.x-b.w/2),right=Math.max(a.x+a.w/2,b.x+b.w/2);
      const top=Math.min(a.y-a.h/2,b.y-b.h/2),bottom=Math.max(a.y+a.h/2,b.y+b.h/2);
      Object.assign(a,{x:(left+right)/2,y:(top+bottom)/2,w:right-left,h:bottom-top});
      detected.splice(j--,1);
    }
  }
  // Page edges or an open sky can connect two text areas to the same white
  // region. Stable line centres are a better guide than the paper boundary.
  const columns=[];
  for(const g of lines){
    if(g.num<4||g.s*cssScale>11||g.r-g.l<g.s*1.95||(!g.id&&!consistent({...g,lines:1})))continue;
    const cx=(g.l+g.r)/2;
    const col=columns.find(c=>c.color===g.color&&g.t-c.b>=-g.s*.22&&g.t-c.b<g.s*1.7&&
        Math.abs(g.s-c.s)<c.s*.4&&Math.abs(cx-c.cx)<g.s*1.1);
    if(!col){columns.push({...g,cx,lines:1});continue;}
    col.l=Math.min(col.l,g.l);col.r=Math.max(col.r,g.r);col.b=g.b;
    col.num+=g.num;col.lines++;
  }
  const reliable=columns.filter(c=>c.lines>=2&&c.num>=10&&c.s>=6&&c.num*c.s*c.s>(c.r-c.l)*(c.b-c.t)*.21);
  for(const a of detected.slice()){
    const cols=reliable.filter(c=>Math.abs(c.cx-a.x)<a.w/2&&Math.abs(c.t+c.b-2*a.y)<a.h);
    if(cols.length<2||Math.max(...cols.map(c=>c.cx))-Math.min(...cols.map(c=>c.cx))<Math.max(a.s*3,a.w*.22))continue;
    if(cols.some(c=>cols.some(b=>c!==b&&Math.abs(c.cx-b.cx)<2*a.s)))continue;
    detected.splice(detected.indexOf(a),1);
    for(const c of cols){
      const x=c.cx,y=(c.t+c.b)/2;
      if(detected.some(b=>Math.abs(b.x-x)<b.w*.44&&Math.abs(b.y-y)<b.h*.44))continue;
      detected.push({...a,x,y,w:c.r-c.l+c.s*2.5,h:c.b-c.t+c.s*2.4,s:c.s});
    }
  }
  if(vertical)for(const c of reliable){
    const x=c.cx,y=(c.t+c.b)/2;
    if(c.s<w*.012||c.num<12||detected.some(b=>Math.abs(b.x-x)<b.w*.56&&Math.abs(b.y-y)<b.h*.58))continue;
    detected.push({x,y,w:c.r-c.l+c.s*2.5,h:c.b-c.t+c.s*2.4,s:c.s,id:c.id,frame:0});
  }
  // Two connected balloons can share a white background. Find a sustained
  // shift in the alignment of the printed lines, not just a shorter last line.
  for(let i=detected.length-1;i>=0;i--){
    const a=detected[i],r=regions[a.id];
    if(!r||a.h<a.s*4.3||a.w<a.s*5)continue;
    const rows=r.aligned.filter(g=>g.num>=2&&g.s>=a.s*.61&&g.s<=a.s*1.6&&
      Math.abs(g.y-a.y)<a.h/2&&Math.abs(g.l+g.r-2*a.x)<a.w&&g.r-g.l>a.s*1.25)
      .sort((p,q)=>p.l+p.r-q.l-q.r);
    if(rows.length<4)continue;
    for(let j=2;j<=rows.length-2;j++){
      const group=arr=>{
        const l=Math.min(...arr.map(b=>b.l)),right=Math.max(...arr.map(b=>b.r));
        const top=Math.min(...arr.map(b=>b.t)),bottom=Math.max(...arr.map(b=>b.b));
        return {...a,x:(l+right)/2,y:(top+bottom)/2,w:right-l+a.s*2.35,h:bottom-top+a.s*2.1};
      };
      const first=group(rows.slice(0,j)),second=group(rows.slice(j));
      if(second.x-first.x<Math.max(a.w*.265,a.s*2.25))continue;
      if(rows.some((b,k)=>Math.abs((b.l+b.r)/2-(k<j?first:second).x)>a.w*.14))continue;
      if(Math.min(first.h,second.h)<3.7*a.s)continue;
      if(second.x-first.x<(first.w+second.w)/2-2*a.s&&Math.abs(first.y-second.y)<(first.h+second.h)/2-1.85*a.s)continue;
      if(Math.min(first.y-first.h/2,second.y-second.h/2)>a.y-a.h/2+a.s*1.6||
        Math.max(first.y+first.h/2,second.y+second.h/2)<a.y+a.h/2-a.s*1.6)continue;
      detected.splice(i,1,first,second);break;
    }
  }
  return captionOrder(detected,frames,regions,rtl,vertical);
}
// The text centre can be lower in a long speech even when its first line
// precedes a short reply. Use the same entry point when paging the strip.
function captionOrder(detected,frames,regions,rtl,vertical){
  const firstLine=a=>a.y-Math.max(0,a.h/2-1.6*a.s);
  const ordered=[];
  if(vertical){
    for(const a of detected.sort((a,b)=>firstLine(a)-firstLine(b)||a.x-b.x)){
      if(ordered.some(b=>Math.abs(a.x-b.x)<Math.max(a.w,b.w)*.42&&Math.abs(a.y-b.y)<Math.max(a.h,b.h)*.43))continue;
      a.readY=firstLine(a);ordered.push(a);
    }
    return ordered;
  }
  // Evaluate the tilted cuts again after splitting a connected bubble.
  for(const a of detected){
    const i=frames.findIndex(f=>f.contains(a.x,a.y));
    if(i>=0)a.frame=i;
  }
  // A bubble crossing a panel border belongs to the panel where it starts.
  for(const a of detected){
    const r=regions[a.id];
    if(!r||r.r-r.l>a.w*3.6||r.b-r.t>a.h*5)continue;
    for(const b of detected){
      if(a.id===b.id&&b.y>a.y&&b.y-a.y<a.h+b.h&&Math.abs(a.x-b.x)<Math.max(a.w,b.w))b.frame=a.frame;
    }
  }
  const extent=a=>{
    const region=regions[a.id];
    const pad=Math.min(a.h*.68,a.s*3.5);
    if(!region||region.b-region.t>a.h*5||region.r-region.l>a.w*3)return [a.y-a.h/2,a.y+a.h/2];
    return [Math.max(a.y-a.h/2-pad,region.t),Math.min(a.y+a.h/2+pad,region.b)];
  };
  function sameRow(a,b){
    if(Math.abs(a.x-b.x)<Math.min(a.w,b.w)*.55)return false;
    const [at,ab]=extent(a),[bt,bb]=extent(b);
    const overlap=Math.min(ab,bb)-Math.max(at,bt);
    return overlap>Math.min(ab-at,bb-bt)*.32||Math.abs(firstLine(a)-firstLine(b))<Math.min(a.s,b.s)*1.3;
  }
  // A full-width row can be found as two local cuts, one per column.
  // Reconcile aligned cuts before traversing the columns of the grid.
  const panelOrder=frames.map((_,i)=>i);
  const slack=Math.max(4,Math.round(Math.max(...frames.map(f=>f.b))*.012));
  const cuts=frames.map(f=>f.b).filter(y=>frames.every(f=>f.b<=y+slack||f.t>=y-slack));
  const rowOf=i=>cuts.filter(y=>y<=frames[i].t+slack).length;
  panelOrder.sort((i,j)=>rowOf(i)-rowOf(j));
  for(const i of panelOrder){
    const pending=detected.filter(a=>a.frame===i).sort((a,b)=>firstLine(a)-firstLine(b));
    while(pending.length){
      const first=pending[0];
      // Pick a single entry at a time: its next connected lobe may have
      // priority over the rest of the row, but never over another panel.
      const band=pending.filter(a=>a===first||sameRow(first,a));
      const prev=ordered.at(-1);
      const connected=prev?.id&&prev.frame===i?pending.find(b=>b.id===prev.id&&
        Math.abs(prev.x-b.x)<(prev.w+b.w)*.85&&Math.abs(prev.y-b.y)<(prev.h+b.h)*1.25):null;
      const a=connected||band.sort((a,b)=>(a.x-b.x)*(rtl?-1:1))[0];
      pending.splice(pending.indexOf(a),1);
      if(!ordered.some(b=>b.frame===a.frame&&Math.abs(a.x-b.x)<Math.max(a.w,b.w)*.46&&Math.abs(a.y-b.y)<Math.max(a.h,b.h)*.48))ordered.push(a);
    }
  }
  return ordered;
}
self.onmessage=({data})=>self.postMessage(captions(data));
