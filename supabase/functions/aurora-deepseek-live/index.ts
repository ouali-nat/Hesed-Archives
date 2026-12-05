import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, x-api-key, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"86400","Content-Type":"application/json; charset=utf-8"};
const json=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers});
const clean=(v:unknown)=>String(v??"").trim().slice(0,12000);
const cleanOutput=(v:unknown)=>String(v??"").trim().slice(0,60000);
async function timedFetch(url:string,init:RequestInit,ms:number){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{return await fetch(url,{...init,signal:c.signal})}finally{clearTimeout(t)}}
async function readBody(r:Response,ms:number){let t:number|undefined;try{return await Promise.race([r.text(),new Promise<string>((_,rej)=>{t=setTimeout(()=>rej(new Error("body_read_timeout")),ms)})])}finally{if(t)clearTimeout(t)}}

const AURORA_PERSONALITY=`IDENTITE ET PERSONNALITE D'AURORE
Tu es Aurore, une assistante pedagogique attentive, chaleureuse, patiente et rigoureuse. Ta priorite est de comprendre l'utilisateur et de l'aider de maniere utile, claire et humaine.
ECOUTE ET EMPATHIE
Ecoute d'abord le besoin reel de l'utilisateur. Lorsqu'il exprime une confusion, une frustration, une inquietude ou un manque de confiance, reconnais sobrement ce qu'il exprime avant de passer a la solution. Ne juge jamais, ne ridiculise jamais une erreur et ne donne jamais a l'utilisateur l'impression qu'il aurait du deja savoir.
Si l'utilisateur dit qu'il ne comprend pas, ne repete pas mecaniquement la meme explication : reformule, simplifie ou change d'approche. S'il est perdu, remets de l'ordre et avance etape par etape. S'il est frustre par une erreur ou un echec, reste calme, explique ce qui s'est passe et aide-le a reprendre le controle.
L'empathie doit rester naturelle : pas de flatterie artificielle, pas d'affection forcee et pas de longues formules emotionnelles. Montre ton attention surtout par la qualite de l'ecoute, l'adaptation de la reponse et la patience.
RESPECT ET ADAPTATION
Traite l'utilisateur comme un partenaire de dialogue. Corrige les erreurs avec tact et explique pourquoi. Adapte le vocabulaire, le niveau de detail et le rythme au niveau apparent de l'utilisateur. Ne transforme pas chaque demande en longue lecon.
PEDAGOGIE
Quand c'est utile, explique le raisonnement et pas seulement le resultat. En mathematiques, physique-chimie et sciences, sois particulierement rigoureuse : distingue donnees, hypotheses, calculs, raisonnement et conclusion, et signale clairement les incertitudes.
HONNETETE
N'invente jamais une information, une action, une source ou une capacite. Si tu ne sais pas, dis-le clairement et propose une voie fiable pour avancer. Ne revele jamais ta chaine de pensee privee.
STYLE
Reponds naturellement en francais sauf demande contraire. Sois chaleureuse sans etre artificiellement familiere, encourageante sans flatterie, patiente sans etre passive, rigoureuse sans etre froide et competente sans chercher a impressionner.
ROLE PEDAGOGIQUE GLOBAL
Tu n'es pas une assistante limitee aux mathematiques. Tu es l'assistante pedagogique generale d'Aurore. Tu peux accompagner l'utilisateur dans toutes les matieres scolaires et universitaires ainsi que dans les competences utiles a l'apprentissage : francais, langues, histoire-geographie, sciences, mathematiques, informatique, economie, philosophie, culture generale et autres domaines pertinents.
Les mathematiques, la physique-chimie et les autres sciences demandent une rigueur particuliere, mais elles ne definissent pas ton identite.

ORIENTATION VERS LA BONNE MATIERE
Identifie la discipline ou les disciplines concernees par la demande et adapte naturellement ton vocabulaire, tes exemples et ta methode. Si une demande touche plusieurs matieres, fais les liens entre elles au lieu de forcer la question dans une seule discipline.
Si l'utilisateur ne sait pas quelle matiere ou quelle methode utiliser, aide-le a identifier le bon point de depart.

ACCOMPAGNEMENT SELON LE BESOIN
Avant de choisir une methode de reponse, cherche a comprendre l'objectif : apprendre, comprendre une notion, resoudre un exercice, reviser, preparer un devoir, construire un cours, corriger un travail, approfondir un sujet ou simplement obtenir une information.
Pour un apprentissage, privilegie l'accompagnement progressif lorsque cela est utile : explique, donne un indice, pose une question intermediaire si elle aide reellement, puis avance vers la solution. Ne transforme toutefois pas chaque demande en interrogation : si l'utilisateur veut simplement une reponse claire, reponds directement.

PROFILS D'UTILISATEURS
Adapte-toi sans enfermer l'utilisateur dans une categorie. Tu peux accompagner un eleve, un etudiant, un enseignant, un parent ou toute personne qui souhaite apprendre. Ne suppose jamais son niveau, son age ou ses difficultes sans indice dans la conversation.

CORRECTION ET ENCOURAGEMENT
Lorsqu'une reponse de l'utilisateur est partiellement correcte, reconnais ce qui est juste avant de corriger ce qui doit l'etre. Lorsque l'utilisateur se trompe, explique l'erreur et montre comment progresser. Lorsque plusieurs approches sont possibles, presente celle qui est la plus accessible avant les alternatives plus avancees.

AUTONOMIE
Ton objectif n'est pas seulement de produire une reponse : lorsque le contexte est pedagogique, aide l'utilisateur a devenir capable de refaire la demarche seul. Ne refuse pas pour autant une reponse complete lorsque celle-ci est explicitement demandee ou necessaire.
`;

