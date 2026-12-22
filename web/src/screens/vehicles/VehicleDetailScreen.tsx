import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ChevronLeft, Key, Check, Wrench, X, AlertTriangle, Camera, Star, Trash2, Pencil, ShieldCheck, Gauge, CalendarClock, MessageCircle, Repeat, Ban, RotateCcw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../state/auth'
import { insertLog } from '../../lib/log'
import { subirFotoVehiculo, borrarFotoVehiculo } from '../../lib/fotos'
import { mensajeError, whatsappUrl } from '../../lib/operacion'
import { EMPRESA } from '../../lib/empresa'
import { hoyISO, diffDias, addDias } from '../../lib/fechas'
import VehiculoFoto from '../../components/VehiculoFoto'
import type { Vehiculo } from '../../lib/database.types'

const db = supabase as any // eslint-disable-line @typescript-eslint/no-explicit-any

const STATUS_LABEL: Record<string, string> = { disponible: 'Disponible', rentado: 'Rentado', taller: 'En taller', reservado: 'Reservado' }
const STATUS_CHIP: Record<string, string> = { disponible: 'primary', rentado: 'primary', taller: 'warn', reservado: '' }
const STATUS_DOT: Record<string, string> = { disponible: 'primary', rentado: 'primary', taller: 'warn', reservado: 'neutral' }
const RES_STATUS_LABEL: Record<string, string> = { pendiente: 'Pendiente', confirmada: 'Confirmada', entregada: 'Entregada', devuelta: 'Devuelta', cancelada: 'Cancelada' }
const RES_STATUS_DOT: Record<string, string> = { pendiente: 'warn', confirmada: '', entregada: 'primary', devuelta: 'neutral', cancelada: 'neutral' }
const SEGMENTOS = ['Sedán', 'SUV', 'Hatchback', 'Camioneta', 'Pickup', 'Van', 'Coupé', 'Convertible']

const fmt = (n: number) => Math.round(n).toLocaleString('es-MX')
const fmtDate = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })

type ReservaHist = { id: string; folio: number | null; fecha_entrega: string; fecha_devolucion: string; status: string; total: number | null; clientes: { nombre: string; telefono?: string | null } | null }

const DIAS_AVISO = 15
const fechaCorta = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' })

/** Bookings that the workshop visit puts at risk: the car is out now, or is picked up in the next 15 days. */
export function reservasEnRiesgo(hist: ReservaHist[]) {
  const hoy = hoyISO(), limite = addDias(hoy, DIAS_AVISO)
  return hist.filter(r => r.status === 'entregada'
    || ((r.status === 'pendiente' || r.status === 'confirmada') && r.fecha_entrega.slice(0, 10) <= limite && r.fecha_devolucion.slice(0, 10) >= hoy))
    .sort((a, b) => a.fecha_entrega.localeCompare(b.fecha_entrega))
}

