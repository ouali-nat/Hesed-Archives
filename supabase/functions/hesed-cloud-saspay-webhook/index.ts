import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS={
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"content-type,x-webhook-signature,x-webhook-timestamp,x-webhook-event",
  "Access-Control-Allow-Methods":"POST,OPTIONS",
  "Content-Type":"application/json; charset=utf-8",
  "Cache-Control":"no-store",
};
function reply(status:number,body:Record<string,unknown>){
  return new Response(JSON.stringify(body),{status,headers:CORS});
}
function env(name:string):string{
  const value=Deno.env.get(name);
  if(!value)throw new Error("CONFIGURATION_MANQUANTE:"+name);
  return value.replace(/\/+$/,"");
}
function providerBase(apiKey:string){
  if(apiKey.startsWith("sk_live_"))return "https://api.saspay.me/api/v1";
  if(apiKey.startsWith("sk_test_"))return "https://sandbox-api.saspay.me/api/v1";
  throw new Error("SASPAY_API_KEY_ENVIRONMENT_INVALID");
}
function toHex(bytes:ArrayBuffer){return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("");}
function constantTimeEqual(a:string,b:string){
  if(a.length!==b.length)return false;
  let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
function firstValue(...values:unknown[]){
  for(const value of values)if(value!==undefined&&value!==null&&String(value).trim()!=="")return value;
  return null;
}
async function adminFetch(path:string,init:RequestInit={}){
  const service=env("SUPABASE_SERVICE_ROLE_KEY");
  const response=await fetch(env("SUPABASE_URL")+"/rest/v1/"+path,{
    ...init,
    headers:{apikey:service,Authorization:"Bearer "+service,Accept:"application/json",...(init.headers||{})},
    cache:"no-store",
  });
  const text=await response.text();
  let data:any=null;try{data=text?JSON.parse(text):null;}catch{data={raw:text};}
  return {response,data,text};
}
Deno.serve(async(request:Request)=>{
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
  if(request.method!=="POST")return reply(405,{ok:false,error:"METHOD_NOT_ALLOWED"});
  try{
    const secret=Deno.env.get("SASPAY_WEBHOOK_SECRET");
    if(!secret)return reply(503,{ok:false,error:"WEBHOOK_SECRET_NOT_CONFIGURED"});
    const timestamp=request.headers.get("X-Webhook-Timestamp")||"";
    const signature=(request.headers.get("X-Webhook-Signature")||"").replace(/^sha256=/i,"").trim().toLowerCase();
    const rawBody=await request.text();
    const seconds=Number(timestamp);
    if(!Number.isFinite(seconds)||Math.abs(Date.now()/1000-seconds)>300)return reply(400,{ok:false,error:"WEBHOOK_TIMESTAMP_INVALID"});
    if(!/^[0-9a-f]{64}$/.test(signature))return reply(401,{ok:false,error:"WEBHOOK_SIGNATURE_MISSING"});
    const cryptoKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const digest=await crypto.subtle.sign("HMAC",cryptoKey,new TextEncoder().encode(timestamp+"."+rawBody));
    if(!constantTimeEqual(toHex(digest),signature))return reply(401,{ok:false,error:"WEBHOOK_SIGNATURE_INVALID"});

    let payload:any;try{payload=JSON.parse(rawBody);}catch{return reply(400,{ok:false,error:"INVALID_JSON"});}
    const event=String(payload?.event||request.headers.get("X-Webhook-Event")||"");
    const data=payload?.data||{};
    let paymentId=String(data?.metadata?.hesed_payment_id||data?.metadata?.payment_id||"");
    const sessionId=String(data?.id||data?.checkout_session_id||data?.session_id||"");
    if(!/^[0-9a-f-]{36}$/i.test(paymentId)){
      if(sessionId){
        const bySession=await adminFetch("hesed_payment_transactions?select=id&checkout_reference=eq."+encodeURIComponent(sessionId)+"&limit=1");
        if(Array.isArray(bySession.data)&&bySession.data[0])paymentId=String(bySession.data[0].id);
      }
    }
    if(!/^[0-9a-f-]{36}$/i.test(paymentId))return reply(200,{ok:true,received:true,event,reconciled:false,reason:"PAYMENT_REFERENCE_NOT_FOUND"});

    const rows=await adminFetch("hesed_payment_transactions?select=id,user_id,subscription_id,store_order_id,checkout_reference,provider_reference,amount_minor,currency,status,checkout_url& id=eq."+encodeURIComponent(paymentId)+"&limit=1");
    if(!rows.response.ok)return reply(502,{ok:false,error:"PAYMENT_LOOKUP_FAILED"});
    const payment=Array.isArray(rows.data)?rows.data[0]:null;
    if(!payment)return reply(200,{ok:true,received:true,event,reconciled:false,reason:"PAYMENT_NOT_FOUND"});
    if(payment.status==="succeeded")return reply(200,{ok:true,received:true,event,reconciled:true,already_applied:true,payment_id:payment.id});
    if(!payment.checkout_reference)return reply(202,{ok:true,received:true,event,reconciled:false,reason:"CHECKOUT_SESSION_NOT_READY"});

    const apiKey=env("SASPAY_API_KEY");
    const providerResponse=await fetch(providerBase(apiKey)+"/checkout-sessions/"+encodeURIComponent(payment.checkout_reference)+"/",{
      headers:{Authorization:"Bearer "+apiKey,Accept:"application/json"},cache:"no-store"
    });
    const providerText=await providerResponse.text();
    let providerJson:any={};try{providerJson=providerText?JSON.parse(providerText):{};}catch{}
    const session=providerJson?.data||providerJson;
    if(!providerResponse.ok)return reply(502,{ok:false,error:"PROVIDER_STATUS_UNAVAILABLE"});
    const sessionStatus=String(session?.status||"").toUpperCase();
    const transactionStatus=String(session?.transaction?.status||session?.transaction_status||"").toUpperCase();

    if(sessionStatus==="PAID"&&transactionStatus==="SUCCESS"){
      const amount=firstValue(session?.amount,session?.transaction?.amount);
      const currency=firstValue(session?.currency,session?.transaction?.currency);
      if(amount===null||Number(amount)!==Number(payment.amount_minor))return reply(409,{ok:false,error:"PAYMENT_AMOUNT_MISMATCH"});
      if(currency===null||String(currency).toUpperCase()!==String(payment.currency).toUpperCase())return reply(409,{ok:false,error:"PAYMENT_CURRENCY_MISMATCH"});
      const providerReference=String(firstValue(session?.transaction?.reference,session?.transaction?.id,session?.reference,session?.id)||payment.checkout_reference);
      const patched=await adminFetch("hesed_payment_transactions?id=eq."+paymentId,{
        method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},
        body:JSON.stringify({provider_reference:providerReference,provider_payload:{webhook_event:event,provider_session:providerJson}})
      });
      if(!patched.response.ok)return reply(502,{ok:false,error:"PAYMENT_REFERENCE_SAVE_FAILED"});
      const rpc=payment.store_order_id?"hesed_apply_store_payment":"hesed_apply_saspay_payment";
      const applied=await adminFetch("rpc/"+rpc,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          p_payment_id:paymentId,p_provider_reference:providerReference,
          p_paid_at:firstValue(session?.paid_at,session?.transaction?.paid_at)||new Date().toISOString()
        })
      });
      if(!applied.response.ok)return reply(502,{ok:false,error:"PAYMENT_FULFILLMENT_FAILED"});
      return reply(200,{ok:true,received:true,event,reconciled:true,payment_id:paymentId,application:applied.data});
    }

    if(["FAILED","CANCELLED","EXPIRED"].includes(sessionStatus)||["FAILED","CANCELLED","EXPIRED"].includes(transactionStatus)){
      const finalStatus=sessionStatus==="EXPIRED"||transactionStatus==="EXPIRED"?"expired":
        sessionStatus==="CANCELLED"||transactionStatus==="CANCELLED"?"cancelled":"failed";
      const update=await adminFetch("hesed_payment_transactions?id=eq."+paymentId,{
        method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},
        body:JSON.stringify({status:finalStatus,failed_at:new Date().toISOString(),provider_payload:{webhook_event:event,provider_session:providerJson}})
      });
      if(!update.response.ok)return reply(502,{ok:false,error:"PAYMENT_STATUS_SAVE_FAILED"});
      if(payment.store_order_id){
        await adminFetch("hesed_store_orders?id=eq."+encodeURIComponent(payment.store_order_id)+"&payment_transaction_id=eq."+paymentId+"&status=eq.pending",{
          method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},
          body:JSON.stringify({status:finalStatus==="cancelled"?"cancelled":"failed",updated_at:new Date().toISOString()})
        });
      }else if(payment.subscription_id){
        await adminFetch("hesed_subscriptions?id=eq."+encodeURIComponent(payment.subscription_id)+"&status=eq.pending",{
          method:"PATCH",headers:{"Content-Type":"application/json",Prefer:"return=minimal"},
          body:JSON.stringify({status:"cancelled",cancelled_at:new Date().toISOString()})
        });
      }
      return reply(200,{ok:true,received:true,event,reconciled:true,payment_id:paymentId,status:finalStatus});
    }
    return reply(202,{ok:true,received:true,event,reconciled:false,status:sessionStatus||"PENDING"});
  }catch(error){
    const message=String((error as Error)?.message||error);
    if(message.startsWith("CONFIGURATION_MANQUANTE:"))return reply(503,{ok:false,error:"SERVER_CONFIGURATION_MISSING",detail:message.split(":")[1]});
    console.error("[hesed-saspay-webhook]",message);
    return reply(500,{ok:false,error:"WEBHOOK_RECONCILIATION_FAILED"});
  }
});
