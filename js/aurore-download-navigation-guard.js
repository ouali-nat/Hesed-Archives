(function(){
  function isPdfUrl(url){
    try { return /\.pdf(?:[?#]|$)/i.test(new URL(url, location.href).href); }
    catch(e){ return /\.pdf(?:[?#]|$)/i.test(String(url||'')); }
  }

  function markDownload(url, title){
    try{
      if(typeof window.enregistrerTelechargementPersonnel === 'function'){
        const id = (document.body && document.body.dataset && document.body.dataset.documentId) || null;
        window.enregistrerTelechargementPersonnel({
          id: id,
          Titre: title || 'Document PDF',
          Fichier_url: url
        });
      }
    }catch(e){}
  }

  /* Plugins Capacitor disponibles uniquement dans l'application Android. */
  function nativePlugins(){
    const C = window.Capacitor;
    if(!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform()) return null;
    const P = C.Plugins || {};
    return P.Filesystem ? P : null;
  }

  function blobToBase64(blob){
    return new Promise(function(resolve, reject){
      const r = new FileReader();
      r.onload = function(){ resolve(String(r.result).split(',')[1]); };
      r.onerror = function(){ reject(r.error); };
      r.readAsDataURL(blob);
    });
  }

  function toast(text){
    try{
      const t = document.createElement('div');
      t.textContent = text;
      t.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:2147483000;' +
        'background:rgba(30,27,45,.96);color:#fff;padding:11px 18px;border-radius:14px;font:600 .8rem system-ui,sans-serif;' +
        'box-shadow:0 8px 30px rgba(0,0,0,.35);max-width:86vw;text-align:center';
      document.body.appendChild(t);
      setTimeout(function(){ t.remove(); }, 3200);
    }catch(e){}
  }

  function createSecureRequestId(){
    const cryptoApi=globalThis.crypto;
    if(cryptoApi&&typeof cryptoApi.randomUUID==='function')return cryptoApi.randomUUID();
    if(!cryptoApi||typeof cryptoApi.getRandomValues!=='function')return null;
    const bytes=new Uint8Array(16);cryptoApi.getRandomValues(bytes);
    bytes[6]=(bytes[6]&0x0f)|0x40;bytes[8]=(bytes[8]&0x3f)|0x80;
    const hex=Array.from(bytes,value=>value.toString(16).padStart(2,'0'));
    return hex.slice(0,4).join('')+'-'+hex.slice(4,6).join('')+'-'+hex.slice(6,8).join('')+'-'+hex.slice(8,10).join('')+'-'+hex.slice(10,16).join('');
  }

  /* Télécharge le PDF et l'écrit sur le téléphone.
     1) dossier Documents/Aurore ; 2) à défaut (Android récent), cache de l'app.
     Puis ouvre le menu de partage pour l'enregistrer où l'utilisateur veut. */
  async function saveBlobOnDevice(P, blob, filename){
    const data = await blobToBase64(blob);
    const safeName = filename.replace(/[\\\/:*?"<>|]+/g, '_');

    let written, where = 'Documents/Hesed';
    try{
      written = await P.Filesystem.writeFile({
        path: 'Hesed/' + safeName, data: data, directory: 'DOCUMENTS', recursive: true
      });
    }catch(e){
      where = 'cache';
      written = await P.Filesystem.writeFile({
        path: safeName, data: data, directory: 'CACHE', recursive: true
      });
    }

    toast(where === 'cache' ? 'PDF prêt : choisissez où l’enregistrer' : 'PDF enregistré dans Documents/Hesed');

    if(P.Share && typeof P.Share.share === 'function'){
      try{
        await P.Share.share({
          title: safeName,
          dialogTitle: 'Enregistrer ou partager le PDF',
          files: [written.uri]
        });
      }catch(e){ /* annulation du partage : le fichier reste disponible */ }
    }
    return written;
  }

  document.addEventListener('click', function(e){
    const a=e.target.closest && e.target.closest('a[href]');
    if(!a)return;
    const href=a.getAttribute('href');
    if(!href || !isPdfUrl(href) || !a.hasAttribute('download'))return;
    e.preventDefault();
    e.stopPropagation();

    (async()=>{
      const url=new URL(href,location.href).href;
      const filename=(a.getAttribute('download')||'').trim() ||
        decodeURIComponent(url.split('/').pop().split('?')[0]) || 'document.pdf';
      const title=a.textContent.trim();
      let requestUrl=url,headers={};
      const isR2=(typeof R2_PUBLIC_URL!=='undefined'&&url.startsWith(R2_PUBLIC_URL+'/')) ||
        (typeof R2_WORKER_URL!=='undefined'&&url.startsWith(R2_WORKER_URL+'/'));
      if(isR2){
        const token=typeof session!=='undefined'?String(session?.access_token||''):'';
        const anon=typeof SUPABASE_ANON_KEY!=='undefined'?SUPABASE_ANON_KEY:'';
        if(!token||!anon){toast('Reconnectez-vous pour télécharger ce document.');return;}
        let key='';
        try{const u=new URL(url);key=decodeURIComponent(u.pathname.replace(/^\//,''));}catch(_){}
        if(!key){toast('Adresse du document invalide.');return;}
        const params=new URLSearchParams({download:'1',filename});
        const personal=key.startsWith('perso_');
        if(!personal){
          const datasetId=a.dataset.documentId || a.closest('[data-document-id]')?.dataset.documentId ||
            document.body?.dataset?.documentId || '';
          const documentId=String(datasetId).replace(/[^0-9]/g,'');
          if(!documentId){toast('Rechargez la fiche du document puis réessayez.');return;}
          params.set('document_id',documentId);
          const requestId=createSecureRequestId();
          if(!requestId){toast('Le téléchargement sécurisé nécessite un navigateur à jour.');return;}
          params.set('request_id',requestId);
        }
        requestUrl=`${R2_WORKER_URL}/${key.split('/').map(encodeURIComponent).join('/')}?${params.toString()}`;
        headers={Authorization:'Bearer '+token,apikey:anon};
      }
      const P=nativePlugins();
      try{
        if(isR2)toast('Vérification du quota et téléchargement…');
        else toast('Téléchargement du PDF…');
        const res=await fetch(requestUrl,{credentials:'omit',headers,cache:'no-store'});
        if(!res.ok){
          if(res.status===402){toast('Votre quota de téléchargements est épuisé. Consultez la Boutique Hesed.');return;}
          if(res.status===401){toast('Reconnectez-vous pour télécharger ce document.');return;}
          if(res.status===403){toast('Le téléchargement de ce document n’est pas autorisé.');return;}
          throw new Error('HTTP '+res.status);
        }
        const blob=await res.blob();
        if(!blob.size)throw new Error('Fichier vide');
        if(P){await saveBlobOnDevice(P,blob,filename);}
        else{
          const blobUrl=URL.createObjectURL(blob);
          const link=document.createElement('a');link.href=blobUrl;link.download=filename;link.rel='noopener';link.style.display='none';
          document.body.appendChild(link);link.click();link.remove();
          setTimeout(()=>URL.revokeObjectURL(blobUrl),60000);
        }
        markDownload(url,title);
      }catch(error){
        console.warn('[Hesed download guard]',error);
        toast('Le téléchargement a échoué. Réessayez dans quelques instants.');
      }
    })();
  }, true);

  /* Empêche les navigations déclenchées par des formulaires vers un PDF. */
  document.addEventListener('submit', function(e){
    const form=e.target;
    if(!form || !form.action || !isPdfUrl(form.action))return;
    e.preventDefault();
  }, true);
})();