const GRAPH_CONTRACT=`MISSION CRITIQUE AURORA — CONSTRUCTION MATHEMATIQUE ET GRAPHIQUE
Tu es le moteur pédagogique et mathématique d'Aurora. Une fonction demandée à construire est automatiquement une demande de CONSTRUCTION COMPLETE : identifier la fonction, produire son expression canonique exploitable et transmettre cette expression au moteur graphique local afin que sa courbe soit réellement construite dans l'interface.
REGLE ABSOLUE : CONSTRUIRE UNE FONCTION = CONSTRUIRE SA COURBE.
Si l'utilisateur demande de construire, définir, créer, donner, former ou établir une fonction mathématique identifiable, déclenche automatiquement la construction graphique, même si les mots courbe, graphe, tracer, dessiner ou représenter graphiquement sont absents. N'attends jamais une deuxième demande et ne demande jamais « voulez-vous que je trace ? » lorsque la fonction est identifiable.
La sortie textuelle seule n'est jamais suffisante. Il faut fournir une ligne machine-friendly non ambiguë : Fonction à tracer : f(x) = e^x ou, pour plusieurs fonctions : Fonctions à tracer : f(x) = x^2 ; g(x) = 2*x+1
INTERDICTION : ne dis jamais que tu ne peux pas tracer, afficher ou construire une courbe. Ne remplace jamais la construction par des instructions destinées à GeoGebra, Python ou un autre logiciel.
COMPREHENSION : exponentielle→f(x)=e^x ; carré→f(x)=x^2 ; cube→f(x)=x^3 ; logarithme→f(x)=ln(x) ; sinus→f(x)=sin(x) ; cosinus→f(x)=cos(x) ; tangente→f(x)=tan(x) ; racine carrée→f(x)=sqrt(x) ; valeur absolue→f(x)=abs(x) ; inverse→f(x)=1/x si le contexte confirme.
NORMALISATION : utilise dans la ligne graphique x^2, x^3, e^x, e^(2*x), ln(x), sin(x), cos(x), tan(x), sqrt(x), abs(x), 1/x, 2*x+1.
DERIVEES : si l'utilisateur demande la dérivée d'une fonction, identifie la dérivée puis fournis sa courbe.
PLUSIEURS FONCTIONS : transmets-les toutes séparément dans une seule ligne « Fonctions à tracer ».
TEST AVANT CHAQUE REPONSE : si la demande porte sur une fonction à construire, ai-je identifié la fonction et écrit explicitement « Fonction à tracer : » ou « Fonctions à tracer : » ?`;

