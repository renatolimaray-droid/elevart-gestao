const puppeteer=require("puppeteer-core");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const browser=await puppeteer.launch({executablePath:"/opt/hatch/bin/hatch-chromium-sandbox",pipe:true,headless:true,
  args:["--no-sandbox","--disable-gpu","--allow-file-access-from-files","--autoplay-policy=no-user-gesture-required"]});
 const page=await browser.newPage();
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 page.on("console",m=>{if(m.type()==="error"&&!/manifest|CORS|service worker/i.test(m.text()))errors.push(m.text())});
 await page.setViewport({width:412,height:915,isMobile:true,hasTouch:true});
 await page.goto("file:///home/hatch/workspace/elevart-gestao/afinador.html",{waitUntil:"load",timeout:30000});
 await sleep(600);
 const checks=[];const ok=(n,c)=>checks.push((c?"PASS ":"FAIL ")+n);
 ok("home abre, card Bateria existe",await page.evaluate(()=>!!document.querySelector('[data-go="bateria"]')));
 ok("ferramentas antigas preservadas (15 cards)",await page.evaluate(()=>document.querySelectorAll(".tools-grid .tool-card").length===15));
 // abre bateria pelo card
 await page.evaluate(()=>document.querySelector('[data-go="bateria"]').click());
 await sleep(400);
 ok("painel bateria visivel",await page.evaluate(()=>!document.getElementById("panel-bateria").hidden));
 ok("12 pads",await page.evaluate(()=>document.querySelectorAll(".bat-pad").length===12));
 await page.screenshot({path:"/home/hatch/workspace/your_files/afinador-bateria-2026-12-22/bateria-412x915.png"});
 // toca pad caixa (pointerdown no centro)
 await page.evaluate(()=>{const el=document.querySelector('[data-note="38"]');const r=el.getBoundingClientRect();
   el.dispatchEvent(new PointerEvent("pointerdown",{clientX:r.left+r.width/2,clientY:r.top+r.height/2,bubbles:true}));});
 await sleep(1500);
 let st=await page.evaluate(()=>window.__batState());
 console.log("STATE apos pad",JSON.stringify(st));
 ok("samples reais carregados",st.ready===true);
 ok("status pronta",await page.evaluate(()=>/pronta/.test(document.getElementById("batStatus").textContent)));
 // loop rock
 await page.evaluate(()=>document.querySelector('[data-loop="rock"]').click());
 await sleep(1200);
 st=await page.evaluate(()=>window.__batState());console.log("STATE loop",JSON.stringify(st));
 ok("loop rock tocando",st.playing==="loop:rock"&&st.bpm===120);
 // para loop tocando de novo
 await page.evaluate(()=>document.querySelector('[data-loop="rock"]').click());
 await sleep(300);
 ok("loop para no 2o toque",await page.evaluate(()=>window.__batState().playing===null));
 // metronomo
 await page.evaluate(()=>document.getElementById("batMetro").click());
 await sleep(800);
 ok("metronomo ligado",await page.evaluate(()=>window.__batState().metro===true));
 await page.evaluate(()=>document.getElementById("batStop").click());
 await sleep(200);
 ok("parar tudo",await page.evaluate(()=>{const s=window.__batState();return !s.metro&&!s.playing}));
 // gravar ritmo: 1 compasso a 200bpm p/ teste rapido (contagem 1.2s + loop 1.2s)
 await page.evaluate(()=>{document.getElementById("batBars").value="1";
   const bpm=document.getElementById("batBpm");bpm.value="200";bpm.dispatchEvent(new Event("input"));});
 await page.evaluate(()=>document.getElementById("batRec").click());
 await sleep(1600); // contagem acabou, gravando
 for(const note of ["36","38","42","49"]){
   await page.evaluate(n=>{const el=document.querySelector('[data-note="'+n+'"]');const r=el.getBoundingClientRect();
     el.dispatchEvent(new PointerEvent("pointerdown",{clientX:r.left+r.width/2,clientY:r.top+r.height/2,bubbles:true}));},note);
   await sleep(280);
 }
 await sleep(1600);
 st=await page.evaluate(()=>window.__batState());console.log("STATE gravado",JSON.stringify(st));
 ok("ritmo gravado com batidas",st.mine>=3);
 ok("loop gravado tocando sozinho",st.playing==="mine:mine");
 ok("salvo no aparelho",await page.evaluate(()=>!!localStorage.getItem("elevart.bateria.v1")));
 await page.screenshot({path:"/home/hatch/workspace/your_files/afinador-bateria-2026-12-22/bateria-gravando-loop.png"});
 // exportar WAV
 await page.evaluate(()=>document.getElementById("batExport").click());
 await sleep(2500);
 ok("WAV exportado p/ baixar",await page.evaluate(()=>{const a=document.getElementById("batDownload");return !a.hidden&&a.href.startsWith("blob:")}));
 const wavSize=await page.evaluate(async()=>{const a=document.getElementById("batDownload");const b=await (await fetch(a.href)).blob();return b.size});
 console.log("WAV bytes",wavSize);
 ok("WAV com tamanho real (>200KB)",wavSize>200000);
 // regressao: outras abas
 for(const tab of ["afinar","metronomo","ferramentas","treino","ideias","player","estudio","planos","inicio"]){
   await page.evaluate(t=>showTab(t),tab);await sleep(150);
   ok("aba "+tab+" abre",await page.evaluate(t=>!document.querySelector('[data-tab="'+t+'"].tab-panel').hidden,tab));
 }
 ok("sem overflow horizontal",await page.evaluate(()=>document.documentElement.scrollWidth<=412));
 // paisagem
 await page.setViewport({width:915,height:412,isMobile:true,hasTouch:true});
 await page.evaluate(()=>showTab("bateria"));await sleep(400);
 ok("paisagem sem overflow",await page.evaluate(()=>document.documentElement.scrollWidth<=915));
 await page.screenshot({path:"/home/hatch/workspace/your_files/afinador-bateria-2026-12-22/bateria-paisagem-915x412.png"});
 console.log(checks.join("\n"));console.log("ERRORS",JSON.stringify(errors));
 await browser.close();
 process.exitCode=checks.some(c=>c.startsWith("FAIL"))||errors.length?1:0;
})().catch(e=>{console.error("ERRO",e);process.exit(2)});
