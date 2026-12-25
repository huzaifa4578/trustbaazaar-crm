"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {OrderChatState} from "@/lib/website-orders/order-chat-model";

type Props={orderId:number;customer:string;summary:string;preview:boolean};
const button="inline-flex items-center justify-center rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50";
const primary="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";
function time(value:string){const d=new Date(value);return Number.isNaN(d.valueOf())?"":new Intl.DateTimeFormat("en-IN",{dateStyle:"short",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(d);}
export function OrderChat({orderId,customer,summary,preview}:Props){
  const [state,setState]=useState<OrderChatState|null>(null),[error,setError]=useState(""),[draft,setDraft]=useState("");
  const [templateId,setTemplateId]=useState(""),[values,setValues]=useState<string[]>([]),[sending,setSending]=useState(false),[feedback,setFeedback]=useState("");
  const scroll=useRef<HTMLDivElement|null>(null),lastMessage=useRef("");
  const running=useRef(false);
  const url="/api/order-chat?order="+orderId+(preview?"&preview=1":"");
  const load=useCallback(async(signal?:AbortSignal)=>{
    if(running.current)return;
    running.current=true;
    try{
      const res=await fetch(url,{cache:"no-store",signal});
      const data=await res.json();
      if(!res.ok){setState(null);setError(data.error||"Chat unavailable.");return;}
      setState(data);setError("");
    }catch(err){if(!(err instanceof Error&&err.name==="AbortError")){setState(null);setError("Chat unavailable. Please refresh.");}}
    finally{running.current=false;}
  },[url]);
  useEffect(()=>{
    const controller=new AbortController();
    void load(controller.signal);
    const timer=setInterval(()=>{if(!document.hidden)void load(controller.signal);},15000);
    return()=>{controller.abort();clearInterval(timer);};
  },[load]);
  useEffect(()=>{
    const id=state?.messages.at(-1)?.id??"";
    if(id&&id!==lastMessage.current&&scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;
    lastMessage.current=id;
  },[state]);
  const template=state?.templates.find(t=>t.id===templateId);
  async function send(kind:"text"|"template"){
    if(sending||preview||!state)return;
    if(kind==="text"&&(!state.canSendText||!draft.trim()))return;
    if(kind==="template"&&(!template||!state.consent||!values.every(v=>v.trim())||values.length!==template.variables.length))return;
    setSending(true);setFeedback("");
    try{
      const res=await fetch("/api/order-chat",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({order:String(orderId),kind,...(kind==="text"?{text:draft}:{templateId,values})})});
      const data=await res.json();
      if(!res.ok){setFeedback(data.error||"Send not confirmed. Check the chat before retrying.");return;}
      setFeedback("Sent to Business WhatsApp. Delivery status will update here.");
      if(kind==="text")setDraft("");else{setTemplateId("");setValues([]);}
      await load();
    }catch{setFeedback("Send not confirmed. Refresh and check with your admin before retrying.");}
    finally{setSending(false);}
  }
  return <section aria-label="Customer chat" className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4">
      <div><h3 className="text-lg font-semibold">Customer chat</h3><p className="text-xs text-muted-foreground">{customer||"Order customer"} · Trustbaazaar Business WhatsApp</p></div>
      <div className="flex flex-wrap gap-2">{state?.adminInbox&&<a href={state.adminInbox} className={button}>Open admin inbox</a>}<button type="button" className={button} onClick={()=>void load()}>Refresh chat</button></div>
    </header>
    {error?<p role="alert" className="p-4 text-sm text-muted-foreground">{error}</p>:!state?<p role="status" className="p-4 text-sm text-muted-foreground">Loading conversation…</p>:<>
      <div className="border-b border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
        <span className={state.connected?"font-semibold text-emerald-600":"font-semibold text-amber-600"}>{state.connected?"Business WhatsApp configured":"WhatsApp not connected"}</span> · {state.notice}
      </div>
      <div ref={scroll} aria-label="Chat messages" role="log" className="flex h-[24rem] flex-col gap-3 overflow-y-auto bg-muted/25 p-4">
        {state.messages.length===0?<div className="m-auto max-w-xs rounded-lg bg-card p-4 text-center text-sm text-muted-foreground">No messages since this order was placed. Customer replies will appear here.</div>:<>
          <p className="text-center text-[11px] text-muted-foreground">Latest {state.messages.length} messages since order date · IST</p>
          {state.messages.map(m=><div key={m.id} className={"max-w-[88%] sm:max-w-[75%] rounded-2xl px-3 py-2 shadow-sm "+(m.direction==="outbound"?"self-end rounded-br-sm bg-primary/10 text-foreground":"self-start rounded-bl-sm border border-border bg-card")}>
            <p className="text-[11px] font-semibold text-muted-foreground">{m.author}</p>
            <p className="whitespace-pre-wrap break-words text-sm">{m.text}</p>
            <p className="mt-1 text-right text-[10px] text-muted-foreground">{time(m.at)} {m.direction==="outbound"?"· "+m.status:""}</p>
          </div>)}
        </>}
      </div>
      {preview?<div className="border-t border-border p-4 text-sm text-muted-foreground">Admin monitoring view. To respond as admin, use the shared Inbox. Order members send from their own restricted portal.</div>:<div className="space-y-3 border-t border-border p-4">
        {state.canSendText?<form onSubmit={e=>{e.preventDefault();void send("text");}} className="space-y-2">
          <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={sending} onClick={()=>setDraft(previous=>(previous?previous+"\n":"")+summary.slice(0,Math.max(0,4096-previous.length-1)))}>Insert order details</button></div>
          <label htmlFor="order-chat-message" className="sr-only">Type a message</label>
          <textarea id="order-chat-message" rows={3} maxLength={4096} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Type a message to the customer…" className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm" disabled={sending}/>
          <div className="flex justify-end"><button type="submit" className={primary} disabled={!draft.trim()||sending}>{sending?"Sending…":"Send message"}</button></div>
        </form>:state.connected&&state.consent&&state.templates.length>0?<form className="space-y-3" onSubmit={e=>{e.preventDefault();void send("template");}}>
          <label className="block text-sm font-medium">Approved order message<select value={templateId} disabled={sending} className="mt-1 w-full rounded-lg border border-border bg-background p-2" onChange={e=>{const id=e.target.value;setTemplateId(id);setValues(Array(state.templates.find(t=>t.id===id)?.variables.length??0).fill(""));}}><option value="">Choose an approved template</option>{state.templates.map(t=><option key={t.id} value={t.id}>{t.name} ({t.language})</option>)}</select></label>
          {template&&<><p className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{template.body}</p>
            {template.variables.map((v,i)=><label key={v} className="block text-sm">Value for {v}<input maxLength={200} required value={values[i]??""} disabled={sending} onChange={e=>setValues(old=>old.map((x,j)=>i===j?e.target.value:x))} className="mt-1 w-full rounded-lg border border-border bg-background p-2"/></label>)}
            <button type="submit" className={primary} disabled={sending||!values.every(v=>v.trim())}>{sending?"Sending…":"Send approved message"}</button></>}
        </form>:<p className="text-sm text-muted-foreground">{state.connected&&state.consent?"No eligible approved order template is available. Ask the admin to sync or create one.":"Free-text sending is unavailable until the customer replies in WhatsApp."}</p>}
        {feedback&&<p role="status" className="text-sm">{feedback}</p>}
        <p className="text-xs text-muted-foreground">Chat history is visible to your administrator. Keep replies relevant to this order.</p>
      </div>}
    </>}
  </section>;
}
