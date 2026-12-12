(function () {
"use strict";
var DURATION=900, CLEANUP=DURATION+120, states=new WeakMap();
function removeImageOverlay(state){
 var o=state.imageOverlay;if(!o)return;
 if(o.timer)window.clearTimeout(o.timer);
 if(o.oldImage&&o.oldImage.parentNode)o.oldImage.parentNode.removeChild(o.oldImage);
 if(o.img)o.img.classList.remove("hesed-ad-image-current","hesed-ad-image-current-in");
 if(o.parent){o.parent.classList.remove("hesed-ad-image-stage");o.parent.style.position=o.savedPosition;o.parent.style.height=o.savedHeight;o.parent.style.minHeight=o.savedMinHeight;}
 state.imageOverlay=null;
}
function removeLayer(slot,state){
 if(state.timer)window.clearTimeout(state.timer);state.timer=null;
 if(state.layer&&state.layer.parentNode)state.layer.parentNode.removeChild(state.layer);
 state.layer=null;slot.classList.remove("hesed-ad-crossfade-active");
 if(state.savedMinHeight!==null){slot.style.minHeight=state.savedMinHeight;state.savedMinHeight=null;}
}
function prepareSlot(slot){
 if(states.has(slot))return;
 var state={layer:null,timer:null,savedMinHeight:null,imageOverlay:null};states.set(slot,state);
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
  Promise.all(fresh.map(function(n){var imgs=Array.prototype.slice.call(n.matches("img")?[n]:n.querySelectorAll("img"));return Promise.all(imgs.map(function(img){
   if(img.complete&&img.naturalWidth>0)return Promise.resolve();
   if(typeof img.decode==="function")return img.decode().catch(function(){});
   return new Promise(function(resolve){img.addEventListener("load",resolve,{once:true});img.addEventListener("error",resolve,{once:true});window.setTimeout(resolve,900);});
  }));})).then(function(){fresh.forEach(function(n){n.classList.add("hesed-ad-crossfade-in");});if(state.layer)state.layer.classList.add("hesed-ad-crossfade-out");if(state.timer)window.clearTimeout(state.timer);state.timer=window.setTimeout(function(){removeLayer(slot,state);},CLEANUP);});
 }
 function transitionImage(img,oldSrc){
  if(!img||!oldSrc||oldSrc===img.getAttribute("src"))return;
  var parent=img.parentElement;if(!parent)return;removeImageOverlay(state);
  var rect=img.getBoundingClientRect();if(!rect.width||!rect.height)return;
  var o={img:img,parent:parent,oldImage:img.cloneNode(false),savedPosition:parent.style.position,savedHeight:parent.style.height,savedMinHeight:parent.style.minHeight,timer:null};
  o.oldImage.removeAttribute("srcset");o.oldImage.setAttribute("src",oldSrc);o.oldImage.classList.remove("hesed-ad-image-current","hesed-ad-image-current-in");o.oldImage.classList.add("hesed-ad-image-old");o.oldImage.setAttribute("aria-hidden","true");
  parent.classList.add("hesed-ad-image-stage");parent.style.position="relative";parent.style.height=Math.ceil(rect.height)+"px";parent.style.minHeight=Math.ceil(rect.height)+"px";
  img.classList.add("hesed-ad-image-current");parent.appendChild(o.oldImage);state.imageOverlay=o;
  function reveal(){if(state.imageOverlay!==o)return;img.classList.add("hesed-ad-image-current-in");o.oldImage.classList.add("hesed-ad-image-fade-out");o.timer=window.setTimeout(function(){removeImageOverlay(state);},CLEANUP);}
  if(img.complete&&img.naturalWidth>0)reveal();else if(typeof img.decode==="function")img.decode().then(reveal).catch(reveal);else{img.addEventListener("load",reveal,{once:true});img.addEventListener("error",reveal,{once:true});window.setTimeout(reveal,1200);}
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