'use client';
import { useEffect, useState } from 'react';
import { AuthShell } from '@/components/auth/auth-form';
import { authClient } from '@/lib/auth-client';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export function Recovery({ready}:{ready:boolean}) {
  const [token,setToken]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [done,setDone]=useState(false);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    const value = new URLSearchParams(location.hash.slice(1)).get('token');
    setToken(previous => previous ?? value ?? '');
    history.replaceState(null,'',location.pathname);
  },[]);
  return <AuthShell title={token?'Choose a new password':'Forgot your password?'}
    subtitle={token?'Use at least 8 characters.':'Enter the email you used to create your command center account.'}>
    <div className="grid gap-5">
    {token===null ? 'Loading…' : !ready && !token ? <p role="alert">Reset email is not configured. The site owner needs to add RESEND_API_KEY in Vercel and redeploy.</p> :
    !done && <form className="grid gap-4" onSubmit={async e=>{
      e.preventDefault();
      const data=new FormData(e.currentTarget);
      setBusy(true); setMessage('');
      try {
        if(token){
          const newPassword=String(data.get('password'));
          if(newPassword!==data.get('confirm'))return setMessage('The passwords do not match.');
          const result=await authClient.resetPassword({token,newPassword});
          if(result.error)return setMessage('This link may be expired or used. Request another link.');
          setMessage('Password updated. Sign in with your new password.');
        }else{
          const result=await authClient.requestPasswordReset({email:String(data.get('email')).trim(),redirectTo:'/sign-in/recover'});
          if(result.error)return setMessage('Unable to request a link. Wait a minute and try again.');
          setMessage('If that account exists, look for a reset link in your inbox or spam folder. It expires in 30 minutes.');
        }
        setDone(true);
      }catch{setMessage('Could not connect. Try again.')}finally{setBusy(false)}
    }}>
      {token ? <><label>New password<Input type="password" autoComplete="new-password" name="password" required minLength={8} maxLength={128}/></label>
      <label>Confirm password<Input type="password" autoComplete="new-password" name="confirm" required minLength={8} maxLength={128}/></label></> :
      <label>Email address<Input name="email" type="email" autoComplete="email" required/></label>}
      <Button disabled={busy} className="h-12">{busy?'Please wait…':token?'Save new password':'Email me a reset link'}</Button>
    </form>}
    <p role="status">{message}</p>
    {message&&(!done||!token)&&<a href="/sign-in/recover" className="underline">Request another link</a>}
    <a href="/sign-in" className="text-center font-bold underline">Back to sign in</a>
    </div>
  </AuthShell>
}