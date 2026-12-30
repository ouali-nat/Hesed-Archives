
const SUPABASE_AUTH_URL = "https://qseownsycfvocxenvkwp.supabase.co";
function decodeTokenClaims(token) {
try {
const part=String(token).split(".")[1];
if(!part)return null;
let value=part.replace(/-/g,"+").replace(/_/g,"/");
while(value.length%4)value+="=";
return JSON.parse(atob(value));
} catch { return null; }
}
async function authenticateR2(request) {
const authorization=request.headers.get("Authorization")||"";
const apikey=request.headers.get("apikey")||"";
if(!authorization.startsWith("Bearer ")||!apikey)return null;
try {
const userResponse=await fetch(SUPABASE_AUTH_URL+"/auth/v1/user",{
headers:{apikey,Authorization:authorization}
});
if(userResponse.ok) {
const user=await userResponse.json();
if(user&&user.id)return {userId:String(user.id),serviceRole:false};
}
} catch {}
const claims=decodeTokenClaims(authorization.slice(7));
if(claims&&claims.role==="service_role") {
try {
const check=await fetch(SUPABASE_AUTH_URL+"/rest/v1/aurora_generated_documents?select=id&limit=0",{
headers:{apikey,Authorization:authorization}
});
if(check.ok)return {userId:null,serviceRole:true};
} catch {}
}
return null;
}
async function personalReservation(request,key,userId){
  const authorization=request.headers.get("Authorization")||"",apikey=request.headers.get("apikey")||"";
  if(!authorization||!apikey||!userId)return null;
  const query="select=id,user_id,taille_octets,type_fichier,upload_state,r2_object_key&user_id=eq."+encodeURIComponent(userId)+"&r2_object_key=eq."+encodeURIComponent(key)+"&limit=1";
  const response=await fetch(SUPABASE_AUTH_URL+"/rest/v1/documents_personnels_prives?"+query,{headers:{apikey,Authorization:authorization,Accept:"application/json"},cache:"no-store"});
  if(!response.ok)throw new Error("PERSONAL_RESERVATION_LOOKUP_HTTP_"+response.status);
  const rows=await response.json();return Array.isArray(rows)?(rows[0]||null):null;
}
async function updatePersonalReservation(request,key,userId,patch){
  const authorization=request.headers.get("Authorization")||"",apikey=request.headers.get("apikey")||"";
  const query="user_id=eq."+encodeURIComponent(userId)+"&r2_object_key=eq."+encodeURIComponent(key);
  return await fetch(SUPABASE_AUTH_URL+"/rest/v1/documents_personnels_prives?"+query,{method:"PATCH",headers:{apikey,Authorization:authorization,"Content-Type":"application/json",Prefer:"return=representation",Accept:"application/json"},body:JSON.stringify(patch),cache:"no-store"});
}
async function associationAdminProfile(request,userId){
  const authorization=request.headers.get("Authorization")||"",apikey=request.headers.get("apikey")||"";
  if(!authorization||!apikey||!userId)return false;
  const query="select=id,role,banni&id=eq."+encodeURIComponent(userId)+"&limit=1";
  const response=await fetch(SUPABASE_AUTH_URL+"/rest/v1/Profils?"+query,{
    headers:{apikey,Authorization:authorization,Accept:"application/json"},
    cache:"no-store"
  });
  if(!response.ok)throw new Error("ASSOCIATION_PROFILE_HTTP_"+response.status);
  const rows=await response.json();
  const profile=Array.isArray(rows)?rows[0]:null;
  const role=String(profile?.role||"").trim().toLowerCase();
  return Boolean(profile&&!profile.banni&&(role==="admin"||role==="administrateur"));
}
async function associationQueueRecord(request,key){
  const authorization=request.headers.get("Authorization")||"",apikey=request.headers.get("apikey")||"";
  if(!authorization||!apikey)return null;
  const fileUrl=new URL(request.url).origin+"/"+key;
  const query="select=id,file_url,filename,status,created_by&file_url=eq."+encodeURIComponent(fileUrl)+"&limit=1";
  const response=await fetch(SUPABASE_AUTH_URL+"/rest/v1/hesed_association_queue?"+query,{
    headers:{apikey,Authorization:authorization,Accept:"application/json"},
    cache:"no-store"
  });
  if(!response.ok)throw new Error("ASSOCIATION_QUEUE_LOOKUP_HTTP_"+response.status);
  const rows=await response.json();
  const row=Array.isArray(rows)?rows[0]:null;
  if(!row||String(row.file_url||"")!==fileUrl)return null;
  const keyOwner=String(key.match(/^perso_([0-9a-f-]{36})_association_/i)?.[1]||"").toLowerCase();
  if(!keyOwner||String(row.created_by||"").toLowerCase()!==keyOwner)return null;
  return row;
}
async function deleteAssociationQueueRecord(request,itemId,fileUrl){
  const authorization=request.headers.get("Authorization")||"",apikey=request.headers.get("apikey")||"";
  const response=await fetch(SUPABASE_AUTH_URL+"/rest/v1/rpc/aurora_delete_association_queue_item",{
    method:"POST",
    headers:{apikey,Authorization:authorization,"Content-Type":"application/json",Accept:"application/json"},
    body:JSON.stringify({p_item_id:itemId,p_expected_file_url:fileUrl}),
    cache:"no-store"
  });
  const raw=await response.text();
  if(!response.ok)throw new Error("ASSOCIATION_QUEUE_DELETE_HTTP_"+response.status+": "+raw.slice(0,180));
  return raw?JSON.parse(raw):{deleted:true};
}

