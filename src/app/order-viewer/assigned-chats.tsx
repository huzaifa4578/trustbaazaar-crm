"use client";
import {useCallback,useEffect,useState} from "react";
type Entry={id:string;name:string;at:string|null};type Msg={id:string;direction:string;author:string;text:string;at:string;status:string};
type Chat={name:string;phone:string;canSend:boolean;hasMore:boolean;messages:Msg[]};
const button="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50";
export function AssignedChats(){
  const [list,setList]=useState<Entry[]>([]),[selected,setSelected]=useState(""),[chat,setChat]=useState<Chat|null>(null),[older,setOlder]=useState<Msg[]>([]),[page,setPage]=useState(0),[more,setMore]=useState(false),[draft,setDraft]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const load=useCallback(async()=>{try{
    const listRes=await fetch("/api/assigned-support",{cache:"no-store"});const d=await listRes.json();if(!listRes.ok)throw Error(d.error);setList(d.conversations);
    if(selected){const res=await fetch("/api/assigned-support?conversation="+selected,{cache:"no-store"});const data=await res.json();if(!res.ok){setChat(null);setOlder([]);throw Error(data.error);}setChat(data);if(page===0)setMore(data.hasMore);}
    setError("");
  }catch(e){setError(e instanceof Error?e.message:"Assigned chats unavailable.");setChat(null);setOlder([]);}},[selected,page]);
  useEffect(()=>{void load();const t=setInterval(()=>{if(!document.hidden)void load();},15000);return()=>clearInterval(t);},[load]);
  async function loadOlder(){if(!selected||busy)return;setBusy(true);try{const res=await fetch("/api/assigned-support?conversation="+selected+"&page="+(page+1),{cache:"no-store"});const d=await res.json();if(!res.ok)throw Error(d.error);setOlder(old=>[...d.messages,...old]);setPage(p=>p+1);setMore(d.hasMore);}catch(e){setError(e instanceof Error?e.message:"History unavailable.");}finally{setBusy(false);}}
  async function send(){if(!chat?.canSend||!draft.trim()||busy)return;setBusy(true);try{const res=await fetch("/api/assigned-support",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"send",conversationId:selected,text:draft})});const d=await res.json();if(!res.ok)throw Error(d.error);setDraft("");await load();}catch(e){setError(e instanceof Error?e.message:"Send not confirmed.");}finally{setBusy(false);}}
  const messages=Array.from(new Map([...older,...(chat?.messages??[])].map(m=>[m.id,m])).values()).sort((a,b)=>a.at.localeCompare(b.at));
  return <div className="space-y-4"><div className="flex flex-wrap items-center justify-between"><div><h2 className="text-xl font-semibold">Assigned chats</h2><p className="text-sm text-muted-foreground">Only conversations assigned to you by the admin. Replies appear in the shared Inbox.</p></div><button className={button} onClick={()=>void load()}>Refresh chats</button></div>
    {error&&<p role="alert" className="rounded-lg border border-border p-3 text-sm">{error}</p>}
    <div className="grid gap-3 md:grid-cols-[17rem_1fr]"><aside className="max-h-[70vh] space-y-2 overflow-auto rounded-xl border border-border bg-card p-3">
      {!list.length&&<p className="text-sm text-muted-foreground">No chats assigned yet.</p>}
      {list.map(item=><button type="button" key={item.id} className={"block w-full rounded-lg border border-border p-3 text-left text-sm "+(selected===item.id?"bg-primary/10":"hover:bg-muted")} onClick={()=>{setSelected(item.id);setChat(null);setOlder([]);setPage(0);setDraft("");setMore(false);}}>{item.name}</button>)}
    </aside><section className="overflow-hidden rounded-xl border border-border bg-card"><header className="border-b border-border p-4"><h3 className="font-semibold">{chat?.name||"Choose an assigned chat"}</h3>{chat&&<p className="text-xs text-muted-foreground">{chat.phone} · Trustbaazaar Business WhatsApp</p>}</header>
      <div className="flex h-[25rem] flex-col gap-2 overflow-y-auto bg-muted/20 p-4">{more&&<button className={button} disabled={busy} onClick={()=>void loadOlder()}>Load older messages</button>}
      {messages.map(m=><div key={m.id} className={"max-w-[85%] rounded-xl px-3 py-2 text-sm "+(m.direction==="outbound"?"self-end bg-primary/10":"self-start bg-card border border-border")}><p className="text-xs font-medium text-muted-foreground">{m.author}</p><p className="whitespace-pre-wrap break-words">{m.text}</p><p className="text-right text-[10px] text-muted-foreground">{new Date(m.at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} · {m.status}</p></div>)}
      </div>{chat&&<form className="space-y-2 border-t border-border p-4" onSubmit={e=>{e.preventDefault();void send();}}>
      {!chat.canSend?<p className="text-sm text-muted-foreground">Reply window closed or WhatsApp disconnected. Ask the admin to send an approved template if appropriate.</p>:<><textarea required rows={3} value={draft} maxLength={4096} onChange={e=>setDraft(e.target.value)} placeholder="Type a message…" className="w-full rounded-lg border border-border bg-background p-3 text-sm"/><button disabled={busy||!draft.trim()} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">Send message</button></>}
      </form>}</section></div>
  </div>;
}
