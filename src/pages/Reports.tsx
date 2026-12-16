import { useState, useEffect, useRef } from 'react';
import { useOutletContext } from 'react-router-dom';
import { SupabaseService } from '../lib/supabaseService';
import { generateContentWithRetry } from '../lib/gemini';
import { FileBadge, Loader2, Sparkles, Printer, History, X, Save, Trash2, GraduationCap, Mic, Download } from 'lucide-react';
import { SesionVozCamila } from '../lib/camila/vozEnVivo';
import LimitReachedModal from '../components/LimitReachedModal';

interface Student {
  id: string;
  nombre: string;
  apellidos?: string;
  gradoSeccion: string;
  nivel?: 'Primaria' | 'Maternal' | 'Preescolar' | 'Media';
  fechaNacimiento: string;
  sexo: string;
}

interface Report {
  id: string;
  estudianteId: string;
  calificacion: string;
  observacion: string;
  createdAt: any;
}

const calculateAge = (birthDateString: string) => {
  if (!birthDateString) return 0;
  const birthDate = new Date(birthDateString);
  const ageDifMs = Date.now() - birthDate.getTime();
  const ageDate = new Date(ageDifMs);
  return Math.abs(ageDate.getUTCFullYear() - 1970);
};


/** Flujo independiente: el nombre y la matrícula no forman parte del prompt de IA.
 * Las notas temporales permanecen en memoria hasta que el docente decide guardarlas. */
