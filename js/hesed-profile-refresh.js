(function(){
'use strict';
if(window.__hesedProfileRefreshReady)return;window.__hesedProfileRefreshReady=true;
var running=new Map();var activityJob=null;var actionsJob=null;
function refreshActivity(){if(activityJob)return activityJob;activityJob=Promise.resolve().then(function(){return window.hesedRefreshPersonalActivity?.();}).finally(function(){activityJob=null;});return activityJob;}
function refreshActions(){if(actionsJob)return actionsJob;actionsJob=Promise.resolve().then(function(){return window.synchroniserRessourcesSupabase?.();}).finally(function(){actionsJob=null;});return actionsJob;}
var blocks=[
{id:'cloud',selector:'#hesedCloudBillingCard',label:'Hesed Cloud',run:function(){return window.hesedCloudRefresh?.();}},
{id:'folders',selector:'#personalFolders',label:'Mes cases',run:function(){return window.chargerCasesPersonnelles?.();}},
{id:'offline',selector:'#personalPanelOffline',label:'Documents hors ligne',run:function(){return window.HesedOffline?.refresh?.({preserveView:true});}},
{id:'documents',selector:'#personalPanelDocuments',label:'Mes documents',run:refreshActivity},
{id:'books',selector:'#personalPanelBooks',label:'Mes livres',run:refreshActivity},
{id:'favorites',selector:'#personalPanelFavorites',label:'Mes favoris',run:refreshActions},
{id:'downloads',selector:'#personalPanelDownloads',label:'Téléchargements',run:refreshActions},
{id:'ads',selector:'#hesedPaidAdCampaignCard',label:'Campagnes publicitaires',run:function(){return window.hesedPaidAdRefresh?.();}}
];
function hostFor(b){return document.querySelector(b.selector);}
function ensureStatus(b,host){var s=host.querySelector(':scope > .hesed-profile-block-refresh');if(s)return s;s=document.createElement('div');s.className='hesed-profile-block-refresh';s.dataset.profileRefreshStatus=b.id;s.setAttribute('role','status');s.setAttribute('aria-live','polite');s.innerHTML='<span class="hesed-profile-refresh-dot" aria-hidden="true"></span><span class="hesed-profile-refresh-label">Prêt</span><button type="button" class="hesed-profile-refresh-retry" hidden>Réessayer</button>';host.insertBefore(s,host.firstChild);s.querySelector('button').addEventListener('click',function(){runBlock(b);});return s;}
function setStatus(b,state,message){var h=hostFor(b);if(!h)return;var s=ensureStatus(b,h);s.dataset.state=state;s.querySelector('.hesed-profile-refresh-label').textContent=message;s.querySelector('button').hidden=state!=='error';}
function runBlock(b){if(!hostFor(b)||running.has(b.id))return running.get(b.id);setStatus(b,'loading','Actualisation…');var job=Promise.resolve().then(function(){return b.run();}).then(function(){setStatus(b,'success','Mis à jour');}).catch(function(e){console.warn('[Hesed profil] '+b.label,e);setStatus(b,'error','Actualisation impossible');}).finally(function(){running.delete(b.id);});running.set(b.id,job);return job;}
async function refreshAll(){
if(!document.getElementById('screen-profil')?.classList.contains('active'))return;
var root=document.getElementById('personalSpace');
var selected=root?.querySelector('[data-personal-tab].is-active');
var selectedKey=selected?.dataset.personalTab||null;
var scrollTop=window.scrollY;
await Promise.allSettled(blocks.map(runBlock));
// Réaffirmer l’onglet courant sans reconstruire ni masquer les autres panneaux.
if(root&&selectedKey&&document.getElementById('screen-profil')?.classList.contains('active')){
var current=root.querySelector('[data-personal-tab].is-active');
if(!current||current.dataset.personalTab!==selectedKey){
var target=root.querySelector('[data-personal-tab="'+selectedKey+'"]');
target?.click();
}
}
if(document.getElementById('screen-profil')?.classList.contains('active'))window.scrollTo({top:scrollTop,behavior:'auto'});
window.dispatchEvent(new CustomEvent('hesed:profile-refresh-complete'));
}
function install(){blocks.forEach(function(b){var h=hostFor(b);if(h)ensureStatus(b,h);});}
function bind(){var style=document.createElement('style');style.id='hesedProfileRefreshStyles';style.textContent='#screen-profil .hesed-profile-block-refresh{display:flex;align-items:center;gap:7px;min-height:25px;margin:0 0 8px;padding:3px 2px;color:var(--gris,#858585);font-size:.66rem;line-height:1.3}#screen-profil .hesed-profile-refresh-dot{width:7px;height:7px;flex:none;border-radius:50%;background:currentColor;opacity:.45}#screen-profil .hesed-profile-block-refresh[data-state="loading"] .hesed-profile-refresh-dot{background:var(--theme-primary,var(--accent,#8b5cf6));opacity:1;animation:hesedProfilePulse .8s ease-in-out infinite alternate}#screen-profil .hesed-profile-block-refresh[data-state="success"] .hesed-profile-refresh-dot{background:#269b68;opacity:1}#screen-profil .hesed-profile-block-refresh[data-state="error"] .hesed-profile-refresh-dot{background:#d45b55;opacity:1}#screen-profil .hesed-profile-refresh-label{flex:1}#screen-profil .hesed-profile-refresh-retry{border:0;background:transparent;color:var(--theme-primary,var(--accent,#8b5cf6));font:inherit;font-weight:750;text-decoration:underline;cursor:pointer}@keyframes hesedProfilePulse{from{opacity:.3;transform:scale(.8)}to{opacity:1;transform:scale(1.15)}}@media(prefers-reduced-motion:reduce){#screen-profil .hesed-profile-refresh-dot{animation:none!important}}';document.head.appendChild(style);install();window.addEventListener('hesed:profile-refresh',refreshAll);var root=document.getElementById('screen-profil')||document.body;new MutationObserver(install).observe(root,{childList:true,subtree:true});}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind,{once:true});else bind();window.hesedRefreshProfileBlocks=refreshAll;
})();