// Additional drivers of a rental: same data as the main driver; name, license number and its expiry are required.

export type Conductor = { nombre: string; licencia: string; licencia_vence: string; telefono?: string | null; identificacion?: string | null }
export type FilaConductor = { nombre: string; licencia: string; licencia_vence: string; telefono: string; identificacion: string }

export const filaVacia = (): FilaConductor => ({ nombre: '', licencia: '', licencia_vence: '', telefono: '', identificacion: '' })
export const aFilasConductor = (c?: Conductor[] | null): FilaConductor[] =>
  (c ?? []).map(x => ({ nombre: x.nombre, licencia: x.licencia, licencia_vence: x.licencia_vence, telefono: x.telefono ?? '', identificacion: x.identificacion ?? '' }))

/** Clean list to save, what is missing (blocks saving) and warnings (expired licenses). Untouched rows are ignored. */
export function leerConductores(filas: FilaConductor[], hasta?: string) {
  const conductores: Conductor[] = []
  const faltan: string[] = []
  const avisos: string[] = []
  filas.forEach((f, i) => {
    const x = { nombre: f.nombre.trim(), licencia: f.licencia.trim(), licencia_vence: f.licencia_vence, telefono: f.telefono.trim(), identificacion: f.identificacion.trim() }
    if (!x.nombre && !x.licencia && !x.licencia_vence && !x.telefono && !x.identificacion) return
    const quien = x.nombre || `el conductor adicional ${i + 1}`
    if (!x.nombre) faltan.push(`El nombre del conductor adicional ${i + 1}`)
    if (!x.licencia) faltan.push(`El número de licencia de ${quien}`)
    if (!x.licencia_vence) faltan.push(`La vigencia de la licencia de ${quien}`)
    if (x.nombre && x.licencia && x.licencia_vence) {
      conductores.push({ nombre: x.nombre, licencia: x.licencia, licencia_vence: x.licencia_vence, telefono: x.telefono || null, identificacion: x.identificacion || null })
      if (hasta && x.licencia_vence < hasta) avisos.push(`La licencia de ${x.nombre} vence antes de la devolución.`)
    }
  })
  return { conductores, faltan, avisos }
}

export const fechaLicencia = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })
