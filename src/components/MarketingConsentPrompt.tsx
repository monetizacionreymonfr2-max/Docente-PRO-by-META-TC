import { useEffect, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';

export default function MarketingConsentPrompt({ userId, children }: {userId:string; children:ReactNode}) {
  const [show,setShow]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    setShow(false);setError('');
    supabase.from('retention_consent_events').select('id').eq('user_id',userId).order('id',{ascending:false}).limit(1).maybeSingle().then(({data,error})=>{
      if(live&&!error&&!data)setShow(true);
    });
    return()=>{live=false;};
  },[userId]);
  async function choose(allowed:boolean){
    if(busy)return;
    setBusy(true);setError('');
    try {
      const {error:err}=await supabase.from('retention_consent_events').insert({user_id:userId,allowed});
      if(err)throw err;
      setShow(false);
    }catch{setError('No se pudo guardar tu preferencia. Puedes continuar sin autorizar publicidad.');}
    finally{setBusy(false);}
  }
  return <>{children}{show&&<div role="dialog" aria-modal="true" aria-labelledby="marketing-consent-title" className="fixed inset-0 z-[200] bg-black/75 flex items-center justify-center p-4">
    <section className="max-w-md w-full rounded-3xl bg-white p-6 shadow-2xl text-slate-900 space-y-4">
      <p className="text-xs font-bold tracking-widest text-blue-700 uppercase">DOCENTY PRO · Privacidad</p>
      <h2 id="marketing-consent-title" className="text-xl font-black">¿Deseas recibir novedades y beneficios?</h2>
      <p className="text-sm">Si autorizas, podremos enviarte por correo novedades, promociones de DOCENTY PRO y Camila Plus, y encuestas voluntarias. Puedes retirar tu autorización en cualquier momento.</p>
      <p className="text-sm font-medium">Tu acceso, los días gratuitos y las funciones contratadas no dependen de esta decisión.</p>
      <div className="flex flex-wrap gap-3 text-xs"><a target="_blank" rel="noopener noreferrer" href="/legal/privacidad" className="underline text-blue-700">Política de privacidad</a><a target="_blank" rel="noopener noreferrer" href="/legal/terminos" className="underline text-blue-700">Términos de uso</a></div>
      {error&&<p role="alert" className="text-red-700 text-sm">{error}</p>}
      <button type="button" disabled={busy} onClick={()=>choose(true)} className="w-full bg-blue-700 text-white rounded-xl py-3 font-bold disabled:opacity-50">Sí, autorizo recibir promociones</button>
      <button type="button" disabled={busy} onClick={()=>choose(false)} className="w-full border border-slate-300 rounded-xl py-3 font-bold disabled:opacity-50">No, gracias. Continuar</button>
      {error&&<button type="button" onClick={()=>setShow(false)} className="w-full text-sm underline">Continuar sin guardar</button>}
    </section>
  </div>}</>;
}
