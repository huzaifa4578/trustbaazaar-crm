import {runPushSweep} from "@/lib/notifications/web-push-server";
import {NextResponse} from "next/server";
import {validPulse,runJourney} from "@/lib/website-journey/server";
import {checkRateLimit,rateLimitResponse} from "@/lib/rate-limit";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(request:Request){
  try{
    if(!validPulse(request.headers))return NextResponse.json({error:"Unauthorized"},{status:401});
    const limit=checkRateLimit("website-journey:pulse",{limit:3,windowMs:60000});
    if(!limit.success)return rateLimitResponse(limit);
    const notificationCheck=runPushSweep().catch(()=>({checked:0,accepted:0}));
    const result=await runJourney();
    // Notification errors never block existing event delivery.
    await notificationCheck;
    return NextResponse.json(result,{headers:{"Cache-Control":"no-store"}});
  }catch{return NextResponse.json({error:"Journey unavailable"},{status:503});}
}
