import {NextResponse} from "next/server";
import {requireOrderViewerManager} from "@/lib/auth/order-only-server";
import {privateJsonRequest} from "@/lib/auth/team-access-server";
import {journeyDashboard,runJourney} from "@/lib/website-journey/server";
import {checkRateLimit,rateLimitResponse} from "@/lib/rate-limit";
export const dynamic="force-dynamic";
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(){try{await requireOrderViewerManager();return json(await journeyDashboard());}catch{return json({error:"Journey unavailable or access denied."},503);}}
export async function POST(request:Request){try{const {ctx}=await requireOrderViewerManager();if(!privateJsonRequest(request)||request.headers.get("origin")!=="https://crm.trustbaazaar.in")return json({error:"Invalid request."},400);const limit=checkRateLimit("journey:manual:"+ctx.userId,{limit:3,windowMs:60000});if(!limit.success)return rateLimitResponse(limit);return json(await runJourney());}catch{return json({error:"Journey sync unavailable."},503);}}
