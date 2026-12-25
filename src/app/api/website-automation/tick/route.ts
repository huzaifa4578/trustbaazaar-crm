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
    return NextResponse.json(await runJourney(),{headers:{"Cache-Control":"no-store"}});
  }catch{return NextResponse.json({error:"Journey unavailable"},{status:503});}
}