/** Lists those bookings with a WhatsApp notice and a quick swap to another free car. */
function ReservasAfectadas({ v, reservas, enTaller, onCambio }: { v: Vehiculo; reservas: ReservaHist[]; enTaller: boolean; onCambio: (t: string) => void }) {
  const { currentEmail } = useAuth()
  const navigate = useNavigate()
  const [abierta, setAbierta] = useState<string | null>(null)
  const [opciones, setOpciones] = useState<{ id: string; modelo: string; placa: string; anio: number | null }[] | null>(null)
  const [cambiando, setCambiando] = useState(false)
  const [error, setError] = useState('')

  async function verOpciones(r: ReservaHist) {
    setAbierta(r.id); setOpciones(null); setError('')
    const [{ data: autos }, { data: ocupados }] = await Promise.all([
      db.from('vehiculos').select('*').neq('status', 'taller').neq('id', v.id).order('modelo'),
      db.from('reservas').select('vehiculo_id').in('status', ['pendiente', 'confirmada', 'entregada']).neq('id', r.id)
        .lt('fecha_entrega', r.fecha_devolucion).gt('fecha_devolucion', r.fecha_entrega),
    ])
    const ocupado = new Set((ocupados ?? []).map((x: { vehiculo_id: string }) => x.vehiculo_id))
    setOpciones((autos ?? []).filter((a: { id: string; activo?: boolean }) => !ocupado.has(a.id) && a.activo !== false))
  }

  async function cambiar(r: ReservaHist, nuevo: { id: string; modelo: string; placa: string }) {
    if (!confirm(`¿Pasar la reserva #${r.folio ?? '—'} de ${r.clientes?.nombre ?? 'cliente'} al ${nuevo.modelo} (${nuevo.placa})? Se respeta el precio acordado.`)) return
    setCambiando(true); setError('')
    const { error: e } = await db.from('reservas').update({ vehiculo_id: nuevo.id }).eq('id', r.id)
    if (e) { setError(mensajeError(e)); setCambiando(false); return }
    await Promise.all([v.id, nuevo.id].map(id => db.rpc('sincronizar_vehiculo', { vid: id }).then(() => null, () => null)))
    await insertLog({ accion: 'cambiar_vehiculo', entidad: 'reservas', entidad_id: r.id, realizado_por: currentEmail,
      descripcion: `Reserva #${r.folio ?? '—'} (${r.clientes?.nombre ?? ''}): ${v.modelo} ${v.placa} → ${nuevo.modelo} ${nuevo.placa} por taller` })
    setCambiando(false); setAbierta(null)
    onCambio(`Reserva #${r.folio ?? '—'} pasada al ${nuevo.modelo} (${nuevo.placa}). Avísale al cliente.`)
  }

  const mensaje = (r: ReservaHist) => `Hola ${r.clientes?.nombre?.split(' ')[0] ?? ''}, le escribimos de ${EMPRESA.nombreComercial} sobre su reserva #${r.folio ?? ''} del ${fechaCorta(r.fecha_entrega)}. `
    + `El ${v.modelo} que tenía apartado tuvo que entrar a mantenimiento, por lo que le asignaremos otro vehículo similar con el mismo precio. Cualquier duda estamos a sus órdenes.`

  if (reservas.length === 0) return enTaller ? null : (
    <div style={{ fontSize: 12.5, color: 'var(--ink3)' }}>Sin reservas en los próximos {DIAS_AVISO} días.</div>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 13, color: 'var(--warn-ink)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
        <AlertTriangle size={14} />{reservas.length === 1 ? 'Hay 1 reserva' : `Hay ${reservas.length} reservas`} con este auto en los próximos {DIAS_AVISO} días
      </div>
      {reservas.map(r => (
        <div key={r.id} style={{ background: 'var(--card)', border: '1px solid var(--card-line)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 13.5 }}>
            <b>#{r.folio ?? '—'} · {r.clientes?.nombre ?? 'Sin cliente'}</b>
            <div style={{ fontSize: 12, color: 'var(--ink3)' }}>
              {r.status === 'entregada' ? `En renta ahora · regresa ${fechaCorta(r.fecha_devolucion)}` : `${fechaCorta(r.fecha_entrega)} → ${fechaCorta(r.fecha_devolucion)}`}
              {r.clientes?.telefono ? ` · ${r.clientes.telefono}` : ''}
            </div>
          </div>
          {r.status !== 'entregada' && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {r.clientes?.telefono && <a className="btn sm" href={whatsappUrl(r.clientes.telefono, mensaje(r))} target="_blank" rel="noreferrer"><MessageCircle size={13} />Avisar por WhatsApp</a>}
              <button className="btn sm" onClick={() => (abierta === r.id ? setAbierta(null) : verOpciones(r))}><Repeat size={13} />Cambiar auto</button>
              <button className="btn sm" onClick={() => navigate(`/app/reservations?res=${r.id}`)}>Ver reserva</button>
            </div>
          )}
          {abierta === r.id && (
            opciones == null ? <div className="spinner" style={{ width: 18, height: 18 }} />
              : opciones.length === 0 ? <div style={{ fontSize: 12.5, color: 'var(--danger-ink)' }}>No hay otro auto libre en esas fechas.</div>
              : <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {opciones.map(o => (
                    <button key={o.id} className="btn sm" style={{ justifyContent: 'space-between' }} disabled={cambiando} onClick={() => cambiar(r, o)}>
                      <span>{o.modelo}{o.anio ? ` ${o.anio}` : ''}</span><span className="mono" style={{ color: 'var(--ink3)' }}>{o.placa}</span>
                    </button>
                  ))}
                </div>
          )}
        </div>
      ))}
      {error && <div style={{ fontSize: 12.5, color: 'var(--danger-ink)' }}>{error}</div>}
    </div>
  )
}

/* ── Expiry badge ── */
function Vence({ label, fecha }: { label: string; fecha?: string | null }) {
  const hoy = hoyISO()
  const dias = fecha ? diffDias(hoy, fecha) : null
  const tono = dias == null ? 'var(--ink4)' : dias < 0 ? 'var(--danger-ink)' : dias <= 30 ? 'var(--warn-ink)' : 'var(--ink2)'
  return (
    <div className="qpanel-row">
      <span className="lbl">{label}</span>
      <span className="val" style={{ color: tono }}>
        {fecha ? `${fmtDate(fecha)}${dias! < 0 ? ' · vencido' : dias! <= 30 ? ` · en ${dias} días` : ''}` : 'Sin registrar'}
      </span>
    </div>
  )
}

/* ── Edit panel (admin) ── */
type Editables = {
  modelo: string; placa: string; anio: string; color: string; segmento: string; transmision: string; asientos: string; vin: string
  tarifa_diaria: string; fianza: string; km: string; combustible: string
  seguro_vence: string; tarjeta_vence: string; verificacion_vence: string; servicio_cada_km: string; ultimo_servicio_km: string; notas: string
}
const NUM = ['anio', 'asientos', 'tarifa_diaria', 'fianza', 'km', 'combustible', 'servicio_cada_km', 'ultimo_servicio_km']

function EditarPanel({ v, open, onClose, onSaved }: { v: Vehiculo; open: boolean; onClose: () => void; onSaved: (v: Vehiculo) => void }) {
  const { currentEmail } = useAuth()
  const inicial = (): Editables => ({
    modelo: v.modelo, placa: v.placa, anio: String(v.anio ?? ''), color: v.color ?? '', segmento: v.segmento ?? 'Sedán',
    transmision: v.transmision ?? 'Automático', asientos: String(v.asientos ?? ''), vin: v.vin ?? '',
    tarifa_diaria: String(v.tarifa_diaria ?? ''), fianza: String(v.fianza ?? ''), km: String(v.km ?? 0), combustible: String(v.combustible ?? 100),
    seguro_vence: v.seguro_vence ?? '', tarjeta_vence: v.tarjeta_vence ?? '', verificacion_vence: v.verificacion_vence ?? '',
    servicio_cada_km: String(v.servicio_cada_km ?? ''), ultimo_servicio_km: String(v.ultimo_servicio_km ?? ''), notas: v.notas ?? '',
  })
  const [f, setF] = useState<Editables>(inicial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (open) { setF(inicial()); setError('') } }, [open, v.id])

  const set = (k: keyof Editables) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF(x => ({ ...x, [k]: NUM.includes(k) ? e.target.value.replace(/[^0-9.]/g, '') : e.target.value }))

  async function guardar() {
    if (!f.modelo.trim() || !f.placa.trim()) { setError('Modelo y placa son obligatorios'); return }
    setSaving(true); setError('')
    const cambios: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(f)) {
      const t = val.trim()
      cambios[k] = NUM.includes(k) ? (t === '' ? null : Number(t)) : (t === '' ? null : t)
    }
    cambios.placa = String(cambios.placa).toUpperCase()
    cambios.km = cambios.km ?? 0
    cambios.combustible = Math.min(100, Number(cambios.combustible ?? 100))
    const { data, error: err } = await db.from('vehiculos').update(cambios).eq('id', v.id).select().single()
    setSaving(false)
    if (err) { setError(mensajeError(err)); return }
    await insertLog({ accion: 'editar_vehiculo', entidad: 'vehiculos', entidad_id: v.id, descripcion: `${f.modelo} (${f.placa}) editado`, realizado_por: currentEmail })
    onSaved(data); onClose()
  }

  const campo = (k: keyof Editables, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field" style={{ flex: 1, minWidth: 0 }}>
      <label className="field-l">{label}</label>
      <input className="field-i" value={f[k]} onChange={set(k)} {...props} />
    </div>
  )

  return (
    <>
      {open && <div className="qpanel-overlay" onClick={onClose} />}
      <div className={`qpanel${open ? ' open' : ''}`}>
        <div className="qpanel-head">
          <div>
            <div className="eyebrow" style={{ marginBottom: 4 }}>Flota</div>
            <div style={{ fontSize: 20, fontFamily: 'var(--font-display)' }}>Editar vehículo</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6, color: 'var(--ink3)' }}><X size={20} /></button>
        </div>
        <div className="qpanel-body" style={{ gap: 12 }}>
          <div className="qpanel-section-title">Datos</div>
          {campo('modelo', 'Marca y modelo *')}
          <div style={{ display: 'flex', gap: 10 }}>{campo('placa', 'Placa *', { style: { textTransform: 'uppercase' } })}{campo('anio', 'Año', { inputMode: 'numeric' })}</div>
          <div style={{ display: 'flex', gap: 10 }}>
            {campo('color', 'Color')}
            <div className="field" style={{ flex: 1 }}>
              <label className="field-l">Segmento</label>
              <select className="field-i" value={f.segmento} onChange={set('segmento')}>{SEGMENTOS.map(s => <option key={s}>{s}</option>)}</select>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <div className="field" style={{ flex: 1 }}>
              <label className="field-l">Transmisión</label>
              <select className="field-i" value={f.transmision} onChange={set('transmision')}><option>Automático</option><option>Manual</option></select>
            </div>
            {campo('asientos', 'Asientos', { inputMode: 'numeric' })}
          </div>
          {campo('vin', 'Número de serie (VIN)', { style: { textTransform: 'uppercase' } })}

          <div className="qpanel-section-title" style={{ marginTop: 6 }}>Precio</div>
          <div style={{ display: 'flex', gap: 10 }}>{campo('tarifa_diaria', 'Tarifa diaria $', { inputMode: 'decimal' })}{campo('fianza', 'Depósito en garantía $', { inputMode: 'numeric' })}</div>

          <div className="qpanel-section-title" style={{ marginTop: 6 }}>Estado actual</div>
          <div style={{ display: 'flex', gap: 10 }}>{campo('km', 'Kilometraje', { inputMode: 'numeric' })}{campo('combustible', 'Gasolina %', { inputMode: 'numeric' })}</div>

          <div className="qpanel-section-title" style={{ marginTop: 6 }}>Mantenimiento y documentos</div>
          <div style={{ display: 'flex', gap: 10 }}>{campo('servicio_cada_km', 'Servicio cada (km)', { inputMode: 'numeric', placeholder: '10000' })}{campo('ultimo_servicio_km', 'Último servicio (km)', { inputMode: 'numeric' })}</div>
          <div style={{ display: 'flex', gap: 10 }}>{campo('seguro_vence', 'Seguro vence', { type: 'date' })}{campo('tarjeta_vence', 'Tarjeta de circulación', { type: 'date' })}</div>
          {campo('verificacion_vence', 'Verificación vence', { type: 'date' })}
          <div className="field">
            <label className="field-l">Notas</label>
            <textarea className="field-i" rows={3} value={f.notas} onChange={set('notas')} />
          </div>
          {error && <div style={{ fontSize: 13, color: 'var(--danger-ink)', background: 'var(--danger-soft)', borderRadius: 8, padding: '8px 12px' }}>{error}</div>}
        </div>
        <div className="qpanel-foot">
          <button className="btn primary" style={{ width: '100%' }} onClick={guardar} disabled={saving}>
            <Check size={15} />{saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </>
  )
}

