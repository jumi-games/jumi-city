// Greybox sim: 蓄力引爆 verb. Crises drift toward districts; citizens wander.
// Player picks (x,y,radius) per blast with cooldown ~ radius. Score = crises cleared
// chain bonus; citizens caught = happiness loss. Happiness 0 = lose. 90s run, waves escalate.
function rng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
const W=390,H=560;
function run(strategy,seed){
  const R=rng(seed);let t=0,happy=100,score=0,cleared=0,hitCit=0,blasts=0,perfect=0;
  let crises=[],citizens=[];
  for(let i=0;i<14;i++)citizens.push({x:30+R()*(W-60),y:80+R()*(H-160),vx:(R()-.5)*14,vy:(R()-.5)*14});
  let spawnT=0,cool=0,chain=0,heat=0;
  const dt=0.1;
  while(t<90&&happy>0){
    t+=dt;spawnT-=dt;cool-=dt;heat=Math.max(0,heat-dt*0.55);
    const wave=1+t/30; // escalate
    if(spawnT<=0){spawnT=Math.max(0.4,1.18-wave*0.22);
      const kind=R();const type=kind<0.62?'normal':kind<0.8?'fast':kind<0.92?'tank':'split';
      crises.push({x:20+R()*(W-40),y:-20,vy:(type==='fast'?95:type==='tank'?34:55)*(0.85+R()*0.3),vx:(R()-.5)*22,
        hp:type==='tank'?3:1,r:type==='tank'?26:17,type,age:0});}
    for(const c of crises){c.x+=c.vx*dt;c.y+=c.vy*dt;c.age+=dt;
      if(c.x<16||c.x>W-16)c.vx*=-1;}
    for(const p of citizens){p.x+=p.vx*dt;p.y+=p.vy*dt;
      if(p.x<14||p.x>W-14)p.vx*=-1;if(p.y<60||p.y>H-40)p.vy*=-1;}
    // crises landing hurt city
    for(const c of crises)if(c.y>H-46&&!c.dead){c.dead=1;happy-=c.type==='tank'?14:8;chain=0;}
    crises=crises.filter(c=>!c.dead);
    if(cool<=0&&crises.length){
      const shot=strategy({crises,citizens,t,R,happy});
      if(shot){blasts++;cool=0.55+shot.r/130; // charge+recovery: spamming small blasts overheats
        heat+=0.34; if(heat>1){happy-=6;cool+=1.6;heat=0.4;} // overheat: cat dizzy, city hurt
        let kills=0;
        for(const c of crises){const d=Math.hypot(c.x-shot.x,c.y-shot.y);
          if(d<shot.r+c.r){c.hp--;if(c.hp<=0){c.dead=1;kills++;
            if(c.type==='split')for(let i=0;i<2;i++)crises.push({x:c.x+(R()-.5)*40,y:c.y,vy:70,vx:(R()-.5)*60,hp:1,r:13,type:'normal',age:0});}}}
        let citHit=0;
        for(const p of citizens)if(Math.hypot(p.x-shot.x,p.y-shot.y)<shot.r*0.82){citHit++;p.x=30+R()*(W-60);p.y=H-70;}
        cleared+=kills;hitCit+=citHit;
        if(kills>0&&citHit===0){chain++;if(kills>=3){perfect++;score+=kills*10+chain*15;}else score+=kills*10+chain*3;}
        else chain=0;
        happy-=citHit*4;
        crises=crises.filter(c=>!c.dead);
      } else cool=0.2;
    }
  }
  return{win:t>=90&&happy>0,score,cleared,hitCit,blasts,perfect,happy:Math.max(0,Math.round(happy)),survived:Math.round(t)};
}
const S={
  idle:()=>null,
  spamTap:({crises})=>{const c=crises[0];return{x:c.x,y:c.y,r:26}},           // always tiny blast at first crisis
  maxBlast:({crises})=>{const c=crises[0];return{x:c.x,y:c.y,r:150}},          // always huge
  random:({R})=>({x:R()*W,y:80+R()*(H-160),r:40+R()*80}),
  centerOnly:()=>({x:W/2,y:H/2,r:80}),
  skill:({crises,citizens})=>{ // aim cluster centroid, radius fitted to cluster, avoid citizens, wait for value
    let best=null;
    for(const c of crises)for(const r of[44,62,82,104]){
      let kills=0,cit=0;
      for(const o of crises)if(Math.hypot(o.x-c.x,o.y-c.y)<r+o.r)kills+=o.hp>1?0.4:1;
      for(const p of citizens)if(Math.hypot(p.x-c.x,p.y-c.y)<r*0.82)cit++;
      const urgent=c.y>H-190?2.2:1;
      const val=(kills*10-cit*16-(r/104)*2.5)*urgent;
      if(!best||val>best.val)best={val,x:c.x,y:c.y,r,kills,cit};
    }
    if(!best)return null;
    const urgent=crises.some(c=>c.y>H-150);
    if(best.kills<1.6&&!urgent)return null; // patience: wait for cluster
    if(best.cit>2&&!urgent)return null;
    return best;
  },
};
for(const[name,fn]of Object.entries(S)){
  let wins=0,score=0,cl=0,hc=0,surv=0;const N=300;
  for(let i=0;i<N;i++){const r=run(fn,1000+i*7);wins+=r.win;score+=r.score;cl+=r.cleared;hc+=r.hitCit;surv+=r.survived;}
  console.log(name.padEnd(10),`win ${(wins/N*100).toFixed(0)}% score ${(score/N).toFixed(0)} cleared ${(cl/N).toFixed(1)} citHit ${(hc/N).toFixed(1)} survived ${(surv/N).toFixed(0)}s`);
}