export default {
async fetch(request, env) {
const cors = {
"Access-Control-Allow-Origin": "*",
"Access-Control-Allow-Methods": "GET, HEAD, PUT, POST, DELETE, OPTIONS",
"Access-Control-Allow-Headers":
"Content-Type, Authorization, apikey, Range, If-None-Match, If-Modified-Since, If-Match, If-Unmodified-Since, If-Range",
"Access-Control-Expose-Headers":
"Content-Length, Content-Type, Content-Range, Accept-Ranges, ETag, Last-Modified, Content-Disposition",
"Access-Control-Max-Age": "86400"
};

const jsonHeaders = {
...cors,
"Content-Type": "application/json; charset=utf-8",
"Cache-Control": "no-store"
};

/*
* ============================================================
* CORS PREFLIGHT
* ============================================================
*/
if (request.method === "OPTIONS") {
return new Response(null, {
status: 204,
headers: cors
});
}

const url = new URL(request.url);

/*
* La clé R2 correspond au chemin situé après le "/".
*/
let key;

try {
key = decodeURIComponent(url.pathname.slice(1));
} catch {
return new Response("Nom de fichier invalide", {
status: 400,
headers: cors
});
}

if (!key) {
return new Response("Nom de fichier manquant", {
status: 400,
headers: cors
});
}

const isPersonalKey=key.startsWith("perso_");
const associationKeyMatch=key.match(/^perso_([0-9a-f-]{36})_association_([A-Za-z0-9._-]{1,200})$/i);
const isAssociationKey=Boolean(associationKeyMatch&&/\.pdf$/i.test(key));
const isAdKey=key.startsWith("hesed_ad_");
const requestedDownload=url.searchParams.get("download")==="1"||url.searchParams.get("download")==="true";
const downloadDocumentId=String(url.searchParams.get("document_id")||"");
const downloadRequestId=String(url.searchParams.get("request_id")||"");
// Transitional: old Vercel clients send download=1 without a debit reference. New clients send both values.
const hasDownloadReference=Boolean(downloadDocumentId||downloadRequestId);
const enforcedDownload=requestedDownload&&!isPersonalKey&&hasDownloadReference;
if(enforcedDownload&&(!/^\d+$/.test(downloadDocumentId)||!/^[0-9a-f-]{36}$/i.test(downloadRequestId))){
  return new Response(JSON.stringify({ok:false,error:"DOWNLOAD_REFERENCE_INVALID"}),{status:400,headers:jsonHeaders});
}
let identity=null;
if((request.method!=="GET"&&request.method!=="HEAD")||isPersonalKey||enforcedDownload){
  identity=await authenticateR2(request);
  if(!identity)return new Response(JSON.stringify({ok:false,error:"Authentification Supabase requise."}),{status:401,headers:jsonHeaders});
}
let associationAdmin=false,associationItem=null;
if(isAssociationKey&&!identity?.serviceRole){
  try{associationAdmin=await associationAdminProfile(request,identity?.userId);}
  catch(error){console.error("[R2] association profile lookup failed",String(error));return new Response(JSON.stringify({ok:false,error:"ASSOCIATION_PROFILE_LOOKUP_FAILED"}),{status:502,headers:jsonHeaders});}
  if(!associationAdmin)return new Response(JSON.stringify({ok:false,error:"Accès administrateur Association requis."}),{status:403,headers:jsonHeaders});
  const isOwnerKey=key.startsWith("perso_"+identity.userId+"_association_");
  if(request.method==="GET"||request.method==="HEAD"||request.method==="DELETE"){
    try{associationItem=await associationQueueRecord(request,key);}
    catch(error){console.error("[R2] association queue lookup failed",String(error));return new Response(JSON.stringify({ok:false,error:"ASSOCIATION_QUEUE_LOOKUP_FAILED"}),{status:502,headers:jsonHeaders});}
  }
  if((request.method==="GET"||request.method==="HEAD"||request.method==="DELETE")&&!associationItem
     &&!(request.method==="DELETE"&&isOwnerKey)){
    return new Response(JSON.stringify({ok:false,error:"Fichier du réservoir Association introuvable."}),{status:404,headers:jsonHeaders});
  }
  if((request.method==="PUT"||request.method==="POST")&&!isOwnerKey){
    return new Response(JSON.stringify({ok:false,error:"Un administrateur ne peut déposer que dans son propre espace Association."}),{status:403,headers:jsonHeaders});
  }
}
if(isPersonalKey&&!identity?.serviceRole&&!key.startsWith("perso_"+identity?.userId+"_")&&!associationItem){
  return new Response(JSON.stringify({ok:false,error:"Chemin personnel R2 non autorisé pour ce compte."}),{status:403,headers:jsonHeaders});
}
if(isAdKey&&!identity?.serviceRole&&!key.startsWith("hesed_ad_"+identity?.userId+"_")){
  return new Response(JSON.stringify({ok:false,error:"Chemin publicitaire R2 non autorisé pour ce compte."}),{status:403,headers:jsonHeaders});
}
let privateReservation=null;
if(isPersonalKey&&!isAssociationKey&&!identity?.serviceRole){
  try{privateReservation=await personalReservation(request,key,identity.userId);}
  catch(error){console.error("[R2] personal reservation lookup failed",String(error));return new Response(JSON.stringify({ok:false,error:"RESERVATION_LOOKUP_FAILED"}),{status:502,headers:jsonHeaders});}
  if(!privateReservation)return new Response(JSON.stringify({ok:false,error:"Fichier personnel introuvable."}),{status:404,headers:jsonHeaders});
  if((request.method==="GET"||request.method==="HEAD")&&privateReservation.upload_state!=="complete"){
    return new Response(JSON.stringify({ok:false,error:"Fichier personnel encore en cours de dépôt."}),{status:409,headers:jsonHeaders});
  }
}
if(request.method==="DELETE"&&!identity?.serviceRole){
  const ownPersonalKey=isPersonalKey&&key.startsWith("perso_"+identity?.userId+"_")&&!isAssociationKey;
  const authorizedAssociationDelete=isAssociationKey&&associationAdmin&&(Boolean(associationItem)||key.startsWith("perso_"+identity?.userId+"_association_"));
  if(!ownPersonalKey&&!authorizedAssociationDelete){
    return new Response(JSON.stringify({ok:false,error:"Suppression R2 non autorisée."}),{status:403,headers:jsonHeaders});
  }
}
const bucket=isPersonalKey?env.PRIVATE_BUCKET:env.PDFS_BUCKET;
if(!bucket){
  return new Response(isPersonalKey?"Binding R2 PRIVATE_BUCKET indisponible":"Binding R2 PDFS_BUCKET indisponible",{status:500,headers:cors});
}
if((request.method==="PUT"||(request.method==="POST"&&url.searchParams.get("action")==="mpu-create"))&&!identity?.serviceRole){
  const existing=await bucket.head(key);
  if(existing){
    if(isPersonalKey&&request.method==="PUT"&&identity?.userId&&privateReservation
      &&Number(existing.size)===Number(privateReservation.taille_octets)
      &&String(existing.httpMetadata?.contentType||"").split(";")[0].toLowerCase()===String(privateReservation.type_fichier||"").toLowerCase()){
      const finalized=await updatePersonalReservation(request,key,identity.userId,{upload_state:"complete",upload_expires_at:null});
      if(finalized.ok)return new Response(JSON.stringify({ok:true,key,size:existing.size,etag:existing.httpEtag||null,reused:true}),{status:200,headers:jsonHeaders});
      return new Response(JSON.stringify({ok:false,error:"PERSONAL_UPLOAD_FINALIZATION_FAILED"}),{status:502,headers:jsonHeaders});
    }
    return new Response(JSON.stringify({ok:false,error:"Ce fichier existe déjà. Un nouvel identifiant est requis."}),{status:409,headers:jsonHeaders});
  }
}
try {
/*
* ============================================================
* HEAD
* ============================================================
*
* Permet au lecteur PDF et au navigateur de connaître
* rapidement la taille et les métadonnées du fichier.
*/
if (request.method === "HEAD") {
const object = await bucket.head(key);

if (!object) {
return new Response("Fichier introuvable", {
status: 404,
headers: cors
});
}

const headers = new Headers(cors);

object.writeHttpMetadata(headers);

headers.set("ETag", object.httpEtag);
headers.set("Content-Length", String(object.size));
headers.set("Accept-Ranges", "bytes");

if (object.uploaded) {
headers.set("Last-Modified", object.uploaded.toUTCString());
}

if (!headers.get("Content-Type")) {
headers.set("Content-Type", "application/pdf");
}

headers.set(
"Cache-Control",
(isPersonalKey ? "private, no-store" : "public, max-age=31536000, immutable")
);

return new Response(null, {
status: 200,
headers
});
}

/*
* ============================================================
* GET
* ============================================================
*
* IMPORTANT :
* On transmet la demande Range à R2.
*
* Cela permet à PDF.js de demander uniquement les morceaux
* nécessaires au début de la lecture d'un gros PDF.
*/
if(request.method==="GET"){
if(enforcedDownload){
  if(!identity?.userId)return new Response(JSON.stringify({ok:false,error:"Authentification requise pour télécharger."}),{status:401,headers:jsonHeaders});
  const documentId=String(url.searchParams.get("document_id")||""),requestId=String(url.searchParams.get("request_id")||"");
  if(!/^\d+$/.test(documentId)||!/^[0-9a-f-]{36}$/i.test(requestId))return new Response(JSON.stringify({ok:false,error:"Référence de téléchargement invalide."}),{status:400,headers:jsonHeaders});
  const debit=await fetch(SUPABASE_AUTH_URL+"/rest/v1/rpc/hesed_consume_download_credit",{
    method:"POST",headers:{apikey:request.headers.get("apikey")||"",Authorization:request.headers.get("Authorization")||"","Content-Type":"application/json",Accept:"application/json"},
    body:JSON.stringify({p_document_id:Number(documentId),p_file_key:key,p_request_id:requestId}),cache:"no-store"
  });
  if(!debit.ok){
    const detail=await debit.text().catch(()=>""),exhausted=detail.includes("DOWNLOAD_CREDITS_EXHAUSTED"),denied=detail.includes("DOCUMENT_DOWNLOAD_NOT_ALLOWED")||detail.includes("42501");
    return new Response(JSON.stringify({ok:false,error:exhausted?"DOWNLOAD_CREDITS_EXHAUSTED":denied?"DOCUMENT_DOWNLOAD_NOT_ALLOWED":"DOWNLOAD_CREDIT_CHECK_FAILED"}),{status:exhausted?402:denied?403:502,headers:jsonHeaders});
  }
}
const object=await bucket.get(key,{range:request.headers});

if (!object) {
return new Response("Fichier introuvable", {
status: 404,
headers: cors
});
}

const headers = new Headers(cors);

object.writeHttpMetadata(headers);

headers.set("ETag", object.httpEtag);
headers.set("Accept-Ranges", "bytes");

if (object.uploaded) {
headers.set("Last-Modified", object.uploaded.toUTCString());
}

if (!headers.get("Content-Type")) {
headers.set("Content-Type", "application/pdf");
}

/*
* ----------------------------------------------------------
* Téléchargement
* ----------------------------------------------------------
*/
const download =
url.searchParams.get("download") === "1" ||
url.searchParams.get("download") === "true";

const requestedFilename =
url.searchParams.get("filename") ||
key.split("/").pop() ||
"document.pdf";

const safeFilename = nettoyerNomFichier(requestedFilename);

headers.set(
"Content-Disposition",
`${download ? "attachment" : "inline"}; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`
);

headers.set(
"Cache-Control",
(isPersonalKey ? "private, no-store" : "public, max-age=31536000, immutable")
);

if (!("body" in object) || !object.body) {
return new Response("Corps du fichier indisponible", {
status: 500,
headers
});
}

/*
* ----------------------------------------------------------
* Réponse Range / 206
* ----------------------------------------------------------
*/
if (object.range) {
const offset = Number(object.range.offset || 0);
const length = Number(object.range.length || 0);

if (
!Number.isFinite(offset) ||
!Number.isFinite(length) ||
length <= 0
) {
return new Response("Range invalide", {
status: 416,
headers: {
...cors,
"Content-Range": `bytes */${object.size}`
}
});
}

const end = offset + length - 1;

headers.set("Content-Length", String(length));

headers.set(
"Content-Range",
`bytes ${offset}-${end}/${object.size}`
);

return new Response(object.body, {
status: 206,
headers
});
}

/*
* ----------------------------------------------------------
* Fichier complet
* ----------------------------------------------------------
*/
headers.set("Content-Length", String(object.size));

return new Response(object.body, {
status: 200,
headers
});
}

/*
* ============================================================
* MULTIPART CREATE
* ============================================================
*
* POST /fichier.pdf?action=mpu-create
*/
if (
request.method === "POST" &&
url.searchParams.get("action") === "mpu-create"
) {
const contentType =
request.headers.get("Content-Type") || "application/pdf";

const upload = await bucket.createMultipartUpload(key, {
httpMetadata: {
contentType,
cacheControl: (isPersonalKey ? "private, no-store" : "public, max-age=31536000, immutable"),
contentDisposition: `inline; filename="${nettoyerNomFichier(
key.split("/").pop() || "document.pdf"
)}"`
}
});

return new Response(
JSON.stringify({
ok: true,
key: upload.key,
uploadId: upload.uploadId
}),
{
status: 200,
headers: jsonHeaders
}
);
}

/*
* ============================================================
* MULTIPART UPLOAD PART
* ============================================================
*
* IMPORTANT :
* Cette condition est volontairement placée AVANT le PUT
* classique.
*
* POST/PUT multipart ne doit jamais être interprété comme
* un upload normal.
*
* PUT /fichier.pdf
*   ?action=mpu-uploadpart
*   &uploadId=...
*   &partNumber=...
*/
if (
request.method === "PUT" &&
url.searchParams.get("action") === "mpu-uploadpart"
) {
const uploadId = url.searchParams.get("uploadId");

const partNumber = Number(
url.searchParams.get("partNumber")
);

if (!uploadId) {
return new Response("uploadId manquant", {
status: 400,
headers: cors
});
}

if (
!Number.isInteger(partNumber) ||
partNumber < 1 ||
partNumber > 10000
) {
return new Response("partNumber invalide", {
status: 400,
headers: cors
});
}

if (!request.body) {
return new Response("Corps du morceau manquant", {
status: 400,
headers: cors
});
}

const upload = bucket.resumeMultipartUpload(
key,
uploadId
);

try {
const part = await upload.uploadPart(
partNumber,
request.body
);

return new Response(
JSON.stringify({
ok: true,
partNumber: part.partNumber,
etag: part.etag
}),
{
status: 200,
headers: jsonHeaders
}
);
} catch (error) {
console.error(
"Erreur upload multipart:",
error
);

return new Response(
JSON.stringify({
ok: false,
error: String(error?.message || error)
}),
{
status: 400,
headers: jsonHeaders
}
);
}
}

/*
* ============================================================
* MULTIPART COMPLETE
* ============================================================
*
* POST /fichier.pdf?action=mpu-complete&uploadId=...
*/
if (
request.method === "POST" &&
url.searchParams.get("action") === "mpu-complete"
) {
const uploadId = url.searchParams.get("uploadId");

if (!uploadId) {
return new Response("uploadId manquant", {
status: 400,
headers: cors
});
}

let body;

try {
body = await request.json();
} catch {
return new Response("JSON multipart invalide", {
status: 400,
headers: cors
});
}

if (
!Array.isArray(body?.parts) ||
body.parts.length === 0
) {
return new Response("Liste des parts manquante", {
status: 400,
headers: cors
});
}

/*
* Nettoyage + tri des parts.
*/
const parts = body.parts
.map(part => ({
partNumber: Number(part.partNumber),
etag: String(part.etag || "")
}))
.filter(
part =>
Number.isInteger(part.partNumber) &&
part.partNumber > 0 &&
part.etag
)
.sort(
(a, b) => a.partNumber - b.partNumber
);

if (!parts.length) {
return new Response("Parts multipart invalides", {
status: 400,
headers: cors
});
}

const upload = bucket.resumeMultipartUpload(
key,
uploadId
);

try {
const object = await upload.complete(parts);

return new Response(
JSON.stringify({
ok: true,
key: object.key,
etag: object.httpEtag
}),
{
status: 200,
headers: jsonHeaders
}
);
} catch (error) {
console.error(
"Erreur finalisation multipart:",
error
);

return new Response(
JSON.stringify({
ok: false,
error: String(error?.message || error)
}),
{
status: 400,
headers: jsonHeaders
}
);
}
}

/*
* ============================================================
* MULTIPART ABORT
* ============================================================
*
* POST /fichier.pdf?action=mpu-abort&uploadId=...
*/
if (
request.method === "POST" &&
url.searchParams.get("action") === "mpu-abort"
) {
const uploadId = url.searchParams.get("uploadId");

if (!uploadId) {
return new Response("uploadId manquant", {
status: 400,
headers: cors
});
}

const upload = bucket.resumeMultipartUpload(
key,
uploadId
);

try {
await upload.abort();

return new Response(null, {
status: 204,
headers: cors
});
} catch (error) {
return new Response(
String(error?.message || error),
{
status: 400,
headers: cors
}
);
}
}

/*
* ============================================================
* PUT CLASSIQUE
* ============================================================
*
* Upload direct des petits fichiers.
*
* Cette condition arrive APRÈS toutes les opérations
* multipart afin de ne jamais intercepter un morceau.
*/
if(request.method==="PUT"){
  if(!request.body)return new Response("Corps du fichier manquant",{status:400,headers:cors});
  const contentType=(request.headers.get("Content-Type")||"application/octet-stream").split(";")[0].trim().toLowerCase();

  if(isAssociationKey&&!identity?.serviceRole){
    const length=Number(request.headers.get("Content-Length")||0);
    if(!associationAdmin||!key.startsWith("perso_"+identity.userId+"_association_")
       ||contentType!=="application/pdf"||(length>0&&length>200*1024*1024)){
      return new Response(JSON.stringify({ok:false,error:"ASSOCIATION_PDF_NOT_ALLOWED"}),{status:415,headers:jsonHeaders});
    }
    const object=await bucket.put(key,request.body,{httpMetadata:{
      contentType:"application/pdf",
      cacheControl:"private, no-store",
      contentDisposition:`inline; filename="${nettoyerNomFichier(key.split("/").pop()||"document.pdf")}"`
    }});
    if(Number(object?.size)>200*1024*1024){
      try{await bucket.delete(key);}catch(_){}
      return new Response(JSON.stringify({ok:false,error:"ASSOCIATION_PDF_TOO_LARGE"}),{status:413,headers:jsonHeaders});
    }
    return new Response(JSON.stringify({ok:true,key,size:object?.size||null,etag:object?.httpEtag||null}),{status:200,headers:jsonHeaders});
  }

  if(isPersonalKey&&!identity?.serviceRole){
    const allowed=new Set(["application/pdf","image/jpeg","image/png","image/webp"]);
    if(!privateReservation||!allowed.has(contentType)||contentType!==String(privateReservation.type_fichier||"").toLowerCase()){
      return new Response(JSON.stringify({ok:false,error:"PERSONAL_FILE_TYPE_MISMATCH"}),{status:415,headers:jsonHeaders});
    }
    const expected=Number(privateReservation.taille_octets),headerLength=Number(request.headers.get("Content-Length")||0);
    if(!Number.isSafeInteger(expected)||expected<=0||expected>100*1024*1024||(headerLength>0&&headerLength!==expected)){
      return new Response(JSON.stringify({ok:false,error:"PERSONAL_FILE_SIZE_MISMATCH"}),{status:413,headers:jsonHeaders});
    }
    let object;
    try{object=await bucket.put(key,request.body,{httpMetadata:{contentType,cacheControl:"private, no-store",contentDisposition:`inline; filename="${nettoyerNomFichier(key.split("/").pop()||"fichier")}"`}});}
    catch(error){console.error("[R2] personal upload failed",String(error));return new Response(JSON.stringify({ok:false,error:"PERSONAL_UPLOAD_FAILED"}),{status:502,headers:jsonHeaders});}
    if(Number(object?.size)!==expected){
      try{await bucket.delete(key);}catch(_){}
      await updatePersonalReservation(request,key,identity.userId,{upload_state:"pending",upload_expires_at:new Date(Date.now()+10*60*1000).toISOString()}).catch(()=>{});
      return new Response(JSON.stringify({ok:false,error:"PERSONAL_FILE_SIZE_MISMATCH",expected,received:Number(object?.size)||0}),{status:422,headers:jsonHeaders});
    }
    const finalized=await updatePersonalReservation(request,key,identity.userId,{upload_state:"complete",upload_expires_at:null});
    if(!finalized.ok){try{await bucket.delete(key);}catch(_){}return new Response(JSON.stringify({ok:false,error:"PERSONAL_UPLOAD_FINALIZATION_FAILED"}),{status:502,headers:jsonHeaders});}
    return new Response(JSON.stringify({ok:true,key,size:object.size,etag:object.httpEtag||null}),{status:200,headers:jsonHeaders});
  }

  if(isAdKey&&!identity?.serviceRole){
    const allowed=new Set(["image/jpeg","image/png","image/webp"]),length=Number(request.headers.get("Content-Length")||0);
    if(!allowed.has(contentType)||(length>0&&length>8*1024*1024))return new Response(JSON.stringify({ok:false,error:"AD_IMAGE_NOT_ALLOWED"}),{status:415,headers:jsonHeaders});
    const object=await bucket.put(key,request.body,{httpMetadata:{contentType,cacheControl:"public, max-age=31536000, immutable"}});
    if(Number(object?.size)>8*1024*1024){try{await bucket.delete(key);}catch(_){}return new Response(JSON.stringify({ok:false,error:"AD_IMAGE_TOO_LARGE"}),{status:413,headers:jsonHeaders});}
    return new Response(JSON.stringify({ok:true,key,size:object.size,etag:object.httpEtag||null}),{status:200,headers:jsonHeaders});
  }

  const object=await bucket.put(key,request.body,{httpMetadata:{contentType,cacheControl:(isPersonalKey?"private, no-store":"public, max-age=31536000, immutable"),contentDisposition:`inline; filename="${nettoyerNomFichier(key.split("/").pop()||"document.pdf")}"`}});
  return new Response(JSON.stringify({ok:true,key,size:object?.size||null,etag:object?.httpEtag||null}),{status:200,headers:jsonHeaders});
}

/*
* ============================================================
* DELETE
* ============================================================
*/
if (request.method === "DELETE") {
await bucket.delete(key);
let queueResult=null;
if(isAssociationKey&&!identity?.serviceRole&&associationItem){
  try{
    queueResult=await deleteAssociationQueueRecord(request,associationItem.id,associationItem.file_url);
  }catch(error){
    console.error("[R2] association queue record deletion failed",String(error));
    return new Response(JSON.stringify({ok:false,error:"ASSOCIATION_FILE_REMOVED_BUT_QUEUE_DELETE_FAILED"}),{status:502,headers:jsonHeaders});
  }
}

return new Response(
JSON.stringify({
ok: true,
deleted: key,
queue_item_deleted: Boolean(queueResult?.deleted),
published_document_preserved: Boolean(queueResult?.published_document_preserved)
}),
{
status: 200,
headers: jsonHeaders
}
);
}

/*
* ============================================================
* MÉTHODE NON SUPPORTÉE
* ============================================================
*/
return new Response(
"Méthode non prise en charge",
{
status: 405,
headers: {
...cors,
"Allow":
"GET, HEAD, PUT, POST, DELETE, OPTIONS"
}
}
);

} catch (error) {
console.error(
"Erreur Worker R2:",
error
);

return new Response(
JSON.stringify({
ok: false,
error: String(
error?.message ||
"Erreur interne du stockage"
)
}),
{
status: 500,
headers: jsonHeaders
}
);
}
}
};


/*
* ============================================================
* Nettoyage des noms de fichiers
* ============================================================
*/
function nettoyerNomFichier(value) {
let name = String(
value || "document.pdf"
);

name = name
.replace(/[\r\n"]/g, "")
.replace(/[\/\\]/g, "_")
.replace(
/[^\x20-\x7E\u00A0-\uFFFF]/g,
"_"
)
.trim();

if (!name) {
name = "document.pdf";
}

if (name.length > 180) {
const extension =
name.toLowerCase().endsWith(".pdf")
? ".pdf"
: "";

name =
name.slice(
0,
180 - extension.length
) + extension;
}

return name;
}
