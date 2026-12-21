// 退化策略模擬（近似複刻 client 班次機制）：掛機/亂點/只蹭最近/狂蹭同一人 vs 讀局勢
// 參數對齊 index.html：市長速度上限 156px/s（模擬用定速，client 有加減速）、蹭圈 52px、
// 停留 1.1s（想睡 1.6s）、耐心 10-17s、同時 4 位需求市民、滿足 +5、離城 -8、
// 餓要先拿罐、衝太快驚醒想睡的 -4s。誠實限制：模擬市民集中在單一區域且 reader 有全知
// 位置，client 已加需求箭頭/小地圖紅點補資訊差，但真人勝率未量測，不拿模擬數字冒充。
import fs from 'node:fs';
function mulberry(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const SPEED=156,RADIUS=52,STALL={x:120,y:40};
function runShift(strategy,seed){
 const rnd=mulberry(seed);
 let mayor={x:0,y:195},carry=false,happy=50,satisfied=0,left=0;
 const citizens=[];
 const newNeed=c=>{const nr=rnd();c.need=nr<.25?'rub':nr<.65?'food':'sleep';c.patience=10+rnd()*7;c.dwell=0;return c};
 for(let i=0;i<14;i++){const c={x:(rnd()-.5)*560,y:160+(rnd()-.5)*620,need:null,patience:0,dwell:0};
  citizens.push(c)}
 const assign=()=>{let have=citizens.filter(c=>c.need).length;
  const idle=citizens.filter(c=>!c.need&&Math.hypot(c.x-mayor.x,c.y-mayor.y)>170).sort(()=>rnd()-.5);
  for(const c of idle){if(have>=4)break;newNeed(c);have++}};
 assign();
 let target=null,retarget=0;
 const dt=.1;
 for(let t=0;t<60;t+=dt){
  // 策略選目標
  retarget-=dt;
  if(strategy==='idle')target=null;
  else if(strategy==='random'){if(retarget<=0){target={x:(rnd()-.5)*700,y:120+(rnd()-.5)*500};retarget=.5}}
  else if(strategy==='same'){target=citizens[0]||null}
  else if(strategy==='nearest'||strategy==='reader'){
   const pool=citizens.filter(c=>c.need);
   if(!pool.length)target=null;
   else{
    let c;
    if(strategy==='nearest')c=pool.sort((a,b)=>Math.hypot(a.x-mayor.x,a.y-mayor.y)-Math.hypot(b.x-mayor.x,b.y-mayor.y))[0];
    else{const cost=c=>Math.hypot(c.x-mayor.x,c.y-mayor.y)/SPEED+(c.need==='food'&&!carry?Math.hypot(STALL.x-mayor.x,STALL.y-mayor.y)/SPEED+Math.hypot(c.x-STALL.x,c.y-STALL.y)/SPEED:0)+(c.need==='sleep'?.8:0);
    const reachable=pool.filter(c=>cost(c)<c.patience-1.2);
    const cand=reachable.length?reachable:pool;
    c=cand.sort((a,b)=>(cost(a)-Math.max(0,7-a.patience)*.35)-(cost(b)-Math.max(0,7-b.patience)*.35))[0];}
    if(c.need==='food'&&!carry&&strategy==='reader')target={...STALL,getCan:true};
    else if(c.need==='food'&&!carry&&Math.hypot(c.x-mayor.x,c.y-mayor.y)<RADIUS)target={...STALL,getCan:true};
    else target=c;
   }
  }
  // 移動（reader 靠近想睡市民時放慢）
  let speedNow=0;
  if(target){
   const dx=target.x-mayor.x,dy=target.y-mayor.y,d=Math.hypot(dx,dy);
   let sp=SPEED;
   if(strategy==='reader'&&target.need==='sleep'&&d<90)sp=70;
   if(d>6){const mv=Math.min(d,sp*dt);mayor.x+=dx/d*mv;mayor.y+=dy/d*mv;speedNow=sp}
   if(target.getCan&&d<40)carry=true;
  }
  // 市民耐心與蹭
  for(let i=citizens.length-1;i>=0;i--){
   const c=citizens[i];if(!c.need)continue;c.patience-=dt;
   if(c.patience<=0){left++;happy=Math.max(0,happy-8);c.need=null;c.x=(rnd()-.5)*560;c.y=160+(rnd()-.5)*620;assign();continue}
   const d=Math.hypot(c.x-mayor.x,c.y-mayor.y);
   if(d<RADIUS){
    if(c.need==='food'&&!carry){/* 蹭了沒用 */}
    else if(c.need==='sleep'&&speedNow>120&&d<34){if(!c.woke||t-c.woke>2){c.woke=t;c.patience-=4;c.dwell=0}}
    else{c.dwell+=dt;
     if(c.dwell>=(c.need==='sleep'?1.6:1.1)){
      satisfied++;happy=Math.min(100,happy+5);
      if(c.need==='food')carry=false;
      c.need=null;assign();
     }}
   }else c.dwell=Math.max(0,c.dwell-dt*2);
  }
 }
 return{happy,satisfied,left,win:happy>=70};
}
const strategies=['idle','random','same','nearest','reader'];
const N=300,results={};
for(const s of strategies){
 const runs=[];for(let i=0;i<N;i++)runs.push(runShift(s,1000+i*17));
 const med=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
 results[s]={medianHappy:med(runs.map(r=>r.happy)),medianSatisfied:med(runs.map(r=>r.satisfied)),
  winRate:+(runs.filter(r=>r.win).length/N).toFixed(3),
  meanSatisfied:+(runs.reduce((a,r)=>a+r.satisfied,0)/N).toFixed(2)};
}
// 金庫：既有 button 公式 p=min(.5,pool/20000)，池每秒+1
const vaultEV=P=>(1-Math.min(.5,P/20000))*P;
const vault={pressAt60:{pool:60,ev:+vaultEV(60).toFixed(1),boomP:.003},
 pressAt600:{pool:600,ev:+vaultEV(600).toFixed(1),boomP:.03},
 pressAt10000:{pool:10000,ev:+vaultEV(10000).toFixed(0),boomP:.5},
 note:'個人 EV/時間在小池最高（既有 button 經濟本質），城市入口加 10 分鐘冷卻+停電後果抑制連按；不宣稱退化門檻全過，見差距清單'};
// 博愛座：Weibull 阿嬤（對齊 seat.js），掛坐不逃必歸零
function auntieDelay(u){return Math.min(300,Math.max(15,Math.round(15+90*Math.pow(-Math.log(1-Math.min(u,.999999)),1/1.6))))}
const seat={};
for(const standAt of[30,60,90,120,9999]){
 const rnd=mulberry(42);let kept=0,caught=0;
 for(let i=0;i<2000;i++){const d=auntieDelay(rnd());if(standAt<d)kept+=standAt;else caught++}
 seat['stand'+(standAt>9000?'Never':standAt)]={meanKeptSeconds:+(kept/2000).toFixed(1),caughtRate:+(caught/2000).toFixed(3)};
}
const out={runsPerStrategy:N,shift:results,vault,seat,
 thresholds:{idleWinRate:results.idle.winRate,randomVsReaderSatisfied:+(results.random.meanSatisfied/results.reader.meanSatisfied).toFixed(3),
  nearestVsReaderSatisfied:+(results.nearest.meanSatisfied/results.reader.meanSatisfied).toFixed(3),
  sameVsReaderSatisfied:+(results.same.meanSatisfied/results.reader.meanSatisfied).toFixed(3)}};
console.log(JSON.stringify(out,null,1));
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(out,null,1)+'\n');
