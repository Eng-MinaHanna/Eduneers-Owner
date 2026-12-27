/* Eduneers advanced motion — GSAP layer, safe if CDN fails */
(function(){
"use strict";
if(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)return;
function ready(fn){document.readyState!=="loading"?fn():document.addEventListener("DOMContentLoaded",fn)}
ready(function(){
 var G=window.gsap; if(!G)return; // site works fully without CDN
 // 120Hz: GSAP's ticker is requestAnimationFrame-driven and follows the
 // display refresh rate. No ticker.fps() cap is set anywhere (that would
 // cap below the panel rate); tweens animate transform/opacity only.
 var EASE="expo.out";
 // Entrance stagger for cards/blocks as they appear (IntersectionObserver, once each)
 var sel=".card,.uni-block,.block,.kpi,.group-card,.user-card,.lecture-card,.contact-card,.student,.rank-row,.audit-row,.log-row";
 var io=new IntersectionObserver(function(es){es.forEach(function(e,i){
   if(e.isIntersecting){io.unobserve(e.target);
     G.fromTo(e.target,{opacity:0,y:14,scale:.98},{opacity:1,y:0,scale:1,duration:.45,ease:EASE,delay:Math.min(i,8)*.04,force3D:true,clearProps:"transform,opacity"});}
 });},{threshold:.08});
 function watch(root){(root||document).querySelectorAll(sel).forEach(function(el){if(!el.dataset.motionSeen){el.dataset.motionSeen=1;io.observe(el)}})}
 watch();
 // New content (tab switch / re-render): stagger in + watch new cards, debounced
 var t; new MutationObserver(function(){clearTimeout(t);t=setTimeout(watch,120)}).observe(document.body,{childList:true,subtree:true});
 // Tab switching: fade/slide the visible pane
 document.addEventListener("click",function(ev){
   var tab=ev.target.closest&&ev.target.closest(".tab,.top-tab,.tab-item,.mode,.chip,.filter-chip");
   if(!tab)return;
   requestAnimationFrame(function(){
     var pane=document.querySelector(".view-section:not([hidden])")||document.querySelector("main");
     if(pane)G.fromTo(pane,{opacity:.35,y:8},{opacity:1,y:0,duration:.35,ease:EASE,force3D:true,clearProps:"transform,opacity"});
   });
 },true);
 // Popup / modal / drawer spring-like pop when added to DOM
 new MutationObserver(function(ms){ms.forEach(function(m){m.addedNodes.forEach(function(n){
   if(n.nodeType!==1)return;
   var pop=n.matches&&n.matches(".center-card,.login-card,.sheet-setup,.sidebar")?n:(n.querySelector&&n.querySelector(".center-card,.login-card,.sheet-setup"));
   if(pop)G.fromTo(pop,{opacity:0,scale:.95,y:10},{opacity:1,scale:1,y:0,duration:.4,ease:"back.out(1.6)",force3D:true,clearProps:"transform,opacity"});
 })})}).observe(document.body,{childList:true,subtree:true});
 // KPI number counters (Arabic-Indic + western digits), animate on change
 function toNum(s){var d={"٠":0,"١":1,"٢":2,"٣":3,"٤":4,"٥":5,"٦":6,"٧":7,"٨":8,"٩":9};
   s=String(s).replace(/[٠-٩]/g,function(c){return d[c]}).replace(/[,٬\s]/g,"");
   var m=s.match(/-?\d+(\.\d+)?/);return m?parseFloat(m[0]):null}
 function fmt(n,dec){return n.toLocaleString("en-US",{minimumFractionDigits:dec,maximumFractionDigits:dec})}
 function count(el){
   if(el.dataset.counting)return;
   var raw=el.textContent,target=toNum(raw); if(target===null||target===0)return;
   var dec=(raw.match(/\.\d+/)||[""])[0].length? (raw.match(/\.\d+/)[0].length-1):0;
   var suffix=raw.replace(/[\d٠-٩,٬.\s]/g,"");
   el.dataset.counting=1; var obj={v:0};
   G.to(obj,{v:target,duration:.9,ease:"power3.out",onUpdate:function(){el.textContent=fmt(obj.v,dec)+suffix},
     onComplete:function(){el.textContent=raw;delete el.dataset.counting}});
 }
 function scanKpi(){document.querySelectorAll(".kpi-value,.kpi .value,[data-count]").forEach(count)}
 scanKpi(); var kt; new MutationObserver(function(){clearTimeout(kt);kt=setTimeout(scanKpi,400)})
   .observe(document.body,{childList:true,subtree:true,characterData:true});
 // Magnetic micro-interaction, desktop fine-pointer only, subtle
 if(matchMedia("(hover:hover) and (pointer:fine)").matches){
   var magEv=null,magRaf=0;
   document.addEventListener("pointermove",function(ev){
     // Coalesce to one layout read + tween per animation frame (120Hz-safe,
     // no layout thrash from raw pointermove frequency).
     magEv=ev; if(magRaf)return;
     magRaf=requestAnimationFrame(function(){magRaf=0;var e=magEv;if(!e)return;
       var b=e.target.closest&&e.target.closest(".btn,.big-btn,.google-btn"); if(!b)return;
       var r=b.getBoundingClientRect(),x=(e.clientX-r.left-r.width/2)/r.width,y=(e.clientY-r.top-r.height/2)/r.height;
       G.to(b,{x:x*4,y:y*3,duration:.3,ease:"power2.out",force3D:true,overwrite:"auto"});
     });
   });
   document.addEventListener("pointerout",function(ev){
     var b=ev.target.closest&&ev.target.closest(".btn,.big-btn,.google-btn");
     if(b)G.to(b,{x:0,y:0,duration:.45,ease:"elastic.out(1,.5)",force3D:true,overwrite:"auto"});
   });
 }
 // Smooth accordion for <details>
 document.querySelectorAll("details").forEach(function(d){
   d.addEventListener("toggle",function(){if(d.open){var c=d.querySelector(":scope>*:not(summary)");
     if(c)G.fromTo(c,{opacity:0,y:-6},{opacity:1,y:0,duration:.3,ease:EASE,force3D:true,clearProps:"transform,opacity"})}});
 });
});
})();
