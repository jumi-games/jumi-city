// M2 greybox sim: 蓄力引爆 + 市民作息聚集 + 經濟鏈(市場受損→物價→離城→稅收/幸福)
// + 設施門(消防站自動滅火/醫院減傷/燈籠回幸福,罐蓋購買,蓋哪區影響哪區)。
// 90s 一局,局內時鐘 16:00 起 +6 小時(下班→買菜→夜市→回家),市民依作息聚集。
// 策略:idle/spamTap/maxBlast/random/centerOnly 必須全輸;skill(瞄群聚避市民+蓋設施+修市場)明顯贏。
function rng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
const W=390,H=560,DW=W/5; // 5 街區:0住宅 1金庫 2市場 3夜市 4港邊
const FAC_COST=25,REPAIR_COST=15;
function run(strategy,seed,opts={}){
  const R=rng(seed);let t=0,happy=100,score=0,cleared=0,hitCit=0,blasts=0,perfect=0,caps=opts.caps||0;
  let crises=[];
  const districtHp=[100,100,100,100,100];
  const facilities=opts.facilities?[...opts.facilities]:[null,null,null,null,null];
  const citizens=[];
  for(let i=0;i<14;i++)citizens.push({x:30+R()*(W-60),y:H-96-R()*30,home:i%5,job:[1,2,3,4,2][i%5],
    gone:false,injured:0,jit:(R()-.5)*46});
  let spawnT=0,cool=0,chain=0,heat=0,chaos=0,taxT=0,fireT=0,leftCount=0;
  const dt=0.1;
  const priceMul=opts.skills&&opts.skills.includes('e2')?0.65:1;
  const price=()=>1+(100-districtHp[2])*0.018*priceMul;
  const popRatio=()=>citizens.filter(c=>!c.gone).length/14;
  function scheduleTarget(c,hour){
    if(c.gone)return -1;
    if(c.injured>0)return facilities.includes('hosp')?facilities.indexOf('hosp'):c.home;
    if(hour>=22||hour<6)return c.home;
    if(hour>=17&&hour<22)return (c.home+c.job)%3===0?2:3;
    if(hour>=7&&hour<17)return c.job;
    return 2;
  }
  while(t<90&&happy>0){
    t+=dt;spawnT-=dt;cool-=dt;heat=Math.max(0,heat-dt*0.34); // 與實機一致:蓄力熱衰減
    const hour=(16+t/15)%24;
    const wave=1+t/30;
    if(spawnT<=0&&t<86){spawnT=Math.max(0.5,1.18-(t/90)*0.68);
      const kind=R();let type='normal';
      if(t>12&&kind<0.14)type='balloon';else if(t>8&&kind<0.3)type='fast';
      else if(t>25&&kind<0.44)type='tank';else if(t>35&&kind<0.56)type='split';
      crises.push({x:20+R()*(W-40),y:-20,vy:(type==='fast'?118:type==='tank'?36:type==='balloon'?40:55)*(0.85+R()*0.3),vx:(R()-.5)*22,
        hp:type==='tank'?3:1,r:type==='tank'?27:type==='balloon'?16:17,type,age:0});}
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
    happy=Math.min(100,happy);
    taxT+=dt;
    if(taxT>=5){taxT=0;const alive=districtHp.filter(h=>h>0).length;
      score+=Math.round(alive*4*popRatio());caps+=Math.round(alive*0.25*popRatio());}
    fireT-=dt;
    if(fireT<=0){fireT=2.5;
      facilities.forEach((f,di)=>{if(f!=='fire')return;
        const c=crises.find(c=>!c.dead&&c.type==='normal'&&Math.floor(c.x/DW)===di&&c.y>H-320);
        if(c){c.dead=true;cleared++;score+=6;}});
      crises=crises.filter(c=>!c.dead);}
    chaos=Math.max(0,chaos-dt*(facilities.includes('police')?0.22:0.05));
    for(const c of crises)if(c.y>H-46&&!c.dead){c.dead=1;
      if(c.type==='balloon'){happy=Math.min(100,happy+4);continue;}
      chain=0;
      const di=Math.min(4,Math.floor(c.x/DW));
      districtHp[di]=Math.max(0,districtHp[di]-(c.type==='tank'?28:16));
      happy-=c.type==='tank'?8:4;}
    crises=crises.filter(c=>!c.dead);
    if(cool<=0&&crises.length){
      const shot=strategy({crises,citizens,t,R,happy,caps,districtHp,facilities,price:pr});
      if(shot&&shot.build){
        if(shot.build==='repair'&&caps>=REPAIR_COST&&districtHp[2]<100){
          caps-=REPAIR_COST;districtHp[2]=Math.min(100,districtHp[2]+55);cool=0.3;}
        else if(shot.build!=='repair'&&caps>=FAC_COST&&!facilities[shot.district]){
          caps-=FAC_COST;facilities[shot.district]=shot.build;cool=0.3;}
        else cool=0.2;
      }else if(shot){blasts++;cool=0.55+shot.r/130+shot.r/150; // +蓄力時間(實機按住才有大圈)
        heat+=0.52*(opts.skills&&opts.skills.includes('b2')?0.7:1);if(heat>1){happy-=8;cool+=2.2;heat=0.4;} // 與實機一致:過熱懲罰
        let kills=0;
        let balloonHit=0;
        for(const c of crises){const d=Math.hypot(c.x-shot.x,c.y-shot.y);
          if(d<shot.r+c.r){if(c.type==='balloon'){c.dead=1;balloonHit++;happy-=8;chaos+=2;continue;}
            c.hp--;if(c.hp<=0){c.dead=1;kills++;
            if(c.type==='split')for(let i=0;i<2;i++)crises.push({x:c.x+(R()-.5)*40,y:c.y,vy:70,vx:(R()-.5)*60,hp:1,r:13,type:'normal',age:0});}}}
        let citHit=0;
        for(const p of citizens){if(p.gone)continue;
          if(Math.hypot(p.x-shot.x,p.y-shot.y)<shot.r*0.82){citHit++;p.injured=6;
            const hosp=facilities[Math.min(4,Math.floor(p.x/DW))]==='hosp';
            happy-=(hosp?3:6)*(opts.skills&&opts.skills.includes('g1')?0.7:1);chaos+=1;}}
        cleared+=kills;hitCit+=citHit+balloonHit;citHit+=balloonHit;if(kills>0)caps+=kills>=3&&citHit===0?2:1;
        if(kills>0&&citHit===0){chain++;if(kills>=3){perfect++;happy=Math.min(100,happy+2+(opts.skills&&opts.skills.includes('g2')?2:0));score+=kills*10+chain*15;}else score+=kills*10+chain*3;}
        else chain=0;
        if(chaos>=5){score=Math.max(0,score-80);chaos=Math.max(0,chaos-3);cool+=0.8;}
        crises=crises.filter(c=>!c.dead);
      }else cool=0.2;
    }
  }
  return{win:t>=90&&happy>0,score,cleared,hitCit,blasts,perfect,happy:Math.max(0,Math.round(happy)),
    survived:Math.round(t),price:+price().toFixed(2),pop:citizens.filter(c=>!c.gone).length,
    left:leftCount,marketHp:districtHp[2],facilities:facilities.filter(Boolean).length,
    questsDone:(districtHp[2]>=60)+(price()<=1.35)+(citizens.filter(c=>!c.gone).length>=13)+(perfect>=2)};
}
const S={
  idle:()=>null,
  spamTap:({crises})=>{const c=crises[0];return{x:c.x,y:c.y,r:26}},
  maxBlast:({crises})=>{const c=crises[0];return{x:c.x,y:c.y,r:150}},
  random:({R})=>({x:R()*W,y:80+R()*(H-160),r:40+R()*80}),
  centerOnly:()=>({x:W/2,y:H/2,r:80}),
  skill:({crises,citizens,t,caps,districtHp,facilities,price})=>{
    if(price>1.5&&caps>=REPAIR_COST)return{build:'repair'};
    if(caps>=FAC_COST&&!facilities[2])return{build:'fire',district:2};
    if(caps>=FAC_COST&&!facilities[3]&&t>35)return{build:'hosp',district:3};
    let best=null;
    for(const c of crises)for(const r of[44,62,82,104]){
      let kills=0,cit=0;
      for(const o of crises)if(Math.hypot(o.x-c.x,o.y-c.y)<r+o.r){if(o.type==='balloon')cit+=2;else kills+=o.hp>1?0.4:1;}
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
    return best;
  },
};
const out={};
for(const[name,fn]of Object.entries(S)){
  let wins=0,score=0,cl=0,hc=0,surv=0,pr=0,pop=0,left=0;const N=300;
  for(let i=0;i<N;i++){const r=run(fn,1000+i*7);wins+=r.win;score+=r.score;cl+=r.cleared;hc+=r.hitCit;
    surv+=r.survived;pr+=r.price;pop+=r.pop;left+=r.left;}
  out[name]={winRate:+(wins/N).toFixed(3),score:Math.round(score/N),cleared:+(cl/N).toFixed(1),
    citHit:+(hc/N).toFixed(1),survived:Math.round(surv/N),price:+(pr/N).toFixed(2),
    pop:+(pop/N).toFixed(1),left:+(left/N).toFixed(1)};
  if(name==='skill'){let qw=0,qd=0;for(let i=0;i<N;i++){const r=run(fn,1000+i*7,{skills:['b2','g1','g2','e2']});qw+=r.win;qd+=r.questsDone;}
    out.skillM3={winRate:+(qw/N).toFixed(3),questsDone:+(qd/N).toFixed(2)};
    console.log('skillM3   ',`win ${(qw/N*100).toFixed(0)}% questsDone ${out.skillM3.questsDone}/4(技能線 b2/g1/g2/e2)`);}
  console.log(name.padEnd(10),`win ${(wins/N*100).toFixed(0)}% score ${out[name].score} cleared ${out[name].cleared} citHit ${out[name].citHit} survived ${out[name].survived}s price x${out[name].price} pop ${out[name].pop}/14 left ${out[name].left}`);
}
if(process.argv.includes('--json'))console.log(JSON.stringify(out));
