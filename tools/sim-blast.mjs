// 貓城 greybox sim:蓄力引爆+市民作息+經濟鏈+設施門+M6連打演化+M7甩尾+M8輕點拆彈
// M9:生存判定(人口>=7且街區>=3,空城下台,幸福上限跟人口/街區連動,pop<=3持續判負)
// +三動詞生態(霧只能輕點拆/裝甲輕點或爆尾拆甲/護殼+紙飛機群只能甩尾/坦克蓄滿大爆或爆尾
// /群聚蓄力爆,大招也清不掉動詞門危機)+經濟(完美連鎖才產罐,營運費局數遞增+富人附加+
// 囤積費,工程維護停擺,不蓋設施後期漏怪更痛)+評級拆帳(rankScore排除稅/大招,門檻乘
// scoreMul,chain加分封頂,SS品質門收緊)。分數公式與 index.html blast()/release()/doSwipe() 對齊。
// M9.1:評級改逐局par表S_PAR(審者實機6局S0/6=門檻矯枉過正,按實機rankScore分布下修);
// sim人因同步對齊實機bot:爆瞄準噪聲96x72/決策+蓄力延遲0.42s/輕點噪聲44(舊版bot最優
// 模型S19%但實機0%,分布對不上);combo窗1.92=實機1.5+決策延遲0.42(sim冷卻含延遲)。
// M10:行為變化破查表(霧凝實爆/霧散點+風向漂移、裝甲過熱爆裂甲/冷甲點拆、護殼裂出
// 群聚碎片要爆收、氣球俯衝要推煞車)+人口慣性(耐心/想家+遷移速率上限,legacyPop
// 旗標同種子A/B量CV)+核彈降頻(收緊+跨局冷卻2局,目標<=0.35/局,legacyNuke A/B)
// +經濟技巧壓力(完美5殺+5罐/感謝金/囤積稅>110課6%/富人附加>100課20%/修復物價
// 計價/新手營運費半價)+SS校準(par x1.22+品質門微放寬,目標top bot SS 5-12%)。
// 查表bot=類型固定動詞不看狀態;讀行為bot=看相位/過熱/俯衝/碎片選動詞,同噪聲同熱預算。
// M11:核彈預測觸發(幸福斜率/漏怪密集/人口危急+輸入防刷+冷卻1局+耐心/想家救援)
// +回城放寬(資格/想家速率/消退-0.12/回城1.25s,returnTest新舊對照pop5->>=9)
// +護殼碎片獨立type shard(爆收/點甩只推)+氣球爆風護盾(只有正中心才炸死,其餘吹開-2)
// +幸福崩盤窗(3秒暴跌>=25且<40,sim以漏怪傷害減半近似慢動作,crashAB無聲速死對照)
// +相位隨機化(每隻週期/偏移/凝實或過熱時長隨機,背板bot用M10固定週期預測對照)
// +輕點硬門(霧爆只打散+緩速、甩只推、大招清不掉,霧散必須輕點收,noTap須明顯劣)。
// 空間重建(2026-12-22):8街區(市場權重4/22保物價壓力)+勝門檻存活>=5/8+happyCap7.5/區
// +稅基2.5/區+建築遮擋(後排危機22%/前排8%被擋,爆有效半徑7折)+公園/車站/焗米窩功能。
// M12:殼片連鎖(爆收連鎖60px)+落速38+判定r18(legacyShard A/B)+自然經濟sev新公式
// (pr-1.30)*0.15上限0.16+幸福<55微壓+跨局人口延續(末人口+2下限12,legacyEco A/B)。
function rng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
const W=390,H=560,DW=W/4; // 空間重建4欄
const CIT_R=0.45; // 空間獨立審:市民爆傷半徑與index逐字同步(舊index0.62/sim0.50/策略0.62不一致)
const gyOf=(di,R)=>di<4?250+R()*140:430+R()*82; // 空間獨立審:危機落點地面y分排(後排街區地面高/前排低,對齊index proj:後排約210-390/前排408-512)
const citBandY=tgt=>tgt<4?378:522; // 市民活動帶y分排(對齊index:後排356-402/前排518-552),舊sim市民固定底欄434-464=脫節根因
const FAC_COST=25,REPAIR_COST=15;
const WIN_POP=7,WIN_DIST=5;
const ultProof=c=>['balloon','plane','ghost'].includes(c.type)||((c.type==='armor'||c.type==='wall')&&!c.cracked); // M11霧大招也清不掉,輕點硬門
// M11相位隨機化:每隻週期/偏移/凝實(或過熱)時長生成時隨機,背固定週期失效,讀畫面狀態(透明度/橘光漸變)才行
const ghostSolid=c=>((c.age+(c.phOff||0))%(c.phPeriod||2.6))<(c.solidDur||0.95);
const armorHot=c=>!c.cracked&&((c.age+(c.phOff||0))%(c.phPeriod||4.2))>=(c.phPeriod||4.2)-(c.hotDur||1.8);
function phaseOf(R,type){ // M11每隻相位參數隨機(外審收窄範圍保可讀)
  if(type==='ghost'){const p=2.0+R()*1.3;return{phPeriod:p,phOff:R()*p,solidDur:0.8+R()*0.35};}
  if(type==='armor'){const p=3.3+R()*2.0;return{phPeriod:p,phOff:R()*p,hotDur:1.5+R()*0.7};}
  return{};}
