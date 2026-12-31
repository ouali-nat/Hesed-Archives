import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return new Response(JSON.stringify({error:"METHOD_NOT_ALLOWED"}),{status:405,headers:cors});
 try{
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth=req.headers.get("Authorization")||"";if(!auth.startsWith("Bearer "))return new Response(JSON.stringify({error:"AUTH_REQUIRED"}),{status:401,headers:cors});
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:userError}=await userClient.auth.getUser();if(userError||!user)return new Response(JSON.stringify({error:"AUTH_REQUIRED"}),{status:401,headers:cors});
  const body=await req.json();const action=String(body?.action||"");const code=body?.code==null?null:String(body.code);const next=body?.nouveau_code==null?null:String(body.nouveau_code);
  if(!["status","set","verify","change"].includes(action))return new Response(JSON.stringify({error:"INVALID_ACTION"}),{status:400,headers:cors});
  if(action==="verify"&&(!code||!/^\d{6,8}$/.test(code)))return new Response(JSON.stringify({error:"CODE_FORMAT"}),{status:400,headers:cors});
  if((action==="set"||action==="change")&&(!next||!/^\d{6,8}$/.test(next)))return new Response(JSON.stringify({error:"CODE_FORMAT"}),{status:400,headers:cors});
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await admin.rpc("hesed_personal_access_code_action",{p_user_id:user.id,p_action:action,p_code:code,p_new_code:next});
  if(error){const conflict=error.message?.includes("CODE_ALREADY_EXISTS");return new Response(JSON.stringify({error:conflict?"CODE_ALREADY_EXISTS":"CODE_OPERATION_FAILED"}),{status:conflict?409:400,headers:cors});}
  return new Response(JSON.stringify(data||{}),{status:200,headers:cors});
 }catch(_){return new Response(JSON.stringify({error:"CODE_SERVICE_UNAVAILABLE"}),{status:500,headers:cors});}
});