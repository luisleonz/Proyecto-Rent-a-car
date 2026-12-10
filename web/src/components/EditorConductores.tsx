import { Plus, X } from 'lucide-react'
import { filaVacia, type FilaConductor } from '../lib/conductores'

/** Add / remove additional drivers: name, license and expiry are required; phone and ID are optional. */
export default function EditorConductores({ filas, onChange }: { filas: FilaConductor[]; onChange: (f: FilaConductor[]) => void }) {
  const cambiar = (i: number, c: Partial<FilaConductor>) => onChange(filas.map((f, j) => (j === i ? { ...f, ...c } : f)))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {filas.map((f, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--paper-alt)', borderRadius: 10, padding: '10px 12px', border: '1px solid var(--card-line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink2)' }}>Conductor adicional {filas.length > 1 ? i + 1 : ''}</span>
            <button type="button" className="iconbtn" style={{ width: 30, height: 30 }} aria-label={`Quitar conductor adicional ${i + 1}`}
              onClick={() => onChange(filas.filter((_, j) => j !== i))}><X size={14} /></button>
          </div>
          <input className="field-i" value={f.nombre} placeholder="Nombre completo *" aria-label={`Nombre del conductor adicional ${i + 1}`}
            onChange={e => cambiar(i, { nombre: e.target.value })} />
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="field-i" style={{ flex: 3 }} value={f.licencia} placeholder="Número de licencia *" aria-label={`Licencia del conductor adicional ${i + 1}`}
              onChange={e => cambiar(i, { licencia: e.target.value })} />
            <input className="field-i" style={{ flex: 2 }} type="date" value={f.licencia_vence} aria-label={`Vigencia de la licencia del conductor adicional ${i + 1}`}
              title="Vigencia de la licencia" onChange={e => cambiar(i, { licencia_vence: e.target.value })} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="field-i" style={{ flex: 1 }} value={f.telefono} inputMode="tel" placeholder="Teléfono (opcional)" aria-label={`Teléfono del conductor adicional ${i + 1}`}
              onChange={e => cambiar(i, { telefono: e.target.value })} />
            <input className="field-i" style={{ flex: 1 }} value={f.identificacion} placeholder="INE / pasaporte (opcional)" aria-label={`Identificación del conductor adicional ${i + 1}`}
              onChange={e => cambiar(i, { identificacion: e.target.value })} />
          </div>
        </div>
      ))}
      <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => onChange([...filas, filaVacia()])}>
        <Plus size={13} />Agregar conductor adicional
      </button>
    </div>
  )
}
