// 灰盒模擬：市長災難班次退化策略驗證
// 模型：8 街區座標（與遊戲同佈局中心），貓速度 300px/s（衝刺），
// 危機生成間隔遞減、倒數、連鎖、飢餓失控、吵/蹭/餵三招。
const DIST = {
  housing:[300,400], vault:[900,400], arena:[1500,400], nest:[2100,400],
  market:[300,1200], station:[900,1200], nightmarket:[1500,1200], harbor:[2100,1200],
};
const CHAIN = {vault:null,market:'nightmarket',nightmarket:'market',station:'housing',
  arena:'vault',housing:'station',harbor:'market',nest:null};
const IDS = Object.keys(DIST);
function mulberry(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

function run(seed, strategy){
  const rnd = mulberry(seed);
  let t=0, happy=60, cans=3, hunger=70, left=0, resolved=0, exploded=0;
  let pos=[900,595], crises=[], nextSpawn=2, busyUntil=0, lose=false;
  const dt=0.25;
  while(t<90 && !lose){
    t+=dt;
    hunger-=dt*1.5; // ~87s 餓到底，不偷吃必失控一次
    if(hunger<=0){ // 失控衝去偷吃 3 秒
      busyUntil=Math.max(busyUntil,t+3); hunger=55; happy-=2;
    }
    if(t>=nextSpawn){
      const id=IDS[Math.floor(rnd()*8)];
      if(!crises.some(c=>c.id===id))
        crises.push({id,deadline:t+(t<35?11+rnd()*3:9+rnd()*3),sev:1+Math.floor(rnd()*3)});
      nextSpawn=t+Math.max(3.0,5-t*0.022);
    }
    // 危機爆發
    for(const c of [...crises]) if(t>=c.deadline){
      crises=crises.filter(x=>x!==c); exploded++; left+=2+c.sev;
      happy-= c.id==="vault"?16:11;
      const ch=CHAIN[c.id];
      if(ch && !crises.some(x=>x.id===ch))
        crises.push({id:ch,deadline:t+(t<35?11+rnd()*3:9+rnd()*3),sev:2,chain:true});
    }
    if(happy<=0){lose=true;break}
    if(t<busyUntil || !crises.length) continue;
    // 策略選目標
    let target=null, method='rub';
    if(strategy==='idle'){ continue; }
    else if(strategy==='random'){
      target=crises[Math.floor(rnd()*crises.length)];
      method=['rub','shout','feed'][Math.floor(rnd()*3)];
    }else if(strategy==='nearest'){
      target=[...crises].sort((a,b)=>dist(pos,DIST[a.id])-dist(pos,DIST[b.id]))[0];
    }else if(strategy==='shout-spam'){
      target=[...crises].sort((a,b)=>a.deadline-b.deadline)[0]; method='shout';
    }else if(strategy==='boom-spam'){
      target=[...crises].sort((a,b)=>a.deadline-b.deadline)[0]; method='boom';
    }else if(strategy==='read'){
      // 讀局勢：嚴重度+連鎖價值+急迫性，除以移動時間；飢餓低先偷吃
      if(hunger<28 && cans>0){ cans--; hunger=70; happy-=2; busyUntil=t+1; continue; }
      const score=c=>{
        const travel=dist(pos,DIST[c.id])/460;
        const slack=c.deadline-t-travel;
        if(slack<0.5) return -999; // 救不到的放生
        return (c.sev*3+(CHAIN[c.id]?4:0)+(c.id==='vault'?8:0)) / (travel+1)
             + (slack<5?6:0);
      };
      target=[...crises].sort((a,b)=>score(b)-score(a))[0];
      if(score(target)<=-999) continue; // 全救不到就等新危機（不亂跑）
      // 選招：急用吵、罐多用餵、平常用蹭
      const travel=dist(pos,DIST[target.id])/460;
      const slack=target.deadline-t-travel;
      method = (crises.length>=4 && happy>45 && slack<4) ? 'boom' : slack<3 ? 'shout' : (cans>=4 && crises.length>=3 ? 'feed' : 'rub');
    }
    if(!target) continue;
    const travel=dist(pos,DIST[target.id])/460;
    const channel = method==='rub'?2.5:method==='shout'?0.4:method==='boom'?0.3:0.8;
    if(t+travel+channel>target.deadline && strategy!=='read'){
      // 退化策略照樣跑過去撲空
      busyUntil=t+travel+channel; pos=DIST[target.id]; continue;
    }
    busyUntil=t+travel+channel; pos=DIST[target.id];
    crises=crises.filter(x=>x!==target); resolved++;
    if(method==='rub'){happy+=5;cans+=1}
    else if(method==='shout'){happy-=3}
    else if(method==='boom'){happy-=12;left+=3;
      if(rnd()<0.35){const ch=CHAIN[target.id];const nb=crises.find(x=>x.id===ch);
        if(nb){crises=crises.filter(x=>x!==nb);exploded++;happy-=11;left+=3}}}
    else { if(cans>=2){cans-=2;happy+=4}else{happy+=1} }
    happy=Math.min(100,happy);
  }
  return {win:!lose&&happy>=50, happy:Math.round(happy), resolved, exploded, left};
}
const N=400;
for(const s of ['idle','random','nearest','shout-spam','boom-spam','read']){
  let wins=0,h=0,r=0,e=0;
  for(let i=0;i<N;i++){const o=run(1000+i*7,s);wins+=o.win;h+=o.happy;r+=o.resolved;e+=o.exploded}
  console.log(`${s.padEnd(11)} 勝 ${wins}/${N} (${Math.round(wins/N*100)}%) 平均幸福 ${Math.round(h/N)} 解危機 ${(r/N).toFixed(1)} 爆發 ${(e/N).toFixed(1)}`);
}
