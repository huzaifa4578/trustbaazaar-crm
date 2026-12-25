"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle } from "@/components/ui/dialog";
type Viewer={userId:string;name:string;email:string;active:boolean;isolated:boolean;chatEnabled:boolean};
export function OrderViewerManager({refreshKey}:{refreshKey:number}) {
  const [viewers,setViewers]=useState<Viewer[]>([]);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [open,setOpen]=useState(false);
  const [name,setName]=useState(""),[email,setEmail]=useState(""),[verified,setVerified]=useState(false);
  const [busy,setBusy]=useState(false);
  const [issued,setIssued]=useState<{email:string;password:string}|null>(null);
  const [working,setWorking]=useState<string|null>(null);
  const load=useCallback(async()=>{
    try{
      const res=await fetch("/api/account/order-viewers",{cache:"no-store"});
      const data=await res.json();
      if(!res.ok){setError(data.error||"Cannot load order-only members.");return;}
      setViewers(data.viewers);setError("");
    }catch{setError("Unable to load order-only members.");}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load,refreshKey]);
  function close(next:boolean){
    if(busy)return;
    if(!next){setName("");setEmail("");setVerified(false);setIssued(null);}
    setOpen(next);
  }
  async function create(){
    if(!verified||busy)return;
    setBusy(true);
    try{
      const res=await fetch("/api/account/order-viewers",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({name,email,verified})});
      const data=await res.json();
      if(!res.ok){toast.error(data.error||"Unable to add member.");return;}
      setIssued({email:data.email,password:data.password});toast.success("Order-only login created.");void load();
    }catch{toast.error("Network error. Check the member list before retrying.");}
    finally{setBusy(false);}
  }
  async function setAccess(viewer:Viewer,chat=false){
    if(working)return;
    setWorking(viewer.userId);
    try{
      const res=await fetch("/api/account/order-viewers",{method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({userId:viewer.userId,...(chat?{chatEnabled:!viewer.chatEnabled}:{active:!viewer.active})})});
      const data=await res.json();
      if(!res.ok){toast.error(data.error||"Unable to update access.");return;}
      toast.success(chat?(viewer.chatEnabled?"Chat disabled.":"Chat enabled."):(viewer.active?"Order access suspended.":"Order access enabled."));void load();
    }catch{toast.error("Network error.");}
    finally{setWorking(null);}
  }
  return <section className="rounded-xl border border-border bg-card p-4 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="font-semibold">Order-only members</h3>
        <p className="mt-1 text-sm text-muted-foreground">Private website order details and customer follow-up. Enable shared WhatsApp chat for each trusted member. No order edits, broader CRM data, products management or WordPress admin.</p></div>
      <div className="flex flex-wrap gap-2"><Link href="/order-viewer?preview=1" className="inline-flex items-center justify-center rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted" prefetch={false}>Preview member portal</Link><Button onClick={()=>setOpen(true)} disabled={loading||!!error}>Add order-only member</Button></div>
    </div>
    {loading?<p className="text-sm text-muted-foreground">Loading…</p>:
      error?<div className="flex flex-wrap items-center gap-3"><p className="text-sm text-destructive">{error}</p><Button size="sm" variant="outline" onClick={()=>void load()}>Retry</Button></div>:
      viewers.length===0?<p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No order-only members yet.</p>:
      <ul className="divide-y divide-border">
        {viewers.map(v=><li key={v.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0"><p className="font-medium break-words">{v.name}</p><p className="text-xs text-muted-foreground break-all">{v.email}</p>
            <p className="mt-1 text-xs text-muted-foreground">{v.isolated?(v.active?(v.chatEnabled?"Active · Orders + customer chat":"Active · Orders only"):"Suspended"):"Isolation not verified · Access blocked"}</p></div>
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>void setAccess(v,true)} disabled={working!==null||!v.active||!v.isolated}>{v.chatEnabled?"Disable customer chat":"Enable customer chat"}</Button><Button size="sm" variant="outline" onClick={()=>void setAccess(v)} disabled={working!==null||(!v.isolated&&!v.active)}>{v.active?"Suspend access":"Enable access"}</Button></div>
        </li>)}
      </ul>}
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{issued?"Private order login created":"Add order-only member"}</DialogTitle>
          <DialogDescription>{issued?"Share the temporary password privately with the member. They can change it in their portal.":"This login stays outside the main CRM and can only view order details and contact order customers manually. No other business access is granted."}</DialogDescription></DialogHeader>
        {issued?<div className="space-y-3">
          <label className="block text-sm">Email<Input readOnly value={issued.email}/></label>
          <label className="block text-sm">Temporary password — shown only once<Input readOnly value={issued.password}/></label>
          <Button variant="outline" onClick={async()=>{try{await navigator.clipboard.writeText(issued.password);toast.success("Password copied.");}catch{toast.error("Copy manually.");}}}>Copy password</Button>
          <p className="text-sm">Member login: <span className="break-all text-primary">https://crm.trustbaazaar.in/login</span></p>
          <p className="text-xs text-muted-foreground">No email or WhatsApp message is sent. Ask them to change the password immediately.</p>
          <DialogFooter><Button onClick={()=>close(false)}>Done</Button></DialogFooter>
        </div>:<form className="space-y-3" onSubmit={e=>{e.preventDefault();void create();}}>
          <label className="block space-y-1 text-sm font-medium">Full name<Input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="Member name"/></label>
          <label className="block space-y-1 text-sm font-medium">Email<Input required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label>
          <label className="flex items-start gap-2 text-sm"><input className="mt-1 accent-primary" type="checkbox" required checked={verified} onChange={e=>setVerified(e.target.checked)}/>I verified this email belongs to the intended member.</label>
          <DialogFooter><Button variant="outline" type="button" onClick={()=>close(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy||!verified||!name.trim()||!email.trim()}>{busy?"Creating…":"Create order-only login"}</Button></DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
  </section>;
}
export function ConvertOrderOnlyDialog({member,onClose,onDone}:{member:{user_id:string;full_name:string}|null;onClose:()=>void;onDone:()=>void}){
  const [busy,setBusy]=useState(false);
  async function convert(){
    if(!member||busy)return;
    setBusy(true);
    try{
      const res=await fetch("/api/account/order-viewers",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({mode:"convert",userId:member.user_id,confirmed:true})});
      const data=await res.json();
      if(!res.ok){toast.error(data.error||"Conversion failed.");onDone();onClose();return;}
      toast.success("Member converted to orders-only.");onDone();onClose();
    }catch{toast.error("Network error. Check both team lists before retrying.");onDone();onClose();}
    finally{setBusy(false);}
  }
  return <Dialog open={!!member} onOpenChange={open=>{if(!open&&!busy)onClose();}}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Convert to order-only?</DialogTitle><DialogDescription>{member?.full_name||"This member"} will keep the same login, but lose all main CRM roles and conversation assignments. They will only see the read-only website orders portal. This does not remove website order data or delete their login.</DialogDescription></DialogHeader>
      <DialogFooter><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={convert} disabled={busy}>{busy?"Converting…":"Convert member"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

