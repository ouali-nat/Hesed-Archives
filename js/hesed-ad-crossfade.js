(function () {
"use strict";
var DURATION=900, CLEANUP=DURATION+120, states=new WeakMap();
function clearTransition(state){
 var t=state.transition;if(!t)return;
 if(t.timer)window.clearTimeout(t.timer);
 if(t.img)t.img.classList.remove("hesed-ad-image-current","hesed-ad-image-current-in");
 if(t.parent){
  t.parent.classList.remove("hesed-ad-image-stage","hesed-ad-image-animating");
  t.parent.style.position=t.savedPosition;
  t.parent.style.height=t.savedHeight;
  t.parent.style.minHeight=t.savedMinHeight;
  t.parent.style.overflow=t.savedOverflow;
 }
 state.transition=null;
}
function waitForImage(img){
 if(img.complete&&img.naturalWidth>0)return Promise.resolve();
 if(typeof img.decode==="function")return img.decode().catch(function(){});
 return new Promise(function(resolve){
  img.addEventListener("load",resolve,{once:true});
  img.addEventListener("error",resolve,{once:true});
  window.setTimeout(resolve,1500);
 });
}
function prepareSlot(slot){
 if(states.has(slot))return;
 var state={transition:null};states.set(slot,state);
 function transitionImage(img,oldSrc){
  if(!img||!oldSrc||oldSrc===img.getAttribute("src"))return;
  var parent=img.parentElement;if(!parent)return;
  clearTransition(state);
  var rect=img.getBoundingClientRect();if(!rect.width||!rect.height)return;
  var t={img:img,parent:parent,savedPosition:parent.style.position,savedHeight:parent.style.height,savedMinHeight:parent.style.minHeight,savedOverflow:parent.style.overflow,timer:null};
  state.transition=t;
  parent.classList.add("hesed-ad-image-stage","hesed-ad-image-animating");
  if(getComputedStyle(parent).position==="static")parent.style.position="relative";
  parent.style.height=Math.ceil(rect.height)+"px";
  parent.style.minHeight=Math.ceil(rect.height)+"px";
  parent.style.overflow="hidden";
  // La nouvelle image reste masquée pendant l'animation du cadre.
  img.classList.add("hesed-ad-image-current");
  waitForImage(img).then(function(){
   if(state.transition!==t)return;
   parent.classList.remove("hesed-ad-image-animating");
   img.classList.add("hesed-ad-image-current-in");
   t.timer=window.setTimeout(function(){if(state.transition===t)clearTransition(state);},CLEANUP);
  });
 }
 var observer=new MutationObserver(function(records){
  records.forEach(function(r){
   if(r.type==="attributes"&&r.attributeName==="src")transitionImage(r.target,r.oldValue);
  });
 });
 observer.observe(slot,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:["src"]});
}
function scan(root){
 if(!root||!root.querySelectorAll)return;
 if(root.matches&&root.matches(".ad-slot[id^='ad-']"))prepareSlot(root);
 root.querySelectorAll(".ad-slot[id^='ad-']").forEach(prepareSlot);
}
function start(){
 scan(document);
 var observer=new MutationObserver(function(records){
  records.forEach(function(r){r.addedNodes.forEach(function(n){if(n.nodeType===1)scan(n);});});
 });
 observer.observe(document.documentElement,{childList:true,subtree:true});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();