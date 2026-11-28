export const camposPpa = [
  ['titulo', 'Nombre del proyecto'], ['grado', 'Nivel y grado'], ['seccion', 'Sección'],
  ['matricula', 'Matrícula total y distribución, si corresponde'], ['diagnostico', 'Diagnóstico general del grupo (sin identificar estudiantes)'],
  ['duracion', 'Duración y fechas'], ['proposito', 'Propósito pedagógico'], ['contenidos', 'Áreas, componentes y contenidos'],
  ['recursos', 'Recursos disponibles'], ['formato', 'Requisitos del formato institucional'],
] as const;
export type CampoPpa = typeof camposPpa[number][0];
export type FichaPpa = Record<CampoPpa, string>;
export function fichaVacia(): FichaPpa {
  return Object.fromEntries(camposPpa.map(([k]) => [k, ''])) as FichaPpa;
}
export function normalizarFicha(value: unknown): FichaPpa {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return Object.fromEntries(camposPpa.map(([k]) => [k, typeof source[k] === 'string' ? source[k].trim().slice(0, 4000) : ''])) as FichaPpa;
}
export function faltantes(ficha: FichaPpa): string[] {
  return camposPpa.filter(([k]) => !ficha[k]?.trim()).map(([, label]) => label);
}
