export const PUSH_ACTIVE_KEY="tbcrm:device-push-active";
export function activeDevicePush(){
  try{return typeof window!=="undefined"&&localStorage.getItem(PUSH_ACTIVE_KEY)==="yes";}catch{return false;}
}
export function markDevicePush(active:boolean){
  try{if(active)localStorage.setItem(PUSH_ACTIVE_KEY,"yes");else localStorage.removeItem(PUSH_ACTIVE_KEY);}catch{/* private browsing */}
}
export async function deviceApi(body:object,timeout=10000){
  const response=await fetch("/api/device-notifications",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(timeout)});
  const json=await response.json();
  if(!response.ok)throw Error(typeof json.error==="string"?json.error:"Unable to verify notifications.");
  return json;
}
export function subscribeKey(value:string){
  const raw=atob(value.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(value.length/4)*4,"="));
  return Uint8Array.from(raw,s=>s.charCodeAt(0));
}
export async function getDeviceRegistration(){
  if(!("serviceWorker" in navigator))throw Error("Install the CRM app in a supported browser first.");
  await navigator.serviceWorker.register("/crm-sw.js",{scope:"/",updateViaCache:"none"});
  return await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error("CRM worker is not ready. Refresh and try again.")),8000))]);
}
export async function unregisterDevicePush(){
  let stopped=true;
  try{
    const registration=await navigator.serviceWorker?.getRegistration("/");
    const sub=await registration?.pushManager?.getSubscription();
    if(sub){
      try{await deviceApi({action:"disable",endpoint:sub.endpoint},3000);}catch{/* unsubscribe locally even if server unreachable */}
      stopped=await sub.unsubscribe();
    }
    const items=await registration?.getNotifications();
    items?.forEach(n=>n.close());
    const badge=navigator as Navigator&{clearAppBadge?:()=>Promise<void>};
    await badge.clearAppBadge?.().catch(()=>{});
  }catch{stopped=false;}
  markDevicePush(false);
  return stopped;
}
