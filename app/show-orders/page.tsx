'use client'

const USER_DISPLAY: Record<string, string> = { 'STAR': 'Steph' }
function displayUser(id: string | null | undefined) {
  if (!id) return '—'
  return USER_DISPLAY[id.toUpperCase()] ?? id
}
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getSession } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { getDefaultSeason, loadShowOrderStores } from '@/lib/defaultSeasons'
import { User } from '@/lib/types'
import { VENDOR_DATA, VendorRow } from '@/lib/vendors'

interface ShowOrder {
  id: string
  season: string
  vendor_id: string | null
  brand: string
  stores: string[]
  amounts?: Record<string, number> | null
  created_by: string
  created_at: string
}

const BASE_SEASONS = ['SS24','SS25','SS26','SS27','SS28','AW24','AW25','AW26','AW27','AW28']
const DEFAULT_STORES = ['PO','HP1','HP2','HP3','COX','JCKSN','HB','KINGS','CONEY','SE13','TTC','TTP']

const teal = '#c9788d', tealD = '#7a3b4e', tealL = '#fdf6f6', border = '#f0d4da'

function seasonSort(a: string, b: string) {
  const yr = (s: string) => parseInt(s.slice(2))
  const half = (s: string) => (s.slice(0, 2) === 'SS' ? 0 : 1)
  return yr(a) - yr(b) || half(a) - half(b)
}

