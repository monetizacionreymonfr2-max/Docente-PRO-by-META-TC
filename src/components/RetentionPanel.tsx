import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { SupabaseService } from '../lib/supabaseService';
import { isExpiredPro, isReactivationCampaignOpen, REACTIVATION_MESSAGE } from '../lib/reactivation';
import { reminderKind, reminderLabels, isContactAllowed, contactKey, type ReminderKind } from '../lib/retentionAgenda';
import { latestConsent, readRetentionState, recordManualContact } from '../lib/retentionState';

interface RetentionUser { id:string; email:string; role:string; isActive:boolean; planType?:string; access_level?:string; expiresAt?:string; }
const marketing = (kind:ReminderKind) => kind === 'offer' || kind === 'survey';
const messages:Record<ReminderKind,string> = {
  before7:'Hola, profe. Tu suscripción de DOCENTY PRO vence dentro de 7 días. Puedes consultar su estado al ingresar a tu cuenta.',
  before1:'Hola, profe. Tu suscripción de DOCENTY PRO vence mañana. Puedes consultar su estado al ingresar a tu cuenta.',
  expired:'Hola, profe. Tu suscripción de DOCENTY PRO ha vencido. Puedes consultar el estado de tu acceso desde tu cuenta.',
  offer:REACTIVATION_MESSAGE,
  survey:'Hola, profe. Queremos mejorar DOCENTY PRO. Si deseas participar, cuéntanos por qué no renovaste: dificultades económicas, problemas técnicos, falta de uso, otra razón. Si no deseas recibir más mensajes promocionales, puedes responder solicitando la baja.'
};
export default function RetentionPanel({users,loading,loaded}:{users:RetentionUser[];loading:boolean;loaded:boolean}) {
  const [state,setState] = useState<Awaited<ReturnType<typeof readRetentionState>>|null>(null);
  const [blocked,setBlocked] = useState<Set<string>|null>(null);
  const [filter,setFilter] = useState('');
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [refresh,setRefresh] = useState(0);
  useEffect(()=>{
    let alive=true;
    setState(null);setBlocked(null);setError('');
    Promise.all([readRetentionState(),SupabaseService.getBlacklist()]).then(([data,bans])=>{
      if(!alive)return;
      setState(data);setBlocked(new Set(bans.map(b=>String(b.email||'').trim().toLowerCase())));
    }).catch(()=>{if(alive)setError('No se pudieron verificar las preferencias o los bloqueos. Contactos deshabilitados.');});
    return()=>{alive=false;};
  },[users,refresh]);
  const now=Date.now();
  const open=isReactivationCampaignOpen(now);
  const ready=loaded&&!loading&&state!==null&&blocked!==null;
  const teachers=ready?users.filter(u=>u.role==='teacher'&&u.access_level==='pro'&&u.email&&!blocked!.has(u.email.trim().toLowerCase())):[];
  const candidates=teachers.filter(u=>isExpiredPro(u,now));
  const allowed=(u:RetentionUser)=>state?.consents.get(u.id)===true;
  const sent=new Set(state?.contacts.map(c=>contactKey(c.profile_id,c.expiry_at,c.kind))||[]);
  const already=(u:RetentionUser,k:ReminderKind)=>Boolean(u.expiresAt&&sent.has(contactKey(u.id,u.expiresAt,k)));
  const agenda=teachers.flatMap(u=>{
    const k=reminderKind(u.expiresAt,u.isActive,now);
    if(!k||(k==='offer'&&!isExpiredPro(u,now))||!isContactAllowed(k,allowed(u),false)||already(u,k))return [];
    return [{u,k}];
  });
  const visible=candidates.filter(u=>u.email.toLowerCase().includes(filter.trim().toLowerCase()));
  async function check(u:RetentionUser,k:ReminderKind) {
    if(!u.expiresAt)throw Error('Sin vencimiento.');
    const [{data:p,error:err},bans]=await Promise.all([supabase.from('profiles').select('email,role,access_level,plan_type,expires_at,is_active').eq('id',u.id).single(),SupabaseService.getBlacklist()]);
    if(err||!p||p.role!=='teacher'||p.access_level!=='pro'||p.email!==u.email||Date.parse(p.expires_at)!==Date.parse(u.expiresAt)||bans.some(b=>String(b.email).trim().toLowerCase()===u.email.trim().toLowerCase()))throw Error('La elegibilidad cambió. Sincroniza el panel.');
    if(marketing(k)&&!await latestConsent(u.id))throw Error('No hay autorización promocional vigente.');
    if(k==='offer'&&(!isReactivationCampaignOpen()||p.plan_type!=='pro'||Date.parse(p.expires_at)>Date.now()))throw Error('Oferta no disponible.');
    if(k!=='offer'&&reminderKind(p.expires_at,p.is_active)!==k)throw Error('El recordatorio ya no corresponde a la fecha.');
    const {data:previous,error:prevErr}=await supabase.from('retention_contact_events').select('id').eq('profile_id',u.id).eq('expiry_at',u.expiresAt).eq('kind',k).limit(1).maybeSingle();
    if(prevErr||previous)throw Error('Ya registrado o no se pudo comprobar el historial.');
  }
  async function act(u:RetentionUser,k:ReminderKind,record:boolean) {
    if(busy||!ready)return;
    if(record&&!window.confirm('¿Confirmas que ya enviaste este mensaje fuera de DOCENTY PRO?'))return;
    setBusy(true);setNotice('');
    try{
      await check(u,k);
      if(record){await recordManualContact(u.id,u.expiresAt!,k);setNotice('Contacto declarado como enviado. No es comprobante de entrega.');setRefresh(v=>v+1);}
      else {window.location.href='mailto:'+encodeURIComponent(u.email)+'?subject='+encodeURIComponent('DOCENTY PRO: '+reminderLabels[k])+'&body='+encodeURIComponent(messages[k]);setNotice('Borrador solicitado en tu aplicación de correo. No se ha enviado.');}
    }catch(e){setNotice(e instanceof Error?e.message:'No se pudo completar la acción.');}
    finally{setBusy(false);}
  }
  function actions(u:RetentionUser,k:ReminderKind) {
    return already(u,k)?<span className="text-xs text-emerald-700">Contacto registrado</span>:<div className="flex flex-wrap gap-2"><button disabled={busy} type="button" onClick={()=>act(u,k,false)} className="text-xs font-bold text-blue-700 underline disabled:opacity-50">Preparar correo</button><button disabled={busy} type="button" onClick={()=>act(u,k,true)} className="text-xs font-bold text-slate-700 underline disabled:opacity-50">Registrar envío manual</button></div>;
  }
  return <section className="bg-white rounded-3xl border border-blue-100 shadow-sm p-5 sm:p-8 space-y-5 text-slate-800">
    <div className="flex flex-wrap justify-between gap-2"><h2 className="text-lg font-black text-gray-900">Centro de retención docente 2.0</h2><button type="button" onClick={()=>setRefresh(v=>v+1)} className="text-xs text-blue-700 font-bold">Actualizar autorizaciones</button></div>
    <p className="text-sm">Campaña Pro: $2 por 37 días hasta 31/12/2026. {open?'Vigente.':'Cerrada.'} Agenda calculada en hora de Venezuela. El envío y la verificación de pagos siguen siendo manuales.</p>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {[['Pro vencidos',candidates.length],['Vencidos con permiso',candidates.filter(allowed).length],['Tareas de hoy',agenda.length],['Contactos registrados',state?.contacts.length||0]].map(([label,n])=><div key={label} className="bg-slate-50 p-3 rounded-xl"><p className="text-xs font-bold">{label}</p><p className="text-2xl font-black text-blue-800">{ready?n:'—'}</p></div>)}
    </div>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {!ready&&!error&&<p className="text-sm">Verificando registros…</p>}
    {ready&&<>
      <h3 className="font-bold">Agenda de hoy</h3>
      <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
        {!agenda.length&&<p className="text-sm text-slate-500">Sin tareas elegibles hoy.</p>}
        {agenda.map(({u,k})=><div key={u.id+k} className="flex flex-wrap justify-between gap-2 py-3"><div className="text-sm break-all">{u.email}<p className="text-xs text-slate-500">{reminderLabels[k]}</p></div>{actions(u,k)}</div>)}
      </div>
      <h3 className="font-bold">Campaña de reactivación</h3>
      <input aria-label="Buscar docente" type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Buscar correo" className="w-full border border-slate-200 p-3 rounded-xl text-sm"/>
      <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
        {visible.map(u=><div key={u.id} className="flex flex-wrap justify-between gap-2 py-3"><div className="text-sm break-all">{u.email}<p className="text-xs text-slate-500">{allowed(u)?'Autorización vigente':state?.consents.has(u.id)?'Autorización retirada':'Sin autorización'}</p></div>{open&&allowed(u)&&actions(u,'offer')}</div>)}
      </div>
      <details><summary className="font-bold cursor-pointer text-sm">Historial de contactos manuales</summary><div className="max-h-60 overflow-auto divide-y">{state?.contacts.map(c=><p className="py-2 text-xs" key={contactKey(c.profile_id,c.expiry_at,c.kind)}>{users.find(u=>u.id===c.profile_id)?.email||'Perfil no disponible'} · {reminderLabels[c.kind]} · {new Date(c.recorded_at).toLocaleString('es-VE',{timeZone:'America/Caracas'})}</p>)}</div></details>
    </>}
  </section>;
}
