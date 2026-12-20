async function checkBuiltins(json){
  const queue=JSON.parse(json),results=[];
  async function check(){
    while(queue.length){
      const item=queue.shift(),known=new Set(item.known);
      try{
        const source=sources.find(s=>s.name===item.s);
        if(!source)continue;
        const chapters=await source.chapters(item);
        const labels=[];
        for(const c of chapters){
          const key=c.n==null||c.n===''?'id:'+c.id:'chapter:'+String(c.v||'').replace(',','.')+'|'+String(c.n).replace(',','.');
          if(c.id&&!known.has(key)){labels.push(c.label);known.add(key);}
        }
        results.push({title:item.title,labels,source:item.s,id:item.id});
      }catch{results.push({title:item.title,labels:[],source:item.s,id:item.id,failed:true});}
    }
  }
  await Promise.all([check(),check()]);App.finishChecks(JSON.stringify(results));
}
