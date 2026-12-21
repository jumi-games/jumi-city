// 貓城 greybox sim:蓄力引爆+市民作息+經濟鏈+設施門+M6連打演化+M7甩尾+M8輕點拆彈
// M9:生存判定(人口>=7且街區>=3,空城下台,幸福上限跟人口/街區連動,pop<=3持續判負)
// +三動詞生態(霧只能輕點拆/裝甲輕點或爆尾拆甲/護殼+紙飛機群只能甩尾/坦克蓄滿大爆或爆尾
// /群聚蓄力爆,大招也清不掉動詞門危機)+經濟(完美連鎖才產罐,營運費局數遞增+富人附加+
// 囤積費,工程維護停擺,不蓋設施後期漏怪更痛)+評級拆帳(rankScore排除稅/大招,門檻乘
// scoreMul,chain加分封頂,SS品質門收緊)。分數公式與 index.html blast()/release()/doSwipe() 對齊。
// M9.1:評級改逐局par表S_PAR(審者實機6局S0/6=門檻矯枉過正,按實機rankScore分布下修);
// sim人因同步對齊實機bot:爆瞄準噪聲96x72/決策+蓄力延遲0.42s/輕點噪聲44(舊版bot最優
// 模型S19%但實機0%,分布對不上);combo窗1.92=實機1.5+決策延遲0.42(sim冷卻含延遲)。
function rng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
const W=390,H=560,DW=W/5;
const FAC_COST=25,REPAIR_COST=15;
const WIN_POP=7,WIN_DIST=3;
const ultProof=c=>['balloon','ghost','plane'].includes(c.type)||((c.type==='armor'||c.type==='wall')&&!c.cracked);
const S_PAR=[2600,1700,1850,1800,1600,1650,1700,1750]; // M9.1逐局par,與index.html逐字同步
function rankOf(r,sessionN,legend=0){
  const sThr=S_PAR[Math.min(7,sessionN-1)]*(1+0.10*legend)*(r.scoreMul||1);
  const qS=r.leaks+r.citHit<=26&&r.pop>=9;
  const qSS=r.leaks+r.citHit<=14&&r.left<=3&&r.citHit<=8&&r.pop>=11;
  if(!r.win)return r.rankScore>=sThr*0.45?'B':r.rankScore>=sThr*0.22?'C':'D';
  return r.rankScore>=sThr*1.4&&qSS&&r.bossKill>0?'SS'
    :r.rankScore>=sThr&&qS?'S'
    :r.rankScore>=sThr*0.72?'A':r.rankScore>=sThr*0.45?'B':r.rankScore>=sThr*0.22?'C':'D';
}
function run(strategy,seed,opts={}){
  const R=rng(seed);let t=0,happy=100,score=0,cleared=0,hitCit=0,blasts=0,perfect=0,caps=opts.caps||0;
  let crises=[],taxScore=0,ultScore=0,ult=0,frenzyT=0,scoreMul=1,fees=0,bossKill=0;
  const sessionN=opts.sessionN||1,duration=sessionN<=1?90:sessionN===2?75:60;
  const weatherId=opts.weather||(sessionN===3?(seed%2?'storm':'fog'):sessionN===4?'festival':'sun');
  const carry=opts.carry||null;
  const districtHp=carry?[...carry.hp]:[100,100,100,100,100];
  const prosperity=carry?[...carry.pros]:[0,0,0,0,0];
  const repairing=districtHp.map(h=>h<70);
  const projectsActive=opts.projectsActive||opts.projects||[];
  let revenge=carry&&carry.grudge&&carry.grudge.length?{at:16+R()*8,state:'wait',t:0}:null;
  let nukeUsed=false,revengeSmashed=0,revengeStopped=0,chaosFired=[],emptyT=0,emptyLose=false;
  const leakTimes=[];
  const facilities=opts.facilities?[...opts.facilities]:[null,null,null,null,null];
  const citizens=[];
  for(let i=0;i<14;i++)citizens.push({x:30+R()*(W-60),y:H-96-R()*30,home:i%5,job:[1,2,3,4,2][i%5],
    gone:false,injured:0,jit:(R()-.5)*46});
  const props=[0,1,2].map(i=>({type:'oil',x:50+i*(W-100)/2+(R()-.5)*30,y:H-260-R()*150,r:15,alive:true,respawn:0}));
  props.push({type:'water',x:60+R()*(W-120),y:H-330,r:17,alive:true,respawn:0});
  props.push({type:'elec',x:60+R()*(W-120),y:H-400,r:15,alive:true,respawn:0});
  let spawnT=0,cool=0,chain=0,heat=0,chaos=0,taxT=0,fireT=0,leftCount=0,lastBlast=-9;
  let swipes=0,swipeKills=0,comboTail=0,leaks=0,taps=0,defuse=0,cracked=0;const leakTypes={};
  let boss=null,boss2=null,bossSpawned=false,questCaps=0;
  const dt=0.1;
  const priceMul=opts.skills&&opts.skills.includes('e2')?0.65:1;
  const price=()=>1+(100-districtHp[2])*0.018*priceMul*(1-0.05*prosperity[2])*((repairing[2]&&districtHp[2]<70)?0.55:1);
  const pop=()=>citizens.filter(c=>!c.gone).length;
  const aliveDist=()=>districtHp.filter(h=>h>0).length;
  const happyCap=()=>Math.min(25+75*pop()/14,40+12*aliveDist());
  function scheduleTarget(c,hour){
    if(c.gone)return -1;
    if(c.injured>0)return facilities.includes('hosp')?facilities.indexOf('hosp'):c.home;
    if(hour>=22||hour<6)return c.home;
    if(hour>=17&&hour<22)return (c.home+c.job)%3===0?2:3;
    if(hour>=7&&hour<17)return c.job;
    return 2;
  }
  while(t<duration&&happy>0&&!emptyLose){
    t+=dt;spawnT-=dt;cool-=dt;heat=Math.max(0,heat-dt*0.40);
    if(frenzyT>0)frenzyT-=dt;
    if(opts.greed&&scoreMul===1&&t>duration*2/3)scoreMul=1.5; // 貪吃市長升級:分數+50%門檻同步x1.5
    if(opts.persuade&&questCaps<2&&t>duration*(questCaps+1)/3){questCaps++;caps+=8;} // 委託獎勵近似(實機3委託)
    const hour=(16+t/15)%24;
    const wavePh=t%12,waveMul=wavePh<5?0.62:wavePh<9?1.55:1;
    if(spawnT<=0&&t<duration-4){
      const sessMul=sessionN>=8?Math.max(0.82,0.84-(opts.legend||0)*0.01):[1.05,1,0.96,0.92,0.88,0.84,0.82][Math.min(6,sessionN-1)];
      spawnT=Math.max(0.34,(0.96-(t/duration)*0.55)*waveMul*sessMul);
      const fr=t/duration,roll=R();let type='normal';
      if(sessionN>=4&&fr>0.3&&roll<0.06)type='meteor';
      else if(sessionN>=3&&fr>0.22&&roll<0.17)type='ghost';
      else if(sessionN>=2&&fr>0.18&&roll<0.24)type='armor';
      else if(sessionN>=5&&fr>0.2&&roll<0.35)type='wall';
      else if(sessionN>=5&&fr>0.16&&roll<0.39){ // 紙飛機群橫排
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
        let sx=20+R()*(W-40);const rich=prosperity.map((v,i)=>v>=4?i:-1).filter(i=>i>=0);
        if(rich.length&&R()<0.16*rich.length){const di=rich[Math.floor(R()*rich.length)];sx=di*DW+14+R()*(DW-28);}
        crises.push({x:sx,y:-20,
          vy:(type==='fast'?118:type==='meteor'?148:type==='tank'?36:type==='armor'?42:type==='ghost'?38:type==='balloon'?40:type==='wall'?44:55)
            *(0.85+R()*0.3)*(weatherId==='fog'?0.88:1)*(sessionN>=6?1+0.03*(sessionN-5)+(opts.legend||0)*0.02:1)*(projectsActive.includes('lighthouse')?0.93:1),
          vx:(R()-.5)*22+wind*0.4,
          hp:type==='tank'?3:type==='armor'||type==='wall'?2:1,
          r:type==='tank'?27:type==='armor'?20:type==='wall'?21:type==='balloon'?16:17,type,age:0});
        if(type==='normal'&&fr>0.15&&R()<(sessionN<=1?0.20:sessionN===2?0.35:sessionN<=4?0.42:0.52))
          for(let i=0;i<2;i++)crises.push({x:Math.max(24,Math.min(W-24,sx+(R()-.5)*84)),y:-24-(i+1)*34,
            vy:55,vx:(R()-.5)*24,hp:1,r:17,type:'cluster',age:0});}}
    for(const at of(sessionN>=3?[duration*0.34,duration*0.66]:[duration*0.45])){
      if(t>=at&&!chaosFired.includes(at)){chaosFired.push(at);
        let pool=['fish','rat','hungry',...(sessionN>=2?['blackout','parade']:[]),
          ...(sessionN>=3?['quake','balloonFest']:[]),...(sessionN>=4?['meteor']:[]),...(sessionN>=6?['typhoon']:[])];
        if(sessionN>=2){const newest=sessionN>=6?['typhoon']:sessionN>=4?['meteor']:sessionN===3?['quake','balloonFest']:['blackout','parade'];
          const slot=sessionN===2?chaosFired.length===1:chaosFired.length===2;
          if(slot)pool=pool.filter(k=>newest.includes(k));}
        const kind=pool[Math.floor(R()*pool.length)];
        if(kind==='parade')happy=Math.min(happyCap(),happy+5);
        else if(kind==='quake'){const di=Math.floor(R()*5);districtHp[di]=Math.max(0,districtHp[di]-8);}
        else if(kind==='balloonFest')for(let i=0;i<4;i++)crises.push({x:50+i*90,y:-30-i*44,vy:40,vx:0,hp:1,r:16,type:'balloon',age:0});
        else if(kind==='meteor')for(let i=0;i<5;i++)crises.push({x:36+R()*(W-72),y:-30-i*52,vy:148,vx:0,hp:1,r:15,type:'meteor',age:0});
        else if(kind==='rat')for(let i=0;i<4;i++)crises.push({x:W/5+40,y:-30-i*30,vy:96,vx:0,hp:1,r:14,type:'rat',age:0});
        else if(kind==='fish')for(let i=0;i<5;i++)crises.push({x:40+R()*(W-80),y:-30-i*36,vy:86,vx:0,hp:1,r:16,type:'fish',age:0});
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
      if(boss.y>H-130){boss.dead=true;happy-=30;let panic=3;for(const p of citizens)if(panic>0&&!p.gone){p.gone=true;leftCount++;panic--;}districtHp[Math.min(4,Math.floor(boss.x/DW))]=Math.max(0,districtHp[Math.min(4,Math.floor(boss.x/DW))]-35);}}
    if(boss2&&!boss2.dead){boss2.y+=boss2.vy*dt;boss2.x+=Math.sin(t*1.7+2)*26*dt;
      if(boss2.y>H-130){boss2.dead=true;happy-=22;districtHp[Math.min(4,Math.floor(boss2.x/DW))]=Math.max(0,districtHp[Math.min(4,Math.floor(boss2.x/DW))]-28);}}
    while(leakTimes.length&&t-leakTimes[0]>=12)leakTimes.shift();
    if(!nukeUsed&&opts.persuade&&t>15&&(happy<20||(leakTimes.length>=4&&happy<32))){
      nukeUsed=true;let n=0;
      for(const c of crises){
        if((c.type==='armor'||c.type==='wall')&&!c.cracked){c.cracked=true;c.hp=1;cracked++;continue;}
        if(!ultProof(c)){c.dead=1;n++;}}
      crises=crises.filter(c=>!c.dead);happy=Math.min(happyCap(),happy+10);
      score+=n*15;ultScore+=n*15;chaos=0;
      if(boss&&!boss.dead){boss.hp-=3;if(boss.hp<=0){boss.dead=true;bossKill++;score+=500;caps+=20;}}}
    // 大招:完美集滿3格,技巧策略清屏(清不掉動詞門危機)
    if(opts.persuade&&ult>=3&&crises.filter(c=>!ultProof(c)).length>=5){
      ult=0;let n=0;
      for(const c of crises)if(!ultProof(c)){c.dead=1;n++;}
      crises=crises.filter(c=>!c.dead);score+=n*15;ultScore+=n*15;chaos=0;}
    for(const c of crises){c.age+=dt;
      if(c.baseVy===undefined)c.baseVy=Math.max(30,c.vy);
      c.vy+=(c.baseVy-c.vy)*Math.min(1,dt*0.9);
      c.x+=c.vx*dt;c.y+=c.vy*dt;
      if(c.type==='plane'){if((c.vx>0&&c.x>W+40)||(c.vx<0&&c.x<-40)){c.dead=1;leaks++;leakTypes.plane=(leakTypes.plane||0)+1;chain=0;happy-=2;}}
      else if(c.x<16){c.x=16;c.vx=Math.abs(c.vx);}else if(c.x>W-16){c.x=W-16;c.vx=-Math.abs(c.vx);}}
    crises=crises.filter(c=>!c.dead);
    for(const p of citizens){
      if(p.injured>0)p.injured-=dt*(facilities.includes('hosp')?2.2:1);
      const tgt=scheduleTarget(p,hour);
      if(tgt<0){p.x+=(p.x<W/2?-1:1)*46*dt;continue;}
      const tx=tgt*DW+DW/2+p.jit;
      p.x+=Math.sign(tx-p.x)*Math.min(Math.abs(tx-p.x),34*dt);
    }
    const pr=price();
    if(pr>1.45||happy<32||districtHp[0]<=0){
      for(const p of citizens)if(!p.gone&&R()<dt*0.09*Math.max(0.2,pr-1.2)){p.gone=true;leftCount++;}
    }else if(pr<1.35&&happy>40){ // 回城加速防螺旋
      for(const p of citizens)if(p.gone&&R()<dt*(0.08+(14-pop())*0.025)){p.gone=false;p.x=R()<.5?4:W-4;}
    }
    happy-=(pr-1)*0.7*dt;
    if(facilities.includes('lamp')&&hour>=17&&hour<23)happy+=0.45*dt;
    if(projectsActive.includes('wheel'))happy+=0.12*dt;
    if(pop()<=6)happy-=1.1*dt; // 空城衰減
    happy=Math.min(happyCap(),happy);
    if(pop()<=3){emptyT+=dt;if(emptyT>=(sessionN<=2?16:10))emptyLose=true;}
    else emptyT=0;
    taxT+=dt;
    if(taxT>=5){taxT=0;const alive=aliveDist();
      const prosSum=prosperity.reduce((a,b)=>a+b,0);
      const vaultMul=districtHp[1]>0?1:0.5;
      const tax=Math.round((alive*4+prosSum)*(pop()/14)*vaultMul*(weatherId==='festival'?1.5:1));
      score+=tax;taxScore+=tax; // 稅只給分,不產罐,rankScore排除
      if(caps>140){const fee=Math.ceil((caps-140)*0.04);caps-=fee;fees+=fee;}}
    fireT-=dt;
    if(fireT<=0){fireT=2.5;
      facilities.forEach((f,di)=>{if(f!=='fire')return;
        const c=crises.find(c=>!c.dead&&c.type==='normal'&&Math.floor(c.x/DW)===di&&c.y>H-330);
        if(c){c.dead=true;cleared++;score+=6;}});
      crises=crises.filter(c=>!c.dead);}
    for(const p of props)if(!p.alive){p.respawn-=dt;if(p.respawn<=0){p.alive=true;p.x=40+R()*(W-80);}}
    chaos=Math.max(0,chaos-dt*(facilities.includes('police')?0.22:0.05));
    for(const c of crises)if(c.y>H-72&&!c.dead){c.dead=1;
      if(c.type==='balloon'){happy=Math.min(happyCap(),happy+4);caps+=2;continue;}
      if(c.type==='fish'){happy=Math.min(happyCap(),happy+3);caps+=3;continue;}
      if(c.type==='rat'){caps=Math.max(0,caps-4);continue;}
      chain=0;leaks++;leakTypes[c.type]=(leakTypes[c.type]||0)+1;leakTimes.push(t);
      const di=Math.min(4,Math.floor(c.x/DW));
      const facGap=sessionN>=4?Math.max(0,3-facilities.filter(Boolean).length)*3:0;
      districtHp[di]=Math.max(0,districtHp[di]-((c.type==='tank'?36:c.type==='meteor'?24:c.type==='wall'||c.type==='ghost'?26:c.type==='cluster'?24:c.type==='plane'?9:19)+facGap));
      happy-=c.type==='tank'?14:c.type==='meteor'?8:c.type==='wall'||c.type==='ghost'?9:c.type==='cluster'?7:c.type==='plane'?2:5.5;}
    crises=crises.filter(c=>!c.dead);
    if(cool<=0&&crises.length){
      let shot=strategy({crises,citizens,t,R,happy,caps,districtHp,facilities,price:pr,sessionN,lastBlast,heat,boss,boss2});
      if(shot&&shot.build){
        if(shot.build==='repair'&&caps>=REPAIR_COST&&districtHp[2]<100){
          caps-=REPAIR_COST;districtHp[2]=Math.min(100,districtHp[2]+55);cool=0.3;}
        else if(shot.build!=='repair'&&caps>=FAC_COST&&!facilities[shot.district]){
          caps-=FAC_COST;facilities[shot.district]=shot.build;cool=0.3;}
        else cool=0.2;
      }else if(shot&&shot.tap){taps++;cool=0.4;heat+=0.16;
        if(heat>1){happy-=8;cool+=2.2;heat=0.4;}
        else{
          const tx=shot.x+(opts.human?(R()-.5)*44:0),ty=shot.y+(opts.human?(R()-.5)*44:0); // M9.1輕點噪聲
          const dc=crises.filter(c=>!c.dead&&c.type!=='balloon'&&Math.hypot(c.x-tx,c.y-ty)<50)
            .sort((a,b)=>Math.hypot(a.x-tx,a.y-ty)-Math.hypot(b.x-tx,b.y-ty))[0];
          if(dc){cool=1.0;heat+=0.14;
            if((dc.type==='wall'&&!dc.cracked)||dc.type==='tank'){/* 未裂護殼/坦克點不動,已裂護殼輕點收割(M9審修對齊實機) */}
            else if(dc.type==='cluster'){dc.vy*=-0.4;}
            else if(dc.type==='plane'){dc.vx+=(dc.x<tx?-1:1)*110;}
            else if(dc.type==='armor'&&!dc.cracked){dc.cracked=true;dc.hp=1;cracked++;defuse++;score+=8;}
            else{dc.hp--;defuse++;
              if(dc.hp<=0){dc.dead=1;cleared++;score+=15;chain++;}}}
          crises=crises.filter(c=>!c.dead);}
      }else if(shot&&shot.swipe){
        swipes++;cool=0.65;heat+=0.36;if(heat>1){happy-=8;cool+=2.2;heat=0.4;}
        const combo=t-lastBlast<=1.92;let kills=0,swipeBudget=3; // M9.1 combo窗=實機1.5+決策延遲0.42
        for(const c of [...crises].sort((a,b)=>((b.type==='plane'||b.type==='wall')?1:0)-((a.type==='plane'||a.type==='wall')?1:0))){const px=c.x-shot.x1,py=c.y-shot.y1;
          const dx=shot.x2-shot.x1,dy=shot.y2-shot.y1,len=Math.hypot(dx,dy)||1;
          const proj=Math.max(0,Math.min(len,(px*dx+py*dy)/len));
          const dist=Math.hypot(px-dx/len*proj,py-dy/len*proj);
          if(dist<28+c.r){
            if(c.type==='balloon'){c.vy*=-0.6;continue;}
            if(c.type==='ghost'){c.vx+=(shot.x2>shot.x1?90:-90);continue;}
            if(sessionN<5){c.vx+=(shot.x2>shot.x1?110:-110);c.vy*=-0.45;continue;}
            if(c.type==='wall'&&!c.cracked){c.cracked=true;c.hp=1;cracked++;score+=8;c.vy=Math.min(c.vy,20);continue;}
            if(c.type==='armor'&&!c.cracked){c.cracked=true;c.hp=1;cracked++;score+=8;c.vy=Math.min(c.vy,24);continue;}
            if(c.type==='cluster'){c.vy=Math.min(c.vy,22);continue;}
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
      }else if(shot){blasts++;lastBlast=t;cool=0.55+shot.r/130+shot.r/150+(opts.human?0.42:0); // M9.1決策+蓄力延遲
        if(opts.human){shot={...shot,x:shot.x+(R()-.5)*96,y:shot.y+(R()-.5)*72};} // M9.1人因瞄準噪聲
        heat+=0.44*(opts.skills&&opts.skills.includes('b2')?0.7:1);
        if(heat>1){happy-=8;cool+=2.2;heat=0.4;}
        let kills=0,balloonHit=0;
        const damage=(c,dmg,r)=>{
          if(c.type==='balloon'){c.dead=1;balloonHit++;happy-=8;chaos+=2;return;}
          if(c.type==='ghost')return;
          if(c.type==='plane'){c.vx+=(c.x<shot.x?-1:1)*130;return;}
          if((c.type==='armor'||c.type==='wall')&&!c.cracked)return;
          if(c.type==='tank'&&r<85)return;
          if(c.type==='tank')dmg=Math.max(dmg,2);
          c.hp-=dmg;
          if(c.hp<=0&&!c.dead){c.dead=1;kills++;
            if(c.type==='meteor')score+=25;
            if(c.type==='split')for(let i=0;i<2;i++)crises.push({x:c.x+(R()-.5)*46,y:c.y-6,vy:76,vx:(R()-.5)*70,hp:1,r:13,type:'normal',age:0});}};
        for(const c of crises)if(!c.dead&&Math.hypot(c.x-shot.x,c.y-shot.y)<shot.r+c.r)damage(c,1,shot.r);
        // 道具連鎖(油桶/水塔/電塔)與實機同規則
        for(const p of props){if(!p.alive)continue;
          if(Math.hypot(p.x-shot.x,p.y-shot.y)<shot.r+p.r){p.alive=false;
            p.respawn=districtHp[4]>0?9:16;
            if(p.type==='oil')for(const c of [...crises])if(!c.dead&&Math.hypot(c.x-p.x,c.y-p.y)<96+c.r)damage(c,2,96);
            if(p.type==='water'){for(const c of crises)if(c.type==='normal'&&!c.dead&&Math.hypot(c.x-p.x,c.y-p.y)<150){c.dead=1;kills++;}
              happy=Math.min(happyCap(),happy+2);}
            if(p.type==='elec')for(const c of [...crises])if(!c.dead&&c.type!=='balloon'&&Math.hypot(c.x-p.x,c.y-p.y)<160)damage(c,1,160);}}
        let citHit=0;
        for(const p of citizens){if(p.gone)continue;
          if(Math.hypot(p.x-shot.x,p.y-shot.y)<shot.r*0.82){citHit++;p.injured=6;
            const hosp=facilities[Math.min(4,Math.floor(p.x/DW))]==='hosp';
            happy-=(hosp?3:6)*(opts.skills&&opts.skills.includes('g1')?0.7:1);chaos+=1;}}
        cleared+=kills;hitCit+=citHit+balloonHit;citHit+=balloonHit;
        if(kills>=3&&citHit===0)caps+=3; // 完美連鎖才產罐
        if(kills>0&&citHit===0){if(kills>=2)chain++;
          if(kills>=3){perfect++;ult=Math.min(3,ult+(projectsActive.includes('statue')&&perfect%2===0?2:1));
            happy=Math.min(happyCap(),happy+2+(opts.skills&&opts.skills.includes('g2')?2:0));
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
  const nextCarry={hp:districtHp.map(h=>h<=0?40:h<60?Math.round(h+25):Math.min(100,Math.round(h+10))),
    pros:districtHp.map((h,i)=>h>=90?Math.min(5,prosperity[i]+1):h<=0?Math.max(0,prosperity[i]-1):prosperity[i]),
    grudge:hitCit>=3?['grudge']:[]};
  return{win,score,rankScore:score-taxScore-ultScore,taxScore,ultScore,scoreMul,
    cleared,citHit:hitCit,blasts,perfect,happy:Math.max(0,Math.round(happy)),
    survived:Math.round(t),duration,price:+price().toFixed(2),pop:popEnd,alive:aliveEnd,
    left:leftCount,marketHp:districtHp[2],facilities:facilities.filter(Boolean).length,
    facilitiesArr:[...facilities],
    revengeSmashed,revengeStopped,nukeUsed:!!nukeUsed,nextCarry,caps,leaks,swipes,swipeKills,
    comboTail,taps,defuse,cracked,bossKill,fees,emptyLose,leakTypes,
    questsDone:(districtHp[2]>=60)+(price()<=1.35)+(popEnd>=13)+(perfect>=2)};
}
// 技巧策略工廠:可關閉單一動詞測生態位(noSwipe/noTap/noBlast)
function makeSkill(verbs={blast:true,tap:true,swipe:true}){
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
    // Boss優先:核心落地市民恐慌,蓄滿大爆打核心(副核先拆護盾)
    if(verbs.blast&&heat<0.85){
      const bt=(boss2&&!boss2.dead&&boss2.y>30)?boss2:(boss&&!boss.dead&&boss.y>30)?boss:null;
      if(bt&&!crises.some(c=>c.y>H-120&&!['ghost','plane','balloon'].includes(c.type)))
        return{x:bt.x,y:bt.y+bt.vy*0.45,r:82,kills:3,cit:0,type:'boss'};}
    // 輕點:霧(只能點)/未拆甲裝甲優先,單隻逼近危機拆彈
    if(verbs.tap&&heat<0.62){
      const ghost=crises.filter(c=>c.type==='ghost'&&c.y>H-230).sort((a,b)=>b.y-a.y)[0];
      if(ghost)return{tap:true,x:ghost.x,y:ghost.y};
      const armor=crises.filter(c=>c.type==='armor'&&!c.cracked&&c.y>H-210).sort((a,b)=>b.y-a.y)[0];
      if(armor)return{tap:true,x:armor.x,y:armor.y};
      const crackedLow=crises.filter(c=>(c.type==='armor'||c.type==='wall')&&c.cracked&&c.y>H-170).sort((a,b)=>b.y-a.y)[0];
      if(crackedLow&&crackedLow.type==='armor')return{tap:true,x:crackedLow.x,y:crackedLow.y};
    }
    // 甩尾:護殼/紙飛機排/橫排群聚/爆尾連段
    if(verbs.swipe&&sessionN>=5&&heat<0.62){
      let bestLine=null;
      for(const c of crises){if(c.type==='balloon')continue;
        const line=crises.filter(o=>o.type!=='balloon'&&Math.abs(o.y-c.y)<44&&
          (o.hp<=1||(o.type==='wall'&&!o.cracked)||o.type==='plane'));
        const must=line.filter(o=>o.type==='plane'||(o.type==='wall'&&!o.cracked)).length;
        const val=line.length+must*2;
        if(!bestLine||val>bestLine.val)bestLine={val,n:line.length,must,y:c.y};}
      if(bestLine&&(bestLine.must>=2||bestLine.n>=4||(t-lastBlast<=1.92&&bestLine.n>=3)||crises.some(c=>(c.type==='wall'&&!c.cracked||c.type==='plane')&&c.y>H-190&&Math.abs(c.y-bestLine.y)<44)))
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
    for(const c of targets)for(const r of[44,62,82,104]){
      let kills=0,cit=0;
      for(const o of crises)if(Math.hypot(o.x-c.x,o.y-c.y)<r+o.r){
        if(o.type==='balloon')cit+=2;
        else if(o.type==='ghost'||o.type==='plane')kills+=0;
        else if((o.type==='armor'||o.type==='wall')&&!o.cracked)kills+=0;
        else if(o.type==='tank')kills+=r>=85?0.5:0;
        else kills+=o.hp>1?0.4:1;}
      if(c.type==='boss')kills+=2.2;
      for(const p of citizens)if(!p.gone&&Math.hypot(p.x-c.x,p.y-c.y)<r*0.82)cit++;
      const urgent=c.y>H-190?2.2:1;
      const mkt=(Math.floor(c.x/DW)===2&&c.y>H-260)?1.5:1;
      const val=(kills*10-cit*16-(r/104)*2.5)*urgent*mkt;
      if(!best||val>best.val)best={val,x:c.x,y:c.y,r,kills,cit,type:c.type};
    }
    if(!best)return null;
    const urgent=crises.some(c=>c.y>H-150&&!['ghost','plane'].includes(c.type));
    if(best.kills<1.3&&!urgent&&best.type!=='boss'){
      if(verbs.tap&&heat<0.62){
        const lone=crises.filter(c=>!['balloon','wall','tank','plane'].includes(c.type)&&c.y>H-230&&c.hp<=1);
        if(lone.length===1)return{tap:true,x:lone[0].x,y:lone[0].y};}
      return null;}
    if(best.cit>2&&!urgent)return null;
    if(best.type==='boss'&&best.r<82)best.r=104;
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
  maxBlast:({crises})=>{const c=crises[0];return{x:c.x,y:c.y,r:150}},
  random:({R})=>({x:R()*W,y:80+R()*(H-160),r:40+R()*80}),
  centerOnly:()=>({x:W/2,y:H/2,r:80}),
  spamSwipe:({crises})=>{const c=crises[0];return{swipe:true,x1:0,y1:c.y,x2:W,y2:c.y}},
  skill:makeSkill(),
  noSwipe:makeSkill({blast:true,tap:true,swipe:false}),
  noTap:makeSkill({blast:true,tap:false,swipe:true}),
  noBlast:makeSkill({blast:false,tap:true,swipe:true}),
  blastOnly:makeSkill({blast:true,tap:false,swipe:false}),
};
const out={};
for(const[name,fn]of Object.entries(S)){
  let wins=0,score=0,cl=0,hc=0,surv=0,pr=0,popS=0,left=0;const N=300;
  for(let i=0;i<N;i++){const r=run(fn,1000+i*7,{persuade:name.startsWith('skill')||name.startsWith('no'),human:name.startsWith('skill')||name.startsWith('no')});
    wins+=r.win;score+=r.score;cl+=r.cleared;hc+=r.citHit;
    surv+=r.survived;pr+=r.price;popS+=r.pop;left+=r.left;}
  out[name]={winRate:+(wins/N).toFixed(3),score:Math.round(score/N),cleared:+(cl/N).toFixed(1),
    citHit:+(hc/N).toFixed(1),survived:Math.round(surv/N),price:+(pr/N).toFixed(2),
    pop:+(popS/N).toFixed(1),left:+(left/N).toFixed(1)};
  if(name==='skill'){let qw=0,qd=0;for(let i=0;i<N;i++){const r=run(fn,1000+i*7,{skills:['b2','g1','g2','e2']});qw+=r.win;qd+=r.questsDone;}
    out.skillM3={winRate:+(qw/N).toFixed(3),questsDone:+(qd/N).toFixed(2)};
    console.log('skillM3   ',`win ${(qw/N*100).toFixed(0)}% questsDone ${out.skillM3.questsDone}/4`);}
  console.log(name.padEnd(10),`win ${(wins/N*100).toFixed(0)}% score ${out[name].score} cleared ${out[name].cleared} citHit ${out[name].citHit} survived ${out[name].survived}s price x${out[name].price} pop ${out[name].pop}/14 left ${out[name].left}`);
}
// M9 動詞生態閘門:第6局(全動詞/全危機型)技巧變體對照
{
  const gate={};
  for(const name of['skill','noSwipe','noTap','noBlast','blastOnly','tapOnly','swipeOnly']){
    let wins=0,score=0,popS=0,leakS=0,happyS=0,aliveS=0,leftS=0,bkS=0;const lt={};const ranks={SS:0,S:0,A:0,B:0,C:0,D:0};const N=200;
    for(let i=0;i<N;i++){
      const r=run(S[name],7000+i*11,{sessionN:6,persuade:true,human:true,
        caps:60,facilities:['fire',null,'hosp','lamp',null]});
      wins+=r.win;score+=r.score;popS+=r.pop;leakS+=r.leaks;happyS+=r.happy;aliveS+=r.alive;leftS+=r.left;bkS+=r.bossKill;for(const[k,v]of Object.entries(r.leakTypes))lt[k]=(lt[k]||0)+v/N;ranks[rankOf(r,6)]++;}
    gate[name]={winRate:+(wins/N).toFixed(3),score:Math.round(score/N),pop:+(popS/N).toFixed(1),leaks:+(leakS/N).toFixed(1),happy:Math.round(happyS/N),alive:+(aliveS/N).toFixed(1),left:+(leftS/N).toFixed(1),bossKill:+(bkS/N).toFixed(2),leakTypes:Object.fromEntries(Object.entries(lt).map(([k,v])=>[k,+v.toFixed(1)])),
      ranks:Object.fromEntries(Object.entries(ranks).map(([k,v])=>[k,+(v/N).toFixed(2)]))};
    console.log('verbGate',name.padEnd(10),JSON.stringify(gate[name]));}
  out.verbGate=gate;
}
// 連打8局鏈:短局+天氣+跨局帶傷/繁榮/記仇+營運費/富人附加/工程維護+評級拆帳
{
  const chainRun=(fn,persuade)=>{let carry=null,wins=0,scores=[],rankScores=[],smash=0,stop=0,nukes=0,durs=[];
    let caps=0,projects=[],legend=0,ranks=[],swipeUse=0,comboUse=0,prosMax=[],tapUse=0,feesTotal=0;
    let facilities=[null,null,null,null,null];
    const PROJ=[['wheel',80],['lighthouse',160],['statue',320]];
    const PROJ_UP={wheel:6,lighthouse:8,statue:12};
    for(let g=1;g<=8;g++){let gw=0,gs=0,grs=0,gr={SS:0,S:0,A:0,B:0,C:0,D:0};
      // M9營運費:局數遞增+富人附加+繁榮/設施維護+工程維護,窮人不負債,付不起工程停擺
      const richFee=caps>120?Math.ceil((caps-120)*0.15):0;
      const upkeep=(4+2*g)+richFee
        +(carry?carry.pros.reduce((a,v)=>a+(v>=4?(v-3)*6:0),0):0)
        +facilities.filter(Boolean).length*(2+Math.ceil(g/2))
        +projects.reduce((a,id)=>a+(PROJ_UP[id]||0),0);
      const paid=Math.min(caps,upkeep);caps-=paid;feesTotal+=paid;
      const projectsActive=paid>=upkeep?[...projects]:[];
      for(const[id,cost]of PROJ)if(!projects.includes(id)&&caps>=cost){caps-=cost;projects.push(id);}
      for(let i=0;i<150;i++){const r=run(fn,5000+i*13+g*101,{sessionN:g,carry,persuade,caps,projects,projectsActive,legend,human:persuade,facilities});
        gw+=r.win;gs+=r.score;grs+=r.rankScore;smash+=r.revengeSmashed;stop+=r.revengeStopped;nukes+=r.nukeUsed;
        swipeUse+=r.swipes;comboUse+=r.comboTail;tapUse+=r.taps;
        gr[rankOf(r,g,legend)]++;
        if(i===0){carry=r.nextCarry;durs.push(r.duration);caps=r.caps;facilities=r.facilitiesArr;
          prosMax.push(Math.max(...carry.pros));
          if(r.win&&g>=8)legend++;}}
      wins+=gw/150;scores.push(Math.round(gs/150));rankScores.push(Math.round(grs/150));
      ranks.push(Object.fromEntries(Object.entries(gr).map(([k,v])=>[k,+(v/150).toFixed(2)])));}
    return{winRate:+(wins/8).toFixed(3),scores,rankScores,durations:durs,ranks,prosMax,
      capsEnd:caps,projects,legend,feesTotal,facilities:facilities.filter(Boolean).length,
      swipesPerGame:+(swipeUse/1200).toFixed(1),comboPerGame:+(comboUse/1200).toFixed(2),tapsPerGame:+(tapUse/1200).toFixed(1),
      revengeSmashed:+(smash/1200).toFixed(3),revengeStopped:+(stop/1200).toFixed(3),
      nukeRate:+(nukes/1200).toFixed(3)};};
  out.chainSkill=chainRun(S.skill,true);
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
}
if(process.argv.includes('--json'))console.log(JSON.stringify(out));