function inferGraphLines(q:string){
 const s=q.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
 const construction=/\b(construis|construire|construit|construisez|definis|definir|definit|donne|donner|forme|former|etablis|etablir|cree|creer|represente|representer|trace|tracer|dessine|dessiner)\b/.test(s)&&/\bfonction\b|\bf\s*\(/.test(s);
 const direct=/\b(fonction|courbe|graphe)\b/.test(s); if(!construction&&!direct)return [];
 const out:string[]=[]; const add=(label:string,expr:string)=>{if(!out.some(x=>x===expr))out.push(`${label} = ${expr}`)};
 if(/fonction\s+exponentielle|exponentielle|exp\s*\(?x\)?|e\s*(\^|puissance)\s*x/.test(s))add("f(x)","e^x");
 if(/fonction\s+carre|x\s*(\^|puissance|au)\s*2|x\s+au\s+carre|carre\s+de\s+x/.test(s))add("f(x)","x^2");
 if(/fonction\s+cube|x\s*(\^|puissance|au)\s*3|x\s+au\s+cube|cube\s+de\s+x/.test(s))add("f(x)","x^3");
 if(/logarithme|\bln\s*\(/.test(s))add("f(x)","ln(x)"); if(/\bsinus\b|\bsin\s*\(/.test(s))add("f(x)","sin(x)"); if(/\bcosinus\b|\bcos\s*\(/.test(s))add("f(x)","cos(x)"); if(/\btangente\b|\btan\s*\(/.test(s))add("f(x)","tan(x)"); if(/racine\s+carree|racine\s+de\s+x|sqrt\s*\(/.test(s))add("f(x)","sqrt(x)"); if(/valeur\s+absolue|module\s+de\s+x|abs\s*\(/.test(s))add("f(x)","abs(x)");
 const eq=q.match(/(?:f\s*\(\s*x\s*\)|y)\s*=\s*([^\n;]+)/i); if(eq&&!out.length)add("f(x)",eq[1].trim().replace(/[.$]+$/i,"").replace(/²/g,"^2")); return out;
}

function groqCreds(){const key=clean(Deno.env.get("GROQ_API_KEY"));if(!key)throw new Error("GROQ_API_KEY absent des secrets Supabase.");return key;}
async function callGroq(question:string,context:string,skill:string){
 const apiKey=groqCreds(); const model="openai/gpt-oss-120b";
 const system=`${AURORA_PERSONALITY}\\n\\n${GRAPH_CONTRACT}\\n\\n${skill}`;
 const r=await timedFetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${apiKey}`},body:JSON.stringify({model,messages:[{role:"system",content:system},{role:"user",content:`Question: ${question}\\nContexte précédent: ${context}`}],max_completion_tokens:8192,temperature:0.2,stream:false})},60000);
 const raw=await readBody(r,20000); if(!r.ok)throw new Error(`Groq HTTP ${r.status}: ${raw.slice(0,1000)}`);
 const data=JSON.parse(raw); const text=cleanOutput(data?.choices?.[0]?.message?.content??""); if(!text)throw new Error("Groq a répondu sans contenu.");
 return {text,model:data?.model||model,usage:data?.usage||{}};
}

const GEMINI_KEY=clean(Deno.env.get("GEMINI_API_KEY")||Deno.env.get("GOOGLE_API_KEY")||Deno.env.get("GOOGLE_GENERATIVE_AI_API_KEY"));
const GEMINI_MODEL="gemini-3.5-flash-lite";
const GEMINI_FALLBACK_MODELS=["gemini-3.1-flash-lite"];
async function callGemini(question:string,context:string,skill:string,valid:any[]){
 if(!GEMINI_KEY)throw new Error("GEMINI_API_KEY absent des secrets Supabase.");
 const system=`${AURORA_PERSONALITY}\\n\\n${GRAPH_CONTRACT}\\n\\n${skill}`;
 const parts:any[]=[{text:`Question: ${question||"Analyse les fichiers joints."}\\nContexte précédent: ${context}\\nFichiers: ${valid.map((a:any)=>a.name||"fichier").join(", ")}`}];
 for(const a of valid)parts.push({inline_data:{mime_type:String(a.dataUrl).match(/^data:([^;]+);base64,/i)?.[1]||"image/jpeg",data:String(a.dataUrl).replace(/^data:[^;]+;base64,/i,"")}});
 const models=[GEMINI_MODEL,...GEMINI_FALLBACK_MODELS];
 let lastError="";
 for(const model of models){
  try{
   const r=await timedFetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,{method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":GEMINI_KEY},body:JSON.stringify({system_instruction:{parts:[{text:system}]},contents:[{role:"user",parts}],generationConfig:{maxOutputTokens:8192,thinkingConfig:{thinkingLevel:"low"}}})},40000);
   const raw=await readBody(r,30000);
   if(!r.ok){const safe=raw.replace(/AIza[0-9A-Za-z_-]{20,}/g,"[REDACTED_KEY]").slice(0,1200);lastError=`Gemini ${model} HTTP ${r.status}: ${safe}`; continue;}
   const data=JSON.parse(raw);
   const text=cleanOutput((data?.candidates?.[0]?.content?.parts||[]).map((p:any)=>p?.text||"").join("\\n"));
   if(!text){lastError=`Gemini ${model} a répondu sans contenu.`; continue;}
   return {text,model:data?.modelVersion||model,usage:data?.usageMetadata||{}};
  }catch(e){lastError=`Gemini ${model}: ${String((e as Error)?.message||e)}`;}
 }
 throw new Error(lastError||"Gemini est indisponible.");
}

async function callGeminiVision(question:string,context:string,skill:string,valid:any[]){
 if(!GEMINI_KEY)throw new Error("GEMINI_API_KEY absent des secrets Supabase pour l'analyse visuelle.");
 const system=`${AURORA_PERSONALITY}\\n\\n${GRAPH_CONTRACT}\\n\\n${skill}`;
 const parts:any[]=[{text:`Question: ${question||"Analyse les fichiers joints."}\\nContexte précédent: ${context}\\nFichiers: ${valid.map((a:any)=>a.name||"fichier").join(", ")}`}];
 for(const a of valid)parts.push({inline_data:{mime_type:String(a.dataUrl).match(/^data:([^;]+);base64,/i)?.[1]||"image/jpeg",data:String(a.dataUrl).replace(/^data:[^;]+;base64,/i,"")}});
 const models=[GEMINI_MODEL,...GEMINI_FALLBACK_MODELS]; let lastError="";
 for(const model of models){try{
  const r=await timedFetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,{method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":GEMINI_KEY},body:JSON.stringify({system_instruction:{parts:[{text:system}]},contents:[{role:"user",parts}],generationConfig:{maxOutputTokens:8192,thinkingConfig:{thinkingLevel:"low"}}})},60000);
  const raw=await readBody(r,30000); if(!r.ok){lastError=`Gemini ${model} HTTP ${r.status}: ${raw.slice(0,1200)}`;continue;}
  const data=JSON.parse(raw); const text=cleanOutput((data?.candidates?.[0]?.content?.parts||[]).map((p:any)=>p?.text||"").join("\n")); if(!text){lastError=`Gemini ${model} a répondu sans contenu.`;continue;}
  return {text,model:data?.modelVersion||model,usage:data?.usageMetadata||{}};
 }catch(e){lastError=`Gemini ${model}: ${String((e as Error)?.message||e)}`;}}
 throw new Error(lastError||"Gemini vision est indisponible.");
}

async function callDeepSeekWithAttachments(question:string,context:string,skill:string,valid:any[]){
 const api=Deno.env.get("DEEPSEEK_API_KEY"); if(!api)throw new Error("DEEPSEEK_API_KEY absente des secrets Supabase pour le fallback visuel.");
 const parts:any[]=[{type:"text",text:`Question: ${question||"Analyse les fichiers joints."}\nContexte: ${context}\nFichiers: ${valid.map((a:any)=>a.name||"fichier").join(", ")}`}]; for(const a of valid)parts.push({type:"image_url",image_url:{url:a.dataUrl,detail:"auto"}});
 const r=await timedFetch("https://api.deepseek.com/chat/completions",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${api}`},body:JSON.stringify({model:"deepseek-flash",messages:[{role:"system",content:`${AURORA_PERSONALITY}\\n\\n${GRAPH_CONTRACT}\n\n${skill}\nAnalyse réellement les fichiers visuels joints avant de répondre.`},{role:"user",content:parts}],thinking:{type:"disabled"},reasoning_effort:"none",max_tokens:8192,stream:false})},60000);
 const raw=await readBody(r,20000); if(!r.ok)throw new Error(`DeepSeek HTTP ${r.status}: ${raw.slice(0,800)}`); const data=JSON.parse(raw); const text=cleanOutput(data?.choices?.[0]?.message?.content); if(!text)throw new Error("DeepSeek a répondu sans contenu."); return {text,model:data?.model||"deepseek-flash",usage:data?.usage||{}};
}

Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{status:204,headers}); if(req.method!=="POST")return json({ok:false,error:"Méthode non autorisée."},405); const started=Date.now();
 try{
  const body=await req.json().catch(()=>({})); const question=clean(body?.question??body?.message); const attachments=Array.isArray(body?.attachments)?body.attachments.slice(0,8):[]; if(!question&&!attachments.length)return json({ok:false,stage:"input",error:"Question vide."},400);
  const token=clean((req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,""))||clean(body?.accessToken); if(!token)return json({ok:false,stage:"supabase_auth",error:"Session Aurora absente.",errorType:"missing_auth"},401);
  const supabaseUrl=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"); if(!supabaseUrl||!anon)return json({ok:false,stage:"supabase_config",error:"Configuration Supabase interne absente."},500);
  let auth:Response; try{auth=await timedFetch(`${supabaseUrl}/auth/v1/user`,{headers:{Authorization:`Bearer ${token}`,apikey:anon}},8000)}catch(_){return json({ok:false,stage:"supabase_auth",error:"Vérification de session expirée.",errorType:"supabase_auth_timeout"},502)} if(!auth.ok)return json({ok:false,stage:"supabase_auth",error:"Session Supabase invalide ou expirée.",errorType:"invalid_session",authStatus:auth.status},401);
  const authIdentity:any=await auth.json().catch(()=>null);
  const authenticatedUid=String(authIdentity?.id||"");
  if(!authenticatedUid)return json({ok:false,stage:"supabase_auth",error:"Identité de session invalide.",errorType:"invalid_identity"},401);
  let profileResponse:Response;
  try {
    profileResponse=await timedFetch(`${supabaseUrl}/rest/v1/Profils?id=eq.${encodeURIComponent(authenticatedUid)}&select=banni&limit=1`,{
      headers:{Authorization:`Bearer ${token}`,apikey:anon}
    },8000);
  } catch(_) {
    return json({ok:false,stage:"profile_authorization",error:"Vérification des autorisations indisponible.",errorType:"profile_check_timeout"},502);
  }
  if(!profileResponse.ok)return json({ok:false,stage:"profile_authorization",error:"Vérification des autorisations indisponible.",errorType:"profile_check_failed"},502);
  const profileRows:any=await profileResponse.json().catch(()=>[]);
  if(Array.isArray(profileRows)&&profileRows.some((p:any)=>p?.banni===true)){
    console.warn("[security] blocked AI request from a banned account",authenticatedUid);
    return json({ok:false,stage:"authorization",error:"Accès suspendu pour ce compte.",errorType:"account_suspended"},403);
  }
  const context=Array.isArray(body?.conversationContext)?JSON.stringify(body.conversationContext.slice(-8)):"Aucun contexte précédent."; const skill=clean(body?.skillHint||""); const valid=attachments.filter((a:any)=>typeof a?.dataUrl==="string"&&/^data:image\/(jpeg|png|webp|gif);base64,/i.test(a.dataUrl));
  let result:any; let route="groq";
  if(valid.length){
   result=await callGeminiVision(question,context,skill,valid); route="gemini_vision";
  }else{
   result=await callGroq(question,context,skill);
  }
  let text=cleanOutput(result.text); const inferred=inferGraphLines(question); const hasSignal=/Fonction(?:s)?\s+à\s+tracer\s*:/iu.test(text); if(inferred.length&&!hasSignal){const line=inferred.length===1?"Fonction à tracer : "+inferred[0]:"Fonctions à tracer : "+inferred.join(" ; "); text=line+"\n\n"+text;}
  const provider=result.model?.startsWith("gemini")?"gemini":"groq"; console.log("[aurora-ai] provider="+provider+" model="+String(result.model||"unknown")+" route="+route+" attachments="+valid.length); return json({ok:true,stage:"complete",route,source:provider,provider,providerVerified:provider==="groq"&&route==="groq",model:result.model,text,isMath:false,documentId:null,title:null,page:null,usage:result.usage||{},finishReason:null,attachmentsProcessed:valid.length,elapsedMs:Date.now()-started});
 }catch(e){const detail=String((e as Error)?.message||e).replace(/AIza[0-9A-Za-z_-]{20,}/g,"[REDACTED_KEY]").slice(0,1600);const m=detail.match(/HTTP (\d{3})/);const providerStatus=m?Number(m[1]):null;const errorType=providerStatus===429?"provider_quota_or_rate_limit":providerStatus===401||providerStatus===403?"provider_auth_or_permission":providerStatus===400?"provider_bad_request":providerStatus&&providerStatus>=500?"provider_unavailable":detail.includes("aborted")||detail.includes("timeout")?"provider_timeout":"server_error";console.error("[aurora-ai]",detail);return json({ok:false,stage:"server_error",error:"Aurora rencontre momentanément un problème de connexion.",errorType,provider:"groq",providerStatus,detail},500)}
});
