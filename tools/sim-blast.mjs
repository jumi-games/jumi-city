// M2 greybox sim: 蓄力引爆 + 市民作息聚集 + 經濟鏈(市場受損→物價→離城→稅收/幸福)
// + 設施門(消防站自動滅火/醫院減傷/燈籠回幸福,罐蓋購買,蓋哪區影響哪區)。
// M6:連打短局(90/75/60)+密度波浪+天氣演化+新危機(裝甲/霧相位/流星)+事件池擴大
// +街區跨局帶傷修復/繁榮+記仇砸市場+低谷憤怒核彈。局內時鐘 16:00 起,市民依作息聚集。
// 策略:idle/spamTap/maxBlast/random/centerOnly 必須全輸;skill(瞄群聚避市民+蓋設施+修市場)明顯贏。
function rng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
const W=390,H=560,DW=W/5; // 5 街區:0住宅 1金庫 2市場 3夜市 4港邊
const FAC_COST=25,REPAIR_COST=15;
function run(strategy,seed,opts={}){
  const R=rng(seed);let t=0,happy=100,score=0,cleared=0,hitCit=0,blasts=0,perfect=0,caps=opts.caps||0;
  let crises=[];
  const sessionN=opts.sessionN||1,duration=sessionN<=1?90:sessionN===2?75:60;
  const weatherId=opts.weather||(sessionN===3?(seed%2?'storm':'fog'):sessionN===4?'festival':'sun');
  const carry=opts.carry||null;
  const districtHp=carry?[...carry.hp]:[100,100,100,100,100];
  const prosperity=carry?[...carry.pros]:[0,0,0,0,0];
  const repairing=districtHp.map(h=>h<70);
  let revenge=carry&&carry.grudge&&carry.grudge.length?{at:16+R()*8,state:'wait',t:0}:null;
  let nukeUsed=false,revengeSmashed=0,revengeStopped=0,chaosFired=[];const leakTimes=[];
  const facilities=opts.facilities?[...opts.facilities]:[null,null,null,null,null];
  const citizens=[];
  for(let i=0;i<14;i++)citizens.push({x:30+R()*(W-60),y:H-96-R()*30,home:i%5,job:[1,2,3,4,2][i%5],
    gone:false,injured:0,jit:(R()-.5)*46});
  let spawnT=0,cool=0,chain=0,heat=0,chaos=0,taxT=0,fireT=0,leftCount=0,lastBlast=-9,swipes=0,swipeKills=0,comboTail=0,leaks=0,taps=0,defuse=0;
  const dt=0.1;
  const priceMul=opts.skills&&opts.skills.includes('e2')?0.65:1;
  const price=()=>1+(100-districtHp[2])*0.018*priceMul*(1-0.05*prosperity[2])*((repairing[2]&&districtHp[2]<70)?0.55:1);
  const popRatio=()=>citizens.filter(c=>!c.gone).length/14;
  function scheduleTarget(c,hour){
    if(c.gone)return -1;
    if(c.injured>0)return facilities.includes('hosp')?facilities.indexOf('hosp'):c.home;
    if(hour>=22||hour<6)return c.home;
    if(hour>=17&&hour<22)return (c.home+c.job)%3===0?2:3;
    if(hour>=7&&hour<17)return c.job;
    return 2;
  }
  while(t<duration&&happy>0){
    t+=dt;spawnT-=dt;cool-=dt;heat=Math.max(0,heat-dt*0.34); // 與實機一致:蓄力熱衰減
    const hour=(16+t/15)%24;
    const wave=1+t/30;
    const wavePh=t%12,waveMul=wavePh<5?0.62:wavePh<9?1.55:1; // M6 密度波浪
    if(spawnT<=0&&t<duration-4){
      const sessMul=sessionN>=8?Math.max(0.82,0.84-(opts.legend||0)*0.01):[1.05,1,0.96,0.92,0.88,0.84,0.82][Math.min(6,sessionN-1)]; // M7 難度曲線與實機對齊
      spawnT=Math.max(0.34,(0.96-(t/duration)*0.55)*waveMul*sessMul); // M8與實機對齊
      const fr=t/duration,roll=R();let type='normal';
      // M6審修兩段擲骰與 index.html 對齊:新危機獨立機率,氣球/快速不被吃掉
      if(sessionN>=4&&fr>0.3&&roll<0.06)type='meteor';
      else if(sessionN>=3&&fr>0.22&&roll<0.14)type='ghost';
      else if(sessionN>=2&&fr>0.18&&roll<0.24)type='armor';
      else{const kind=R();
        if(t>12&&kind<0.14)type='balloon';else if(t>8&&kind<0.3)type='fast';
        else if(fr>0.28&&kind<0.44)type='tank';else if(fr>0.4&&kind<0.56)type='split';}
      const wind=weatherId==='storm'?18:weatherId==='wind'?26:0;
      let sx=20+R()*(W-40);const rich=prosperity.map((v,i)=>v>=4?i:-1).filter(i=>i>=0);
        if(rich.length&&R()<0.16*rich.length){const di=rich[Math.floor(R()*rich.length)];sx=di*DW+14+R()*(DW-28);}
        crises.push({x:sx,y:-20,
        vy:(type==='fast'?118:type==='meteor'?148:type==='tank'?36:type==='armor'?42:type==='ghost'?38:type==='balloon'?40:55)
          *(0.85+R()*0.3)*(weatherId==='fog'?0.88:1)*(sessionN>=6?1+0.03*(sessionN-5)+(opts.legend||0)*0.02:1)*((opts.projects||[]).includes('lighthouse')?0.93:1),
        vx:(R()-.5)*22+wind*0.4,
        hp:type==='tank'?3:type==='armor'?2:1,
        r:type==='tank'?27:type==='armor'?20:type==='balloon'?16:17,type,age:0});}
    // M6 事件池:第3局起兩次;停電/遊行/地震/氣球節/流星雨簡化效應
    for(const at of(sessionN>=3?[duration*0.34,duration*0.66]:[duration*0.45])){
      if(t>=at&&!chaosFired.includes(at)){chaosFired.push(at);
        let pool=['fish','rat','hungry',...(sessionN>=2?['blackout','parade']:[]),
          ...(sessionN>=3?['quake','balloonFest']:[]),...(sessionN>=4?['meteor']:[]),...(sessionN>=6?['typhoon']:[])];
        // M6審修:新事件保證槽與 index.html 對齊
        if(sessionN>=2){const newest=sessionN>=6?['typhoon']:sessionN>=4?['meteor']:sessionN===3?['quake','balloonFest']:['blackout','parade'];
          const slot=sessionN===2?chaosFired.length===1:chaosFired.length===2;
          if(slot)pool=pool.filter(k=>newest.includes(k));}
        const kind=pool[Math.floor(R()*pool.length)];
        if(kind==='parade')happy=Math.min(100,happy+5);
        else if(kind==='quake')districtHp[Math.floor(R()*5)]=Math.max(0,districtHp[Math.floor(R()*5)]-8);
        else if(kind==='balloonFest')for(let i=0;i<4;i++)crises.push({x:50+i*90,y:-30-i*44,vy:40,vx:0,hp:1,r:16,type:'balloon',age:0});
        else if(kind==='meteor')for(let i=0;i<5;i++)crises.push({x:36+R()*(W-72),y:-30-i*52,vy:148,vx:0,hp:1,r:15,type:'meteor',age:0});
        else if(kind==='rat')for(let i=0;i<4;i++)crises.push({x:W/5+40,y:-30-i*30,vy:96,vx:0,hp:1,r:14,type:'rat',age:0});
        else if(kind==='fish')for(let i=0;i<5;i++)crises.push({x:40+R()*(W-80),y:-30-i*36,vy:86,vx:0,hp:1,r:16,type:'fish',age:0});
        else if(kind==='hungry')happy=Math.max(1,happy-3);
        else if(kind==='typhoon')for(const c of crises)c.vx+=55;}}
    // M6 帶傷自動修復到70
    districtHp.forEach((hp,di)=>{if(repairing[di]&&hp>0&&hp<70)districtHp[di]=Math.min(70,hp+dt*0.55);});
    // M6 記仇砸市場:技巧策略會勸退(輕點),其他策略不處理真砸
    if(revenge&&revenge.state==='wait'&&t>=revenge.at){revenge.state='charge';revenge.t=0;}
    else if(revenge&&revenge.state==='charge'){revenge.t+=dt;
      if(opts.persuade&&revenge.t>1){revenge.state='done';revengeStopped++;caps+=5;}
      else if(revenge.t>=5){revenge.state='done';revengeSmashed++;
        districtHp[2]=Math.max(0,districtHp[2]-18);}}
    // M6 低谷憤怒核彈:技巧策略低谷時用一次
    while(leakTimes.length&&t-leakTimes[0]>=12)leakTimes.shift();
    if(!nukeUsed&&opts.persuade&&t>15&&(happy<20||(leakTimes.length>=4&&happy<32))){
      nukeUsed=true;let n=0;
      for(const c of crises)if(c.type!=='balloon'){c.dead=1;n++;}
      crises=crises.filter(c=>!c.dead);happy=Math.min(100,happy+10);score+=n*15;chaos=0;}
    for(const c of crises){c.x+=c.vx*dt;c.y+=c.vy*dt;c.age+=dt;
      if(c.x<16||c.x>W-16)c.vx*=-1;}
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
    }else if(pr<1.25&&happy>55){
      for(const p of citizens)if(p.gone&&R()<dt*0.08){p.gone=false;p.x=R()<.5?4:W-4;}
    }
    happy-=(pr-1)*0.7*dt;
    if(facilities.includes('lamp')&&hour>=17&&hour<23)happy+=0.45*dt;
    if((opts.projects||[]).includes('wheel'))happy+=0.12*dt;
    happy=Math.min(100,happy);
    taxT+=dt;
    if(taxT>=5){taxT=0;const alive=districtHp.filter(h=>h>0).length;
      const prosSum=prosperity.reduce((a,b)=>a+b,0);
      score+=Math.round((alive*4+prosSum)*popRatio()*(weatherId==='festival'?1.5:1));
      caps+=Math.round(alive*0.25*popRatio());}
    fireT-=dt;
    if(fireT<=0){fireT=2.5;
      facilities.forEach((f,di)=>{if(f!=='fire')return;
        const c=crises.find(c=>!c.dead&&c.type==='normal'&&Math.floor(c.x/DW)===di&&c.y>H-320);
        if(c){c.dead=true;cleared++;score+=6;}});
      crises=crises.filter(c=>!c.dead);}
    chaos=Math.max(0,chaos-dt*(facilities.includes('police')?0.22:0.05));
    for(const c of crises)if(c.y>H-46&&!c.dead){c.dead=1;
      if(c.type==='balloon'){happy=Math.min(100,happy+4);continue;}
      if(c.type==='fish'){happy=Math.min(100,happy+3);caps+=3;continue;}
      if(c.type==='rat'){caps=Math.max(0,caps-4);continue;}
      chain=0;leaks++;leakTimes.push(t);
      const di=Math.min(4,Math.floor(c.x/DW));
      districtHp[di]=Math.max(0,districtHp[di]-(c.type==='tank'?30:c.type==='meteor'?24:19));
      happy-=c.type==='tank'?10:c.type==='meteor'?8:5.5;}
    crises=crises.filter(c=>!c.dead);
    if(cool<=0&&crises.length){
      let shot=strategy({crises,citizens,t,R,happy,caps,districtHp,facilities,price:pr,sessionN,lastBlast,heat});
      if(shot&&shot.build){
        if(shot.build==='repair'&&caps>=REPAIR_COST&&districtHp[2]<100){
          caps-=REPAIR_COST;districtHp[2]=Math.min(100,districtHp[2]+55);cool=0.3;}
        else if(shot.build!=='repair'&&caps>=FAC_COST&&!facilities[shot.district]){
          caps-=FAC_COST;facilities[shot.district]=shot.build;cool=0.3;}
        else cool=0.2;
      }else if(shot&&shot.tap){taps++;cool=0.4;heat+=0.2;if(heat>1){happy-=8;cool+=2.2;heat=0.4;}
        const dc=crises.find(c=>!c.dead&&c.type!=='balloon'&&Math.hypot(c.x-shot.x,c.y-shot.y)<50);
        if(dc){cool=1.0;heat+=0.18;dc.hp--;defuse++;if(dc.hp<=0){dc.dead=1;cleared++;score+=15;chain++;caps+=1;}} // M8審修與實機對齊:拆中冷卻1.0/熱+0.38/分15
        crises=crises.filter(c=>!c.dead);
      }else if(shot&&shot.swipe){ // M7 甩尾:走廊傷1氣球只推,爆後1.5秒組合技x2
        swipes++;cool=0.5;heat+=0.3;if(heat>1){happy-=8;cool+=2.2;heat=0.4;}
        const combo=t-lastBlast<=1.5;let kills=0;
        for(const c of crises){const px=c.x-shot.x1,py=c.y-shot.y1;
          const dx=shot.x2-shot.x1,dy=shot.y2-shot.y1,len=Math.hypot(dx,dy)||1;
          const proj=Math.max(0,Math.min(len,(px*dx+py*dy)/len));
          const dist=Math.hypot(px-dx/len*proj,py-dy/len*proj);
          if(dist<34+c.r){if(c.type==='balloon'){c.vy*=-0.6;continue;}
            if(c.type==='ghost'&&(c.age%2)>=1.2)continue;
            if(c.type==='armor'||c.type==='tank'){c.vy=Math.min(c.vy,30);continue;}
            c.hp--;c.vy=Math.min(c.vy,26);
            if(c.hp<=0){c.dead=1;kills++;}}}
        cleared+=kills;swipeKills+=kills;
        if(kills>0){score+=Math.round(kills*14*(combo?2:1));
          if(combo){comboTail++;chain++;}}
        crises=crises.filter(c=>!c.dead);
      }else if(shot){blasts++;lastBlast=t;cool=0.55+shot.r/130+shot.r/150+(opts.human?0.3:0); // M8真人化反應延遲
        if(opts.human){shot={...shot,x:shot.x+(R()-.5)*72,y:shot.y+(R()-.5)*54};} // 瞄準誤差 // +蓄力時間(實機按住才有大圈)
        heat+=0.52*(opts.skills&&opts.skills.includes('b2')?0.7:1);if(heat>1){happy-=8;cool+=2.2;heat=0.4;} // 與實機一致:過熱懲罰
        let kills=0;
        let balloonHit=0;
        for(const c of crises){const d=Math.hypot(c.x-shot.x,c.y-shot.y);
          if(d<shot.r+c.r){if(c.type==='balloon'){c.dead=1;balloonHit++;happy-=8;chaos+=2;continue;}
            if(c.type==='ghost'&&(c.age%2)>=1.2)continue; // 幽靈期炸不到
            c.hp--;if(c.hp<=0){c.dead=1;kills++;
            if(c.type==='meteor')score+=25;
            if(c.type==='split')for(let i=0;i<2;i++)crises.push({x:c.x+(R()-.5)*40,y:c.y,vy:70,vx:(R()-.5)*60,hp:1,r:13,type:'normal',age:0});}}}
        let citHit=0;
        for(const p of citizens){if(p.gone)continue;
          if(Math.hypot(p.x-shot.x,p.y-shot.y)<shot.r*0.82){citHit++;p.injured=6;
            const hosp=facilities[Math.min(4,Math.floor(p.x/DW))]==='hosp';
            happy-=(hosp?3:6)*(opts.skills&&opts.skills.includes('g1')?0.7:1);chaos+=1;}}
        cleared+=kills;hitCit+=citHit+balloonHit;citHit+=balloonHit;if(kills>0)caps+=kills>=3&&citHit===0?2:1;
        if(kills>0&&citHit===0){if(kills>=2)chain++;if(kills>=3){perfect++;happy=Math.min(100,happy+2+(opts.skills&&opts.skills.includes('g2')?2:0));}score+=Math.round(kills*8+chain*6+(kills>=3?45:0));} // M8分數模型與實機blast()逐字對齊
        else chain=0;
        if(chaos>=5){score=Math.max(0,score-80);chaos=Math.max(0,chaos-3);cool+=0.8;}
        crises=crises.filter(c=>!c.dead);
      }else cool=0.2;
    }
  }
  if(t>=duration-14&&happy>0&&opts.human){score+=500;if(sessionN>=7)score+=350;} // M8 Boss分對齊實機(500/副核350)
  score+=Math.floor(perfect/3)*180; // 大招清屏分近似對齊
  const nextCarry={hp:districtHp.map(h=>h<=0?40:h<60?Math.round(h+25):Math.min(100,Math.round(h+10))),
    pros:districtHp.map((h,i)=>h>=90?Math.min(5,prosperity[i]+1):h<=0?Math.max(0,prosperity[i]-1):prosperity[i]),
    grudge:hitCit>=3?['grudge']:[]};
  return{win:t>=duration&&happy>0,score,cleared,hitCit,blasts,perfect,happy:Math.max(0,Math.round(happy)),
    survived:Math.round(t),duration,price:+price().toFixed(2),pop:citizens.filter(c=>!c.gone).length,
    left:leftCount,marketHp:districtHp[2],facilities:facilities.filter(Boolean).length,
    revengeSmashed,revengeStopped,nukeUsed:!!nukeUsed,nextCarry,caps,leaks,swipes,swipeKills,comboTail,taps,defuse,
    questsDone:(districtHp[2]>=60)+(price()<=1.35)+(citizens.filter(c=>!c.gone).length>=13)+(perfect>=2)};
}
const S={
  idle:()=>null,
  spamTap:({crises,R})=>{const c=crises[0];return{tap:true,x:c.x+(R()-.5)*160,y:c.y+(R()-.5)*160}}, // M8亂點拆彈退化:瞄不準+過熱
  tapOnly:({crises,heat})=>{if(heat>0.8)return null;const c=crises.filter(o=>o.type!=='balloon').sort((a,b)=>b.y-a.y)[0];return c?{tap:true,x:c.x,y:c.y}:null}, // M8審修:精準純拆彈退化(實機曾139下S2848零漏)必須輸
  maxBlast:({crises})=>{const c=crises[0];return{x:c.x,y:c.y,r:150}},
  random:({R})=>({x:R()*W,y:80+R()*(H-160),r:40+R()*80}),
  centerOnly:()=>({x:W/2,y:H/2,r:80}),
  spamSwipe:({crises})=>{const c=crises[0];return{swipe:true,x1:0,y1:c.y,x2:W,y2:c.y}}, // M7 退化:亂甩
  skill:({crises,citizens,t,caps,districtHp,facilities,price,sessionN,lastBlast})=>{
    // M7 甩尾:第5局起,橫排>=3或爆後組合窗內優先甩尾
    if(sessionN>=5){let bestLine=null;
      for(const c of crises){if(c.type==='balloon')continue;
        const n=crises.filter(o=>o.type!=='balloon'&&Math.abs(o.y-c.y)<44&&o.hp<=1).length;
        if(!bestLine||n>bestLine.n)bestLine={n,y:c.y};}
      if(bestLine&&(bestLine.n>=3||(t-lastBlast<=1.5&&bestLine.n>=2)))
        return{swipe:true,x1:0,y1:bestLine.y,x2:W,y2:bestLine.y};}
    if(price>1.5&&caps>=REPAIR_COST)return{build:'repair'};
    if(caps>=FAC_COST&&!facilities[2])return{build:'fire',district:2};
    if(caps>=FAC_COST&&!facilities[3]&&t>35)return{build:'hosp',district:3};
    let best=null;
    for(const c of crises)for(const r of[44,62,82,104]){
      let kills=0,cit=0;
      for(const o of crises)if(Math.hypot(o.x-c.x,o.y-c.y)<r+o.r){if(o.type==='balloon')cit+=2;else if(o.type==='ghost'&&(o.age%2)>=1.2)kills+=0;else kills+=o.hp>1?0.4:1;}
      for(const p of citizens)if(!p.gone&&Math.hypot(p.x-c.x,p.y-c.y)<r*0.82)cit++;
      const urgent=c.y>H-190?2.2:1;
      const mkt=(Math.floor(c.x/DW)===2&&c.y>H-260)?1.5:1;
      const val=(kills*10-cit*16-(r/104)*2.5)*urgent*mkt;
      if(!best||val>best.val)best={val,x:c.x,y:c.y,r,kills,cit};
    }
    if(!best)return null;
    const urgent=crises.some(c=>c.y>H-150);
    if(best.kills<1.6&&!urgent)return null;
    if(best.cit>2&&!urgent)return null;
    // M8輕點拆彈:單隻逼近危機精準拆(不傷市民),真人誤差下仍可
    const lone=crises.filter(c=>c.type!=='balloon'&&c.y>H-230&&c.hp<=1);
    if(lone.length===1&&best.kills<2)return{tap:true,x:lone[0].x,y:lone[0].y,r:0};
    return best;
  },
};
const out={};
for(const[name,fn]of Object.entries(S)){
  let wins=0,score=0,cl=0,hc=0,surv=0,pr=0,pop=0,left=0;const N=300;
  for(let i=0;i<N;i++){const r=run(fn,1000+i*7,{persuade:name==='skill',human:name==='skill'});wins+=r.win;score+=r.score;cl+=r.cleared;hc+=r.hitCit;
    surv+=r.survived;pr+=r.price;pop+=r.pop;left+=r.left;}
  out[name]={winRate:+(wins/N).toFixed(3),score:Math.round(score/N),cleared:+(cl/N).toFixed(1),
    citHit:+(hc/N).toFixed(1),survived:Math.round(surv/N),price:+(pr/N).toFixed(2),
    pop:+(pop/N).toFixed(1),left:+(left/N).toFixed(1)};
  if(name==='skill'){let qw=0,qd=0;for(let i=0;i<N;i++){const r=run(fn,1000+i*7,{skills:['b2','g1','g2','e2']});qw+=r.win;qd+=r.questsDone;}
    out.skillM3={winRate:+(qw/N).toFixed(3),questsDone:+(qd/N).toFixed(2)};
    console.log('skillM3   ',`win ${(qw/N*100).toFixed(0)}% questsDone ${out.skillM3.questsDone}/4(技能線 b2/g1/g2/e2)`);}
  console.log(name.padEnd(10),`win ${(wins/N*100).toFixed(0)}% score ${out[name].score} cleared ${out[name].cleared} citHit ${out[name].citHit} survived ${out[name].survived}s price x${out[name].price} pop ${out[name].pop}/14 left ${out[name].left}`);
}
// M6 連打4局鏈:短局+天氣演化+跨局帶傷/繁榮/記仇,技巧 vs 掛機
{
  // M7 連打8局鏈:疲勞點第5局後仍有解鎖(甩尾5/颱風6/雙核7/傳奇8),罐蓋工程sink,評級門檻縮放
  const chainRun=(fn,persuade)=>{let carry=null,wins=0,scores=[],smash=0,stop=0,nukes=0,durs=[];
    let caps=0,projects=[],legend=0,ranks=[],swipeUse=0,comboUse=0,prosMax=[],tapUse=0;
    const PROJ=[['wheel',80],['lighthouse',160],['statue',320]];
    for(let g=1;g<=8;g++){let gw=0,gs=0,gr={SS:0,S:0,A:0,B:0,C:0,D:0};
      // 繁榮維護費+工程sink(每局開局)
      const upkeep=carry?carry.pros.reduce((a,v)=>a+(v>=4?(v-3)*6:0),0):0;
      if(caps>=upkeep)caps-=upkeep;
      else if(carry)carry={...carry,pros:carry.pros.map(v=>v>=4?v-1:v)};
      for(const[id,cost]of PROJ)if(!projects.includes(id)&&caps>=cost){caps-=cost;projects.push(id);}
      for(let i=0;i<150;i++){const r=run(fn,5000+i*13+g*101,{sessionN:g,carry,persuade,caps,projects,legend,human:persuade});
        gw+=r.win;gs+=r.score;smash+=r.revengeSmashed;stop+=r.revengeStopped;nukes+=r.nukeUsed;
        swipeUse+=r.swipes;comboUse+=r.comboTail;tapUse+=r.taps;
        const rm=1+0.05*Math.min(7,g-1)+0.10*legend,sThr=(r.duration>=90?2600:r.duration>=75?2200:1950)*rm;
        const q=r.leaks+r.hitCit<=14&&r.left<=6; // M8審修與實機對齊:離城>6無S/SS
        gr[r.score>=sThr*1.3&&q?'SS':r.score>=sThr&&q?'S':r.score>=sThr*0.72?'A':r.score>=sThr*0.45?'B':r.score>=sThr*0.22?'C':'D']++;
        if(i===0){carry=r.nextCarry;durs.push(r.duration);caps=r.caps;
          prosMax.push(Math.max(...carry.pros));
          if(r.win&&g>=8)legend++;}}
      wins+=gw/150;scores.push(Math.round(gs/150));
      ranks.push(Object.fromEntries(Object.entries(gr).map(([k,v])=>[k,+(v/150).toFixed(2)])));}
    return{winRate:+(wins/8).toFixed(3),scores,durations:durs,ranks,prosMax,
      capsEnd:caps,projects,legend,
      swipesPerGame:+(swipeUse/1200).toFixed(1),comboPerGame:+(comboUse/1200).toFixed(2),tapsPerGame:+(tapUse/1200).toFixed(1),
      revengeSmashed:+(smash/1200).toFixed(3),revengeStopped:+(stop/1200).toFixed(3),
      nukeRate:+(nukes/1200).toFixed(3)};};
  out.chainSkill=chainRun(S.skill,true);
  out.chainIdle=chainRun(S.idle,false);
  console.log('chainSkill',JSON.stringify(out.chainSkill));
  console.log('chainIdle ',JSON.stringify(out.chainIdle));
  // 記仇場景:帶傷+記仇開局,技巧勸退 vs 掛機被砸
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
