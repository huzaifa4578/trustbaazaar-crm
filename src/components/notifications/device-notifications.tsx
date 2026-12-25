"use client";
import {useCallback,useEffect,useState} from "react";
import Link from "next/link";
import {Bell,BellRing,CheckCircle2,Loader2,Smartphone} from "lucide-react";
import {Button} from "@/components/ui/button";
import {deviceApi,getDeviceRegistration,markDevicePush,subscribeKey,unregisterDevicePush} from "@/lib/notifications/device-client";
import {writeBrowserNotifyPref} from "@/lib/notifications/browser-notify";

type Setup={publicKey:string;role:string};
type Counts={messages:number;orders:number;inquiries:number;assignments:number};
function supported(){
  return typeof window!=="undefined"&&window.isSecureContext&&"Notification" in window&&"serviceWorker" in navigator&&"PushManager" in window;
}
const textStyle="text-xs text-muted-foreground";
export function DeviceNotifications({compact=false,className=""}:{compact?:boolean;className?:string}){
  const [setup,setSetup]=useState<Setup|null>(null);
  const [ready,setReady]=useState(false);
  const [enabled,setEnabled]=useState(false);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [blocked,setBlocked]=useState(false);
  const [capable,setCapable]=useState(false);
  const load=useCallback(async()=>{
    setCapable(supported());
    if(!supported()){setReady(true);return;}
    setBlocked(Notification.permission==="denied");
    try{
      const response=await fetch("/api/device-notifications",{cache:"no-store"});
      if(!response.ok)throw Error("Notifications are unavailable for this login.");
      const config=await response.json() as Setup;
      if(!config.publicKey)throw Error("Notification server not ready.");
      setSetup(config);
      const reg=await navigator.serviceWorker.getRegistration("/");
      const sub=await reg?.pushManager.getSubscription();
      const on=!!sub&&Notification.permission==="granted"&&(await deviceApi({action:"status",endpoint:sub.endpoint})).enabled===true;
      setEnabled(on);markDevicePush(on);
    }catch{setStatus("Notification server temporarily unavailable. Refresh to retry.");}
    finally{setReady(true);}
  },[]);
  useEffect(()=>{void load();
    const badge=navigator as Navigator&{clearAppBadge?:()=>Promise<void>};
    void badge.clearAppBadge?.().catch(()=>{});
  },[load]);
  async function enable(){
    if(!setup||busy||!capable)return;
    setBusy(true);setStatus("");
    try{
      // Request permission directly inside the user's tap, not on page load.
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if(permission!=="granted"){setBlocked(permission==="denied");setStatus("Allow notifications in your phone or browser settings.");return;}
      const registration=await getDeviceRegistration();
      const key=subscribeKey(setup.publicKey);
      let sub=await registration.pushManager.getSubscription();
      if(sub){
        const current=sub.options.applicationServerKey;
        if(!current||new Uint8Array(current).some((v,i)=>v!==key[i])||current.byteLength!==key.byteLength){
          await sub.unsubscribe();sub=null;
        }
      }
      sub=sub??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      await deviceApi({action:"enable",subscription:sub.toJSON()});
      setEnabled(true);markDevicePush(true);writeBrowserNotifyPref(false);
      setStatus("Background notifications enabled on this device.");
    }catch(err){setStatus(err instanceof Error?err.message:"Could not enable notifications. Try again.");}
    finally{setBusy(false);}
  }
  async function disable(){
    if(busy)return;setBusy(true);setStatus("");
    const ok=await unregisterDevicePush();setEnabled(false);
    setStatus(ok?"Notifications turned off on this device.":"Could not fully remove this subscription. Block notifications in your device settings and retry.");
    setBusy(false);
  }
  async function test(){
    if(busy||!enabled)return;setBusy(true);setStatus("");
    try{
      const reg=await getDeviceRegistration();const sub=await reg.pushManager.getSubscription();
      if(!sub)throw Error("Enable notifications again.");
      await deviceApi({action:"test",endpoint:sub.endpoint});
      setStatus("Test accepted by the push service. Check your device notification centre.");
    }catch(err){setStatus(err instanceof Error?err.message:"Test notification could not be verified.");}
    finally{setBusy(false);}
  }
  return <section className={"rounded-xl border border-border bg-card p-4 shadow-sm "+className} aria-label="Device notifications">
    <div className="flex items-start gap-3">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Smartphone className="size-5"/></div>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold">Mobile & desktop notifications</h2>
        <p className={textStyle}>Get CRM alerts on this device, even when the app is not open. Background updates check about every five minutes.</p>
      </div>
      {enabled&&<span className="inline-flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-1 text-xs font-medium text-green-700 dark:text-green-300"><CheckCircle2 className="size-3"/> On</span>}
    </div>
    {!ready?<p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin"/>Checking device…</p>:
      !capable?<p className="mt-3 text-sm text-muted-foreground">Use an HTTPS supported browser. On iPhone or iPad, add CRM to the Home Screen from Safari, then open the installed app and enable notifications.</p>:
      <div className="mt-4 flex flex-wrap gap-2">
        {!enabled?<Button size="sm" type="button" disabled={!setup||busy||blocked} onClick={()=>void enable()}><Bell className="size-4"/>Enable notifications</Button>:
          <><Button variant="outline" size="sm" type="button" disabled={busy} onClick={()=>void test()}><BellRing className="size-4"/>Send test</Button><Button variant="outline" size="sm" type="button" disabled={busy} onClick={()=>void disable()}>Turn off</Button></>}
        {busy&&<Loader2 className="size-4 self-center animate-spin text-muted-foreground"/>}
      </div>}
    {blocked&&<p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Notifications are blocked. Allow them in this app's phone or browser settings, then refresh.</p>}
    {status&&<p role="status" className="mt-2 text-xs text-muted-foreground">{status}</p>}
    {!compact&&<p className="mt-3 text-xs text-muted-foreground">Lock-screen previews show only the kind of update and counts, not names, phone numbers, order addresses or message text. Settings are per device.</p>}
  </section>;
}
export function RecentCrmActivity(){
  const [counts,setCounts]=useState<Counts|null>(null);
  const [role,setRole]=useState("");
  useEffect(()=>{
    let active=true;
    const load=async()=>{try{const r=await fetch("/api/device-notifications?activity=1",{cache:"no-store"});if(!r.ok)return;const d=await r.json();if(active){setCounts(d.counts);setRole(d.role);}}catch{/* Existing notification history still works. */}};
    void load();const timer=setInterval(load,60000);
    return()=>{active=false;clearInterval(timer)};
  },[]);
  if(!counts)return null;
  const isolated=role==="order";
  const cards=[{label:"Customer messages",n:counts.messages,href:isolated?"/order-viewer?assigned=1":"/inbox"},
    ...(role==="agent"?[]:[{label:"Order updates",n:counts.orders,href:isolated?"/order-viewer":"/website-orders?journey=1"}]),
    ...(role==="agent"||isolated?[]:[{label:"Website inquiries",n:counts.inquiries,href:"/website-orders?journey=1"}]),
    ...(!isolated?[{label:"Unread assignments",n:counts.assignments,href:"/notifications"}]:[])];
  return <section aria-label="Recent CRM activity" className="space-y-2"><h2 className="text-sm font-semibold">Recent activity · last 24 hours</h2>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{cards.map(card=><Link key={card.label} href={card.href} className="rounded-xl border border-border bg-card p-3 hover:bg-muted"><p className="text-xs text-muted-foreground">{card.label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{card.n}</p></Link>)}</div></section>;
}
