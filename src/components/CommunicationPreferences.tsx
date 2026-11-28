import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export default function CommunicationPreferences({ userId }: { userId: string }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let live = true;
    setBusy(true); setSaved(null); setAllowed(false); setNotice(''); setError('');
    (async () => {
      const { data, error: err } = await supabase.from('retention_consent_events').select('allowed').eq('user_id', userId).order('id', { ascending: false }).limit(1).maybeSingle();
      if (!live) return;
      if (err) { setError('Preferencias no disponibles. No se ha registrado autorización.'); }
      else { const choice = data?.allowed === true; setSaved(choice); setAllowed(choice); }
      setBusy(false);
    })().catch(() => { if(live) { setError('No se pudieron cargar las preferencias.'); setBusy(false); } });
    return () => { live = false; };
  }, [userId]);
  async function save() {
    if (busy || saved === null || saved === allowed) return;
    setBusy(true); setNotice(''); setError('');
    try {
      const { error: err } = await supabase.from('retention_consent_events').insert({ user_id: userId, allowed });
      if (err) throw err;
      setSaved(allowed);
      setNotice(allowed ? 'Autorización guardada.' : 'Autorización retirada.');
    } catch { setError('No se guardó el cambio. Inténtalo nuevamente.'); }
    finally { setBusy(false); }
  }
  return <details className="no-print text-left rounded-xl bg-slate-50 border border-slate-200 text-slate-800 p-3 text-xs">
    <summary className="cursor-pointer font-bold">Preferencias de comunicaciones</summary>
    <p className="mt-2">Puedes aceptar o retirar voluntariamente los correos promocionales de DOCENTY PRO. Tu decisión no condiciona el acceso ni sustituye los avisos esenciales del servicio.</p>
    <label className="flex items-start gap-2 mt-3"><input type="checkbox" checked={allowed} disabled={busy || saved === null} onChange={e=>setAllowed(e.target.checked)}/><span>Autorizo recibir novedades, ofertas y encuestas voluntarias por correo electrónico.</span></label>
    <button type="button" disabled={busy || saved === null || saved === allowed} onClick={save} className="mt-3 px-3 py-2 rounded-lg bg-blue-700 text-white font-bold disabled:opacity-50">Guardar preferencias</button>
    {error && <p role="alert" className="text-red-700 mt-2">{error}</p>}
    {notice && <p role="status" className="text-green-700 mt-2">{notice}</p>}
  </details>;
}
