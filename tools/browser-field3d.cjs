// Run with the source directory served on localhost:4173.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

async function check(){
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true, args:['--enable-unsafe-swiftshader']
  });
  const errors=[];
  fs.mkdirSync('artifacts',{recursive:true});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:720}});
    page.on('pageerror',e=>errors.push(e.stack));
    page.on('console',m=>{if(m.type()==='error'||m.text().includes('switched to classic'))errors.push(m.text());});
    page.on('response',r=>{if(r.status()>=400)errors.push(r.url());});
    const url='http://127.0.0.1:4173/?debug=1';
    await page.goto(url);
    await page.waitForFunction(()=>window.VS && state==='title');
    const shot=async name=>page.screenshot({path:'artifacts/field3d-'+name+'.png'});
    await shot('title');
    const results=await page.evaluate(()=>{
      function verify(key){
        render(.016);
        const gl=document.getElementById('world3d').getContext('webgl2');
        if(!Field3D.active||gl.getError()!==gl.NO_ERROR)throw Error(key);
        if(ctx.canvas.id!=='c')throw Error('overlay context leaked');
      }
      const classes=Object.keys(CLASSES),maps=['forest','castle','heart',...ZN39_ORDER],types=Object.keys(ETYPES);
      for(const [i,cls] of classes.entries()){
        startRun(cls);state='paused';G.pending=0;
        const races=Object.keys(RACES);
        G.race=races[i%races.length];
        P.moving=true;P.vx=.8;P.vy=.6;P.atk=.42;
        verify(cls);
      }
      startRun('shaman');state='paused';G.pending=0;
      G.shaman92={...G.shaman92,totems:[{i:1,x:-90,y:0},{i:2,x:80,y:0}]};
      G.hollowBell93={phase:'ritual',shrines:[{x:-140,y:80,lit:true}],lit:0,charge:.5};
      G.duoEscort91={x:150,y:85,phase:'travel',first:'tibo'};
      Object.keys(PDRAW).forEach((k,i)=>picks.push({k,x:-120+i*42,y:-110}));
      verify('field objects');
      startRun('rogue');state='paused';G.pending=0;
      for(const map of maps){
        G.map=map;mapApply();obReset();P.x=1150;P.y=560;obGrid();obFree(P,P.r+1);
        verify(map);enterTown();verify('town '+map);exitTown();
      }
      G.map='forest';mapApply();obReset();
      for(let i=0;i<types.length;i+=24){
        enemies=[];
        for(const [j,key] of types.slice(i,i+24).entries()){
          spawnEnemy(key,{x:P.x+(j%6-2.5)*67,y:P.y+(Math.floor(j/6)-1.5)*73});
        }
        verify('enemy group '+i);
      }
      return {classes:classes.length,maps:maps.length,enemyTypes:types.length};
    });
    console.log(results);
    await page.evaluate(()=>{
      startRun('mage');G.pending=0;state='play';G.obSeed=456711;P.x=1060;P.y=500;obReset();obGrid();
      P.inv=5;G.moved=true;
      for(let i=0;i<15;i++)spawnEnemy(['wisp','bat','bone','wolf','armor'][i%5],{x:P.x+210*Math.sin(i*2.4),y:P.y+154*Math.cos(i*2.4)});
    });
    const pos=await page.evaluate(()=>P.x);
    await page.keyboard.down('d');
    await page.waitForFunction(x=>P.x>x+12,pos,{timeout:5000});
    await page.keyboard.up('d');
    await shot('hunt');
    for(const expected of ['Overhead','Classic','Hunt']){
      await page.keyboard.press('v');
      await page.waitForFunction(s=>Field3D.camera.startsWith(s)&&Field3D.active===(s!=='Classic'),expected,{timeout:4000});
    }
    await page.evaluate(()=>{state='paused';});
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>W===390);
    await shot('mobile');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await page.evaluate(()=>{goSettings('pause');});
    await page.locator('#fieldCamera').click();
    assert.equal(await page.evaluate(()=>save.fieldCamera),1);
    await page.reload();
    await page.waitForFunction(()=>window.VS);
    assert.equal(await page.evaluate(()=>Field3D.camera.startsWith('Overhead')),true);
    await page.addInitScript(()=>{
      const get=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(kind,...args){return kind==='webgl2'?null:get.call(this,kind,...args);};
    });
    assert.deepEqual(errors,[]);
    await page.reload();
    await page.waitForFunction(()=>window.VS);
    assert.equal(await page.evaluate(()=>{startRun('rogue');render(.016);return !Field3D.active&&$('world3d').hidden&&$('fx3d').hidden;}),true);
    assert.deepEqual(errors.filter(e=>!e.includes('WebGL 2 unavailable')),[]);
    console.log('Camera, movement, mobile, saved preference and fallback passed.');
  }finally{await browser.close();}
}
check().catch(e=>{console.error(e);process.exitCode=1;});
