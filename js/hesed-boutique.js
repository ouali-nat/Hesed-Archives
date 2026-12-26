(function(){'use strict';
const dialog=document.getElementById('hbOfferDialog');
const title=document.getElementById('hbDialogTitle');
const detail=document.getElementById('hbDialogDetail');
document.querySelectorAll('[data-offer]').forEach(function(button){
 button.addEventListener('click',function(){
  title.textContent=button.dataset.offer;
  detail.textContent=button.dataset.detail+' Cette page présente le catalogue ; aucune transaction ni réservation réelle n’est effectuée ici.';
  if(dialog&&typeof dialog.showModal==='function')dialog.showModal();
 });
});
document.querySelectorAll('[data-close-dialog]').forEach(function(button){button.addEventListener('click',function(){dialog.close();});});
if(dialog)dialog.addEventListener('click',function(event){if(event.target===dialog)dialog.close();});
})();