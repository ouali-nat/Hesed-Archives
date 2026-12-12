(function () {
"use strict";
var DURATION=900, CLEANUP=DURATION+120, states=new WeakMap();
function clearImageTransition(state){
 var t=state.imageTransition;if(!t)return;
 if(t.timer)window.clearTimeout(t.timer);
 if(t.img)t.img.classList.remove("hesed-ad-image-current","hesed-ad-image-current-in");
 if(t.parent){
  t.parent.classList.remove("hesed-ad-image-stage","hesed-ad-image-animating");
  t.parent.style.position=t.savedPosition;
  t.parent.style.height=t.savedHeight;
  t.parent.style.minHeight=t.savedMinHeight;
  t.parent.style.overflow=t.savedOverflow;
 }
 state.imageTransition=null;
}
function removeLayer(slot,state){
 if(state.timer)window.clearTimeout(state.timer);state.timer=null;
 if(state.layer&&state.layer.parentNode)state.layer.parentNode.removeChild(state.layer);
 state.layer=null;slot.classList.remove("hesed-ad-crossfade-active");
 if(state.savedMinHeight!==null){slot.style.minHeight=state.savedMinHeight;state.savedMinHeight=null;}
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
 var state={layer:null,timer:null,savedMinHeight:null,imageTransition:null};states.set(slot,state);
 function keepOldContent(node){
  if(!node||node.nodeType!==1||node.classList.contains("hesed-ad-transition-layer")||!node.classList.contains("ad-slot-card"))return;
  removeLayer(slot,state);var rect=slot.getBoundingClientRect();state.savedMinHeight=slot.style.minHeight;
  if(rect.height>0)slot.style.minHeight=Math.ceil(rect.height)+"px";
  var layer=node.cloneNode(true);layer.classList.add("hesed-ad-transition-layer");layer.setAttribute("aria-hidden","true");layer.setAttribute("inert","");
  layer.querySelectorAll("[id]").forEach(function(el){el.removeAttribute("id");});layer.removeAttribute("id");slot.classList.add("hesed-ad-crossfade-active");slot.appendChild(layer);state.layer=layer;
  state.timer=window.setTimeout(function(){removeLayer(slot,state);},CLEANUP+2200);
 }
 function revealNewContent(nodes){
  var fresh=Array.prototype.filter.call(nodes||[],function(n){return n&&n.nodeType===1&&!n.classList.contains("hesed-ad-transition-layer");});
  if(!fresh.length||!state.layer)return;
  Promise.all(fresh.map(function(n){var imgs=Array.prototype.slice.call(n.matches("img")?[n]:n.querySelectorAll("img"));return Promise.all(imgs.map(waitForImage));})).then(function(){
   fresh.forEach(function(n){n.classList.add("hesed-ad-crossfade-in");});
   if(state.layer)state.layer.classList.add("hesed-ad-crossfade-out");
   if(state.timer)window.clearTimeout(state.timer);
   state.timer=window.setTimeout(function(){removeLayer(slot,state);},CLEANUP);
  });
 }
 // Transition d'image sans clone : l'ancienne image disparaît, l'animation
 // occupe le même cadre, puis la nouvelle image apparaît après décodage.
 function transitionImage(img,oldSrc){
  if(!img||!oldSrc||oldSrc===img.getAttribute("src"))return;
  var parent=img.parentElement;if(!parent)return;
  clearImageTransition(state);
  var rect=img.getBoundingClientRect();if(!rect.width||!rect.height)return;
  var t={img:img,parent:parent,savedPosition:parent.style.position,savedHeight:parent.style.height,savedMinHeight:parent.style.minHeight,savedOverflow:parent.style.overflow,timer:null};
  state.imageTransition=t;
  parent.classList.add("hesed-ad-image-stage","hesed-ad-image-animating");
  if(getComputedStyle(parent).position==="static")parent.style.position="relative";
  parent.style.height=Math.ceil(rect.height)+"px";
  parent.style.minHeight=Math.ceil(rect.height)+"px";
  parent.style.overflow="hidden";
  img.classList.add("hesed-ad-image-current");
  waitForImage(img).then(function(){
   if(state.imageTransition!==t)return;
   parent.classList.remove("hesed-ad-image-animating");
   img.classList.add("hesed-ad-image-current-in");
   t.timer=window.setTimeout(function(){if(state.imageTransition===t)clearImageTransition(state);},CLEANUP);
  });
 }
 var observer=new MutationObserver(function(records){records.forEach(function(r){
  if(r.type==="attributes"&&r.attributeName==="src"){transitionImage(r.target,r.oldValue);return;}
  if(r.type!=="childList"||r.target!==slot)return;
  Array.prototype.forEach.call(r.removedNodes,keepOldContent);revealNewContent(r.addedNodes);
 });});
 observer.observe(slot,{childList:true,subtree:true,attributes:true,attributeOldValue:true,attributeFilter:["src"]});
}
function scan(root){if(!root||!root.querySelectorAll)return;if(root.matches&&root.matches(".ad-slot[id^='ad-']"))prepareSlot(root);root.querySelectorAll(".ad-slot[id^='ad-']").forEach(prepareSlot);}
function start(){scan(document);var observer=new MutationObserver(function(records){records.forEach(function(r){r.addedNodes.forEach(function(n){if(n.nodeType===1)scan(n);});});});observer.observe(document.documentElement,{childList:true,subtree:true});}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();