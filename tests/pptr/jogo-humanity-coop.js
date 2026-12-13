// HUMANITY & AI coop: lógica de sala com 2 páginas (transporte local simulado;
// o transporte real Supabase Realtime foi provado via WebSocket — o Chromium
// de teste não tem internet). Presence/accept/start/inputs/host autoritativo.
const puppeteer=require('/home/hatch/workspace/elevart-gestao/tests/pptr/node_modules/puppeteer-core');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const SHIM=`
window.__bus=new BroadcastChannel('ryuji-fake-sb');
window.supabase={createClient:function(){
  return { channel:function(name,opts){
    var key=opts.config.presence.key, handlers={presence:[],broadcast:{}}, pres={};
    var ch={
      on:function(type,filter,cb){ if(type==='presence')handlers.presence.push(cb); else handlers.broadcast[filter.event]=cb; return ch; },
      subscribe:function(cb){ setTimeout(function(){cb('SUBSCRIBED');},30); return ch; },
      track:function(meta){ pres[key]=[meta]; window.__bus.postMessage({kind:'presence',id:key,meta:meta});
        window.__bus.postMessage({kind:'who'}); firePres(); return Promise.resolve('ok'); },
      presenceState:function(){ return pres; },
      send:function(msg){ window.__bus.postMessage({kind:'bc',from:key,event:msg.event,payload:msg.payload}); return Promise.resolve('ok'); }
    };
    function firePres(){ handlers.presence.forEach(function(cb){cb();}); }
    window.__bus.onmessage=function(e){ var m=e.data; if(!m)return;
      if(m.kind==='presence'&&m.id!==key){ pres[m.id]=[m.meta]; firePres(); }
      else if(m.kind==='who'&&pres[key]){ window.__bus.postMessage({kind:'presence',id:key,meta:pres[key][0]}); }
      else if(m.kind==='bc'&&m.from!==key&&handlers.broadcast[m.event]){ handlers.broadcast[m.event]({payload:m.payload}); }
    };
    return ch;
  }, removeChannel:function(){} };
}};
`;
(async()=>{
 const browser=await puppeteer.launch({executablePath:'/opt/hatch/bin/hatch-chromium-sandbox',pipe:true,headless:true,args:['--no-sandbox','--disable-gpu','--allow-file-access-from-files']});
 async function mk(){
   const page=await browser.newPage();
   page.on('pageerror',e=>console.log('pageerror',e.message));
   page.on('console',m=>{if(m.type()==='error')console.log('console',m.text().slice(0,160))});
   await page.setViewport({width:915,height:412,isMobile:true,hasTouch:true});
   await page.evaluateOnNewDocument((shim)=>{
     localStorage.setItem('aventura-explorador-v1',JSON.stringify({unlocked:6,coins:50,owned:{pistol:true},weapon:'pistol',sound:false,musicStopped:true,alienVersion:1}));
     Object.defineProperty(navigator,'onLine',{get:function(){return true}}); eval(shim);
   },SHIM);
   await page.goto('file:///home/hatch/workspace/elevart-gestao/jogo-explorador.html',{waitUntil:'load'});
   await sleep(600);
   return page;
 }
 const host=await mk(), guest=await mk();
 const code=await host.evaluate(async()=>{ await window.__game.coopCreate(); return window.__game.coop; });
 console.log('host created',JSON.stringify(code));
 await guest.evaluate(async(c)=>{ await window.__game.coopJoin(c); },code.code);
 await sleep(1200);
 console.log('host after join',JSON.stringify(await host.evaluate(()=>window.__game.coop)));
 console.log('guest after join',JSON.stringify(await guest.evaluate(()=>window.__game.coop)));
 await host.evaluate(()=>window.__game.coopStartTogether());
 await sleep(800);
 console.log('host state',await host.evaluate(()=>window.__game.state),JSON.stringify(await host.evaluate(()=>window.__game.coop)));
 console.log('guest state',await guest.evaluate(()=>window.__game.state),JSON.stringify(await guest.evaluate(()=>window.__game.coop)));
 const gx0=await host.evaluate(()=>window.__game.coop.remote&&window.__game.coop.remote.x);
 await guest.evaluate(()=>{ window.__game.keys.right=true; });
 await sleep(1500);
 await guest.evaluate(()=>{ window.__game.keys.right=false; });
 const gx1=await host.evaluate(()=>window.__game.coop.remote&&window.__game.coop.remote.x);
 const guestRemote=await guest.evaluate(()=>window.__game.coop.remote);
 const guestPlayer=await guest.evaluate(()=>({x:Math.round(window.__game.player.x),y:Math.round(window.__game.player.y)}));
 console.log('guestSim moved on host:',gx0,'->',gx1,'guest sees host avatar:',JSON.stringify(guestRemote),'guest player:',JSON.stringify(guestPlayer));
 await host.screenshot({path:'/home/hatch/workspace/elevart-gestao/tests/jogo-humanity-ai/coop-host.png'});
 await guest.screenshot({path:'/home/hatch/workspace/elevart-gestao/tests/jogo-humanity-ai/coop-guest.png'});
 const ok=gx1>gx0+40 && guestRemote && guestRemote.visible;
 console.log(ok?'COOP LOGIC PASS':'COOP LOGIC FAIL');
 await browser.close();
 process.exit(ok?0:1);
})().catch(e=>{console.error(e);process.exit(1)});
