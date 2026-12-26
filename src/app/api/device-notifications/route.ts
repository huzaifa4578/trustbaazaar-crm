import {NextResponse} from "next/server";
import {privateJsonRequest} from "@/lib/auth/team-access-server";
import {checkRateLimit,rateLimitResponse} from "@/lib/rate-limit";
import {currentPushScope,publicPushKey,pushStatus,enablePush,disablePush,testPush,recentActivity} from "@/lib/notifications/web-push-server";
import {validPushEndpoint,validPushSubscription} from "@/lib/notifications/push-model";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(value:object,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(request:Request){
  try{
    const scope=await currentPushScope();if(!scope)return json({error:"Notifications are unavailable for this account."},403);
    const rate=checkRateLimit("device-push-read:"+scope.userId,{limit:30,windowMs:60000});if(!rate.success)return rateLimitResponse(rate);
    if(new URL(request.url).searchParams.get("activity")==="1")return json({counts:await recentActivity(scope),role:scope.role});
    return json({publicKey:publicPushKey(),role:scope.role});
  }catch{return json({error:"Notifications temporarily unavailable."},503);}
}
export async function POST(request:Request){
  try{
    if(!privateJsonRequest(request)||request.headers.get("origin")!=="https://crm.trustbaazaar.in")return json({error:"Invalid request."},400);
    const scope=await currentPushScope();if(!scope)return json({error:"Notifications are unavailable for this account."},403);
    const rate=checkRateLimit("device-push:"+scope.userId,{limit:12,windowMs:60000});if(!rate.success)return rateLimitResponse(rate);
    const text=await request.text();if(text.length>8192)return json({error:"Invalid request."},413);
    const body=JSON.parse(text);
    if(body.action==="enable"){
      const sub=validPushSubscription(body.subscription);if(!sub)return json({error:"This browser push service is unsupported."},400);
      await enablePush(scope,sub);return json({enabled:true});
    }
    if(!validPushEndpoint(body.endpoint))return json({error:"Invalid device."},400);
    if(body.action==="status")return json({enabled:await pushStatus(scope,body.endpoint)});
    if(body.action==="disable"){await disablePush(scope,body.endpoint);return json({enabled:false});}
    if(body.action==="test"){const status=await testPush(scope,body.endpoint);return status==="accepted"?json({accepted:true}):json({error:"Device subscription expired. Re-enable notifications."},409);}
    return json({error:"Invalid action."},400);
  }catch{return json({error:"Could not verify device notifications. Try again."},503);}
}