const S_PAR=[1580,1290,1260,1260,980,1090,980,950]; // 活城市重校:密度/鏡頭後rankScore下移 // M11逐局par重校(霧輕點硬門後後段rankScore下移,SS稀有可達),與index.html逐字同步
function rankOf(r,sessionN,legend=0){
  const sThr=S_PAR[Math.min(7,sessionN-1)]*(1+0.10*legend)*(r.scoreMul||1);
  const qS=r.leaks+r.citHit<=26&&r.pop>=9;
  const qSS=r.leaks+r.citHit<=16&&r.left<=4&&r.citHit<=9&&r.pop>=11; // M10 SS品質門微放寬
  if(!r.win)return r.rankScore>=sThr*0.45?'B':r.rankScore>=sThr*0.22?'C':'D';
  return r.rankScore>=sThr*1.22&&qSS&&r.bossKill>0?'SS' // M10 SS門par x1.4->x1.22(目標top bot 5-12%)
    :r.rankScore>=sThr&&qS?'S'
    :r.rankScore>=sThr*0.72?'A':r.rankScore>=sThr*0.45?'B':r.rankScore>=sThr*0.22?'C':'D';
}
const clampCam=x=>Math.max(420,Math.min(1980,x));
function run(strategy,seed,opts={}){
  const R=rng(seed);let t=0,happy=opts.startHappy??100,score=0,cleared=0,hitCit=0,blasts=0,perfect=0,caps=opts.caps||0;
  let crises=[],taxScore=0,ultScore=0,ult=0,frenzyT=0,scoreMul=1,fees=0,bossKill=0;
  const sessionN=opts.sessionN||1,duration=sessionN<=1?90:sessionN===2?75:60;
  const weatherId=opts.weather||(sessionN===3?(seed%2?'storm':'fog'):sessionN===4?'festival':'sun');
  const carry=opts.carry||null;
  const districtHp=carry?[...carry.hp,...Array(8-carry.hp.length).fill(100)].slice(0,8):Array(8).fill(100);
  const prosperity=carry?[...carry.pros,...Array(8-carry.pros.length).fill(0)].slice(0,8):Array(8).fill(0);
  const repairing=districtHp.map(h=>h<70);
  const projectsActive=opts.projectsActive||opts.projects||[];
  let revenge=carry&&carry.grudge&&carry.grudge.length?{at:16+R()*8,state:'wait',t:0}:null;
  let nukeUsed=false,revengeSmashed=0,revengeStopped=0,chaosFired=[],emptyT=0,emptyLose=false;
  const leakTimes=[];
  const facilities=opts.facilities?[...opts.facilities,...Array(8-opts.facilities.length).fill(null)].slice(0,8):Array(8).fill(null);
  const citizens=[];
  for(let i=0;i<14;i++){const home=[0,0,5,4,0,5,3,4,6,4,3,0,7,4][i];
   citizens.push({x:30+R()*(W-60),y:citBandY(home)+(R()-.5)*36,home,job:[2,1,3,4,2,1,3,3,2,4,6,5,3,6][i],
    gone:false,injured:0,jit:(R()-.5)*46,jitY:(R()-.5)*36,patience:0,homeT:0,patMul:0.7+((i*37)%60)/100});}
  if(opts.startPop!==undefined)citizens.forEach((c,i)=>{if(i>=opts.startPop){c.gone=true;c.homeT=opts.startHomeT||0;}}); // M11 returnTest起始人口/M12跨局缺員homeT0.55
  const props=[0,1,2].map(i=>({type:'oil',x:50+i*(W-100)/2+(R()-.5)*30,y:H-260-R()*150,r:15,alive:true,respawn:0}));
  props.push({type:'water',x:60+R()*(W-120),y:H-330,r:17,alive:true,respawn:0});
  props.push({type:'elec',x:60+R()*(W-120),y:H-400,r:15,alive:true,respawn:0});
  let spawnT=0,cool=0,chain=0,heat=0,chaos=0,taxT=0,fireT=0,leftCount=0,lastBlast=-9;
  let swipes=0,swipeKills=0,comboTail=0,leaks=0,taps=0,defuse=0,cracked=0;const leakTypes={};
  let migCd=0,retCd=0,windDir=1,windT=6,balloonCrash=0,diveSave=0,popMin=14;
  let camWX=1200,camJumpCd=0;const fires=[];let firesLit=0,firesOut=0; // 活城市鏡頭視野1020單位+火災連鎖建模
  let balloonHit=0,balloonPush=0,crashT=0,crashCd=0,crashWindows=0,returns=0,dispersed=0,lastActionT=-9,nukeTrigT=-1,happyAtNuke=-1,returnGraceT=0;
  const happyHist=[]; // M11幸福斜率/崩盤偵測(4.5秒窗)
  let boss=null,boss2=null,bossSpawned=false,questCaps=0;
  const dt=0.1;
  const priceMul=opts.skills&&opts.skills.includes('e2')?0.65:1;
  let stock=55,produced=0,consumed=0,exportT=0,unseenLeaks=0,heldUnseen=0; // 大改生產-消費迴圈+冤死歸零(sim同步index公式)
  const stockFactor=()=>Math.max(0.90,Math.min(1.22,1+(45-stock)*0.0045));
  const price=()=>(1+(100-districtHp[2])*0.018*priceMul*(1-0.05*prosperity[2])*((repairing[2]&&districtHp[2]<70)?0.55:1))*stockFactor();
  const pop=()=>citizens.filter(c=>!c.gone).length;
  const aliveDist=()=>districtHp.filter(h=>h>0).length;
  const happyCap=()=>Math.min(25+75*pop()/14,40+7.5*aliveDist());
  function scheduleTarget(c,hour){
    if(c.gone)return -1;
    if(c.injured>0)return facilities.includes('hosp')?facilities.indexOf('hosp'):c.home;
    if(hour>=22||hour<6)return c.home;
    if(hour>=17&&hour<22){const m=(c.home+c.job)%5;return m===0?2:m===3?6:m===4?5:3;}
    if(hour>=7&&hour<17)return c.job;
    return 2;
  }
  while(t<duration&&happy>0&&!emptyLose){
    t+=dt;spawnT-=dt;cool-=dt;heat=Math.max(0,heat-dt*(districtHp[7]>0?0.55:0.30)); // 焗米窩過熱衰減
    // M11幸福歷史:斜率(預測核彈)+3秒暴跌(崩盤窗)+無聲速死量測
    happyHist.push({t,happy});while(happyHist.length&&t-happyHist[0].t>4.5)happyHist.shift();
    const hOld=happyHist[0],slope=(happy-hOld.happy)/Math.max(1,t-hOld.t);
    const drop3=Math.max(...happyHist.filter(h=>t-h.t<=3).map(h=>h.happy))-happy;
    crashCd-=dt;if(crashT>0)crashT-=dt;
    if(!opts.legacyCrash&&crashCd<=0&&t>8&&drop3>=23&&happy<42&&happy>0){crashT=3;crashCd=24;crashWindows++;} // M11崩盤慢動作窗(sim傷害減半近似)
    const dmgMul=crashT>0?0.5:1;
    if(frenzyT>0)frenzyT-=dt;
    if(opts.greed&&scoreMul===1&&t>duration*2/3)scoreMul=1.5; // 貪吃市長升級:分數+50%門檻同步x1.5
    if(opts.persuade&&questCaps<2&&t>duration*(questCaps+1)/3){questCaps++;caps+=8;} // 委託獎勵近似(實機3委託)
    const hour=(16+t/15)%24;
    {const PROD_MUL=[0.7,0.7,1.5,1.1,1.4,0.9,0.6,0.5];let prod=0;
     for(const c of citizens){if(c.gone||c.injured>0)continue;
      const tgt=scheduleTarget(c,hour);
      const working=tgt===c.job&&(hour>=7&&hour<17||c.job===3||c.job===2);
      if(working&&districtHp[c.job]>0)prod+=0.19*PROD_MUL[c.job]*(0.25+0.75*districtHp[c.job]/100)*(1+0.08*prosperity[c.job]);}
     const cons=pop()*(hour>=22||hour<6?0.05:hour>=17?0.135:0.115);
     const before=stock;stock=Math.max(0,Math.min(120,stock+(prod-cons)*dt));
     produced+=prod*dt;consumed+=Math.min(cons*dt,before+prod*dt);
     if(stock<=8)happy-=dt*0.55;
     if(stock>=92&&districtHp[4]>0){exportT+=dt;if(exportT>=5){exportT=0;stock-=10;caps+=3;}}else exportT=0;}
    const wavePh=t%12,waveMul=wavePh<5?0.76:wavePh<9?1.55:1;
    if(spawnT<=0&&t<duration-4){
      const sessMul=sessionN>=8?Math.max(0.82,0.84-(opts.legend||0)*0.01):[1.05,1,0.96,0.92,0.88,0.84,0.82][Math.min(6,sessionN-1)];
      spawnT=Math.max(0.38,(1.38-(t/duration)*0.62)*waveMul*sessMul);
      const fr=t/duration,roll=R();let type='normal';
      if(sessionN>=4&&fr>0.3&&roll<0.06)type='meteor';
      else if(sessionN>=3&&fr>0.22&&roll<0.24)type='ghost';
      else if(sessionN>=2&&fr>0.18&&roll<0.32)type='armor';
      else if(sessionN>=5&&fr>0.2&&roll<0.38)type='wall';
      else if(sessionN>=5&&fr>0.16&&roll<0.43){ // 紙飛機群橫排
        const dir=R()<.5?1:-1,y0=90+R()*(H*0.42);
        for(let i=0;i<3;i++)crises.push({x:dir>0?-30-i*54:W+30+i*54,y:y0+((i%2)?16:-10),
          vy:16+R()*8,vx:dir*(48+R()*16),hp:1,r:15,type:'plane',age:0,baseVy:20});
        type=null;
      }
      else{const kind=R();
        if(t>12&&kind<0.14)type='balloon';else if(t>8&&kind<0.3)type='fast';
        else if(fr>0.28&&kind<0.48)type='tank';else if(fr>0.4&&kind<0.58)type='split';}
      if(type){
        const wind=weatherId==='storm'?18:weatherId==='wind'?26:0;
        const SPAWN_W=[3,3,4,3,3,2,2,2];
        const nearD=[],farD=[];for(let i=0;i<8;i++)(Math.abs((i%4)*600+300-camWX)<750?nearD:farD).push(i);
        const farUrgent=crises.some(c=>!c.dead&&c.gy!==undefined&&c.gy-c.y<200&&Math.abs(c.x-camWX/2400*W)>120);
        const pool=(farD.length&&!farUrgent&&R()<0.12)?farD:(nearD.length?nearD:[0,1,2,3,4,5,6,7]); // 82%近鏡頭/18%遠方
        let di=pool[0],rr=R()*pool.reduce((a,i)=>a+SPAWN_W[i],0);
        for(const i of pool){rr-=SPAWN_W[i];if(rr<=0){di=i;break;}}
        const rich=prosperity.map((v,i)=>v>=4&&Math.abs((i%4)*600+300-camWX)<750?i:-1).filter(i=>i>=0); // 繁榮只准近區
        if(rich.length&&R()<0.16*rich.length)di=rich[Math.floor(R()*rich.length)];
        const isFar=Math.abs((di%4)*600+300-camWX)>=750;
        if(isFar&&['fast','meteor','ghost'].includes(type))type='fire'; // 遠方只放慢速型
        let sx=(di%4)*DW+14+R()*(DW-28);const gy=gyOf(di,R);
        crises.push({x:sx,y:isFar?-430:-34,gy,far:isFar,
          vy:(type==='fast'?118:type==='meteor'?148:type==='tank'?36:type==='armor'?42:type==='ghost'?38:type==='balloon'?40:type==='wall'?44:55)
            *(0.85+R()*0.3)*(weatherId==='fog'?0.88:1)*(sessionN>=6?1+0.03*(sessionN-5)+(opts.legend||0)*0.02:1)*(projectsActive.includes('lighthouse')?0.93:1)*((gy+34)/530), // 落地等時(同index fallScale)
          vx:(R()-.5)*22+wind*0.4,
          hp:type==='tank'?3:type==='armor'||type==='wall'?2:1,dive:false,diveAt:R()<0.25?2.2+R()*4.5:999,
          r:type==='tank'?27:type==='armor'?20:type==='wall'?21:type==='balloon'?16:17,type,age:0,di,occ:R()<(di<4?0.16:0.05),...phaseOf(R,type)}); // 建築遮擋
        if(type==='normal'&&fr>0.15&&R()<(sessionN<=1?0.20:sessionN===2?0.35:sessionN<=4?0.42:0.52))
          for(let i=0;i<2;i++)crises.push({x:Math.max(24,Math.min(W-24,sx+(R()-.5)*84)),y:-24-(i+1)*34,gy:gyOf(di,R),
            vy:55*((gy+34)/530),vx:(R()-.5)*24,hp:1,r:17,type:'cluster',age:0,di,occ:R()<(di<4?0.16:0.05)});}}
    for(const at of(sessionN>=3?[duration*0.34,duration*0.66]:[duration*0.45])){
      if(t>=at&&!chaosFired.includes(at)){chaosFired.push(at);
        let pool=['fish','rat','hungry',...(sessionN>=2?['blackout','parade']:[]),
          ...(sessionN>=3?['quake','balloonFest']:[]),...(sessionN>=4?['meteor']:[]),...(sessionN>=6?['typhoon']:[])];
        if(sessionN>=2){const newest=sessionN>=6?['typhoon']:sessionN>=4?['meteor']:sessionN===3?['quake','balloonFest']:['blackout','parade'];
          const slot=sessionN===2?chaosFired.length===1:chaosFired.length===2;
          if(slot)pool=pool.filter(k=>newest.includes(k));}
        const kind=pool[Math.floor(R()*pool.length)];
        if(kind==='parade')happy=Math.min(happyCap(),happy+5);
        else if(kind==='quake'){const di=Math.floor(R()*8);districtHp[di]=Math.max(0,districtHp[di]-8);}
        else if(kind==='balloonFest')for(let i=0;i<4;i++){const di=[3,6,2,7][i];crises.push({x:50+i*90,y:-30-i*44,gy:gyOf(di,R),vy:40,vx:0,hp:1,r:16,type:'balloon',age:0,di,dive:false,diveAt:R()<0.25?2.2+R()*4.5:999});}
        else if(kind==='meteor')for(let i=0;i<5;i++){const di=Math.floor(R()*8),gy=gyOf(di,R);crises.push({x:(di%4)*DW+20+R()*(DW-40),y:-30-i*52,gy,vy:148*((gy+34)/530),vx:0,hp:1,r:15,type:'meteor',age:0,di,occ:R()<0.15});}
        else if(kind==='rat')for(let i=0;i<4;i++)crises.push({x:DW+40,y:-30-i*30,gy:gyOf(1,R),vy:96,vx:0,hp:1,r:14,type:'rat',age:0,di:1});
        else if(kind==='fish')for(let i=0;i<5;i++){const di=Math.floor(R()*8);crises.push({x:40+R()*(W-80),y:-30-i*36,gy:gyOf(di,R),vy:86,vx:0,hp:1,r:16,type:'fish',age:0,di});}
        else if(kind==='hungry')happy=Math.max(1,happy-3);
        else if(kind==='typhoon')for(const c of crises)c.vx+=55;}}
    districtHp.forEach((hp,di)=>{if(repairing[di]&&hp>0&&hp<70)districtHp[di]=Math.min(70,hp+dt*0.55);});
    if(revenge&&revenge.state==='wait'&&t>=revenge.at){revenge.state='charge';revenge.t=0;}
    else if(revenge&&revenge.state==='charge'){revenge.t+=dt;
      if(opts.persuade&&revenge.t>1){revenge.state='done';revengeStopped++;caps+=5;}
      else if(revenge.t>=5){revenge.state='done';revengeSmashed++;
        districtHp[2]=Math.max(0,districtHp[2]-18);}}
    // Boss(與實機同:duration-14生成,雙核護盾減傷,暴走弱點窗)
    if(t>duration-14&&!bossSpawned){bossSpawned=true;
      boss={x:W/2,y:-50,vy:34,r:44,hp:6+Math.max(0,sessionN-4)+(opts.legend||0),dead:false,enraged:false};
      if(sessionN>=7)boss2={x:W/2-92,y:-90,vy:30,r:34,hp:5+(opts.legend||0),dead:false};}
    if(boss&&!boss.dead){boss.y+=boss.vy*dt;boss.x+=Math.sin(t*1.3)*22*dt;
      if(boss.y>H-130){boss.dead=true;happy-=30*dmgMul;let panic=3;for(const p of citizens)if(panic>0&&!p.gone){if(opts.legacyPop){p.gone=true;leftCount++;}else p.patience=1;panic--;}districtHp[1]=Math.max(0,districtHp[1]-35);}}
    if(boss2&&!boss2.dead){boss2.y+=boss2.vy*dt;boss2.x+=Math.sin(t*1.7+2)*26*dt;
      if(boss2.y>H-130){boss2.dead=true;happy-=22*dmgMul;districtHp[4]=Math.max(0,districtHp[4]-28);}}
    while(leakTimes.length&&t-leakTimes[0]>=12)leakTimes.shift();
    // M11核彈預測觸發:幸福低且快速下跌/6秒漏怪密集/人口危急,不等幸福<5才來;
    // 跨局冷卻1局(外審防刷:預測觸發需最近8秒有輸入,掛機放怪刷不出);緊急出口穿冷卻
    const leak6=leakTimes.filter(x=>t-x<6).length;
    const emergency=(happy<6&&slope<-3)||(pop()<=5&&happy<9&&t>12)
      ||(happy<4&&t>12&&t-lastActionT<8); // M11審修緩降+冷卻緊急出口(需輸入)
    const predictive=t>15&&t-lastActionT<3&&((happy<9&&slope<-3.0)||(leak6>=5&&happy<11)
      ||(happy<=15&&slope<-8)||(leak6>=6&&happy<=15&&slope<-6) // M11審修陡跌提前預測
      ||(pop()<=6&&happy<13&&t>20)||happy<6||(leakTimes.length>=8&&happy<9));
    const nukeTrig=opts.legacyNuke?(t>15&&(happy<20||(leakTimes.length>=4&&happy<32)))
      :(emergency||(predictive&&!(opts.nukeCd>0)));
    if(happy>0&&!nukeUsed&&opts.persuade&&nukeTrig){
      nukeUsed=true;nukeTrigT=t;happyAtNuke=Math.round(happy);returnGraceT=6;let n=0; // M11審修核彈回城寬限
      for(const p of citizens){p.patience*=0.5;if(p.gone)p.homeT=Math.min(1,p.homeT+0.5);} // M11空城救援窗:耐心減半+想家暴增
      for(const c of crises){
        if((c.type==='armor'||c.type==='wall')&&!c.cracked){c.cracked=true;c.hp=1;cracked++;continue;}
        if(!ultProof(c)){c.dead=1;n++;}}
      crises=crises.filter(c=>!c.dead);happy=Math.min(happyCap(),happy+12);
      score+=n*15;ultScore+=n*15;chaos=0;
      if(boss&&!boss.dead){boss.hp-=3;if(boss.hp<=0){boss.dead=true;bossKill++;score+=500;caps+=20;}}}
    // 大招:完美集滿3格,技巧策略清屏(清不掉動詞門危機)
    if(opts.persuade&&ult>=3&&crises.filter(c=>!ultProof(c)).length>=5){
      ult=0;let n=0;
      for(const c of crises)if(!ultProof(c)){c.dead=1;n++;}
      crises=crises.filter(c=>!c.dead);score+=n*15;ultScore+=n*15;chaos=0;}
    windT-=dt;if(windT<=0){windT=6;windDir*=-1;} // M10風向每6秒翻
    for(const c of crises){c.age+=dt;
      if(Math.abs(c.x-camWX/2400*W)<138)c.seenT=(c.seenT||0)+dt; // 冤死歸零:看見滿0.8秒才准落地
      c.seen=(c.seenT||0)>=0.6;
      if(c.baseVy===undefined)c.baseVy=Math.max(30,c.vy);
      if(c.type==='ghost')c.vx+=(windDir*42-c.vx)*Math.min(1,dt*1.6); // M10霧隨風飄
      if(c.type==='balloon'&&!c.dive&&c.age>c.diveAt&&c.y>110){c.dive=true;c.baseVy=92;} // M10俯衝
      c.vy+=(c.baseVy-c.vy)*Math.min(1,dt*0.9);
      if(c.slowT>0)c.slowT-=dt; // M11爆打散緩速50%兩秒(外審控場)
      if(c.shieldT>0)c.shieldT-=dt; // M11審修氣球護盾冷卻
      c.x+=c.vx*dt;c.y+=c.vy*(c.slowT>0?0.5:1)*dt;
      c.held=false;
      if(!c.seen&&!['plane','balloon','fish','rat'].includes(c.type)&&c.gy!==undefined&&c.y>c.gy-240){
        c.y=c.gy-240;c.held=true;if(!c.heldCounted){c.heldCounted=true;heldUnseen++;}} // 畫面外懸停,不冤死
      if(c.type==='plane'){if((c.vx>0&&c.x>W+40)||(c.vx<0&&c.x<-40)){
        if(!c.seen&&(c.loops||0)<2){c.loops=(c.loops||0)+1;c.vx*=-1;c.x=Math.max(20,Math.min(W-20,c.x));}
        else{c.dead=1;leaks++;if(!c.seen)unseenLeaks++;leakTypes.plane=(leakTypes.plane||0)+1;chain=0;happy-=6*dmgMul;}}}
      else if(c.x<16){c.x=16;c.vx=Math.abs(c.vx);}else if(c.x>W-16){c.x=W-16;c.vx=-Math.abs(c.vx);}}
    {const heldN=crises.filter(c=>c.held&&!c.dead).length;if(heldN)happy-=Math.min(2.2,heldN*0.85)*dt;} // 懸停壓城(sim同步)
    crises=crises.filter(c=>!c.dead);
    for(const p of citizens){
      if(p.injured>0)p.injured-=dt*(facilities.includes('hosp')?2.2:1);
      const tgt=scheduleTarget(p,hour);
      if(tgt<0){p.x+=(p.x<W/2?-1:1)*46*dt;continue;}
      const tx=(tgt%4)*DW+DW/2+p.jit,ty=citBandY(tgt)+p.jitY;
      p.x+=Math.sign(tx-p.x)*Math.min(Math.abs(tx-p.x),34*dt);
      p.y+=Math.sign(ty-p.y)*Math.min(Math.abs(ty-p.y),26*dt);
      for(const c of crises)if(c.gy!==undefined&&Math.abs(c.x-p.x)<58&&c.gy-c.y<280&&c.gy-c.y>0)
        p.x+=(p.x<c.x?-1:1)*110*dt; // 空間獨立審:落點掩護建模(同index低空早逃,蓄力散開在sim以策略避市民近似)
    }
    const pr=price();popMin=Math.min(popMin,pop());
    if(opts.legacyPop){ // M9舊制:每人獨立擲骰,人口二元擺盪(A/B對照)
      if(pr>1.45||happy<32||districtHp[0]<=0){
        for(const p of citizens)if(!p.gone&&R()<dt*0.09*Math.max(0.2,pr-1.2)){p.gone=true;leftCount++;}
      }else if(pr<1.35&&happy>40){
        for(const p of citizens)if(p.gone&&R()<dt*(0.08+(14-pop())*0.025)){p.gone=false;p.x=R()<.5?4:W-4;}
      }
    }else{ // M10人口慣性:耐心/想家累積+遷移速率上限(離1/2.2s,回1/1.6s)
      migCd-=dt;retCd-=dt;if(returnGraceT>0)returnGraceT-=dt;
      const sev=opts.legacyEco?Math.min(0.22,(pr>1.45?(pr-1.2)*0.10:0)+(happy<32?0.05:0)+(districtHp[0]<=0?0.04:0))
        :Math.min(0.16,Math.max(0,(pr-1.45)*0.15)+(happy<32?0.035:happy<55?0.01:0)+(districtHp[0]<=0?0.04:0)); // M12自然經濟sev(與index逐字同公式)
      for(const p of citizens){
        if(!p.gone){const sevNet=opts.legacyEco?(sev>0?sev*p.patMul:-0.25):(sev-0.025>0?(sev-0.025)*p.patMul:(sev-0.025)*8); // M12平衡點淨消退
          p.patience=Math.max(0,Math.min(1,p.patience+dt*sevNet));
          if(p.patience>=1&&migCd<=0){migCd=2.2;p.patience=0;p.gone=true;leftCount++;}}
        else{const canReturn=opts.legacyReturn?(pr<1.35&&happy>40):((pr<1.45&&happy>26)||returnGraceT>0); // M11回城資格放寬+M11審修核彈寬限
          p.homeT=Math.max(0,Math.min(1,p.homeT+(canReturn?dt*(0.26+(14-pop())*0.03)*p.patMul*(districtHp[5]>0?1.35:0.7):-dt*(opts.legacyReturn?0.2:0.12)))); // 車站回城速率
          if(p.homeT>=1&&retCd<=0){retCd=opts.legacyReturn?1.6:1.25;p.homeT=0;p.patience=0;p.gone=false;returns++;p.x=R()<.5?4:W-4;}}}
    }
    happy-=(pr-1)*0.32*dt; // 物價螺旋降壓(活城市連打證據:物價2.6拖垮)
    if(facilities.includes('lamp')&&hour>=17&&hour<23)happy+=0.45*dt;
    if(projectsActive.includes('wheel'))happy+=0.12*dt;
    happy+=(districtHp[6]>0?0.03:-0.12)*dt; // 公園幸福
    if(pop()<=6)happy-=1.1*dt; // 空城衰減
    happy=Math.min(happyCap(),happy);
    if(pop()<=3){emptyT+=dt;if(emptyT>=(sessionN<=2?16:10))emptyLose=true;}
    else emptyT=0;
    for(const f of fires){f.t+=dt;districtHp[f.di]=Math.max(0,districtHp[f.di]-dt*0.55*f.stage);
      happy-=Math.min(dt*0.10*f.stage,dt*0.6); // 火災幸福預算<=6/10秒
      if(f.t>5&&f.stage<3){f.t=0;f.stage++;}
      if(f.t>3&&pop()>8){f.stage--;firesOut++;f.t=0;}} // 市民提水滅火
    for(let i=fires.length-1;i>=0;i--)if(fires[i].stage<=0)fires.splice(i,1);
    taxT+=dt;
    if(taxT>=5){taxT=0;const alive=aliveDist();
      const prosSum=prosperity.reduce((a,b)=>a+b,0);
      const vaultMul=districtHp[1]>0?1:0.5;
      const tax=Math.round((alive*2.5+prosSum)*(pop()/14)*vaultMul*(weatherId==='festival'?1.5:1));
      score+=tax;taxScore+=tax; // 稅只給分,不產罐,rankScore排除
      if(caps>110){const fee=Math.ceil((caps-110)*0.06);caps-=fee;fees+=fee;}} // M10囤積稅>110課6%
    fireT-=dt;
    if(fireT<=0){fireT=2.5;
      facilities.forEach((f,di)=>{if(f!=='fire')return;
        const c=crises.find(c=>!c.dead&&c.type==='normal'&&c.di===di&&c.y>(c.gy??488)-170);
        if(c){c.dead=true;cleared++;score+=6;}});
      crises=crises.filter(c=>!c.dead);}
    for(const p of props)if(!p.alive){p.respawn-=dt;if(p.respawn<=0){p.alive=true;p.x=40+R()*(W-80);}}
    chaos=Math.max(0,chaos-dt*(facilities.includes('police')?0.22:0.05));
    for(const c of crises)if(c.y>=(c.gy??H-72)&&!c.dead){c.dead=1; // 空間獨立審:漏怪=落到街區地面(分排),舊統一H-72
      if(c.type==='balloon'){if(c.dive){balloonCrash++;happy-=4*dmgMul;}else{happy=Math.min(happyCap(),happy+4);caps+=2;}continue;} // M10俯衝摔/平穩獎
      if(c.type==='fish'){happy=Math.min(happyCap(),happy+3);caps+=3;continue;}
      if(c.type==='rat'){caps=Math.max(0,caps-4);continue;}
      chain=0;leaks++;if(!c.seen)unseenLeaks++;leakTypes[c.type]=(leakTypes[c.type]||0)+1;leakTimes.push(t);
      const di=c.di!==undefined?c.di:Math.min(7,Math.floor(c.x/DW));
      const facGap=sessionN>=4?Math.max(0,3-facilities.filter(Boolean).length)*3:0;
      districtHp[di]=Math.max(0,districtHp[di]-((c.type==='tank'?27:c.type==='meteor'?18:c.type==='wall'?24:c.type==='ghost'||c.type==='armor'?20:c.type==='cluster'||c.type==='shard'?18:c.type==='plane'?9:14)+facGap));
      happy-=(c.type==='tank'?22:c.type==='meteor'?6:c.type==='wall'?13:c.type==='ghost'?10:c.type==='armor'?7:c.type==='cluster'||c.type==='shard'?14:c.type==='plane'?5:3.8)*dmgMul; // M11霧漏幸福-10
      if((di===2||di===3)&&['fire','cluster','meteor'].includes(c.type)&&fires.length<6
        &&!fires.some(f=>Math.abs(f.x-c.x)<40)){fires.push({di,x:c.x,stage:1,t:0});firesLit++;}} // 火災連鎖點燃攤位(輕點硬門代價)
    crises=crises.filter(c=>!c.dead);
    if(happy<=0&&crashCd<=0&&t>8&&t<duration&&!opts.legacyCrash){happy=1;crashT=3;crashCd=24;crashWindows++;} // M11最後防線
    if(cool<=0&&crises.length){
      const camX=camWX/2400*W; // 活城市:策略只能打視野內(1020單位=166px+邊緣),遠方要跳鏡頭花時間
      const vis=crises.filter(c=>c.type==='plane'||Math.abs(c.x-camX)<138);
      const farC=crises.filter(c=>!vis.includes(c)&&c.type!=='plane')
        .sort((a,b)=>((a.gy??488)-a.y)-((b.gy??488)-b.y))[0];
      let shot=null;
      camJumpCd-=0.1;
      const visUrgent=vis.some(c=>c.type!=='plane'&&(c.gy??488)-c.y<200);
      if(opts.persuade&&farC&&camJumpCd<=0&&!visUrgent&&((farC.gy??488)-farC.y<230||vis.length===0)){
        camWX=clampCam((farC.di%4)*600+300);cool=0.45;camJumpCd=2.2;lastActionT=t; // 跳鏡頭0.45秒+冷卻防乒乓
      }else if(vis.length||boss||boss2){
        shot=strategy({crises:vis,citizens,t,R,happy,caps,districtHp,facilities,price:pr,sessionN,lastBlast,heat,boss,boss2,nukeUsed,duration});
        if(shot&&shot.x!==undefined)camWX=clampCam(camWX+((shot.x/W*2400)-camWX)*0.35); // 鏡頭跟隨蓄力焦點
      }else cool=0.3;
      if(shot)lastActionT=t; // M11防刷核彈:預測觸發需最近有輸入
      if(shot&&shot.spend){ // M10消耗品(物價計價):貓草幸福+15/維修隊五區+20
        const cost=Math.round((shot.spend==='snack'?30:45)*Math.min(2,pr));
        if(caps>=cost){caps-=cost;fees+=0;
          if(shot.spend==='snack')happy=Math.min(happyCap(),happy+15);
          else for(let i=0;i<8;i++)districtHp[i]=Math.min(100,districtHp[i]+20);}
        cool=0.3;
      }else if(shot&&shot.build){
        const repCost=Math.round(REPAIR_COST*Math.min(2.2,pr)); // M10修復物價計價,早修便宜
        if(shot.build==='repair'&&caps>=repCost&&districtHp[2]<100){
          caps-=repCost;districtHp[2]=Math.min(100,districtHp[2]+55);cool=0.3;}
        else if(shot.build!=='repair'&&caps>=FAC_COST&&!facilities[shot.district]){
          caps-=FAC_COST;facilities[shot.district]=shot.build;cool=0.3;}
        else cool=0.2;
      }else if(shot&&shot.tap){taps++;cool=0.4;heat+=0.12;
        if(heat>1){happy-=8;cool+=2.2;heat=0.4;}
        else{
          const tx=shot.x+(opts.human?(R()-.5)*84:0),ty=shot.y+(opts.human?(R()-.5)*84:0); // M9.1輕點噪聲
          const diveB=crises.find(c=>!c.dead&&c.type==='balloon'&&c.dive&&Math.hypot(c.x-tx,c.y-ty)<56);
          if(diveB){diveB.dive=false;diveB.baseVy=30;diveB.vy=-24;diveSave++;score+=10;}
          const dc=diveB?null:crises.filter(c=>!c.dead&&c.type!=='balloon'&&Math.hypot(c.x-tx,c.y-ty)<50)
            .sort((a,b)=>Math.hypot(a.x-tx,a.y-ty)-Math.hypot(b.x-tx,b.y-ty))[0];
          if(dc){cool=0.7;heat+=0.08;
            if((dc.type==='wall'&&!dc.cracked)||dc.type==='tank'){/* 未裂護殼/坦克點不動,已裂護殼輕點收割 */}
            else if(dc.type==='ghost'&&ghostSolid(dc)){heat+=0.12;cool+=0.4;/* M10凝實輕點穿過+失衡反噬 */}
            else if(dc.type==='armor'&&armorHot(dc)){heat+=0.12;cool+=0.4;/* M10過熱燙手反噬 */}
            else if(dc.type==='cluster'){dc.vy*=-0.4;}else if(dc.type==='shard'){dc.vy*=-0.12;} // M11殼片輕點只推,蓄力爆收
            else if(dc.type==='plane'){dc.vx+=(dc.x<tx?-1:1)*110;}
            else if(dc.type==='armor'&&!dc.cracked){dc.cracked=true;dc.hp=1;cracked++;defuse++;score+=8;}
            else{dc.hp--;defuse++;
              if(dc.hp<=0){dc.dead=1;cleared++;score+=15;chain++;
                if(dc.type==='ghost')for(const o of crises) // M11霧散連鎖:輕點收霧波及鄰近霧散霧(讀行為獎勵)
                  if(!o.dead&&o!==dc&&o.type==='ghost'&&!ghostSolid(o)&&Math.hypot(o.x-dc.x,o.y-dc.y)<76){
                    o.dead=1;cleared++;score+=15;chain++;}}}}
          else{ // 輕點推:俯衝氣球煞車+10,其餘推開(與實機pushR一致)
            for(const c of crises)if(Math.hypot(c.x-tx,c.y-ty)<112){
              if(c.type==='balloon'&&c.dive){c.dive=false;c.baseVy=30;c.vy=-24;diveSave++;score+=10;}
              else{c.vy*=-0.55;c.vx+=(c.x<tx?-1:1)*90;}}}
          crises=crises.filter(c=>!c.dead);}
      }else if(shot&&shot.swipe){
        swipes++;cool=0.65;heat+=0.36;if(heat>1){happy-=8;cool+=2.2;heat=0.4;}
        const combo=t-lastBlast<=2.55;let kills=0,swipeBudget=3; // combo窗=實機1.5+決策延遲1.05 // M9.1 combo窗=實機1.5+決策延遲0.42
        for(const c of [...crises].sort((a,b)=>((b.type==='plane'||b.type==='wall')?1:0)-((a.type==='plane'||a.type==='wall')?1:0))){const px=c.x-shot.x1,py=c.y-shot.y1;
          const dx=shot.x2-shot.x1,dy=shot.y2-shot.y1,len=Math.hypot(dx,dy)||1;
          const proj=Math.max(0,Math.min(len,(px*dx+py*dy)/len));
          const dist=Math.hypot(px-dx/len*proj,py-dy/len*proj);
          if(dist<28+c.r){
            if(c.type==='balloon'){if(c.dive){c.dive=false;c.baseVy=30;c.vy=18;diveSave++;score+=10;}else c.vy*=-0.6;continue;}
            if(c.type==='ghost'){c.vx+=(shot.x2>shot.x1?90:-90);continue;} // M11霧甩尾只推(凝實/霧散皆然),輕點硬門
            if(sessionN<5){c.vx+=(shot.x2>shot.x1?110:-110);c.vy*=-0.45;continue;}
            if(c.type==='wall'&&!c.cracked){c.cracked=true;c.hp=1;cracked++;score+=8;c.vy=Math.min(c.vy,20);
              if(!c.sharded){c.sharded=true;for(let i=0;i<2;i++)crises.push({x:Math.max(24,Math.min(W-24,c.x+(i?46:-46))),y:c.y-8,gy:c.gy,di:c.di,vy:opts.legacyShard?44:38,vx:(i?1:-1)*26,hp:1,r:opts.legacyShard?15:18,type:'shard',age:0,baseVy:opts.legacyShard?44:38,seenT:99,seen:true});} // M11裂殼噴殼片+M12落速38/判定r18
              continue;}
            if(c.type==='armor'&&armorHot(c)){c.vx+=(shot.x2>shot.x1?90:-90);c.vy=Math.min(c.vy,22);continue;} // M10過熱甩不動
            if(c.type==='armor'&&!c.cracked){c.cracked=true;c.hp=1;cracked++;score+=8;c.vy=Math.min(c.vy,24);continue;}
            if(c.type==='cluster'||c.type==='shard'){c.vy=Math.min(c.vy,22);continue;} // M11殼片甩只推
            if(c.type==='tank'){c.vy=Math.min(c.vy,18);
              if(combo){c.hp--;if(c.hp<=0){c.dead=1;kills++;}}
              continue;}
            if(swipeBudget<=0){c.vy=Math.min(c.vy,20);continue;}
            swipeBudget--;c.hp--;c.vy=Math.min(c.vy,26);
            if(c.hp<=0){c.dead=1;kills++;}}}
        cleared+=kills;swipeKills+=kills;
        if(kills>0){score+=Math.round(kills*14*(combo?2:1)*scoreMul);
          if(combo){comboTail++;chain++;}}
        crises=crises.filter(c=>!c.dead);
      }else if(shot){blasts++;lastBlast=t;cool=0.55+shot.r/130+shot.r/150+(opts.human?1.05:0); // M9.1決策+蓄力延遲
        if(opts.human){shot={...shot,x:shot.x+(R()-.5)*230,y:shot.y+(R()-.5)*170};} // M9.1人因瞄準噪聲
        heat+=0.44*(shot.r>130?2.4:shot.r>104?1.5:1)*(opts.skills&&opts.skills.includes('b2')?0.7:1);
        if(heat>1){happy-=8;cool+=2.2;heat=0.4;}
        let kills=0,citHit=0,pushCit=0;
        const damage=(c,dmg,r,cx=shot.x,cy=shot.y)=>{
          if(c.type==='balloon'){ // M11爆風護盾:正中心或蓄滿大爆才炸死,其餘吹開(取消俯衝,代價幸福-2+完美中斷)
            const bd=Math.hypot(c.x-cx,c.y-cy);
            if(opts.legacyBalloon||bd<r*0.30){c.dead=1;balloonHit++;happy-=8;chaos+=2;} // M11只有正中心炸死(實機bot蓄滿誤殺7次證據)
            else if(c.shieldT>0){/* M11審修護盾冷卻不重複扣 */}
            else{c.shieldT=2;c.vx+=(c.x<cx?-170:170);c.vy=-75;c.dive=false;c.baseVy=30;balloonPush++;happy-=2;pushCit++;} // 吹開斷完美但不計炸傷市民
            return;}
          if(c.type==='ghost'){ // M11輕點硬門:爆打凝實霧只打散(轉霧散+緩速+推開),霧散爆穿,收尾必須輕點
            if(ghostSolid(c)){c.phOff=(c.solidDur||0.95)+0.01-c.age;c.slowT=2;c.vy=Math.min(c.vy,10);dispersed++;}
            return;}
          if(c.type==='plane'){c.vx+=(c.x<shot.x?-1:1)*130;return;}
          if(c.type==='armor'&&armorHot(c)){c.cracked=true;c.hp=1;cracked++;score+=12;return;} // M10過熱爆裂甲+12
          if((c.type==='armor'||c.type==='wall')&&!c.cracked)return;
          if(c.type==='tank'&&r<85)return;
          if(c.type==='tank')dmg=Math.max(dmg,2);
          c.hp-=dmg;
          if(c.hp<=0&&!c.dead){c.dead=1;kills++;
            if(c.type==='shard'&&!opts.legacyShard)for(const o of crises) // M12連鎖殼片95px
              if(!o.dead&&o!==c&&o.type==='shard'&&Math.hypot(o.x-c.x,o.y-c.y)<95){o.dead=1;kills++;}
            if(c.type==='meteor')score+=25;
            if(c.type==='split')for(let i=0;i<2;i++)crises.push({x:c.x+(R()-.5)*46,y:c.y-6,gy:c.gy,di:c.di,vy:76,vx:(R()-.5)*70,hp:1,r:13,type:'normal',age:0});}};
        for(const c of crises)if(!c.dead&&Math.hypot(c.x-shot.x,c.y-shot.y)<(c.occ?shot.r*0.7:shot.r)+c.r)damage(c,1,shot.r); // 建築遮擋7折
        // 道具連鎖(油桶/水塔/電塔)與實機同規則
        for(const p of props){if(!p.alive)continue;
          if(Math.hypot(p.x-shot.x,p.y-shot.y)<shot.r+p.r){p.alive=false;
            p.respawn=districtHp[4]>0?9:16;
            if(p.type==='oil')for(const c of [...crises])if(!c.dead&&Math.hypot(c.x-p.x,c.y-p.y)<96+c.r)damage(c,2,96,p.x,p.y);
            if(p.type==='water'){for(const c of crises)if(c.type==='normal'&&!c.dead&&Math.hypot(c.x-p.x,c.y-p.y)<150){c.dead=1;kills++;}
              happy=Math.min(happyCap(),happy+2);}
            if(p.type==='elec')for(const c of [...crises])if(!c.dead&&c.type!=='balloon'&&Math.hypot(c.x-p.x,c.y-p.y)<160)damage(c,1,160,p.x,p.y);}}
        let blastLoss=0;
        for(const p of citizens){if(p.gone)continue;
          const pd=Math.hypot(p.x-shot.x,p.y-shot.y);
          if(pd<shot.r*CIT_R){citHit++;p.injured=6;p.patience=Math.min(1,p.patience+0.34); // M12被炸傷想搬走
            for(const q of citizens)if(q!==p&&!q.gone&&Math.abs(q.x-p.x)<130)q.patience=Math.min(1,q.patience+0.08);
            const hosp=facilities.includes('hosp');
            const loss=Math.min(12-blastLoss,(citHit>2?2:(hosp?3:6))*(opts.skills&&opts.skills.includes('g1')?0.7:1));
            blastLoss+=loss;happy-=loss;chaos+=1;} // 單爆幸福上限12
          else if(pd<shot.r)p.x+=(p.x<shot.x?-1:1)*30;} // 外圈吹飛
        if(shot.r>72)for(const f of fires)if(Math.abs(f.x-shot.x)<shot.r*0.85&&f.stage>0){f.stage--;firesOut++;}
        cleared+=kills;hitCit+=citHit+balloonHit;citHit+=balloonHit;
        if(kills>=3&&citHit+pushCit===0)caps+=kills>=5?5:3; // M10完美連鎖產罐+技巧加成
        if(kills>0&&citHit+pushCit===0){if(kills>=2)chain++;
          if(kills>=3){perfect++;ult=Math.min(3,ult+(projectsActive.includes('statue')&&perfect%2===0?2:1));
            happy=Math.min(happyCap(),happy+3+(opts.skills&&opts.skills.includes('g2')?2:0));
            if(perfect%3===0&&frenzyT<=0)frenzyT=8;}
          score+=Math.round((kills*8+Math.min(chain,10)*6+(kills>=3?45:0))*scoreMul*(frenzyT>0?1.5:1));}
        else chain=0;
        if(chaos>=5){score=Math.max(0,score-80);chaos=Math.max(0,chaos-3);cool+=0.8;}
        // Boss命中
        if(boss&&!boss.dead&&Math.hypot(boss.x-shot.x,boss.y-shot.y)<shot.r+boss.r){
          const shield=boss2&&!boss2.dead;
          const phase=(t%2.4)/2.4,crit=Math.abs(phase-0.5)<(boss.enraged?0.16:0.09);
          boss.hp-=shield?0.3:(crit?3:1);
          if(boss.hp<=0){boss.dead=true;bossKill++;score+=500;caps+=20;happy=Math.min(happyCap(),happy+12);}}
        if(boss2&&!boss2.dead&&Math.hypot(boss2.x-shot.x,boss2.y-shot.y)<shot.r+boss2.r){
          const crit2=Math.abs((t%2.4)/2.4-0.5)<0.09;
          boss2.hp-=crit2?3:1;
          if(boss2.hp<=0){boss2.dead=true;bossKill++;score+=350;caps+=14;happy=Math.min(happyCap(),happy+8);
            if(boss&&!boss.dead){boss.vy+=20;boss.enraged=true;}}}
        crises=crises.filter(c=>!c.dead);
      }else cool=0.2;
    }
  }
  const popEnd=pop(),aliveEnd=aliveDist();
  const win=t>=duration&&happy>0&&popEnd>=WIN_POP&&aliveEnd>=WIN_DIST&&!emptyLose;
  const gratitude=win&&popEnd>=9?popEnd-6:0;caps+=gratitude; // M10市民感謝金(保人口=保收入)
  const nextCarry={hp:districtHp.map(h=>h<=0?40:h<60?Math.round(h+25):Math.min(100,Math.round(h+10))),
    pros:districtHp.map((h,i)=>h>=90?Math.min(5,prosperity[i]+1):h<=0?Math.max(0,prosperity[i]-1):prosperity[i]),
    pop:Math.max(12,Math.min(14,popEnd+2)), // M12跨局人口延續下限12
    grudge:hitCit>=3?['grudge']:[]};
  return{win,score,rankScore:score-taxScore-ultScore,taxScore,ultScore,scoreMul,
    cleared,citHit:hitCit,blasts,perfect,happy:Math.max(0,Math.round(happy)),
    survived:Math.round(t),duration,price:+price().toFixed(2),pop:popEnd,alive:aliveEnd,
    left:leftCount,marketHp:districtHp[2],facilities:facilities.filter(Boolean).length,
    facilitiesArr:[...facilities],
    revengeSmashed,revengeStopped,nukeUsed:!!nukeUsed,nextCarry,caps,leaks,swipes,swipeKills,
    comboTail,taps,defuse,cracked,bossKill,fees,emptyLose,leakTypes,balloonCrash,diveSave,popMin,gratitude,
    balloonHit,balloonPush,crashWindows,returns,dispersed,nukeTrigT,happyAtNuke,firesLit,firesOut,
    silentDeath:(happy<=0&&happyHist.length&&Math.max(...happyHist.map(h=>h.happy))>40)?1:0,
    unseenLeaks,heldUnseen,produced:+produced.toFixed(1),consumed:+consumed.toFixed(1),stock:Math.round(stock),
    questsDone:(districtHp[2]>=60)+(price()<=1.35)+(popEnd>=13)+(perfect>=2)};
}
// 技巧策略工廠:可關閉單一動詞測生態位(noSwipe/noTap/noBlast)
// M10 mode:reader=讀行為(相位/過熱/俯衝/碎片選動詞);lookup=查表(類型固定動詞不看狀態,
// 瞄原地不抓提前量,同噪聲同熱預算同建造)——兩者勝率差=查表化破解證據
function makeSkill(verbs={blast:true,tap:true,swipe:true},mode='reader'){
  const reader=mode!=='lookup';
  // M11背板bot:政策同讀行為,但相位用M10固定週期預測(霧2.6/凝實0.95,甲4.2/熱1.8),隨機相位下 mistime
  const gSolid=mode==='memorizer'?c=>(c.age%2.6)<0.95:ghostSolid;
  const aHot=mode==='memorizer'?c=>!c.cracked&&(c.age%4.2)>=2.4:armorHot;
  return ({crises,citizens,t,caps,districtHp,facilities,price,sessionN,lastBlast,heat,boss,boss2})=>{
    if(price>1.5&&caps>=REPAIR_COST)return{build:'repair'};
    if(caps>=FAC_COST&&!facilities[2])return{build:'fire',district:2};
    if(caps>=FAC_COST&&!facilities[3]&&t>35)return{build:'hosp',district:3};
    if(caps>=FAC_COST&&sessionN>=4&&facilities.filter(Boolean).length<3){
      const di=facilities.findIndex(f=>!f);if(di>=0)return{build:'police',district:di};}
    // 甩尾紙飛機排優先(等整排進場或單隻快飛出城)
    if(verbs.swipe&&sessionN>=5&&heat<0.62){
      const planes=crises.filter(c=>c.type==='plane'&&c.x>0&&c.x<W);
      if(planes.length>=2){const y0=planes[0].y;
        const row=planes.filter(c=>Math.abs(c.y-y0)<34);
        const lead=Math.max(...row.map(c=>c.vx>0?c.x:W-c.x));
        if(row.length>=3||lead>W-130)return{swipe:true,x1:0,y1:y0,x2:W,y2:y0};}
      const lonePlane=planes.find(c=>(c.vx>0&&c.x>W-80)||(c.vx<0&&c.x<80));
      if(lonePlane)return{swipe:true,x1:0,y1:lonePlane.y,x2:W,y2:lonePlane.y};}
    // M10讀行為:裂殼+碎片群聚蓄力爆一起收(查表bot輕點收殼漏碎片)
    if(reader&&verbs.blast&&heat<0.8){
      const cw=crises.find(c=>c.type==='wall'&&c.cracked&&crises.some(o=>o.type==='shard'&&Math.hypot(o.x-c.x,o.y-c.y)<95)); // M11裂殼+殼片爆一起收
      if(cw)return{x:cw.x,y:cw.y,r:98,kills:3,cit:0,type:'wall'};}
    // Boss優先:核心落地市民恐慌,蓄滿大爆打核心(副核先拆護盾)
    if(verbs.blast&&heat<0.85){
      const bt=(boss2&&!boss2.dead&&boss2.y>30)?boss2:(boss&&!boss.dead&&boss.y>30)?boss:null;
      if(bt&&!crises.some(c=>c.y>(c.gy??488)-90&&!['ghost','plane','balloon'].includes(c.type)))
        return{x:bt.x,y:bt.y+bt.vy*0.45,r:98,kills:3,cit:0,type:'boss'};}
    // M10讀行為:俯衝氣球輕點煞車(查表bot忽略氣球,俯衝摔扣幸福)
    if(reader&&verbs.tap&&heat<0.7){
      const dive=crises.filter(c=>c.type==='balloon'&&c.dive&&c.y>(c.gy??488)-150).sort((a,b)=>b.y-a.y)[0];
      if(dive)return{tap:true,x:dive.x,y:dive.y};}
    // 輕點:霧散點拆(凝實改爆)/冷甲點拆(過熱改爆);查表bot不看相位照點,白費冷卻
    if(verbs.tap&&heat<0.62){
      const ghost=crises.filter(c=>c.type==='ghost'&&c.y>(c.gy??488)-170&&(!reader||!gSolid(c))).sort((a,b)=>b.y-a.y)[0]; // M11霧散輕點收是硬門,提早處理
      if(ghost)return{tap:true,x:ghost.x+(reader?ghost.vx*0.42:0),y:ghost.y}; // 讀行為抓風向提前量
      const armor=crises.filter(c=>c.type==='armor'&&!c.cracked&&c.y>(c.gy??488)-120&&(!reader||!aHot(c))).sort((a,b)=>b.y-a.y)[0];
      if(armor)return{tap:true,x:armor.x,y:armor.y};
      const crackedLow=crises.filter(c=>(c.type==='armor'||c.type==='wall')&&c.cracked&&c.y>(c.gy??488)-125).sort((a,b)=>b.y-a.y)[0];
      if(crackedLow&&crackedLow.type==='armor')return{tap:true,x:crackedLow.x,y:crackedLow.y};
    }
    // 甩尾:護殼/紙飛機排/橫排群聚/爆尾連段
    if(verbs.swipe&&sessionN>=5&&heat<0.62){
      let bestLine=null;
      for(const c of crises){if(c.type==='balloon')continue;
        const line=crises.filter(o=>o.type!=='balloon'&&Math.abs(o.y-c.y)<44&&
          (o.hp<=1||(o.type==='wall'&&!o.cracked)||o.type==='plane')&&
          !(reader&&o.type==='ghost')&&!(reader&&aHot(o))); // M11霧甩只推不計入掃排價值
        const must=line.filter(o=>o.type==='plane'||(o.type==='wall'&&!o.cracked)).length;
        const val=line.length+must*2;
        if(!bestLine||val>bestLine.val)bestLine={val,n:line.length,must,y:c.y};}
      if(bestLine&&(bestLine.must>=2||bestLine.n>=4||(t-lastBlast<=1.92&&bestLine.n>=3)||crises.some(c=>(c.type==='wall'&&!c.cracked||c.type==='plane')&&c.y>(c.gy??488)-140&&Math.abs(c.y-bestLine.y)<44)))
        return{swipe:true,x1:0,y1:bestLine.y,x2:W,y2:bestLine.y};}
    if(!verbs.blast){
      // noBlast:輕點拆單隻+甩尾掃排,群聚/坦克/Boss無解
      if(verbs.tap&&heat<0.62){
        const lone=crises.filter(c=>!['balloon','wall','tank','plane'].includes(c.type)&&c.y>40)
          .sort((a,b)=>b.y-a.y)[0];
        if(lone)return{tap:true,x:lone.x,y:lone.y};}
      return null;
    }
    // 蓄力爆:瞄群聚避市民,坦克/Boss蓄滿大圈
    let best=null;
    const targets=[...crises];
    if(boss&&!boss.dead&&boss.y>H-340)targets.push({x:boss.x,y:boss.y,r:boss.r,type:'boss',hp:9});
    if(boss2&&!boss2.dead&&boss2.y>H-320)targets.push({x:boss2.x,y:boss2.y,r:boss2.r,type:'boss',hp:9});
    for(const c of targets)for(const r of[52,74,98,124]){
      let kills=0,cit=0;
      for(const o of crises)if(Math.hypot(o.x-c.x,o.y-c.y)<(reader&&o.occ?r*0.7:r)+o.r){ // reader讀遮擋紅虛線選圈,查表bot不讀
        if(o.type==='balloon')cit+=2;
        else if(o.type==='plane')kills+=0;
        else if(o.type==='ghost')kills+=reader&&gSolid(o)?0.35:0; // M11爆打散凝實霧=控場setup,輕點收尾
        else if(o.type==='armor'&&aHot(o))kills+=reader?0.8:0; // M11過熱甲爆裂甲(背板bot用固定週期猜)
        else if((o.type==='armor'||o.type==='wall')&&!o.cracked)kills+=0;
        else if(o.type==='tank')kills+=r>=85?0.5:0;
        else kills+=o.hp>1?0.4:1;}
      if(c.type==='boss')kills+=2.2;
      for(const p of citizens)if(!p.gone&&Math.hypot(p.x-c.x,p.y-c.y)<r*CIT_R)cit++; // 策略預判與判定同半徑
      const urgent=c.y>(c.gy??488)-140?2.2:1;
      const mkt=(c.di===2&&c.y>(c.gy??488)-210)?1.5:1;
      const val=(kills*10-cit*16-(r/124)*2.5)*urgent*mkt;
      if(!best||val>best.val)best={val,x:c.x,y:c.y,r,kills,cit,type:c.type};
    }
    if(!best)return null;
    const urgent=crises.some(c=>c.y>(c.gy??488)-110&&c.type!=='plane'&&c.type!=='ghost'); // M11霧爆打不死,不觸發急爆
    if(best.kills<1.3&&!urgent&&best.type!=='boss'&&!(reader&&best.type==='armor'&&best.kills>=0.75)){ // M11過熱甲單隻值得爆,霧交輕點
      if(verbs.tap&&heat<0.62){
        const lone=crises.filter(c=>!['balloon','wall','tank','plane'].includes(c.type)&&c.y>(c.gy??488)-105&&c.hp<=1);
        if(lone.length===1)return{tap:true,x:lone[0].x,y:lone[0].y};}
      return null;}
    if(best.cit>2&&!urgent)return null;
    if(best.type==='boss'&&best.r<98)best.r=124;
    return best;
  };
}
const S={
  idle:()=>null,
  spamTap:({crises,R})=>{const c=crises[0];return{tap:true,x:c.x+(R()-.5)*160,y:c.y+(R()-.5)*160}},
  tapOnly:({crises,heat})=>{if(heat>0.8)return null;const c=crises.filter(o=>o.type!=='balloon').sort((a,b)=>b.y-a.y)[0];return c?{tap:true,x:c.x,y:c.y}:null},
  swipeOnly:({crises,heat,sessionN})=>{if(heat>0.8)return null;
    let bl=null;for(const c of crises){if(c.type==='balloon')continue;
      const n=crises.filter(o=>o.type!=='balloon'&&Math.abs(o.y-c.y)<44).length;
      if(!bl||n>bl.n)bl={n,y:c.y};}
    return bl?{swipe:true,x1:0,y1:bl.y,x2:W,y2:bl.y}:null;},
  maxBlast:({crises})=>{const c=crises[0];return c?{x:c.x,y:c.y,r:150}:null},
  random:({R})=>({x:R()*W,y:80+R()*(H-160),r:40+R()*80}),
  centerOnly:()=>({x:W/2,y:H/2,r:80}),
  spamSwipe:({crises})=>{const c=crises[0];return c?{swipe:true,x1:0,y1:c.y,x2:W,y2:c.y}:null},
  skill:makeSkill(),
  lookup:makeSkill({blast:true,tap:true,swipe:true},'lookup'), // M10查表bot:固定類型->動詞
  memorizer:makeSkill({blast:true,tap:true,swipe:true},'memorizer'), // M11背板bot:固定週期預測相位
  nukeAbuse:(()=>{const inner=makeSkill();return ctx=>{ // M10核彈濫用:故意放爛等核彈才認真打
    if(!ctx.nukeUsed&&ctx.t<ctx.duration-18)return null;return inner(ctx);};})(),
  noSwipe:makeSkill({blast:true,tap:true,swipe:false}),
  noTap:makeSkill({blast:true,tap:false,swipe:true}),
  noBlast:makeSkill({blast:false,tap:true,swipe:true}),
  blastOnly:makeSkill({blast:true,tap:false,swipe:false}),
};
const out={};
for(const[name,fn]of Object.entries(S)){
  let wins=0,score=0,cl=0,hc=0,surv=0,pr=0,popS=0,left=0,unseen=0,held=0,prodS=0,consS=0;const N=300;
  for(let i=0;i<N;i++){const r=run(fn,1000+i*7,{persuade:name.startsWith('skill')||name.startsWith('no'),human:name.startsWith('skill')||name.startsWith('no')});
    wins+=r.win;score+=r.score;cl+=r.cleared;hc+=r.citHit;
    surv+=r.survived;pr+=r.price;popS+=r.pop;left+=r.left;unseen+=r.unseenLeaks;held+=r.heldUnseen;prodS+=r.produced;consS+=r.consumed;}
  out[name]={winRate:+(wins/N).toFixed(3),score:Math.round(score/N),cleared:+(cl/N).toFixed(1),
    citHit:+(hc/N).toFixed(1),survived:Math.round(surv/N),price:+(pr/N).toFixed(2),
    pop:+(popS/N).toFixed(1),left:+(left/N).toFixed(1),unseenLeaks:+(unseen/N).toFixed(3),heldUnseen:+(held/N).toFixed(2),produced:+(prodS/N).toFixed(1),consumed:+(consS/N).toFixed(1)};
  if(name==='skill'){let qw=0,qd=0;for(let i=0;i<N;i++){const r=run(fn,1000+i*7,{skills:['b2','g1','g2','e2'],persuade:true,human:true});qw+=r.win; // 空間重建修量測:與skill同人因/勸退旗標
      qd+=r.questsDone;}
    out.skillM3={winRate:+(qw/N).toFixed(3),questsDone:+(qd/N).toFixed(2)};
    console.log('skillM3   ',`win ${(qw/N*100).toFixed(0)}% questsDone ${out.skillM3.questsDone}/4`);}
  console.log(name.padEnd(10),`win ${(wins/N*100).toFixed(0)}% score ${out[name].score} cleared ${out[name].cleared} citHit ${out[name].citHit} survived ${out[name].survived}s price x${out[name].price} pop ${out[name].pop}/14 left ${out[name].left}`);
}
// M9 動詞生態閘門:第6局(全動詞/全危機型)技巧變體對照
{
  const gate={};
  for(const name of['skill','lookup','memorizer','nukeAbuse','noSwipe','noTap','noBlast','blastOnly','tapOnly','swipeOnly']){
    let wins=0,score=0,popS=0,leakS=0,happyS=0,aliveS=0,leftS=0,bkS=0,bhS=0,bpS=0,cwS=0,sdS=0,citS=0;const lt={};const ranks={SS:0,S:0,A:0,B:0,C:0,D:0};const N=200;
    for(let i=0;i<N;i++){
      const r=run(S[name],7000+i*11,{sessionN:6,persuade:true,human:true,
        caps:60,facilities:['fire',null,'hosp','lamp',null]});
      wins+=r.win;score+=r.score;popS+=r.pop;leakS+=r.leaks;happyS+=r.happy;aliveS+=r.alive;leftS+=r.left;bkS+=r.bossKill;bhS+=r.balloonHit;bpS+=r.balloonPush;cwS+=r.crashWindows;sdS+=r.silentDeath;citS+=r.citHit;for(const[k,v]of Object.entries(r.leakTypes))lt[k]=(lt[k]||0)+v/N;ranks[rankOf(r,6)]++;}
    gate[name]={winRate:+(wins/N).toFixed(3),score:Math.round(score/N),pop:+(popS/N).toFixed(1),leaks:+(leakS/N).toFixed(1),happy:Math.round(happyS/N),alive:+(aliveS/N).toFixed(1),left:+(leftS/N).toFixed(1),bossKill:+(bkS/N).toFixed(2),balloonHit:+(bhS/N).toFixed(2),balloonPush:+(bpS/N).toFixed(2),crashWindows:+(cwS/N).toFixed(2),silentDeath:+(sdS/N).toFixed(3),citHit:+(citS/N).toFixed(1),leakTypes:Object.fromEntries(Object.entries(lt).map(([k,v])=>[k,+v.toFixed(2)])),
      ranks:Object.fromEntries(Object.entries(ranks).map(([k,v])=>[k,+(v/N).toFixed(2)]))};
    console.log('verbGate',name.padEnd(10),JSON.stringify(gate[name]));}
  out.verbGate=gate;
}
// 連打8局鏈:短局+天氣+跨局帶傷/繁榮/記仇+營運費/富人附加/工程維護+評級拆帳
{
  // 空間重建修sim鏈量測:舊版150樣本共用單一樣本(i0)的carry/caps,單一樣本運氣決定整局;
  // 改60條獨立8局鏈,每鏈自己的carry/caps/設施/工程/傳奇,數字才是連打分布
  const chainRun=(fn,persuade,copts={})=>{const NCH=60;
    let wins=0,smash=0,stop=0,nukes=0,swipeUse=0,comboUse=0,tapUse=0,feesTotal=0,leftUse=0,retUse=0,citUse=0;
    const scores=Array(8).fill(0),rankScores=Array(8).fill(0),durs=[90,75,60,60,60,60,60,60];
    const ranks=Array.from({length:8},()=>({SS:0,S:0,A:0,B:0,C:0,D:0}));
    const prosMax=Array(8).fill(0),pops=Array(8).fill(0),popStarts=Array(8).fill(0);
    let capsEnd=0,legendEnd=0,facEnd=0,projEnd=[];
    const PROJ=[['wheel',80],['lighthouse',160],['statue',320]];
    const PROJ_UP={wheel:6,lighthouse:8,statue:12};
    for(let ch=0;ch<NCH;ch++){
      let carry=null,caps=0,projects=[],legend=0,nukeCd=0,facilities=Array(8).fill(null);
      for(let g=1;g<=8;g++){
        const richFee=caps>100?Math.ceil((caps-100)*0.20):0;
        const upkeep=Math.ceil(((4+2*g)+richFee
          +(carry?carry.pros.reduce((a,v)=>a+(v>=4?(v-3)*6:0),0):0)
          +facilities.filter(Boolean).length*(2+Math.ceil(g/2))
          +projects.reduce((a,id)=>a+(PROJ_UP[id]||0),0))*((g<=2||caps<20)?0.5:1));
        const paid=Math.min(caps,upkeep);caps-=paid;feesTotal+=paid/NCH;
        const projectsActive=paid>=upkeep?[...projects]:[];
        for(const[id,cost]of PROJ)if(!projects.includes(id)&&caps>=cost+(copts.reserve||0)){caps-=cost;projects.push(id);}
        const startPop=copts.legacyEco?undefined:(carry?carry.pop:undefined);
        popStarts[g-1]+=(startPop??14)/NCH;
        const r=run(fn,5000+ch*104729+g*101,{sessionN:g,carry,persuade,caps,projects,projectsActive,legend,
          human:persuade,facilities,nukeCd,legacyNuke:copts.legacyNuke,legacyEco:copts.legacyEco,startPop,startHomeT:0.55});
        wins+=r.win/(NCH*8);scores[g-1]+=r.score/NCH;rankScores[g-1]+=r.rankScore/NCH;
        smash+=r.revengeSmashed;stop+=r.revengeStopped;nukes+=r.nukeUsed;
        swipeUse+=r.swipes;comboUse+=r.comboTail;tapUse+=r.taps;leftUse+=r.left;retUse+=r.returns;citUse+=r.citHit;
        ranks[g-1][rankOf(r,g,legend)]++;
        carry=r.nextCarry;caps=r.caps;facilities=r.facilitiesArr;pops[g-1]+=r.pop/NCH;
        nukeCd=r.nukeUsed?1:Math.max(0,nukeCd-1);
        prosMax[g-1]+=Math.max(...carry.pros)/NCH; // 平均最高繁榮(8區總有一區未受損,單鏈max無意義)
        if(r.win&&g>=8)legend++;}
      capsEnd+=caps/NCH;legendEnd+=legend/NCH;facEnd+=facilities.filter(Boolean).length/NCH;projEnd=projects;}
    const tot=NCH*8;
    return{winRate:+wins.toFixed(3),scores:scores.map(Math.round),rankScores:rankScores.map(Math.round),
      durations:durs,ranks:ranks.map(gr=>Object.fromEntries(Object.entries(gr).map(([k,v])=>[k,+(v/NCH).toFixed(2)]))),
      prosMax:prosMax.map(v=>+v.toFixed(2)),capsEnd:Math.round(capsEnd),projects:projEnd,legend:+legendEnd.toFixed(2),
      feesTotal:Math.round(feesTotal),facilities:+facEnd.toFixed(1),
      swipesPerGame:+(swipeUse/tot).toFixed(1),comboPerGame:+(comboUse/tot).toFixed(2),tapsPerGame:+(tapUse/tot).toFixed(1),
      revengeSmashed:+(smash/tot).toFixed(3),revengeStopped:+(stop/tot).toFixed(3),
      pops:pops.map(v=>+v.toFixed(1)),leftPerGame:+(leftUse/tot).toFixed(2),
      returnsPerGame:+(retUse/tot).toFixed(2),citHitPerGame:+(citUse/tot).toFixed(1),popStarts:popStarts.map(v=>+v.toFixed(1)),
      nukeRate:+(nukes/tot).toFixed(3)};};
  out.chainSkill=chainRun(S.skill,true,{reserve:60});
  out.chainLegacyNuke=chainRun(S.skill,true,{reserve:60,legacyNuke:true});
  out.chainLegacyEco=chainRun(S.skill,true,{reserve:60,legacyEco:true}); // M12自然經濟A/B(舊sev+無跨局人口)
  console.log('chainLegacyEco win',out.chainLegacyEco.winRate,'left/g',out.chainLegacyEco.leftPerGame,'ret/g',out.chainLegacyEco.returnsPerGame,'pops',out.chainLegacyEco.pops);
  console.log('chainLegacyNuke nukeRate',out.chainLegacyNuke.nukeRate,'win',out.chainLegacyNuke.winRate);
  out.chainIdle=chainRun(S.idle,false);
  console.log('chainSkill',JSON.stringify(out.chainSkill));
  console.log('chainIdle ',JSON.stringify(out.chainIdle));
  const grudgeCarry={hp:[35,100,42,100,88],pros:[0,2,0,3,1],grudge:['老王']};
  const rvRun=(fn,persuade)=>{let wins=0,smash=0,stop=0,mkt=0;
    for(let i=0;i<150;i++){const r=run(fn,9000+i*17,{sessionN:2,carry:grudgeCarry,persuade});
      wins+=r.win;smash+=r.revengeSmashed;stop+=r.revengeStopped;mkt+=r.marketHp;}
    return{winRate:+(wins/150).toFixed(3),smashed:+(smash/150).toFixed(3),
      stopped:+(stop/150).toFixed(3),marketHp:Math.round(mkt/150)};};
  out.revengeSkill=rvRun(S.skill,true);
  out.revengeIdle=rvRun(S.idle,false);
  console.log('revengeSkill',JSON.stringify(out.revengeSkill));
  console.log('revengeIdle ',JSON.stringify(out.revengeIdle));
  // M10人口擺盪A/B:40條獨立8局鏈(同種子),班次間人口變異係數CV=std/mean + 平均絕對變化
  const popChain=(legacyPop,legacyNuke=false)=>{const cvs=[],absCh=[],popMeans=[];let nukes=0,games=0;
    for(let chain=0;chain<40;chain++){let carry=null,caps=0,facilities=[null,null,null,null,null],nukeCd=0;const pops=[];
      for(let g=1;g<=8;g++){
        const richFee=caps>100?Math.ceil((caps-100)*0.20):0;
        const upkeep=Math.ceil(((4+2*g)+richFee+(carry?carry.pros.reduce((a,v)=>a+(v>=4?(v-3)*6:0),0):0)
          +facilities.filter(Boolean).length*(2+Math.ceil(g/2)))*((g<=2||caps<20)?0.5:1));
        caps-=Math.min(caps,upkeep);
        const r=run(S.skill,31000+chain*997+g*101,{sessionN:g,carry,persuade:true,human:true,caps,facilities,nukeCd:legacyNuke?0:nukeCd,legacyPop,legacyNuke,startPop:carry?carry.pop:undefined,startHomeT:0.55});
        pops.push(r.pop);carry=r.nextCarry;caps=r.caps;facilities=r.facilitiesArr;games++;nukes+=r.nukeUsed;
        nukeCd=r.nukeUsed?1:Math.max(0,nukeCd-1);}
      const mean=pops.reduce((a,b)=>a+b,0)/8;
      const std=Math.sqrt(pops.reduce((a,b)=>a+(b-mean)**2,0)/8);
      cvs.push(mean?std/mean:0);popMeans.push(mean);
      for(let g=1;g<8;g++)absCh.push(Math.abs(pops[g]-pops[g-1]));}
    return{nukeRate:+(nukes/games).toFixed(3),cv:+(cvs.reduce((a,b)=>a+b,0)/40).toFixed(3),
      absChange:+(absCh.reduce((a,b)=>a+b,0)/absCh.length).toFixed(2),
      popMean:+(popMeans.reduce((a,b)=>a+b,0)/40).toFixed(1)};};
  out.popSmooth=popChain(false);out.popLegacy=popChain(true);out.nukeLegacyChain=popChain(false,true);
  console.log('popSmooth',JSON.stringify(out.popSmooth),'popLegacy',JSON.stringify(out.popLegacy),'nukeLegacyChain',JSON.stringify(out.nukeLegacyChain));
  // M10經濟三策略鏈:經營(修市場/蓋關鍵設施/留60儲備買工程)vs囤積(不花錢)vs亂花(見洞就補/消耗品亂買/工程秒買)
  // 綜合分=勝率*100+末罐*0.05:罐有價值但囤罐不能贏過守住城市
  const econChain=(mode)=>{let carry=null,caps=0,facilities=[null,null,null,null,null],projects=[],nukeCd=0,wins=0,fees=0,pops=0;
    const inner=S.skill;
    const fn=ctx=>{
      if(mode==='hoard'){const sh=inner(ctx);return sh&&sh.build?null:sh;}
      if(mode==='splurge'){
        if(ctx.caps>=45&&ctx.districtHp.some(h=>h<85))return{spend:'repairAll'};
        if(ctx.caps>=30&&ctx.happy<88)return{spend:'snack'};
        const di=ctx.facilities.findIndex(f=>!f);
        if(di>=0&&ctx.caps>=25)return{build:['fire','hosp','police','lamp','fire'][di],district:di};
        if(ctx.price>1.25&&ctx.caps>=15)return{build:'repair'};
        return inner(ctx);}
      return inner(ctx);}; // manager=skill既有經營政策
    for(let g=1;g<=8;g++){let gw=0;
      const richFee=caps>100?Math.ceil((caps-100)*0.20):0;
      const upkeep=Math.ceil(((4+2*g)+richFee+(carry?carry.pros.reduce((a,v)=>a+(v>=4?(v-3)*6:0),0):0)
        +facilities.filter(Boolean).length*(2+Math.ceil(g/2))
        +projects.reduce((a,id)=>a+({wheel:6,lighthouse:8,statue:12}[id]||0),0))*((g<=2||caps<20)?0.5:1));
      const paid=Math.min(caps,upkeep);caps-=paid;fees+=paid;
      const projectsActive=paid>=upkeep?[...projects]:[];
      for(const[id,cost]of[['wheel',80],['lighthouse',160],['statue',320]])
        if(mode!=='hoard'&&!projects.includes(id)&&caps>=cost+(mode==='manager'?60:0)){caps-=cost;projects.push(id);}
      const carryIn=carry,capsIn=caps,facIn=facilities; // 同chainRun局初快照
      for(let i=0;i<80;i++){const r=run(fn,61000+i*13+g*101,{sessionN:g,carry:carryIn,persuade:true,human:true,caps:capsIn,projects,projectsActive,facilities:facIn,nukeCd,startPop:carryIn?carryIn.pop:undefined,startHomeT:0.55});
        gw+=r.win;pops+=r.pop/80;
        if(i===0){carry=r.nextCarry;caps=r.caps;facilities=r.facilitiesArr;fees+=r.fees;
          nukeCd=r.nukeUsed?1:Math.max(0,nukeCd-1);}}
      wins+=gw/80;}
    const winRate=+(wins/8).toFixed(3);
    return{winRate,capsEnd:caps,feesTotal:fees,popAvg:+(pops/8).toFixed(1),
      composite:+(winRate*100+caps*0.05).toFixed(1)};};
  out.econ={manager:econChain('manager'),hoard:econChain('hoard'),splurge:econChain('splurge')};
  console.log('econ',JSON.stringify(out.econ));
}
// M11場景量測:回城pop5->>=9新舊對照/氣球護盾新舊對照/崩盤窗無聲速死對照(同種子)
{
  const scen=(opts,N=200)=>{let wins=0,popS=0,pop9=0,bh=0,bp=0,cw=0,sd=0,ret=0,nuke=0;
    for(let i=0;i<N;i++){const r=run(S.skill,7000+i*11,{sessionN:6,persuade:true,human:true,
      caps:60,facilities:['fire',null,'hosp','lamp',null],...opts});
      wins+=r.win;popS+=r.pop;pop9+=r.pop>=9;bh+=r.balloonHit;bp+=r.balloonPush;
      cw+=r.crashWindows;sd+=r.silentDeath;ret+=r.returns;nuke+=r.nukeUsed;}
    return{winRate:+(wins/N).toFixed(3),popMean:+(popS/N).toFixed(1),fracPop9:+(pop9/N).toFixed(2),
      balloonHit:+(bh/N).toFixed(2),balloonPush:+(bp/N).toFixed(2),crashWindows:+(cw/N).toFixed(2),
      silentDeath:+(sd/N).toFixed(3),returns:+(ret/N).toFixed(1),nukeRate:+(nuke/N).toFixed(3)};};
  const retCarry={hp:[80,80,82,80,80],pros:[0,0,0,0,0],grudge:[]}; // M11市場已修(物價約x1.32)起點pop5幸福36:舊制幸福>40擋回城,新制>26放行
  out.returnTest={m11:scen({startPop:5,startHappy:36,caps:40,carry:retCarry}),
    legacy:scen({startPop:5,startHappy:36,caps:40,carry:retCarry,legacyReturn:true})};
  out.balloonAB={m11:scen({}),legacy:scen({legacyBalloon:true})};
  out.crashAB={m11:scen({}),legacy:scen({legacyCrash:true})};
  console.log('returnTest',JSON.stringify(out.returnTest));
  console.log('balloonAB',JSON.stringify(out.balloonAB));
  console.log('crashAB',JSON.stringify(out.crashAB));
}
// M12場景量測:殼片連鎖+減速新舊對照(同種子第6局,殼片漏/勝率/SS防氾濫)
{
  const shardScen=(opts,N=200)=>{let wins=0,shardLeak=0,leaks=0,ss=0,left=0,ret=0,popS=0;
    for(let i=0;i<N;i++){const r=run(S.skill,7000+i*11,{sessionN:6,persuade:true,human:true,
      caps:60,facilities:['fire',null,'hosp','lamp',null],...opts});
      wins+=r.win;shardLeak+=r.leakTypes.shard||0;leaks+=r.leaks;left+=r.left;ret+=r.returns;popS+=r.pop;
      ss+=rankOf(r,6)==='SS';}
    return{winRate:+(wins/N).toFixed(3),shardLeak:+(shardLeak/N).toFixed(2),leaks:+(leaks/N).toFixed(1),
      ssRate:+(ss/N).toFixed(3),left:+(left/N).toFixed(2),returns:+(ret/N).toFixed(2),popMean:+(popS/N).toFixed(1)};};
  out.shardAB={m12:shardScen({}),legacy:shardScen({legacyShard:true})};
  console.log('shardAB',JSON.stringify(out.shardAB));
}
if(process.argv.includes('--json'))console.log(JSON.stringify(out));