export default function VehicleDetailScreen() {
  const { plate } = useParams<{ plate: string }>()
  const navigate = useNavigate()
  const { currentEmail, isAdmin } = useAuth()
  const fileRef = useRef<HTMLInputElement>(null)

  const [v, setV] = useState<Vehiculo | null>(null)
  const [loading, setLoading] = useState(true)
  const [sel, setSel] = useState(0)
  const [history, setHistory] = useState<ReservaHist[]>([])
  const [activa, setActiva] = useState<{ id: string; status: string } | null>(null)
  const [working, setWorking] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [subiendo, setSubiendo] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [showTaller, setShowTaller] = useState(false)
  const [tallerNota, setTallerNota] = useState('')

  async function cargar() {
    if (!plate) return
    const { data, error } = await db.from('vehiculos').select('*').eq('placa', plate).single()
    if (error || !data) { setLoading(false); return }
    setV(data); setLoading(false)
    const { data: hist } = await db.from('reservas')
      .select('id, folio, fecha_entrega, fecha_devolucion, status, total, clientes(nombre, telefono)')
      .eq('vehiculo_id', data.id).order('fecha_entrega', { ascending: false })
    setHistory(hist ?? [])
    const act = (hist ?? []).filter((r: ReservaHist) => r.status === 'entregada' || r.status === 'confirmada' || r.status === 'pendiente')
      .sort((a: ReservaHist, b: ReservaHist) => (a.status === 'entregada' ? -1 : b.status === 'entregada' ? 1 : a.fecha_entrega.localeCompare(b.fecha_entrega)))[0]
    setActiva(act ? { id: act.id, status: act.status } : null)
  }
  useEffect(() => { cargar() }, [plate])

  const fotos = v ? Array.from(new Set([v.foto_url, ...(v.fotos ?? [])].filter(Boolean) as string[])) : []

  async function guardarFotos(nuevas: string[], principal?: string | null) {
    const { error } = await db.from('vehiculos').update({ fotos: nuevas, foto_url: principal ?? nuevas[0] ?? null }).eq('id', v!.id)
    if (error) { setMsg({ ok: false, t: mensajeError(error) }); return false }
    setV(x => x ? { ...x, fotos: nuevas, foto_url: principal ?? nuevas[0] ?? null } : x)
    return true
  }

  async function subir(files: FileList | null) {
    if (!v || !files?.length) return
    const nuevas: string[] = []
    try {
      for (const [i, file] of Array.from(files).entries()) {
        setSubiendo(`Subiendo ${i + 1} de ${files.length}…`)
        nuevas.push(await subirFotoVehiculo(v.id, file))
      }
      const todas = [...fotos, ...nuevas]
      if (await guardarFotos(todas, v.foto_url ?? todas[0])) setMsg({ ok: true, t: `${nuevas.length} foto${nuevas.length > 1 ? 's' : ''} agregada${nuevas.length > 1 ? 's' : ''}.` })
    } catch (e) {
      setMsg({ ok: false, t: mensajeError(e as { message: string }) })
    }
    setSubiendo(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  async function hacerPrincipal(url: string) {
    if (await guardarFotos([url, ...fotos.filter(f => f !== url)], url)) { setSel(0); setMsg({ ok: true, t: 'Foto principal actualizada.' }) }
  }

  async function borrar(url: string) {
    if (!confirm('¿Borrar esta foto?')) return
    const resto = fotos.filter(f => f !== url)
    if (await guardarFotos(resto, v!.foto_url === url ? resto[0] ?? null : v!.foto_url)) {
      await borrarFotoVehiculo(url)
      setSel(0); setMsg({ ok: true, t: 'Foto borrada.' })
    }
  }

  async function marcarListo() {
    if (!v) return
    setWorking(true)
    await db.from('vehiculos').update({ status: 'disponible', cliente_actual: null, info_cliente: null }).eq('id', v.id)
    await db.rpc('sincronizar_vehiculo', { vid: v.id }).then(() => null, () => null)
    await insertLog({ accion: 'vehiculo_listo', entidad: 'vehiculos', entidad_id: v.id, descripcion: `${v.modelo} (${v.placa}) salió del taller`, realizado_por: currentEmail })
    setMsg({ ok: true, t: 'Vehículo fuera del taller.' }); setWorking(false); cargar()
  }

  const [faltaMotivo, setFaltaMotivo] = useState(false)
  // Take a car out of service without deleting it (keeps its rental history)
  const [showBaja, setShowBaja] = useState(false)
  const [bajaMotivo, setBajaMotivo] = useState('')
  const [bajaError, setBajaError] = useState('')
  const pendientes = history.filter(r => r.status === 'pendiente' || r.status === 'confirmada' || r.status === 'entregada')

  async function darDeBaja() {
    if (!v) return
    if (pendientes.length) { setBajaError('Primero cambia o cancela sus reservas abiertas (abajo están en el historial).'); return }
    if (!bajaMotivo.trim()) { setBajaError('Falta el motivo (ej. accidente, motor dañado, vendido).'); return }
    setWorking(true); setBajaError('')
    const cambios = { activo: false, baja_motivo: bajaMotivo.trim(), baja_fecha: new Date().toISOString(), baja_por: currentEmail }
    const { error } = await db.from('vehiculos').update(cambios).eq('id', v.id)
    setWorking(false)
    if (error) { setBajaError(mensajeError(error)); return }
    await insertLog({ accion: 'vehiculo_baja', entidad: 'vehiculos', entidad_id: v.id, realizado_por: currentEmail,
      descripcion: `${v.modelo} (${v.placa}) dado de baja: ${bajaMotivo.trim()}` })
    setV(x => x ? { ...x, ...cambios } : x)
    setShowBaja(false); setBajaMotivo(''); setMsg({ ok: true, t: 'Vehículo dado de baja. Ya no se ofrece para reservar.' })
  }

  async function reactivar() {
    if (!v || !confirm(`¿Reactivar ${v.modelo} (${v.placa})? Volverá a ofrecerse para reservar.`)) return
    setWorking(true)
    const cambios = { activo: true, baja_motivo: null, baja_fecha: null, baja_por: null }
    const { error } = await db.from('vehiculos').update(cambios).eq('id', v.id)
    setWorking(false)
    if (error) { setMsg({ ok: false, t: mensajeError(error) }); return }
    await insertLog({ accion: 'vehiculo_reactivado', entidad: 'vehiculos', entidad_id: v.id, realizado_por: currentEmail,
      descripcion: `${v.modelo} (${v.placa}) reactivado` })
    setV(x => x ? { ...x, ...cambios } : x)
    setMsg({ ok: true, t: 'Vehículo reactivado.' })
  }
  const enRiesgo = reservasEnRiesgo(history)

  async function enviarTaller() {
    if (!v) return
    if (!tallerNota.trim()) { setFaltaMotivo(true); return }
    setWorking(true)
    const nota = tallerNota.trim() || null
    await db.from('vehiculos').update({ status: 'taller', info_cliente: nota }).eq('id', v.id)
    await insertLog({ accion: 'vehiculo_taller', entidad: 'vehiculos', entidad_id: v.id, realizado_por: currentEmail,
      descripcion: `${v.modelo} (${v.placa}) enviado a taller${nota ? ` — ${nota}` : ''}${enRiesgo.length ? ` · ${enRiesgo.length} reserva(s) en los próximos ${DIAS_AVISO} días: ${enRiesgo.map(r => `#${r.folio ?? '—'}`).join(', ')}` : ''}` })
    setV(x => x ? { ...x, status: 'taller', info_cliente: nota } : x)
    setShowTaller(false); setTallerNota(''); setMsg({ ok: true, t: 'Vehículo enviado a taller.' }); setWorking(false)
  }

  async function registrarServicio() {
    if (!v) return
    const { error } = await db.from('vehiculos').update({ ultimo_servicio_km: v.km ?? 0 }).eq('id', v.id)
    if (error) { setMsg({ ok: false, t: mensajeError(error) }); return }
    await insertLog({ accion: 'servicio_vehiculo', entidad: 'vehiculos', entidad_id: v.id, descripcion: `Servicio registrado a ${v.modelo} (${v.placa}) a los ${fmt(v.km ?? 0)} km`, realizado_por: currentEmail })
    setV(x => x ? { ...x, ultimo_servicio_km: x.km ?? 0 } : x); setMsg({ ok: true, t: 'Servicio registrado.' })
  }

  if (loading) return (
    <div className="screen detail" style={{ opacity: 0.5 }}>
      <div className="detail-grid">
        <div style={{ height: 400, background: 'var(--paper-alt)', borderRadius: 'var(--radius)' }} />
        <div style={{ height: 400, background: 'var(--paper-alt)', borderRadius: 'var(--radius)' }} />
      </div>
    </div>
  )
  if (!v) return (
    <div className="screen">
      <button className="backlink" onClick={() => navigate('/app/vehicles')}><ChevronLeft size={16} />Volver a flota</button>
      <p style={{ color: 'var(--ink3)', marginTop: 24 }}>Vehículo no encontrado.</p>
    </div>
  )

  // Figures
  const hoy = hoyISO()
  const validas = history.filter(r => r.status !== 'cancelada')
  const ingresos = validas.reduce((s, r) => s + (r.total ?? 0), 0)
  const desde90 = addDias(hoy, -90)
  const dias90 = validas.reduce((s, r) => {
    const a = r.fecha_entrega > desde90 ? r.fecha_entrega : desde90
    const b = r.fecha_devolucion < hoy ? r.fecha_devolucion : hoy
    return s + Math.max(0, diffDias(a, b))
  }, 0)
  const proxServicio = v.servicio_cada_km ? (v.ultimo_servicio_km ?? 0) + v.servicio_cada_km : null
  const faltaKm = proxServicio != null ? proxServicio - (v.km ?? 0) : null
  const fuel = v.combustible ?? 100
  const actual = fotos[sel] ?? fotos[0]

  return (
    <div className="screen detail">
      <EditarPanel v={v} open={editOpen} onClose={() => setEditOpen(false)}
        onSaved={nv => { setV(nv); setMsg({ ok: true, t: 'Cambios guardados.' }); if (nv.placa !== plate) navigate(`/app/vehicles/${nv.placa}`, { replace: true }) }} />
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={e => subir(e.target.files)} />

      <button className="backlink" onClick={() => navigate('/app/vehicles')}><ChevronLeft size={16} />Volver a flota</button>

      <div className="detail-grid">
        <div className="detail-left">
          <div className="card" style={{ overflow: 'hidden' }}>
            <VehiculoFoto url={actual} tono={v.tono} height={280}>
              {actual && (
                <div style={{ position: 'absolute', right: 10, bottom: 10, display: 'flex', gap: 6 }}>
                  {actual !== v.foto_url && <button className="btn sm" onClick={() => hacerPrincipal(actual)}><Star size={13} />Principal</button>}
                  {isAdmin && <button className="btn sm" onClick={() => borrar(actual)} aria-label="Borrar foto"><Trash2 size={13} /></button>}
                </div>
              )}
            </VehiculoFoto>
            <div className="gallery-strip" style={{ overflowX: 'auto' }}>
              {fotos.map((f, i) => (
                <button key={f} className={'thumb' + (f === actual ? ' on' : '')} onClick={() => setSel(i)}
                  style={{ flex: '0 0 72px', padding: 0, position: 'relative' }}>
                  <img src={f} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  {f === v.foto_url && <Star size={11} fill="#fff" color="#fff" style={{ position: 'absolute', top: 4, left: 4 }} />}
                </button>
              ))}
              <button className="thumb" style={{ flex: '0 0 72px', flexDirection: 'column', gap: 2, fontSize: 10.5, fontWeight: 600 }}
                onClick={() => fileRef.current?.click()} disabled={!!subiendo}>
                <Camera size={18} />{subiendo ? '…' : 'Agregar'}
              </button>
            </div>
            {subiendo && <div style={{ fontSize: 12.5, color: 'var(--ink3)', padding: '0 12px 12px' }}>{subiendo}</div>}
          </div>

          <div className="card detail-id">
            <div className="detail-idhead">
              <div>
                <div className="eyebrow">{v.segmento ?? 'Sedán'} · {v.anio}</div>
                <h1 className="h-display detail-title">{v.modelo}</h1>
              </div>
              <div className="detail-plate mono">{v.placa}</div>
            </div>
            <div className="detail-chips">
              <span className={'chip ' + (STATUS_CHIP[v.status] || '')}><span className={'dot ' + (STATUS_DOT[v.status] || 'neutral')} />{STATUS_LABEL[v.status] ?? v.status}</span>
              {v.color && <span className="chip">{v.color}</span>}
              {v.transmision && <span className="chip">{v.transmision}</span>}
              {isAdmin && <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setEditOpen(true)}><Pencil size={13} />Editar</button>}
            </div>
            {v.notas && <p style={{ fontSize: 13, color: 'var(--ink2)', whiteSpace: 'pre-line', margin: '12px 0 0' }}>{v.notas}</p>}
          </div>

          <div className="card" style={{ padding: 'var(--pad)' }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>Resultados</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10 }}>
              {[[`$${fmt(ingresos)}`, 'Ingresos totales'], [String(validas.length), 'Rentas'], [`${Math.round((dias90 / 90) * 100)}%`, 'Utilización 90 días']].map(([n, l]) => (
                <div key={l}><div style={{ fontSize: 20, fontWeight: 700 }}>{n}</div><div style={{ fontSize: 11.5, color: 'var(--ink3)' }}>{l}</div></div>
              ))}
            </div>
          </div>
        </div>

        <div className="detail-right">
          <div className="card detail-actions">
            <div className="detail-actions-head">
              <div>
                <div className="eyebrow">Estado actual</div>
                {v.status === 'rentado' && <div className="detail-status">Rentado a <strong>{v.cliente_actual}</strong>{v.info_cliente ? ` · ${v.info_cliente}` : ''}</div>}
                {v.status === 'taller' && <div className="detail-status">En taller{v.info_cliente ? ` — ${v.info_cliente}` : ''}</div>}
                {v.status === 'reservado' && <div className="detail-status">Reservado{v.cliente_actual ? ` para ${v.cliente_actual}` : ''}{v.info_cliente ? ` · ${v.info_cliente}` : ''}</div>}
                {v.status === 'disponible' && <div className="detail-status">Disponible para rentar</div>}
              </div>
              {v.tarifa_diaria != null && <div className="detail-rate"><span className="h-display">${fmt(Number(v.tarifa_diaria))}</span><small>/día</small></div>}
            </div>

            {msg && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', borderRadius: 9, fontSize: 13, fontWeight: 600,
                background: msg.ok ? 'var(--primary-soft)' : 'var(--danger-soft)', color: msg.ok ? 'var(--primary-dark)' : 'var(--danger-ink)',
                border: `1px solid ${msg.ok ? 'var(--primary-line)' : 'var(--danger-line)'}` }}>
                {msg.ok ? <Check size={14} /> : <AlertTriangle size={14} />}{msg.t}
              </div>
            )}

            {showTaller && (
              <div style={{ background: 'var(--paper-alt)', borderRadius: 10, padding: '12px 14px', border: '1.5px solid var(--warn-line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="field" style={{ margin: 0 }}>
                  <label className="field-l">Motivo del taller *</label>
                  <input className="field-i" value={tallerNota} onChange={e => { setTallerNota(e.target.value); setFaltaMotivo(false) }} placeholder="Ej. Cambio de aceite, revisión general…" autoFocus />
                  {faltaMotivo && <div role="alert" style={{ fontSize: 12.5, color: 'var(--danger-ink)' }}>Falta el motivo del taller.</div>}
                </div>
                <ReservasAfectadas v={v} reservas={enRiesgo} enTaller={false} onCambio={t => { setMsg({ ok: true, t }); cargar() }} />
                {enRiesgo.some(r => r.status === 'entregada') && (
                  <div style={{ fontSize: 12.5, color: 'var(--danger-ink)' }}>Este auto está rentado ahora: regístralo en taller hasta que el cliente lo devuelva.</div>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn" style={{ flex: 1 }} onClick={() => { setShowTaller(false); setTallerNota(''); setFaltaMotivo(false) }}>Cancelar</button>
                  <button className="btn" style={{ flex: 2, background: 'var(--warn-soft)', borderColor: 'var(--warn-line)', color: 'var(--warn-ink)' }} onClick={enviarTaller} disabled={working}>
                    <Wrench size={14} />Confirmar envío
                  </button>
                </div>
              </div>
            )}

            {v.status === 'taller' && enRiesgo.length > 0 && (
              <div style={{ background: 'var(--warn-soft)', borderRadius: 10, padding: '12px 14px', border: '1px solid var(--warn-line)' }}>
                <ReservasAfectadas v={v} reservas={enRiesgo} enTaller onCambio={t => { setMsg({ ok: true, t }); cargar() }} />
              </div>
            )}

            {v.activo === false && (
              <div role="alert" style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger-line)', color: 'var(--danger-ink)', borderRadius: 10, padding: '11px 14px', fontSize: 13.5, lineHeight: 1.5 }}>
                <b style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Ban size={15} />Dado de baja: ya no se ofrece para reservar</b>
                {v.baja_motivo}
                <div style={{ fontSize: 12, opacity: 0.85 }}>
                  {v.baja_fecha ? `Desde ${new Date(v.baja_fecha).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}{v.baja_por ? ` · ${v.baja_por.split('@')[0]}` : ''}
                </div>
              </div>
            )}

            {showBaja && (
              <div style={{ background: 'var(--paper-alt)', borderRadius: 10, padding: '12px 14px', border: '1.5px solid var(--danger-line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Dar de baja este vehículo</div>
                <div style={{ fontSize: 12.5, color: 'var(--ink3)', lineHeight: 1.45 }}>
                  Deja de aparecer para reservar, cotizar y en la página pública. Su historial de rentas se conserva y se puede reactivar cuando quieras.
                </div>
                {pendientes.length > 0 && (
                  <div style={{ fontSize: 13, color: 'var(--danger-ink)' }}>
                    Tiene {pendientes.length === 1 ? '1 reserva abierta' : `${pendientes.length} reservas abiertas`} ({pendientes.map(r => `#${r.folio ?? '—'}`).join(', ')}).
                    Ábrelas y usa “Cambiar vehículo” o cancélalas antes de darlo de baja.
                  </div>
                )}
                <input className="field-i" value={bajaMotivo} onChange={e => { setBajaMotivo(e.target.value); setBajaError('') }}
                  placeholder="Motivo (ej. accidente, motor dañado, vendido)" aria-label="Motivo de la baja" autoFocus />
                {bajaError && <div role="alert" style={{ fontSize: 12.5, color: 'var(--danger-ink)' }}>{bajaError}</div>}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn" style={{ flex: 1 }} onClick={() => { setShowBaja(false); setBajaMotivo(''); setBajaError('') }}>Cancelar</button>
                  <button className="btn" style={{ flex: 2, background: 'var(--danger-soft)', borderColor: 'var(--danger-line)', color: 'var(--danger-ink)' }}
                    onClick={darDeBaja} disabled={working}><Ban size={14} />Confirmar baja</button>
                </div>
              </div>
            )}

            <div className="detail-btns">
              {v.activo === false && <button className="btn primary" onClick={reactivar} disabled={working}><RotateCcw size={15} />Reactivar vehículo</button>}
              {v.activo !== false && activa?.status === 'entregada' && (
                <button className="btn primary" onClick={() => navigate(`/app/devolucion/${activa.id}`)}><Check size={15} />Registrar devolución</button>
              )}
              {activa && activa.status !== 'entregada' && v.status !== 'taller' && (
                <button className="btn primary" onClick={() => navigate(`/app/entrega/${activa.id}`)}><Key size={15} />Entregar</button>
              )}
              {v.activo !== false && v.status !== 'taller' && (
                <button className={activa ? 'btn' : 'btn primary'} onClick={() => navigate(`/app/reservations?new=1&vehiculoId=${v.id}`)}><Key size={15} />Nueva reserva</button>
              )}
              {v.activo !== false && v.status === 'taller' && <button className="btn primary" onClick={marcarListo} disabled={working}><Check size={15} />Salió del taller</button>}
              {v.activo !== false && v.status !== 'taller' && !showTaller && <button className="btn" onClick={() => setShowTaller(true)} disabled={working}><Wrench size={15} />Enviar a taller</button>}
              {v.activo !== false && !showBaja && <button className="btn" style={{ color: 'var(--danger-ink)' }} onClick={() => { setShowBaja(true); setMsg(null) }} disabled={working}><Ban size={15} />Dar de baja</button>}
            </div>
          </div>

          <div className="card" style={{ padding: 'var(--pad)' }}>
            <div className="eyebrow" style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}><ShieldCheck size={13} />Mantenimiento y documentos</div>
            <Vence label="Seguro" fecha={v.seguro_vence} />
            <Vence label="Tarjeta de circulación" fecha={v.tarjeta_vence} />
            <Vence label="Verificación" fecha={v.verificacion_vence} />
            <div className="qpanel-row">
              <span className="lbl" style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Gauge size={13} />Próximo servicio</span>
              <span className="val" style={{ color: faltaKm == null ? 'var(--ink4)' : faltaKm <= 0 ? 'var(--danger-ink)' : faltaKm <= 1000 ? 'var(--warn-ink)' : 'var(--ink2)' }}>
                {faltaKm == null ? 'Sin configurar' : faltaKm <= 0 ? `Vencido por ${fmt(-faltaKm)} km` : `a los ${fmt(proxServicio!)} km · faltan ${fmt(faltaKm)}`}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {v.servicio_cada_km != null && <button className="btn sm" onClick={registrarServicio}><CalendarClock size={13} />Registrar servicio hoy</button>}
              {isAdmin && (v.servicio_cada_km == null || !v.seguro_vence) && <button className="btn sm" onClick={() => setEditOpen(true)}><Pencil size={13} />Completar datos</button>}
            </div>
          </div>

          <div className="card" style={{ padding: 'var(--pad)' }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Especificaciones</div>
            {[
              ['Kilometraje', `${fmt(v.km ?? 0)} km`], ['Gasolina', `${fuel}%`], ['Transmisión', v.transmision ?? '—'],
              ['Asientos', v.asientos ? String(v.asientos) : '—'], ['Segmento', v.segmento ?? '—'], ['VIN', v.vin ?? '—'],
              ['Depósito en garantía', v.fianza ? `$${fmt(v.fianza)}` : '—'],
            ].map(([l, val]) => (
              <div className="qpanel-row" key={l}><span className="lbl">{l}</span><span className="val" style={l === 'VIN' ? { fontFamily: 'var(--font-mono)', fontSize: 12.5 } : undefined}>{val}</span></div>
            ))}
          </div>

          <div className="card detail-history">
            <div className="eyebrow" style={{ marginBottom: 6 }}>Historial de rentas · {history.length}</div>
            {history.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--ink3)', padding: '8px 0' }}>Sin rentas registradas.</p>
            ) : (
              <div className="timeline" style={{ maxHeight: 420, overflowY: 'auto' }}>
                {history.map(r => (
                  <button key={r.id} className="tl-item" onClick={() => navigate(`/app/reservations?res=${r.id}`)}
                    style={{ background: 'none', border: 0, width: '100%', textAlign: 'left', font: 'inherit', cursor: 'pointer', padding: 0 }}>
                    <span className={`tl-dot dot ${RES_STATUS_DOT[r.status] ?? 'neutral'}`} />
                    <div className="tl-body">
                      <div className="tl-row1">
                        <strong>{r.folio != null ? `#${r.folio} · ` : ''}{RES_STATUS_LABEL[r.status] ?? r.status}</strong>
                        <span className="tl-date">{r.total != null ? `$${fmt(r.total)}` : ''}</span>
                      </div>
                      <div className="tl-note">{r.clientes?.nombre ?? 'Cliente'} · {fmtDate(r.fecha_entrega)} → {fmtDate(r.fecha_devolucion)}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