function BoletinPorVoz({ students, teacherId, isGuest, generationsCount }: {
  students: Student[]; teacherId: string; isGuest: boolean; generationsCount: number;
}) {
  const [studentId, setStudentId] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualGrade, setManualGrade] = useState('');
  const [level, setLevel] = useState('Primaria');
  const [period, setPeriod] = useState('');
  const [grade, setGrade] = useState('');
  const [notes, setNotes] = useState('');
  const [draft, setDraft] = useState('');
  const [voice, setVoice] = useState<'off' | 'connecting' | 'on'>('off');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const [nameListening, setNameListening] = useState(false);
  const [used, setUsed] = useState(0);
  const live = useRef<SesionVozCamila | null>(null);
  const nameRecognition = useRef<any>(null);
  const notesRef = useRef('');
  const alive = useRef(true);
  const inFlight = useRef(false);
  const selected = students.find(s => s.id === studentId);
  const name = selected ? [selected.nombre, selected.apellidos].filter(Boolean).join(' ') : manualName.trim();
  const schoolGrade = selected?.gradoSeccion || manualGrade.trim();
  const stage = selected?.nivel || level;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      live.current?.detener();
      live.current = null;
      nameRecognition.current?.abort();
    };
  }, [teacherId]);

  function changeNotes(value: string) {
    notesRef.current = value;
    setNotes(value);
  }

  function stopVoice() {
    live.current?.detener();
    live.current = null;
    setVoice('off');
  }

  async function generate(source = notesRef.current) {
    if (inFlight.current) return;
    if (!name || !source.trim()) { setError('Identifica al estudiante y dicta o escribe sus observaciones.'); return; }
    if (!teacherId) { setError('Inicia sesión para generar el boletín.'); return; }
    if (isGuest && generationsCount + used >= 3) { setError('Alcanzaste el límite de generaciones de tu cuenta.'); return; }
    stopVoice();
    setError('');
    setBusy(true);
    inFlight.current = true;
    try {
      // El nombre se conserva localmente; elimina también coincidencias exactas de las notas.
      const anonymize = (value: string) => {
        let result = value;
        const names = [...new Set([name, ...name.split(/\s+/).filter(n => n.length > 2)])].sort((a,b) => b.length - a.length);
        for (const part of names) {
          const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          result = result.replace(new RegExp('(?<![\\p{L}])' + escaped + '(?![\\p{L}])', 'giu'), 'el estudiante');
        }
        return result;
      };
      const result = await generateContentWithRetry({
        model: 'gemini-3.1-flash-lite',
        contents: [{ role: 'user', parts: [{ text: JSON.stringify({
          nivel: stage, grado: schoolGrade, momento: period, calificacion: grade,
          observacionesYCorrecciones: anonymize(source), borradorAnterior: anonymize(draft)
        }) }] }],
        config: { systemInstruction: 'Eres Camila, asistente pedagógica de Venezuela. Redacta un boletín descriptivo completo, profesional y respetuoso, adecuado al nivel educativo indicado. Organiza el diagnóstico pedagógico, avances y fortalezas, aspectos por consolidar y recomendaciones en párrafos claros. Si hay un borrador, aplica las correcciones dictadas sin perder los hechos anteriores. No inventes resultados, calificaciones, diagnósticos clínicos ni datos personales. Omite datos ausentes. No incluyas nombres propios. Devuelve únicamente el cuerpo del boletín en texto plano, sin Markdown ni encabezados institucionales.', temperature: 0.4 }
      });
      const resultText = result.text.trim();
      if (!resultText) throw new Error('Camila no devolvió un boletín. Inténtalo de nuevo.');
      if (!alive.current) return;
      setDraft(resultText);
      setSaved(false);
      setUsed(v => v + 1);
      try { await SupabaseService.incrementGenerationsCount(teacherId, 1); } catch { if (alive.current) setError('El boletín está listo, pero no se pudo actualizar el contador.'); }
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : 'No se pudo redactar el boletín.');
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  async function startVoice() {
    if (live.current || busy || nameListening) return;
    if (!name || !consent) { setError('Identifica al estudiante y acepta la indicación de privacidad antes de hablar.'); return; }
    setError('');
    setVoice('connecting');
    const controller = new SesionVozCamila({
      alConectar: () => { if (alive.current) setVoice('on'); },
      alCerrar: () => { live.current = null; if (alive.current) setVoice('off'); },
      alError: (message) => { if (alive.current) setError(message); },
      alTurno: (usuario) => {
        if (!alive.current || !usuario.trim()) return;
        const command = /(?:^|[.!?]\s*)(?:camila[, ]+)?(?:genera|redacta|prepara|actualiza) (?:el|mi) bolet[ií]n[.!?\s]*$/i;
        const clean = usuario.trim();
        const next = [notesRef.current, clean.replace(command, '').trim()].filter(Boolean).join('\n');
        changeNotes(next);
        if (command.test(clean) && next.trim()) void generate(next);
      },
    }, 'boletin');
    live.current = controller;
    await controller.iniciar();
  }

  async function dictateNameLocally() {
    if (live.current || busy || nameListening) return;
    const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    try {
      if (!Recognition || typeof Recognition.available !== 'function') throw new Error('Este navegador no ofrece dictado local de nombres. Selecciona o escribe el nombre.');
      const rec = new Recognition();
      if (!('processLocally' in rec)) throw new Error('El dictado local no está disponible. Escribe el nombre.');
      const available = await Recognition.available({ langs: ['es-ES'], processLocally: true });
      if (available !== 'available') throw new Error('El reconocimiento local en español no está instalado. Escribe o selecciona el nombre.');
      if (!alive.current) return;
      rec.processLocally = true;
      rec.lang = 'es-ES';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (event: any) => {
        if (!alive.current) return;
        const spoken = String(event.results[0][0].transcript).replace(/[.!?]+$/, '').trim();
        const normalize = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
        const matches = students.filter(s => [s.nombre, [s.nombre,s.apellidos].filter(Boolean).join(' '), [s.apellidos,s.nombre].filter(Boolean).join(' ')].some(v => normalize(v) === normalize(spoken)));
        if (matches.length === 1) { setStudentId(matches[0].id); setManualName(''); }
        else { setStudentId(''); setManualName(spoken); if (matches.length > 1) setError('Hay varios estudiantes con ese nombre. Selecciona el correcto.'); }
      };
      rec.onerror = () => { if (alive.current) setError('No se pudo reconocer el nombre de forma local. Puedes seleccionarlo o escribirlo.'); };
      rec.onend = () => { nameRecognition.current = null; if (alive.current) setNameListening(false); };
      nameRecognition.current = rec;
      setError('');
      setNameListening(true);
      rec.start();
    } catch (e) { if (alive.current) { setNameListening(false); setError(e instanceof Error ? e.message : 'Dictado local no disponible.'); } }
  }

  async function downloadWord() {
    if (!name || !draft.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    try {
      const { Document, Packer, Paragraph, TextRun, AlignmentType } = await import('docx');
      const paragraph = (text: string, bold = false) => new Paragraph({ spacing: { after: 140 }, children: [new TextRun({ text, bold, size: 24, font: 'Arial' })] });
      const doc = new Document({ sections: [{ children: [
        new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'BOLETÍN INFORMATIVO DE RENDIMIENTO ESTUDIANTIL', bold: true, size: 30, font: 'Arial' })], spacing: { after: 300 } }),
        paragraph('Estudiante: ' + name, true),
        ...(stage ? [paragraph('Nivel: ' + stage)] : []),
        ...(schoolGrade ? [paragraph('Grado y sección: ' + schoolGrade)] : []),
        ...(period.trim() ? [paragraph('Momento pedagógico: ' + period.trim())] : []),
        ...(grade.trim() ? [paragraph('Calificación / literal: ' + grade.trim())] : []),
        paragraph('Descripción pedagógica', true),
        ...draft.trim().split(/\n+/).map(line => new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 180, line: 320 }, children: [new TextRun({ text: line.trim(), size: 24, font: 'Arial' })] })),
        new Paragraph({ spacing: { before: 480, after: 120 }, children: [new TextRun('__________________________      __________________________')] }),
        paragraph('Firma del docente                              Firma del representante'),
        paragraph('Sello de la institución: ________________________')
      ] }] });
      const url = URL.createObjectURL(await Packer.toBlob(doc));
      const a = document.createElement('a');
      a.href = url; a.download = 'Boletin-' + name.replace(/[^\p{L}\p{N} -]/gu, '').trim().replace(/\s+/g, '-') + '.docx';
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { if (alive.current) setError('No se pudo generar el archivo Word. Inténtalo nuevamente.'); }
    finally { inFlight.current = false; if (alive.current) setBusy(false); }
  }

  async function saveRegistered() {
    if (!selected || !teacherId || !grade.trim() || !draft.trim() || saved || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    try {
      await SupabaseService.addReporte({ teacher_id: teacherId, student_id: selected.id, student_name: name, tipo: grade.trim(), contenido: draft.trim() });
      if (alive.current) setSaved(true);
    } catch { if (alive.current) setError('No se pudo guardar el boletín. Puedes descargarlo en Word.'); }
    finally { inFlight.current = false; if (alive.current) setBusy(false); }
  }

  function nextStudent() {
    if (busy) return;
    stopVoice(); nameRecognition.current?.abort(); setNameListening(false);
    setStudentId(''); setManualName(''); setManualGrade(''); setGrade(''); changeNotes(''); setDraft(''); setSaved(false); setError(''); setConsent(false);
  }

  const locked = busy || voice !== 'off' || nameListening || !!notes.trim() || !!draft.trim();
  const field = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:ring-2 focus:ring-indigo-500';
  return (
    <section className="mx-auto max-w-3xl space-y-4 rounded-xl border border-gray-200 bg-white p-5 text-gray-900 shadow-sm sm:p-8">
      <div className="flex items-center gap-3"><div className="rounded-xl bg-indigo-100 p-2"><Mic className="h-8 w-8 text-indigo-600" /></div><div><h2 className="text-lg font-bold">Boletines con Camila por voz</h2><p className="text-sm text-gray-600">Con o sin matrícula registrada. Dicta el diagnóstico y descarga tu Word.</p></div></div>
      <label className="block text-sm font-medium">Estudiante registrado
        <select className={field} value={studentId} disabled={locked} onChange={e => { setStudentId(e.target.value); setManualName(''); }}>
          <option value="">Sin registro previo / elegir estudiante</option>
          {students.map(s => <option key={s.id} value={s.id}>{[s.nombre,s.apellidos].filter(Boolean).join(' ')}</option>)}
        </select>
      </label>
      {!selected && <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium sm:col-span-2">Nombre y apellido<input className={field} value={manualName} disabled={locked} onChange={e => setManualName(e.target.value)} placeholder="Nombre del estudiante" /></label>
        <label className="text-sm font-medium">Nivel<select className={field} value={level} disabled={busy || voice !== 'off'} onChange={e => setLevel(e.target.value)}>{['Maternal','Preescolar','Primaria','Media','Educación Especial'].map(n => <option key={n}>{n}</option>)}</select></label>
        <label className="text-sm font-medium">Grado y sección<input className={field} value={manualGrade} disabled={busy || voice !== 'off'} onChange={e => setManualGrade(e.target.value)} /></label>
      </div>}
      <button type="button" className="rounded-lg border border-indigo-200 px-3 py-2 text-sm font-medium text-indigo-700 disabled:opacity-50" disabled={locked} onClick={() => void dictateNameLocally()}><Mic className="mr-2 inline h-4 w-4" />{nameListening ? 'Escuchando nombre…' : 'Dictar nombre (solo reconocimiento local)'}</button>
      {selected && <p className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900">{name} · {stage} · {schoolGrade}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Momento pedagógico<input className={field} value={period} disabled={busy || voice !== 'off'} onChange={e => setPeriod(e.target.value)} placeholder="Ej.: I Momento" /></label>
        <label className="text-sm font-medium">Calificación o literal (opcional para Word)<input className={field} value={grade} disabled={busy || voice !== 'off'} onChange={e => {setGrade(e.target.value);setSaved(false);}} /></label>
      </div>
      <label className="flex items-start gap-2 text-sm text-gray-600"><input type="checkbox" className="mt-1" checked={consent} disabled={voice !== 'off' || busy} onChange={e => setConsent(e.target.checked)} /><span>Autorizo el procesamiento de mi dictado para elaborar el boletín. No mencionaré nombres, documentos de identidad ni otros datos que identifiquen al niño durante la conversación. El nombre del encabezado se añade localmente.</span></label>
      <button type="button" disabled={busy || nameListening || (voice === 'off' && (!name || !consent))} onClick={() => voice === 'off' ? void startVoice() : stopVoice()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"><Mic className="h-5 w-5" />{voice === 'connecting' ? 'Cancelar conexión' : voice === 'on' ? 'Finalizar conversación' : 'Hablar con Camila'}</button>
      <p className="text-sm text-gray-600">Dicta los avances, dificultades y recomendaciones, un estudiante a la vez. Espera la respuesta de Camila antes de finalizar. Di «Redacta el boletín» para preparar el documento, o utiliza el botón de abajo.</p>
      <label className="block text-sm font-medium">Diagnóstico y correcciones (transcripción editable)
        <textarea className={field} rows={5} value={notes} disabled={!name || busy || voice !== 'off'} onChange={e => changeNotes(e.target.value)} placeholder="Ej.: Ha mejorado su lectura; requiere apoyo en la resolución de problemas…" />
      </label>
      <button type="button" disabled={!name || !notes.trim() || busy || nameListening || voice !== 'off'} onClick={() => void generate()} className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-100 px-4 py-3 font-semibold text-indigo-800 disabled:opacity-50">{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileBadge className="h-5 w-5" />}{draft ? 'Aplicar correcciones y redactar de nuevo' : 'Finalizar y redactar boletín'}</button>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {draft && <div className="space-y-3 rounded-lg border border-indigo-200 p-3">
        <label className="block text-sm font-medium">Boletín redactado — revisa antes de entregar<textarea className={field} rows={12} value={draft} disabled={busy || voice !== 'off'} onChange={e => {setDraft(e.target.value);setSaved(false);}} /></label>
        <button type="button" disabled={busy || voice !== 'off' || !draft.trim()} onClick={() => void downloadWord()} className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-3 font-bold text-white disabled:opacity-50"><Download className="h-5 w-5" />Descargar Word (.docx)</button>
        {selected && <button type="button" disabled={busy || saved || voice !== 'off' || !grade.trim() || !draft.trim()} onClick={() => void saveRegistered()} className="w-full rounded-lg border border-indigo-200 px-4 py-2 text-indigo-700 disabled:opacity-50">{saved ? 'Guardado en historial' : 'Guardar en historial (requiere literal)'}</button>}
        {!selected && <p className="text-sm text-gray-600">Este boletín se descarga sin crear un registro de estudiante.</p>}
      </div>}
      <button type="button" disabled={busy} onClick={() => {if ((!notes.trim() && !draft.trim()) || window.confirm('¿Empezar otro boletín? Descarga o guarda el actual antes de continuar.')) nextStudent();}} className="w-full rounded-lg border border-gray-300 px-4 py-2 font-medium text-gray-700 disabled:opacity-50">Siguiente estudiante / limpiar</button>
    </section>
  );
}

export default function Reports() {
  const { isGuest = false, generationsCount = 0, teacherId = '' } = useOutletContext<{ isGuest?: boolean, generationsCount?: number, teacherId?: string }>() || {};
  const [activeTab, setActiveTab] = useState<'generate' | 'history'>(() => {
    return (localStorage.getItem('reports_active_tab') as 'generate' | 'history') || 'generate';
  });
  const [isLimitModalOpen, setIsLimitModalOpen] = useState(false);
  
  // Form State
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState(() => localStorage.getItem('reports_form_student') || '');
  const [calificacion, setCalificacion] = useState(() => localStorage.getItem('reports_form_calif') || '');
  const [palabrasClave, setPalabrasClave] = useState(() => localStorage.getItem('reports_form_keywords') || '');
  const [observacion, setObservacion] = useState(() => localStorage.getItem('reports_form_obs') || '');
  
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  
  const [reports, setReports] = useState<Report[]>([]);
  const [selectedReport, setSelectedReport] = useState<Report | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync state to LocalStorage
  useEffect(() => {
    localStorage.setItem('reports_active_tab', activeTab);
    localStorage.setItem('reports_form_student', selectedStudentId);
    localStorage.setItem('reports_form_calif', calificacion);
    localStorage.setItem('reports_form_keywords', palabrasClave);
    localStorage.setItem('reports_form_obs', observacion);
  }, [activeTab, selectedStudentId, calificacion, palabrasClave, observacion]);

  useEffect(() => {
    if (selectedReport) {
      localStorage.setItem('reports_selected_id', selectedReport.id);
    }
  }, [selectedReport]);

  // Restore selected report
  useEffect(() => {
    const savedId = localStorage.getItem('reports_selected_id');
    if (savedId && reports.length > 0 && !selectedReport) {
      const found = reports.find(p => p.id === savedId);
      if (found) {
        setSelectedReport(found);
      }
    }
  }, [reports, selectedReport]);

  // Fetch Students
  useEffect(() => {
    if (!teacherId) return;

    const fetchStudentsSupabase = async () => {
      try {
        const list = await SupabaseService.getEstudiantes(teacherId);
        const sorted = list.sort((a, b) => {
          const apiA = (a.apellidos || '').trim();
          const apiB = (b.apellidos || '').trim();
          const strA = apiA ? `${apiA} ${a.nombre}` : a.nombre;
          const strB = apiB ? `${apiB} ${b.nombre}` : b.nombre;
          return strA.localeCompare(strB);
        });
        setStudents(sorted);
      } catch (err) {
        console.error("Error loading students:", err);
      }
    };
    fetchStudentsSupabase();
  }, [teacherId]);

  // Fetch Reports History
  useEffect(() => {
    if (!teacherId) return;

    const fetchReportsSupabase = async () => {
      try {
        const list = await SupabaseService.getReportes(teacherId);
        const reportsData: Report[] = list.map(item => ({
          id: item.id,
          estudianteId: item.studentId,
          calificacion: item.tipo || '',
          observacion: item.contenido || '',
          createdAt: item.createdAt ? new Date(item.createdAt) : new Date()
        }));
        setReports(reportsData);
      } catch (err) {
        console.error("Error loading reports from Supabase:", err);
      }
    };
    fetchReportsSupabase();
    const interval = setInterval(fetchReportsSupabase, 8000);
    return () => clearInterval(interval);
  }, [teacherId]);

  const handleGenerateObservation = async () => {
    if (!palabrasClave.trim()) {
      setErrorMsg("Por favor, ingresa algunas palabras clave sobre el rendimiento del estudiante.");
      return;
    }

    // Check Guest limit
    if (isGuest && generationsCount >= 3) {
      setIsLimitModalOpen(true);
      return;
    }

    setErrorMsg(null);
    setIsGenerating(true);
    try {
      let prompt = '';
      const isMaternalOrPre = selectedStudentData?.nivel === 'Maternal' || selectedStudentData?.nivel === 'Preescolar';
      const systemInstruction = "Eres un docente venezolano experto en redacción de boletines y reportes escolares. Tu objetivo es redactar observaciones pedagógicas, profesionales y motivadoras.";
      
      if (isMaternalOrPre) {
        prompt = `Genera un reporte de desarrollo para un niño de etapa ${selectedStudentData?.nivel} (nivel inicial) basado en las siguientes palabras clave.
Estructura: Un párrafo formal y amoroso (máximo 4 líneas) enfocado en hitos de desarrollo y áreas socio-emocionales.

Palabras clave: ${palabrasClave}`;
      } else {
        prompt = `Redacta la observación final para el boletín de un estudiante basado en las siguientes palabras clave.
Estructura: Un párrafo formal, pedagógico y motivador (máximo 4 líneas). Resalta logros y termina con una sugerencia constructiva.

Palabras clave: ${palabrasClave}`;
      }

      const response = await generateContentWithRetry({
        model: 'gemini-3.1-flash-lite',
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          systemInstruction,
          temperature: 0.7,
        }
      });

      setObservacion(response.text || '');

      // Increment generationsCount only on successful AI call
      await SupabaseService.incrementGenerationsCount(teacherId, 1);

    } catch (error: any) {
      console.error("Error generating observation:", error);
      setErrorMsg(`Hubo un error: ${error.message || 'Error desconocido'}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveReport = async () => {
    if (!selectedStudentId || !calificacion.trim() || !observacion.trim() || !teacherId) {
      setErrorMsg("Por favor, completa todos los campos (Estudiante, Calificación y Observación).");
      return;
    }

    const reportData = {
      estudianteId: selectedStudentId,
      calificacion: calificacion.trim(),
      observacion: observacion.trim(),
    };

    setErrorMsg(null);
    setIsSaving(true);
    try {
      const displayName = selectedStudentData?.apellidos 
        ? `${selectedStudentData.apellidos}, ${selectedStudentData.nombre}`
        : (selectedStudentData?.nombre || '');

      const docId = await SupabaseService.addReporte({
        student_id: selectedStudentId,
        student_name: displayName,
        tipo: calificacion.trim(),
        contenido: observacion.trim(),
        teacher_id: teacherId
      });

      // Clear form
      setSelectedStudentId('');
      setCalificacion('');
      setPalabrasClave('');
      setObservacion('');
      
      // Switch to history tab and select the new report
      setSelectedReport({
        id: docId,
        ...reportData,
        createdAt: new Date()
      });
      setActiveTab('history');

    } catch (error) {
      console.error("Error saving report:", error);
      setErrorMsg("Hubo un error al guardar el boletín.");
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('¿Deseas eliminar este boletín?')) return;
    try {
      await SupabaseService.deleteReporte(id);
      if (selectedReport?.id === id) {
        setSelectedReport(null);
      }
    } catch (error) {
      console.error("Error deleting report:", error);
    }
  };

  const selectedStudentData = students.find(s => s.id === selectedStudentId);
  
  // Helper to get student data for the print view
  const getStudentForPrint = (studentId: string) => {
    return students.find(s => s.id === studentId);
  };

  return (
    <div className="max-w-6xl mx-auto">
      <div className="mb-8 no-print">
        <h1 className="text-2xl font-bold text-white">Generador de Boletines</h1>
        <p className="text-slate-300 mt-1">Crea boletines informativos profesionales con observaciones redactadas por IA.</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6 border-b border-white/10 overflow-x-auto no-print">
        <button
          onClick={() => { setActiveTab('generate'); setSelectedReport(null); }}
          className={`flex items-center gap-2 px-4 py-3 font-medium text-sm transition-colors border-b-2 whitespace-nowrap ${
            activeTab === 'generate' 
              ? 'border-indigo-400 text-indigo-400 font-bold' 
              : 'border-transparent text-slate-400 hover:text-white'
          }`}
        >
          <FileBadge className="w-4 h-4" />
          Generar Boletín
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`flex items-center gap-2 px-4 py-3 font-medium text-sm transition-colors border-b-2 whitespace-nowrap ${
            activeTab === 'history' 
              ? 'border-indigo-400 text-indigo-400 font-bold' 
              : 'border-transparent text-slate-400 hover:text-white'
          }`}
        >
          <History className="w-4 h-4" />
          Historial de Boletines
        </button>
      </div>

      {/* Generate Tab */}
      {activeTab === 'generate' && (
        <div className="space-y-8 no-print">
          <BoletinPorVoz key={teacherId} students={students} teacherId={teacherId} isGuest={isGuest} generationsCount={generationsCount} />
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 sm:p-8 max-w-3xl mx-auto">
            {students.length === 0 ? (
              <div className="text-center py-8">
                <FileBadge className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                <h3 className="text-lg font-medium text-gray-900 mb-2">No hay Estudiantes Registrados</h3>
                <p className="text-gray-500 mb-6">Para utilizar el formulario clásico debes registrar un estudiante. También puedes crear un boletín sin matrícula en el panel de Camila por voz.</p>
                <a href="/students" className="inline-flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 transition-colors">
                  Ir a Registro de Estudiantes
                </a>
              </div>
            ) : (
              <div className="space-y-6">
                <div>
                  <label htmlFor="student" className="block text-sm font-medium text-gray-700 mb-1">
                    Seleccionar Estudiante
                  </label>
                  <select
                    id="student"
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-colors bg-white"
                  >
                    <option value="" disabled>Selecciona un alumno...</option>
                    {students.map(student => {
                      const displayName = student.apellidos 
                        ? `${student.apellidos}, ${student.nombre}`
                        : student.nombre;
                      return <option key={student.id} value={student.id}>{displayName}</option>;
                    })}
                  </select>
                </div>

                {selectedStudentData && (
                  <div className="bg-indigo-50 rounded-lg p-4 flex flex-wrap gap-4 text-sm text-indigo-900 border border-indigo-100">
                    <p><strong>Nombres y Apellidos:</strong> {selectedStudentData.apellidos ? `${selectedStudentData.nombre} ${selectedStudentData.apellidos}` : selectedStudentData.nombre}</p>
                    <p><strong>Nivel:</strong> {selectedStudentData.nivel || 'Primaria'}</p>
                    <p><strong>{selectedStudentData.nivel === 'Maternal' ? 'Sala' : 'Grado'}:</strong> {selectedStudentData.gradoSeccion}</p>
                    <p><strong>Edad:</strong> {calculateAge(selectedStudentData.fechaNacimiento)} años</p>
                  </div>
                )}

                <div>
                  <label htmlFor="calificacion" className="block text-sm font-medium text-gray-700 mb-1">
                    Literal o Calificación Final
                  </label>
                  <input
                    type="text"
                    id="calificacion"
                    placeholder="Ej: A, B, C, D, E o nota numérica"
                    value={calificacion}
                    onChange={(e) => setCalificacion(e.target.value)}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-colors"
                  />
                </div>

                <div>
                  <label htmlFor="palabrasClave" className="block text-sm font-medium text-gray-700 mb-1">
                    Palabras clave sobre el rendimiento
                  </label>
                  <input
                    type="text"
                    id="palabrasClave"
                    placeholder="Ej: Excelente en lectura, le cuesta un poco la suma, muy participativo"
                    value={palabrasClave}
                    onChange={(e) => setPalabrasClave(e.target.value)}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-colors mb-3"
                  />
                  {errorMsg && (
                    <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm mb-3">
                      <span>{errorMsg}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleGenerateObservation}
                    disabled={isGenerating || !palabrasClave.trim()}
                    className="w-full bg-indigo-100 hover:bg-indigo-200 text-indigo-700 font-medium py-2.5 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Generando...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Generar Observación con IA</span>
                      </>
                    )}
                  </button>
                </div>

                <div>
                  <label htmlFor="observacion" className="block text-sm font-medium text-gray-700 mb-1">
                    Observación Final (Editable)
                  </label>
                  <textarea
                    id="observacion"
                    rows={4}
                    placeholder="La observación generada por IA aparecerá aquí y podrás editarla..."
                    value={observacion}
                    onChange={(e) => setObservacion(e.target.value)}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-colors resize-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSaveReport}
                  disabled={isSaving || !selectedStudentId || !calificacion.trim() || !observacion.trim()}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-medium py-3 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed shadow-md"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Guardando...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-5 h-5" />
                      <span>Guardar Boletín</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Live Preview for Print */}
          {selectedStudentData && calificacion && observacion && (
            <div className="max-w-3xl mx-auto mt-12">
              <h3 className="text-lg font-medium text-gray-500 mb-4 text-center">Vista Previa del Boletín</h3>
              <div className="bg-white border-2 border-gray-200 p-10 shadow-lg">
                {/* Header */}
                <div className="text-center mb-8 border-b-2 border-gray-800 pb-4">
                  <h2 className="font-bold text-lg uppercase">Ministerio del Poder Popular para la Educación</h2>
                  <h3 className="font-semibold text-md uppercase mt-1">Boletín Informativo de Rendimiento Estudiantil</h3>
                </div>

                {/* Student Info */}
                <div className="grid grid-cols-2 gap-x-8 gap-y-4 mb-8 text-sm">
                  <div className="col-span-2 sm:col-span-1">
                    <span className="font-bold">Nombres y Apellidos:</span>
                    <div className="border-b border-gray-400 mt-1 pb-1">
                      {selectedStudentData.apellidos 
                        ? `${selectedStudentData.apellidos}, ${selectedStudentData.nombre}` 
                        : selectedStudentData.nombre}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <span className="font-bold">Grado y Sección:</span>
                    <div className="border-b border-gray-400 mt-1 pb-1">{selectedStudentData.gradoSeccion}</div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <span className="font-bold">Edad:</span>
                    <div className="border-b border-gray-400 mt-1 pb-1">{calculateAge(selectedStudentData.fechaNacimiento)} años</div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <span className="font-bold">Calificación / Literal:</span>
                    <div className="border-b border-gray-400 mt-1 pb-1 font-bold text-lg">{calificacion}</div>
                  </div>
                </div>

                {/* Observation */}
                <div className="mb-16">
                  <span className="font-bold text-sm block mb-2">Observación del Docente:</span>
                  <div className="border border-gray-300 rounded-lg p-4 min-h-[120px] text-justify text-sm leading-relaxed bg-gray-50 text-gray-900 font-medium">
                    {observacion}
                  </div>
                </div>

                {/* Signatures */}
                <div className="grid grid-cols-3 gap-8 text-center text-xs mt-24">
                  <div>
                    <div className="border-t-2 border-gray-800 pt-2">Firma del Docente</div>
                  </div>
                  <div>
                    <div className="border-t-2 border-gray-800 pt-2">Sello de la Institución</div>
                  </div>
                  <div>
                    <div className="border-t-2 border-gray-800 pt-2">Firma del Representante</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* History Tab */}
      {activeTab === 'history' && !selectedReport && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 no-print">
          {reports.length === 0 ? (
            <div className="col-span-full bg-white rounded-xl p-8 text-center border border-gray-200">
              <FileBadge className="w-12 h-12 text-gray-300 mx-auto mb-3" />
              <p className="text-gray-500">No tienes boletines guardados aún.</p>
            </div>
          ) : (
            reports.map((report) => {
              const student = getStudentForPrint(report.estudianteId);
              const date = report.createdAt?.toDate ? report.createdAt.toDate().toLocaleDateString() : 'Reciente';
              return (
                <div 
                  key={report.id} 
                  onClick={() => setSelectedReport(report)}
                  className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 cursor-pointer hover:shadow-md hover:border-indigo-300 transition-all group"
                >
                  <div className="flex justify-between items-start mb-4">
                    <span className="bg-indigo-50 text-indigo-700 text-xs font-semibold px-2.5 py-1 rounded-full">
                      Literal: {report.calificacion}
                    </span>
                    <span className="text-xs text-gray-400">{date}</span>
                    <button 
                      onClick={(e) => handleDelete(report.id, e)}
                      className="p-1 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors opacity-0 group-hover:opacity-100"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <h3 className="font-bold text-gray-900 mb-2 line-clamp-1 group-hover:text-indigo-600 transition-colors">
                    {student ? (student.apellidos ? `${student.apellidos}, ${student.nombre}` : student.nombre) : 'Estudiante Desconocido'}
                  </h3>
                  <p className="text-sm text-gray-500 line-clamp-2">
                    {report.observacion}
                  </p>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Selected Report View (Print Ready) */}
      {activeTab === 'history' && selectedReport && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
          {/* Header Actions */}
          <div className="bg-gray-50 border-b border-gray-200 p-4 flex flex-wrap justify-between items-center gap-4 no-print">
            <button 
              onClick={() => {
                setSelectedReport(null);
                localStorage.removeItem('reports_selected_id');
              }}
              className="text-gray-500 hover:text-gray-700 flex items-center gap-1 font-medium text-sm"
            >
              <X className="w-4 h-4" />
              Cerrar Vista
            </button>
            {!isGuest && (
              <button 
                onClick={handlePrint}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition-colors"
              >
                <Printer className="w-4 h-4" />
                Imprimir Boletín
              </button>
            )}
          </div>

          {/* Report Content (Printable) */}
          <div className="p-8 sm:p-12 print:p-0 print:m-0 relative">
            {(() => {
              const student = getStudentForPrint(selectedReport.estudianteId);
              return (
                <div className="bg-white border-2 border-gray-200 p-10 print:border-none print:p-0 relative">
                  {/* Logo de Docente PRO en la esquina superior derecha */}
                  <div className="absolute top-6 right-8 text-right flex flex-col items-end print:top-1 print:right-1">
                    <div className="flex items-center gap-1 text-indigo-600 font-bold text-[11px] tracking-tight">
                      <GraduationCap className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Docenty<span className="text-indigo-500"> PRO</span></span>
                    </div>
                    <span className="text-[6.5px] font-bold text-gray-400 uppercase tracking-widest -mt-1">By Reymon Castillo</span>
                  </div>

                  {/* Header */}
                  <div className="text-center mb-8 border-b-2 border-gray-800 pb-4 px-20">
                    <h2 className="font-bold text-lg uppercase">Ministerio del Poder Popular para la Educación</h2>
                    <h3 className="font-semibold text-md uppercase mt-1">Boletín Informativo de Rendimiento Estudiantil</h3>
                  </div>

                  {/* Student Info */}
                  <div className="grid grid-cols-2 gap-x-8 gap-y-4 mb-8 text-sm">
                    <div className="col-span-2 sm:col-span-1">
                      <span className="font-bold">Nombres y Apellidos:</span>
                      <div className="border-b border-gray-400 mt-1 pb-1">
                        {student 
                          ? (student.apellidos ? `${student.apellidos}, ${student.nombre}` : student.nombre) 
                          : 'N/A'}
                      </div>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className="font-bold">Grado y Sección:</span>
                      <div className="border-b border-gray-400 mt-1 pb-1">{student?.gradoSeccion || 'N/A'}</div>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className="font-bold">Edad:</span>
                      <div className="border-b border-gray-400 mt-1 pb-1">{student ? calculateAge(student.fechaNacimiento) : 'N/A'} años</div>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className="font-bold">Calificación / Literal:</span>
                      <div className="border-b border-gray-400 mt-1 pb-1 font-bold text-lg">{selectedReport.calificacion}</div>
                    </div>
                  </div>

                  {/* Observation */}
                  <div className="mb-16">
                    <span className="font-bold text-sm block mb-2">Observación del Docente:</span>
                    <div className="border border-gray-300 rounded-lg p-4 min-h-[120px] text-justify text-sm leading-relaxed bg-gray-50 print:bg-transparent print:border-gray-800 text-gray-900 font-medium">
                      {selectedReport.observacion}
                    </div>
                  </div>

                  {/* Signatures */}
                  <div className="grid grid-cols-3 gap-8 text-center text-xs mt-24">
                    <div>
                      <div className="border-t-2 border-gray-800 pt-2">Firma del Docente</div>
                    </div>
                    <div>
                      <div className="border-t-2 border-gray-800 pt-2">Sello de la Institución</div>
                    </div>
                    <div>
                      <div className="border-t-2 border-gray-800 pt-2">Firma del Representante</div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      <LimitReachedModal 
        isOpen={isLimitModalOpen} 
        onClose={() => setIsLimitModalOpen(false)} 
      />
    </div>
  );
}
