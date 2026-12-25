"use client";
import { useState } from "react";
import {unregisterDevicePush} from "@/lib/notifications/device-client";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
export function OrderViewerAccountActions() {
  const [changing,setChanging]=useState(false);
  const [password,setPassword]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function signOut(){
    if(busy)return;
    setBusy(true);
    try{
      await unregisterDevicePush();
      const {error}=await createClient().auth.signOut({scope:"local"});
      if(error){setMessage("Unable to sign out. Please retry.");return;}
      window.location.replace("/login");
    }catch{setMessage("Unable to sign out. Please retry.");}
    finally{setBusy(false);}
  }
  async function changePassword(){
    if(password.length<12||busy)return;
    setBusy(true);
    try {
      const {error}=await createClient().auth.updateUser({password});
      setMessage(error?"Could not change password. Please sign in again and retry.":"Password changed.");
      if(!error){setPassword("");setChanging(false);}
    }catch{setMessage("Could not change password.");}
    finally{setBusy(false);}
  }
  return <div className="flex flex-col items-end gap-2">
    <div className="flex gap-2">
      <Button variant="outline" size="sm" onClick={()=>setChanging(!changing)} disabled={busy}>Change password</Button>
      <Button size="sm" onClick={signOut} disabled={busy}>Sign out</Button>
    </div>
    {changing&&<form className="flex max-w-sm flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void changePassword();}}>
      <Input className="w-48" aria-label="New password" type="password" autoComplete="new-password" required minLength={12} value={password} onChange={e=>setPassword(e.target.value)} placeholder="New password"/>
      <Button size="sm" disabled={busy||password.length<12} type="submit">Save</Button>
    </form>}
    {message&&<p role="status" className="text-xs text-muted-foreground">{message}</p>}
  </div>;
}
