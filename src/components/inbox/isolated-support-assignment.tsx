"use client";
import {useEffect,useState} from "react";
export function IsolatedSupportAssignment({conversationId}:{conversationId:string}){
  const [open,setOpen]=useState(false),[members,setMembers]=useState<{id:string;name:string}[]>([]),[selected,setSelected]=useState(""),[assigned,setAssigned]=useState(""),[error,setError]=useState(""),[saving,setSaving]=useState(false),[ready,setReady]=useState(false);
  useEffect(()=>{if(!open)return;const controller=new AbortController();fetch("/api/assigned-support?admin=1&conversation="+encodeURIComponent(conversationId),{cache:"no-store",signal:controller.signal})
    .then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);setMembers(d.members);setSelected(d.assigned||"");setAssigned(d.assigned||"");setReady(true);setError("");})
    .catch(e=>{if(!controller.signal.aborted)setError(e.message||"Assignment unavailable.");});return()=>controller.abort();},[conversationId,open]);
  async function save(){setSaving(true);setError("");try{const r=await fetch("/api/assigned-support",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"assign",conversationId,memberId:selected})});const d=await r.json();if(!r.ok)throw Error(d.error);setAssigned(selected);setError("Assignment saved.");}catch(e){setError(e instanceof Error?e.message:"Assignment unavailable.");}finally{setSaving(false);}}
  return <div className="relative"><button type="button" onClick={()=>{setReady(false);setError("");setOpen(v=>!v);}} className="rounded-md border border-border px-2 py-1 text-xs font-medium">Assign support</button>
    {open&&<div className="absolute right-0 top-full z-50 mt-2 w-64 space-y-3 rounded-lg border border-border bg-popover p-3 shadow-lg"><div className="flex justify-between"><p className="font-semibold text-sm">Order support member</p><button type="button" onClick={()=>setOpen(false)} aria-label="Close assignment">×</button></div><p className="text-xs text-muted-foreground">Give this member the complete customer chat, without broader CRM access.</p>
      {ready&&<><select aria-label="Assign member" className="w-full rounded border border-border bg-background p-2 text-sm" value={selected} onChange={e=>setSelected(e.target.value)} disabled={saving}><option value="">Unassigned</option>{members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select><button disabled={saving||selected===assigned} onClick={()=>void save()} className="w-full rounded bg-primary p-2 text-sm text-primary-foreground disabled:opacity-50">Save assignment</button></>}
      {error&&<p role="status" className="text-xs">{error}</p>}</div>}
  </div>;
}
