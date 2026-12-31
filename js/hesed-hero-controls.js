/* Hesed — accueil sans menu flottant à trois points. */
(function(){
'use strict';
var hero=document.getElementById('hesedHomeHero')||document.getElementById('hesedMemoryHero');
if(!hero)return;
var row=hero.previousElementSibling;
if(row&&row.classList.contains('hesed-hero-controls'))row.remove();
hero.classList.remove('hesed-hero-hidden');
hero.hidden=false;
hero.setAttribute('aria-hidden','false');
try{localStorage.removeItem(hero.id==='hesedMemoryHero'?'eneles:memory-hero-hidden':'eneles:home-hero-hidden');}catch(_){}
window.hesedSetHeroVisible=function(visible){hero.hidden=!visible;hero.classList.toggle('hesed-hero-hidden',!visible);hero.setAttribute('aria-hidden',String(!visible));return !!visible;};
window.hesedIsHeroVisible=function(){return !hero.hidden;};
})();