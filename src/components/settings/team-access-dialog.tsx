"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { departmentLabels, departments, defaultTeamAccess, type Department, type TeamAccess } from "@/lib/auth/team-access";
import { toast } from "sonner";

type Role = "admin" | "agent" | "viewer";
const selectClass="h-10 w-full rounded-md border border-border bg-background px-3 text-sm";
export function TeamAccessFields({access,onChange,role}:{access:TeamAccess;onChange:(value:TeamAccess)=>void;role:string}) {
  return <div className="space-y-3">
    <label className="block space-y-1 text-sm font-medium">Department
      <select className={selectClass} value={access.department} onChange={e=>onChange({...access,department:e.target.value as Department})}>
        {departments.map(d=><option key={d} value={d}>{departmentLabels[d]}</option>)}
      </select>
    </label>
    <p className="text-xs text-muted-foreground">Department is a staff assignment label, not a private inbox boundary.</p>
    <label className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm">
      <input className="mt-1 accent-primary" type="checkbox" checked={role==="admin"||access.websiteOrders}
        disabled={role==="admin"} onChange={e=>onChange({...access,websiteOrders:e.target.checked})}/>
      <span><strong>Website Orders</strong><span className="block text-xs text-muted-foreground">View customer order details and open matching CRM conversations. Read-only WooCommerce access; no WordPress login is granted.</span></span>
    </label>
  </div>;
}
export function RoleSummary({role}:{role:string}) {
  return <p className="rounded-md bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
    {role==="admin"?"Admin: full CRM operations, team management, settings and Website Orders. Owner-only destructive actions stay protected.":
      role==="agent"?"Agent: reply to chats, manage contacts and pipelines, and use existing operational modules including broadcasts and automations. Not limited to one department. Cannot manage team or admin settings.":
      "Viewer: read-only CRM data. Cannot reply or change operational data. Website Orders can be granted separately."}
  </p>;
}
export function AddTeamMemberDialog({open,onOpenChange,onCreated}:{open:boolean;onOpenChange:(open:boolean)=>void;onCreated:()=>void}) {
  const [name,setName]=useState(""),[email,setEmail]=useState(""),[role,setRole]=useState<Role>("viewer");
  const [access,setAccess]=useState<TeamAccess>(defaultTeamAccess),[verified,setVerified]=useState(false);
  const [busy,setBusy]=useState(false),[issued,setIssued]=useState<{email:string;password:string}|null>(null);
  function close(next:boolean) {
    if(busy)return;
    if(!next){setName("");setEmail("");setRole("viewer");setAccess(defaultTeamAccess);setVerified(false);setIssued(null);}
    onOpenChange(next);
  }
  async function create() {
    if(busy||!verified)return;
    setBusy(true);
    try {
      const res=await fetch("/api/account/members/provision",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({name,email,role,access,verified})});
      const data=await res.json();
      if(!res.ok){toast.error(data.error||"Unable to create member.");return;}
      setIssued({email:data.email,password:data.password});onCreated();toast.success("Team member created.");
    } catch {toast.error("Network error. Check your team before retrying.");} finally {setBusy(false);}
  }
  return <Dialog open={open} onOpenChange={close}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
      <DialogHeader><DialogTitle>{issued?"Member created":"Add team member"}</DialogTitle>
        <DialogDescription>{issued?"Share these credentials privately with this member. They can change their password in Login & security.":"Create a regular CRM login with broader access. For orders only, use Add order-only member instead. Signup remains disabled."}</DialogDescription>
      </DialogHeader>
      {issued?<div className="space-y-3">
        <label className="block text-sm">Login email<Input readOnly value={issued.email}/></label>
        <label className="block text-sm">Temporary password (shown this time only)<Input readOnly value={issued.password}/></label>
        <Button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(issued.password);toast.success("Password copied.");}catch{toast.error("Copy manually.");}}}>Copy password</Button>
        <p className="text-sm text-muted-foreground">Login: {typeof window!=="undefined"?window.location.origin:""}/login</p>
        <p className="text-xs text-muted-foreground">No email or WhatsApp message is sent automatically. Ask the member to change their password immediately.</p>
        <DialogFooter><Button onClick={()=>close(false)}>Done</Button></DialogFooter>
      </div>:<form className="space-y-3" onSubmit={e=>{e.preventDefault();void create();}}>
        <label className="block space-y-1 text-sm font-medium">Full name<Input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="Member name"/></label>
        <label className="block space-y-1 text-sm font-medium">Email<Input type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label>
        <label className="block space-y-1 text-sm font-medium">CRM role
          <select className={selectClass} value={role} onChange={e=>setRole(e.target.value as Role)}>
            <option value="viewer">Viewer — read only</option><option value="agent">Agent — operational access</option><option value="admin">Admin — full management</option>
          </select>
        </label>
        <RoleSummary role={role}/>
        <TeamAccessFields access={access} role={role} onChange={setAccess}/>
        <label className="flex items-start gap-2 text-sm"><input className="mt-1 accent-primary" type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)} required/>
          I verified that this email belongs to the intended team member and will share the password privately.</label>
        <DialogFooter><Button type="button" variant="outline" onClick={()=>close(false)} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy||!verified||!name.trim()||!email.trim()}>{busy?"Creating…":"Create member"}</Button></DialogFooter>
      </form>}
    </DialogContent>
  </Dialog>;
}
export function EditTeamAccessDialog({member,onClose}:{member:{user_id:string;full_name:string;role:string}|null;onClose:()=>void}) {
  const [access,setAccess]=useState<TeamAccess>(defaultTeamAccess),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const userId=member?.user_id;
  useEffect(()=>{
    if(!userId)return;
    let active=true;
    fetch("/api/account/members/"+encodeURIComponent(userId)+"/access",{cache:"no-store"}).then(async r=>{
      const d=await r.json();if(!active)return;
      if(!r.ok){setError(d.error||"Unable to load access.");return;}setAccess(d.access);
    }).catch(()=>{if(active)setError("Network error.");}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[userId]);
  async function save(){
    if(!userId||busy||loading||error)return;
    setBusy(true);
    try{
      const r=await fetch("/api/account/members/"+encodeURIComponent(userId)+"/access",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(access)});
      const d=await r.json();if(!r.ok){toast.error(d.error||"Unable to save.");return;}toast.success("Member access updated.");onClose();
    }catch{toast.error("Network error.");}finally{setBusy(false);}
  }
  return <Dialog open={!!member} onOpenChange={open=>{if(!open&&!busy)onClose();}}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Manage access · {member?.full_name||"Member"}</DialogTitle><DialogDescription>Change a member’s department and Website Orders permission. Change their CRM role in the team list.</DialogDescription></DialogHeader>
      {loading?<p className="text-sm">Loading access…</p>:error?<p className="text-sm text-destructive">{error}</p>:<>
        <RoleSummary role={member?.role||""}/><TeamAccessFields access={access} role={member?.role||""} onChange={setAccess}/>
      </>}
      <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={loading||busy||!!error} onClick={save}>{busy?"Saving…":"Save access"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

