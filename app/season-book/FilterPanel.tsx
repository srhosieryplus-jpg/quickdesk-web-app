'use client'

import {
  SbView, SbFilter, SB_FIELDS, SB_COLUMNS, STATUS_OPTIONS, DEFAULT_COLUMNS,
  fieldKind, opsFor, defaultFilter, summarize, SbRow,
} from '@/lib/sbFilters'

const purple = '#7c3aed', purpleD = '#5b21b6', border = '#d4c8f0', gray = '#6b7280'

const sel: React.CSSProperties = { padding: '6px 8px', borderRadius: 7, border: `1.5px solid ${border}`, fontSize: 13, background: '#fff', minWidth: 0, width: 'auto', flex: '1 1 0' }
const valBox: React.CSSProperties = { ...sel, flex: '0 1 84px', width: 84 }
const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function FilterPanel({
  view, setView, stores, rows, onSaveDefault, onClose, saving, hasDefault,
}: {
  view: SbView
  setView: (v: SbView) => void
  stores: string[]
  rows: SbRow[]            // already filtered rows (for the totals preview)
  onSaveDefault: () => void
  onClose: () => void
  saving: boolean
  hasDefault: boolean
}) {
  const t = summarize(rows)

  function updateFilter(i: number, patch: Partial<SbFilter>) {
    setView({ ...view, filters: view.filters.map((f, idx) => idx === i ? { ...f, ...patch } : f) })
  }
  function changeField(i: number, field: string) {
    setView({ ...view, filters: view.filters.map((f, idx) => idx === i ? defaultFilter(field) : f) })
  }
  function toggleCol(key: string) {
    const has = view.columns.includes(key)
    const next = has ? view.columns.filter(c => c !== key) : SB_COLUMNS.map(c => c.key).filter(c => c === key || view.columns.includes(c))
    if (next.length === 0) return
    setView({ ...view, columns: next })
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 560, maxHeight: '92vh', display: 'flex', flexDirection: 'column', boxShadow: '0 8px 48px rgba(0,0,0,0.25)' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', borderBottom: `1px solid ${border}` }}>
          <span style={{ fontSize: 15, fontWeight: 900, color: purpleD }}>🎚 Filters &amp; Columns</span>
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>✕</button>
        </div>

        <div style={{ padding: 16, overflowY: 'auto', flex: 1 }}>
          {/* ── Filters ── */}
          <div style={{ fontSize: 11, fontWeight: 800, color: gray, letterSpacing: '0.07em', textTransform: 'uppercase', marginBottom: 8 }}>Show only rows where…</div>
          {view.filters.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#374151' }}>Match rows that fit</span>
              {([['all', 'ALL filters'], ['any', 'ANY filter']] as const).map(([m, label]) => {
                const on = (view.match ?? 'all') === m
                return (
                  <button key={m} onClick={() => setView({ ...view, match: m })}
                    style={{ padding: '5px 12px', borderRadius: 999, fontSize: 12, fontWeight: 800, cursor: 'pointer', border: `1.5px solid ${on ? purple : '#e5e7eb'}`, background: on ? purple : '#fff', color: on ? '#fff' : '#9ca3af' }}>
                    {label}
                  </button>
                )
              })}
              <span style={{ fontSize: 11, color: gray, width: '100%' }}>
                {(view.match ?? 'all') === 'any' ? 'Shows a row if it matches at least one filter.' : 'Shows a row only if it matches every filter.'}
              </span>
            </div>
          )}
          {view.filters.length === 0 && <div style={{ fontSize: 12, color: gray, marginBottom: 8 }}>No filters — showing every row. Add one below.</div>}
          {view.filters.map((f, i) => {
            const kind = fieldKind(f.field)
            const ops = opsFor(kind)
            const needsValue = (kind === 'number' && ['gt', 'lt', 'eq'].includes(f.op)) || (kind === 'text' && f.op === 'contains')
            return (
              <div key={i} style={{ display: 'flex', gap: 6, flexWrap: 'nowrap', alignItems: 'center', background: '#f5f3ff', border: `1px solid ${border}`, borderRadius: 9, padding: 8, marginBottom: 7 }}>
                <select value={f.field} onChange={e => changeField(i, e.target.value)} style={{ ...sel, fontWeight: 800, color: purpleD }}>
                  {SB_FIELDS.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
                </select>
                {ops.length > 1 && (
                  <select value={f.op} onChange={e => updateFilter(i, { op: e.target.value as SbFilter['op'] })} style={sel}>
                    {ops.map(o => <option key={o.op} value={o.op}>{o.label}</option>)}
                  </select>
                )}
                {kind === 'status' && (
                  <select value={f.value} onChange={e => updateFilter(i, { value: e.target.value })} style={sel}>
                    {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                )}
                {kind === 'store' && (
                  <select value={f.value ?? ''} onChange={e => updateFilter(i, { value: e.target.value })} style={sel}>
                    <option value="">Any store</option>
                    {stores.map(s => <option key={s}>{s}</option>)}
                  </select>
                )}
                {kind === 'drop' && (
                  <input value={f.value ?? ''} inputMode="numeric" onChange={e => updateFilter(i, { value: e.target.value })} placeholder="#" style={valBox} />
                )}
                {needsValue && (
                  <input value={f.value ?? ''} onChange={e => updateFilter(i, { value: e.target.value })}
                    inputMode={kind === 'number' ? 'decimal' : 'text'} placeholder={kind === 'number' ? '0.00' : 'text'} style={valBox} />
                )}
                <button onClick={() => setView({ ...view, filters: view.filters.filter((_, idx) => idx !== i) })}
                  style={{ flexShrink: 0, background: '#fee2e2', color: '#b91c1c', border: 'none', borderRadius: 6, padding: '6px 9px', cursor: 'pointer', fontWeight: 800 }}>✕</button>
              </div>
            )
          })}
          <button onClick={() => setView({ ...view, filters: [...view.filters, defaultFilter('shipping')] })}
            style={{ width: '100%', background: '#ede9fe', color: purpleD, border: `1.5px dashed ${border}`, borderRadius: 8, padding: 8, fontWeight: 800, fontSize: 13, cursor: 'pointer', marginBottom: 18 }}>
            + Add filter
          </button>

          {/* ── Sort ── */}
          <div style={{ fontSize: 11, fontWeight: 800, color: gray, letterSpacing: '0.07em', textTransform: 'uppercase', marginBottom: 8 }}>Sort rows (within each vendor)</div>
          <div style={{ display: 'flex', gap: 6, marginBottom: 18 }}>
            <select value={view.sort?.field ?? ''} onChange={e => setView({ ...view, sort: e.target.value ? { field: e.target.value, dir: view.sort?.dir ?? 'desc' } : null })} style={{ ...sel, flex: 1 }}>
              <option value="">Default order</option>
              {SB_FIELDS.filter(x => x.kind === 'number' || x.key === 'store' || x.key === 'drop_num').map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
            {view.sort && (
              <select value={view.sort.dir} onChange={e => setView({ ...view, sort: { field: view.sort!.field, dir: e.target.value as 'asc' | 'desc' } })} style={sel}>
                <option value="desc">High → Low</option>
                <option value="asc">Low → High</option>
              </select>
            )}
          </div>

          {/* ── Columns ── */}
          <div style={{ fontSize: 11, fontWeight: 800, color: gray, letterSpacing: '0.07em', textTransform: 'uppercase', marginBottom: 8 }}>Columns to show</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
            {SB_COLUMNS.map(c => {
              const on = view.columns.includes(c.key)
              return (
                <button key={c.key} onClick={() => toggleCol(c.key)}
                  style={{ padding: '6px 12px', borderRadius: 999, fontSize: 12, fontWeight: 800, cursor: 'pointer', border: `1.5px solid ${on ? purple : '#e5e7eb'}`, background: on ? '#ede9fe' : '#fff', color: on ? purpleD : '#9ca3af' }}>
                  {on ? '✓ ' : ''}{c.label}
                </button>
              )
            })}
          </div>
          <div style={{ fontSize: 11, color: gray, marginBottom: 14 }}>Brand and Store always show.</div>

          <div style={{ fontSize: 11, color: gray, marginBottom: 12 }}>
            ⭐ Saving keeps your <b>columns</b> as the way Season Book opens. Your <b>filters</b> are saved too, but they only switch on when you tap <b>⭐ My filter</b> in the bar.
          </div>

          {/* ── Live totals ── */}
          <div style={{ background: '#f5f3ff', border: `1px solid ${border}`, borderRadius: 10, padding: '10px 12px', fontSize: 12, color: '#374151' }}>
            <div style={{ fontWeight: 900, color: purpleD, marginBottom: 4 }}>{t.count} row{t.count !== 1 ? 's' : ''} match</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 14px' }}>
              <span>Units: <b>{t.units}</b></span><span>Total: <b>{money(t.total)}</b></span>
              <span>Deposits: <b>{money(t.deposit)}</b></span><span>Balance: <b style={{ color: t.balance > 0.001 ? '#dc2626' : '#166534' }}>{money(t.balance)}</b></span>
              <span>Duties: <b>{money(t.duties)}</b></span><span>Shipping: <b>{money(t.shipping)}</b></span>
              <span>CC fee: <b>{money(t.cc)}</b></span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, padding: '12px 16px', borderTop: `1px solid ${border}`, flexWrap: 'wrap' }}>
          <button onClick={() => setView({ filters: [], match: 'all', columns: view.columns, sort: null })}
            style={{ background: '#f3f4f6', color: '#374151', border: 'none', borderRadius: 8, padding: '9px 12px', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>Clear filters</button>
          <button onClick={onSaveDefault} disabled={saving}
            style={{ marginLeft: 'auto', background: '#fff', color: purpleD, border: `1.5px solid ${purple}`, borderRadius: 8, padding: '9px 12px', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>
            {saving ? 'Saving…' : hasDefault ? '⭐ Update my default' : '⭐ Save as my default'}
          </button>
          <button onClick={onClose} style={{ background: purple, color: '#fff', border: 'none', borderRadius: 8, padding: '9px 18px', fontWeight: 900, fontSize: 13, cursor: 'pointer' }}>Done</button>
        </div>
      </div>
    </div>
  )
}