export default function ShowOrdersPage() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [season, setSeason] = useState('SS27')
  const [seasons, setSeasons] = useState<string[]>(BASE_SEASONS)
  const [orders, setOrders] = useState<ShowOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [storeList, setStoreList] = useState<string[]>(DEFAULT_STORES)
  const [vendors, setVendors] = useState<VendorRow[]>(VENDOR_DATA)
  const [setupMissing, setSetupMissing] = useState(false)
  const [toast, setToast] = useState<{ msg: string; err: boolean } | null>(null)

  // form (create + edit share it)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<ShowOrder | null>(null)
  const [fVendor, setFVendor] = useState('')
  const [fBrand, setFBrand] = useState('')
  const [fStores, setFStores] = useState<string[]>([])
  const [fAmounts, setFAmounts] = useState<Record<string, string>>({})
  const [showSuggest, setShowSuggest] = useState<'' | 'vendor' | 'brand'>('')
  const [showSeasonPanel, setShowSeasonPanel] = useState(false)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const suggestRef = useRef<HTMLDivElement>(null)

  // Tint the phone's status-bar area (time / battery) to match this page's header
  useEffect(() => {
    const metas = Array.from(document.querySelectorAll('meta[name="theme-color"]')) as HTMLMetaElement[]
    const prevMeta = metas.map(m => m.content)
    const prevBg = document.documentElement.style.background
    metas.forEach(m => { m.content = teal })
    document.documentElement.style.background = teal
    return () => {
      metas.forEach((m, i) => { m.content = prevMeta[i] })
      document.documentElement.style.background = prevBg
    }
  }, [])

  function flash(msg: string, err = false) {
    setToast({ msg, err })
    setTimeout(() => setToast(null), 3500)
  }

  // Open on the season set in Settings → Default Seasons
  useEffect(() => { getDefaultSeason('show_orders').then(d => setSeason(d)) }, [])
  useEffect(() => {
    const u = getSession()
    if (!u) { router.push('/'); return }
    setUser(u)
    // Store IDs come from Settings → Store IDs
    supabase.from('app_config').select('value').eq('key', 'store_ids').maybeSingle().then(({ data }) => {
      try {
        const parsed: string[] = data?.value ? JSON.parse(data.value) : []
        if (parsed.length) setStoreList(parsed.filter(s => s !== 'ALL'))
      } catch {}
      // Settings → Default Seasons → "Show Orders — Stores" narrows this list
      loadShowOrderStores().then(allowed => { if (allowed.length) setStoreList(prev => prev.filter(s => allowed.includes(s))) })
    })
    supabase.from('vendors').select('vendor_id, brand, active').order('vendor_id').then(({ data, error }) => {
      if (!error && data && data.length > 0) setVendors((data as VendorRow[]).filter(v => v.active !== false))
    })
    supabase.from('season_ledger').select('season').then(({ data }) => {
      const extra = Array.from(new Set((data ?? []).map((d: { season: string }) => d.season))).filter(Boolean)
      setSeasons(Array.from(new Set([...BASE_SEASONS, ...extra])).sort(seasonSort))
    })
  }, [router])

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (suggestRef.current && !suggestRef.current.contains(e.target as Node)) setShowSuggest('')
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  async function fetchOrders(s: string) {
    setLoading(true)
    const { data, error } = await supabase.from('show_orders').select('*').eq('season', s).order('created_at', { ascending: false })
    if (error) {
      setSetupMissing(/show_orders|relation|does not exist/i.test(error.message))
      setOrders([])
    } else {
      setSetupMissing(false)
      setOrders((data ?? []) as ShowOrder[])
    }
    setLoading(false)
  }
  useEffect(() => { if (user) fetchOrders(season) }, [season, user])

  const suggestions = useMemo(() => {
    const q = (showSuggest === 'vendor' ? fVendor : fBrand).trim().toLowerCase()
    if (!showSuggest || !q) return []
    return vendors.filter(v => showSuggest === 'vendor'
      ? (v.vendor_id ?? '').toLowerCase().includes(q)
      : v.brand.toLowerCase().includes(q) || (v.vendor_id ?? '').toLowerCase().includes(q)).slice(0, 8)
  }, [showSuggest, fVendor, fBrand, vendors])

  function openCreate() {
    setEditing(null); setFVendor(''); setFBrand(''); setFStores([]); setFAmounts({}); setShowForm(true)
  }
  function openEdit(o: ShowOrder) {
    setEditing(o); setFVendor(o.vendor_id ?? ''); setFBrand(o.brand); setFStores(o.stores ?? []); setFAmounts(Object.fromEntries(Object.entries(o.amounts ?? {}).map(([k, v]) => [k, String(v)]))); setShowForm(true)
  }
  function toggleStore(s: string) {
    setFStores(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s])
  }

  // Blank "placeholder" rows in the Season Book = drop 1, no money / units entered
  async function addBlankRows(brand: string, vendorId: string | null, stores: string[]): Promise<string | null> {
    if (!user || stores.length === 0) return null
    const { data: existing } = await supabase.from('season_ledger').select('store')
      .eq('season', season).eq('brand', brand).eq('drop_num', 1).in('store', stores)
    const have = new Set((existing ?? []).map((r: { store: string }) => r.store))
    const inserts = stores.filter(s => !have.has(s)).map(s => ({
      season, brand, drop_num: 1, store: s, vendor_id: vendorId,
      currency: 'USD', comment: 'Show order — awaiting invoice', logged_by: user.userid,
    }))
    if (inserts.length === 0) return null
    const { error } = await supabase.from('season_ledger').insert(inserts)
    return error ? error.message : null
  }

  async function removeBlankRows(brand: string, stores: string[]) {
    if (stores.length === 0) return
    // only delete rows nobody has filled in yet
    await supabase.from('season_ledger').delete()
      .eq('season', season).eq('brand', brand).eq('drop_num', 1).in('store', stores)
      .is('units', null).is('initial_total', null).is('deposit', null).is('invoice_num', null)
  }

  async function save() {
    if (!user) return
    const brand = fBrand.trim()
    const vendorId = fVendor.trim() || null
    if (!brand) { flash('Pick a brand', true); return }
    if (fStores.length === 0) { flash('Check at least one store', true); return }
    const amounts: Record<string, number> = {}
    for (const st of fStores) { const n = parseFloat(fAmounts[st] ?? ''); if (n > 0) amounts[st] = n }
    setSaving(true)
    if (editing) {
      const { error } = await supabase.from('show_orders').update({ vendor_id: vendorId, brand, stores: fStores, amounts }).eq('id', editing.id)
      if (error) { flash('❌ ' + error.message, true); setSaving(false); return }
      const added = fStores.filter(s => !editing.stores.includes(s))
      const removed = editing.stores.filter(s => !fStores.includes(s))
      const err = await addBlankRows(brand, vendorId, added)
      await removeBlankRows(editing.brand, removed)
      if (err) flash('⚠️ Saved, but Season Book rows failed: ' + err, true); else flash('✅ Show order updated')
    } else {
      const { error } = await supabase.from('show_orders').insert({ season, vendor_id: vendorId, brand, stores: fStores, amounts, created_by: user.userid })
      if (error) { flash('❌ ' + error.message, true); setSaving(false); return }
      const err = await addBlankRows(brand, vendorId, fStores)
      // make sure vendor exists for future lookups
      await supabase.from('vendors').upsert({ brand, vendor_id: vendorId, active: true }, { onConflict: 'brand,vendor_id', ignoreDuplicates: true })
      if (err) flash('⚠️ Saved, but Season Book rows failed (check RLS on season_ledger): ' + err, true)
      else flash(`✅ ${brand} added — ${fStores.length} blank row${fStores.length !== 1 ? 's' : ''} created in Season Book ${season}`)
    }
    setSaving(false); setShowForm(false); fetchOrders(season)
  }

  async function del(o: ShowOrder) {
    if (!confirm(`Delete show order for ${o.brand}? Blank Season Book rows that haven't been filled in will be removed too.`)) return
    await removeBlankRows(o.brand, o.stores)
    const { error } = await supabase.from('show_orders').delete().eq('id', o.id)
    if (error) flash('❌ ' + error.message, true); else { flash('🗑 Deleted'); fetchOrders(season) }
  }

  const shown = orders.filter(o => {
    const q = search.trim().toLowerCase()
    return !q || o.brand.toLowerCase().includes(q) || (o.vendor_id ?? '').toLowerCase().includes(q)
  })

  if (!user) return null

  const chip = (on: boolean): React.CSSProperties => ({
    padding: '6px 12px', borderRadius: 7, fontSize: 12, fontWeight: 800, cursor: 'pointer',
    border: `1.5px solid ${on ? teal : '#d1d5db'}`, background: on ? teal : '#fff', color: on ? '#fff' : '#374151',
  })
  const inp: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: `1.5px solid ${border}`, borderRadius: 7, fontSize: 14, outline: 'none' }

  return (
    <div style={{ minHeight: '100vh', background: tealL, fontFamily: 'Inter, sans-serif' }}>
      {showSeasonPanel && <div onClick={() => setShowSeasonPanel(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', zIndex: 900 }} />}
      <div style={{ position: 'fixed', top: 0, bottom: 0, left: 0, width: 220, background: '#fff', zIndex: 950, display: 'flex', flexDirection: 'column', boxShadow: '4px 0 24px rgba(0,0,0,0.15)', transform: showSeasonPanel ? 'translateX(0)' : 'translateX(-105%)', transition: 'transform 0.22s ease' }}>
        <div style={{ background: teal, padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 14, fontWeight: 900, color: '#fff', letterSpacing: '0.06em' }}>📅 Seasons</span>
          <button onClick={() => setShowSeasonPanel(false)} style={{ background: 'none', border: 'none', color: '#fff', fontSize: 20, cursor: 'pointer', lineHeight: 1 }}>✕</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {seasons.map(sn => (
            <div key={sn} onClick={() => { setSeason(sn); setShowSeasonPanel(false) }}
              style={{ padding: '11px 18px', fontSize: 14, fontWeight: 800, cursor: 'pointer', color: season === sn ? tealD : '#6b7280', background: season === sn ? '#fbe4e8' : 'transparent', borderLeft: `4px solid ${season === sn ? teal : 'transparent'}` }}>
              {sn}
            </div>
          ))}
        </div>
      </div>

      <div className="so-header" style={{ background: teal, color: '#fff', padding: '10px 16px', display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 8, minHeight: 44, position: 'sticky', top: 0, zIndex: 100, paddingTop: 'calc(10px + env(safe-area-inset-top))' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifySelf: 'start' }}>
          <button onClick={() => setShowSeasonPanel(true)} title="Previous seasons"
            style={{ background: 'rgba(255,255,255,0.2)', border: 'none', cursor: 'pointer', borderRadius: 6, padding: '6px 7px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {[0, 1, 2].map(i => <span key={i} style={{ display: 'block', width: 16, height: 2, background: '#fff', borderRadius: 1 }} />)}
          </button>
          <button className="so-home" onClick={() => router.push('/selector')} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', color: '#fff', borderRadius: 6, padding: '5px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>← Home</button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
          <span className="so-title" style={{ fontSize: 18, fontWeight: 900, letterSpacing: '0.06em' }}>🎪 SHOW ORDERS</span>
          <span className="so-season" onClick={() => setShowSeasonPanel(true)} style={{ fontSize: 16, fontWeight: 900, background: 'rgba(255,255,255,0.25)', border: '1.5px solid rgba(255,255,255,0.5)', borderRadius: 7, padding: '0 10px', cursor: 'pointer' }}>{season}</span>
        </div>
        <button className="so-add-header" onClick={openCreate} style={{ justifySelf: 'end', background: '#fff', color: tealD, border: 'none', borderRadius: 7, padding: '7px 14px', fontWeight: 900, fontSize: 13, cursor: 'pointer' }}>+ New</button>
      </div>

      <style>{`
        .so-add-below { display: none; }
        @media (max-width: 600px) {
          .so-add-header { display: none !important; }
          .so-header { grid-template-columns: auto 1fr !important; padding: 8px 10px !important; padding-top: calc(8px + env(safe-area-inset-top)) !important; }
          .so-header > div:nth-child(2) { justify-content: flex-end; }
          .so-title { font-size: 17px !important; letter-spacing: 0.04em !important; }
          .so-season { font-size: 15px !important; padding: 0 8px !important; }
          .so-home { padding: 4px 8px !important; font-size: 11px !important; }
          .so-add-below { display: block; }
        }
      `}</style>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: 16 }}>
        <button className="so-add-below" onClick={openCreate} style={{ width: '100%', background: teal, color: '#fff', border: 'none', borderRadius: 10, padding: '11px', fontWeight: 900, fontSize: 14, cursor: 'pointer', marginBottom: 12 }}>+ New Show Order</button>
        {setupMissing && (
          <div style={{ background: '#fef3c7', border: '1.5px solid #fcd34d', borderRadius: 10, padding: 14, marginBottom: 14, fontSize: 13, color: '#78350f' }}>
            <b>One-time setup needed:</b> run this in the Supabase SQL editor, then refresh.
            <pre style={{ background: '#fff', padding: 10, borderRadius: 6, overflowX: 'auto', marginTop: 8, fontSize: 12 }}>{`create table if not exists show_orders (
  id uuid primary key default gen_random_uuid(),
  season text not null,
  vendor_id text,
  brand text not null,
  stores text[] not null default '{}',
  amounts jsonb default '{}',
  created_by text,
  created_at timestamptz default now()
);
alter table show_orders add column if not exists amounts jsonb default '{}';
alter table show_orders enable row level security;
drop policy if exists "show_orders all" on show_orders;
create policy "show_orders all" on show_orders for all using (true) with check (true);`}</pre>
          </div>
        )}

        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search brand or vendor…" style={{ ...inp, marginBottom: 12, background: '#fff' }} />

        {loading ? <div style={{ color: '#6b7280', padding: 20 }}>Loading…</div> : shown.length === 0 ? (
          <div style={{ textAlign: 'center', color: '#6b7280', padding: 40, fontSize: 14 }}>
            No show orders for {season} yet. Tap <b>+ New</b> to add the first vendor.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {shown.map(o => (
              <div key={o.id} onClick={() => openEdit(o)} style={{ background: '#fff', border: `1.5px solid ${border}`, borderRadius: 10, padding: '10px 14px', cursor: 'pointer' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 15, fontWeight: 900, color: tealD }}>{o.brand}</span>
                  {o.vendor_id && <span style={{ fontSize: 11, color: '#6b7280', fontWeight: 700 }}>{o.vendor_id}</span>}
                  <span style={{ marginLeft: 'auto', fontSize: 10, color: '#9ca3af' }}>{displayUser(o.created_by)} · {new Date(o.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                  {(o.stores ?? []).map(s => <span key={s} style={{ background: '#fbe4e8', color: tealD, fontSize: 11, fontWeight: 800, borderRadius: 5, padding: '2px 8px' }}>{s}{o.amounts?.[s] ? ` · $${o.amounts[s].toLocaleString('en-US')}` : ''}</span>)}
                  {o.amounts && Object.keys(o.amounts).length > 0 && <span style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 900, color: tealD }}>Total ${Object.values(o.amounts).reduce((a, b) => a + b, 0).toLocaleString('en-US')}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showForm && (
        <div onClick={() => setShowForm(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 480, padding: 18, boxShadow: '0 8px 48px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontSize: 16, fontWeight: 900, color: tealD }}>{editing ? 'Edit show order' : 'New show order'} · {season}</span>
              <button onClick={() => setShowForm(false)} style={{ marginLeft: 'auto', background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>✕</button>
            </div>

            <div ref={suggestRef} style={{ position: 'relative' }}>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 11, fontWeight: 800, color: tealD }}>Vendor ID</label>
                <input value={fVendor} onChange={e => { setFVendor(e.target.value); setShowSuggest('vendor') }} onFocus={() => setShowSuggest('vendor')} placeholder="Search vendor ID…" style={inp} />
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 11, fontWeight: 800, color: tealD }}>Brand</label>
                <input value={fBrand} onChange={e => { setFBrand(e.target.value); setShowSuggest('brand') }} onFocus={() => setShowSuggest('brand')} placeholder="Search brand…" style={inp} />
              </div>
              {showSuggest && suggestions.length > 0 && (
                <div style={{ position: 'absolute', top: showSuggest === 'vendor' ? 58 : 122, left: 0, right: 0, background: '#fff', border: `1.5px solid ${border}`, borderRadius: 8, zIndex: 20, maxHeight: 220, overflowY: 'auto', boxShadow: '0 6px 24px rgba(0,0,0,0.14)' }}>
                  {suggestions.map((v, i) => (
                    <div key={i} onClick={() => { setFBrand(v.brand); setFVendor(v.vendor_id ?? ''); setShowSuggest('') }}
                      style={{ padding: '8px 10px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid #f3f4f6', display: 'flex', justifyContent: 'space-between' }}>
                      <b>{v.vendor_id}</b><span style={{ color: '#6b7280', fontSize: 12 }}>{v.brand}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <label style={{ fontSize: 11, fontWeight: 800, color: tealD }}>Picking for stores</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '6px 0 4px' }}>
              {storeList.map(s => <button key={s} type="button" onClick={() => toggleStore(s)} style={chip(fStores.includes(s))}>{fStores.includes(s) ? '✓ ' : ''}{s}</button>)}
            </div>
            <button type="button" onClick={() => setFStores(fStores.length === storeList.length ? [] : [...storeList])}
              style={{ background: 'none', border: 'none', color: teal, fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: 0, marginBottom: 12 }}>
              {fStores.length === storeList.length ? 'Clear all' : 'Select all'}
            </button>

            {fStores.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 11, fontWeight: 800, color: tealD }}>Amount per store <span style={{ color: '#9ca3af', fontWeight: 600 }}>(optional)</span></label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 6 }}>
                  {fStores.map(st => (
                    <div key={st} style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#fdf6f6', border: `1.5px solid ${border}`, borderRadius: 8, padding: '4px 8px' }}>
                      <span style={{ fontSize: 12, fontWeight: 900, color: tealD, minWidth: 38 }}>{st}</span>
                      <span style={{ color: '#9ca3af' }}>$</span>
                      <input type="number" inputMode="decimal" min="0" value={fAmounts[st] ?? ''} onChange={e => setFAmounts(prev => ({ ...prev, [st]: e.target.value }))}
                        placeholder="0.00" style={{ width: '100%', minWidth: 0, border: 'none', background: 'transparent', outline: 'none', fontSize: 14, fontWeight: 700 }} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!editing && <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 12 }}>Saving adds a blank Drop 1 row for each checked store in Season Book {season}, so the invoice team knows what to expect.</div>}

            <div style={{ display: 'flex', gap: 8 }}>
              {editing && <button onClick={() => { setShowForm(false); del(editing) }} style={{ background: '#fee2e2', color: '#b91c1c', border: 'none', borderRadius: 8, padding: '9px 14px', fontWeight: 800, cursor: 'pointer' }}>🗑 Delete</button>}
              <button onClick={() => setShowForm(false)} style={{ marginLeft: 'auto', background: '#e5e7eb', border: 'none', borderRadius: 8, padding: '9px 14px', fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
              <button onClick={save} disabled={saving} style={{ background: teal, color: '#fff', border: 'none', borderRadius: 8, padding: '9px 18px', fontWeight: 900, cursor: 'pointer' }}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', background: toast.err ? '#b91c1c' : '#065f46', color: '#fff', padding: '10px 18px', borderRadius: 9, fontSize: 13, fontWeight: 700, zIndex: 2000, maxWidth: '90vw' }}>{toast.msg}</div>}
    </div>
  )
}
