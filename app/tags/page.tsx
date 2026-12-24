'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getSession } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { User } from '@/lib/types'

// ── Types ─────────────────────────────────────────────────────────────────────
type Unit = 'in' | 'mm'
type Align = 'left' | 'center' | 'right'
type VAlign = 'top' | 'middle' | 'bottom'
type Rotation = 0 | 90 | 180 | 270

interface PrinterConfig {
  width: number            // label width, in `unit`
  height: number           // label height, in `unit`
  unit: Unit
  rotation: Rotation
  fontFamily: string
  fontSize: number         // pt — max size when auto-fit is on
  autoFit: boolean
  bold: boolean
  align: Align
  valign: VAlign
  margin: number           // same unit as width/height
  lineHeight: number
}
interface Printer { id: string; name: string; config: PrinterConfig; local?: boolean }

const DEFAULT_CONFIG: PrinterConfig = {
  width: 2.25, height: 1.25, unit: 'in', rotation: 0, fontFamily: 'Arial, Helvetica, sans-serif',
  fontSize: 24, autoFit: true, bold: true, align: 'center', valign: 'middle', margin: 0.08, lineHeight: 1.15,
}

const PRESETS: { label: string; w: number; h: number; unit: Unit }[] = [
  { label: '1" × 2"', w: 2, h: 1, unit: 'in' },
  { label: '1.25" × 2.25"', w: 2.25, h: 1.25, unit: 'in' },
  { label: '2" × 3"', w: 3, h: 2, unit: 'in' },
  { label: '2" × 4"', w: 4, h: 2, unit: 'in' },
  { label: '3" × 4"', w: 4, h: 3, unit: 'in' },
  { label: '4" × 6"', w: 6, h: 4, unit: 'in' },
  { label: '32 × 57 mm', w: 57, h: 32, unit: 'mm' },
  { label: '50 × 80 mm', w: 80, h: 50, unit: 'mm' },
]

const FONTS: { label: string; css: string }[] = [
  { label: 'Arial', css: 'Arial, Helvetica, sans-serif' },
  { label: 'Arial Narrow-ish', css: '"Arial Narrow", "Roboto Condensed", Arial, sans-serif' },
  { label: 'Courier (mono)', css: '"Courier New", Courier, monospace' },
  { label: 'Times (serif)', css: '"Times New Roman", Times, serif' },
  { label: 'Impact (heavy)', css: 'Impact, "Arial Black", sans-serif' },
]

const amber = '#d4913d', amberD = '#7c4a0d', amberL = '#fffaf2', border = '#f1dcb8'
const LS_KEY = 'qd_tag_printers'

const toIn = (v: number, u: Unit) => (u === 'in' ? v : v / 25.4)

// Builds the label's inner HTML box. `inner` is always laid out as w×h (or h×w when rotated 90/270)
function labelBoxStyle(c: PrinterConfig): { outerW: number; outerH: number; inner: React.CSSProperties } {
  const w = toIn(c.width, c.unit), h = toIn(c.height, c.unit)
  const swap = c.rotation === 90 || c.rotation === 270
  const iw = swap ? h : w, ih = swap ? w : h
  let transform = ''
  let origin = 'top left'
  if (c.rotation === 90) transform = `translateX(${w}in) rotate(90deg)`
  if (c.rotation === 270) transform = `translateY(${h}in) rotate(-90deg)`
  if (c.rotation === 180) { transform = 'rotate(180deg)'; origin = 'center' }
  return {
    outerW: w, outerH: h,
    inner: { position: 'absolute', left: 0, top: 0, width: `${iw}in`, height: `${ih}in`, transform, transformOrigin: origin },
  }
}

function textStyle(c: PrinterConfig, pt: number): React.CSSProperties {
  const m = toIn(c.margin, c.unit)
  return {
    boxSizing: 'border-box', width: '100%', height: '100%', padding: `${m}in`, overflow: 'hidden',
    display: 'flex', flexDirection: 'column',
    justifyContent: c.valign === 'top' ? 'flex-start' : c.valign === 'bottom' ? 'flex-end' : 'center',
    textAlign: c.align, fontFamily: c.fontFamily, fontWeight: c.bold ? 800 : 400,
    fontSize: `${pt}pt`, lineHeight: c.lineHeight, color: '#000', wordBreak: 'break-word', whiteSpace: 'pre-wrap',
  }
}

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export default function TagsPage() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [text, setText] = useState('')
  const [copies, setCopies] = useState(1)
  const [cfg, setCfg] = useState<PrinterConfig>(DEFAULT_CONFIG)
  const [printers, setPrinters] = useState<Printer[]>([])
  const [activeId, setActiveId] = useState<string>('')
  const [nameInput, setNameInput] = useState('')
  const [setupMissing, setSetupMissing] = useState(false)
  const [showSetup, setShowSetup] = useState(false)   // printer setup stays hidden once a printer exists
  const [zoom, setZoom] = useState(0)            // 0 = fit to screen
  const [fitPt, setFitPt] = useState(DEFAULT_CONFIG.fontSize)
  const [overflow, setOverflow] = useState(false)
  const [toast, setToast] = useState<{ msg: string; err: boolean } | null>(null)
  const [previewW, setPreviewW] = useState(340)
  const [winH, setWinH] = useState(800)
  const [viewRot, setViewRot] = useState<Rotation>(0)   // view-only: turns the preview, never the print
  const previewWrap = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const editRef = useRef<HTMLDivElement>(null)

  const flash = (msg: string, err = false) => { setToast({ msg, err }); setTimeout(() => setToast(null), 3000) }
  const set = <K extends keyof PrinterConfig>(k: K, v: PrinterConfig[K]) => setCfg(prev => ({ ...prev, [k]: v }))

  // ── Load printers (Supabase, falling back to this device) ──────────────────
  useEffect(() => {
    const u = getSession()
    if (!u) { router.push('/'); return }
    setUser(u)
    loadPrinters(u)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router])

  function readLocal(userid: string): Printer[] {
    try { return (JSON.parse(localStorage.getItem(`${LS_KEY}_${userid}`) || '[]') as Printer[]).map(p => ({ ...p, local: true })) } catch { return [] }
  }
  function writeLocal(userid: string, list: Printer[]) {
    try { localStorage.setItem(`${LS_KEY}_${userid}`, JSON.stringify(list.filter(p => p.local))) } catch {}
  }

  async function loadPrinters(u: User) {
    const { data, error } = await supabase.from('tag_printers').select('id, name, config').eq('userid', u.userid).order('created_at')
    let list: Printer[] = []
    if (error) setSetupMissing(/tag_printers|relation|does not exist/i.test(error.message))
    else list = (data ?? []).map(r => ({ id: r.id, name: r.name, config: { ...DEFAULT_CONFIG, ...(r.config as PrinterConfig) } }))
    list = [...list, ...readLocal(u.userid)]
    setPrinters(list)
    const last = localStorage.getItem(`${LS_KEY}_last_${u.userid}`)
    const pick = list.find(p => p.id === last) ?? list[0]
    if (pick) selectPrinter(pick, u)
    setShowSetup(list.length === 0)
  }

  function selectPrinter(p: Printer, u: User | null = user) {
    setActiveId(p.id); setCfg({ ...DEFAULT_CONFIG, ...p.config, rotation: p.config.rotation === 180 ? 0 : p.config.rotation }); setNameInput(p.name)
    if (u) try { localStorage.setItem(`${LS_KEY}_last_${u.userid}`, p.id) } catch {}
  }

  async function savePrinter(asNew: boolean) {
    if (!user) return
    const name = nameInput.trim()
    if (!name) { flash('Give this printer a name first', true); return }
    const existing = printers.find(p => p.id === activeId)
    if (!asNew && existing) {
      if (existing.local) {
        const next = printers.map(p => p.id === existing.id ? { ...p, name, config: cfg } : p)
        setPrinters(next); writeLocal(user.userid, next); flash('✅ Printer updated (this device)'); setShowSetup(false)
      } else {
        const { error } = await supabase.from('tag_printers').update({ name, config: cfg }).eq('id', existing.id)
        if (error) { flash('❌ ' + error.message, true); return }
        setPrinters(prev => prev.map(p => p.id === existing.id ? { ...p, name, config: cfg } : p)); flash('✅ Printer updated'); setShowSetup(false)
      }
      return
    }
    const { data, error } = await supabase.from('tag_printers').insert({ userid: user.userid, name, config: cfg }).select('id').single()
    if (error || !data) {
      // table not set up yet — keep it on this device so the module still works
      const local: Printer = { id: 'local_' + Date.now(), name, config: cfg, local: true }
      const next = [...printers, local]
      setPrinters(next); writeLocal(user.userid, next); setActiveId(local.id)
      setSetupMissing(true); setShowSetup(false); flash('💾 Saved on this device only — run the setup SQL to sync it to your account')
      return
    }
    const created: Printer = { id: data.id, name, config: cfg }
    setPrinters(prev => [...prev, created]); setActiveId(created.id); setShowSetup(false); flash('✅ Printer saved')
    try { localStorage.setItem(`${LS_KEY}_last_${user.userid}`, created.id) } catch {}
  }

  async function deletePrinter() {
    if (!user) return
    const p = printers.find(x => x.id === activeId)
    if (!p || !confirm(`Delete printer "${p.name}"?`)) return
    if (!p.local) {
      const { error } = await supabase.from('tag_printers').delete().eq('id', p.id)
      if (error) { flash('❌ ' + error.message, true); return }
    }
    const next = printers.filter(x => x.id !== p.id)
    setPrinters(next); writeLocal(user.userid, next); setActiveId(''); setNameInput(''); flash('🗑 Deleted')
    if (next.length === 0) setShowSetup(true)
  }

  // ── Auto-fit: shrink text until it fits the label ──────────────────────────
  const trimmed = text.replace(/\s+$/, '')
  useEffect(() => {
    const el = measureRef.current
    if (!el) return
    let pt = cfg.fontSize
    if (cfg.autoFit && trimmed) {
      const inner = el.firstElementChild as HTMLElement
      const fits = () => inner.scrollHeight <= inner.clientHeight + 1 && inner.scrollWidth <= inner.clientWidth + 1
      inner.style.fontSize = `${pt}pt`
      while (pt > 3 && !fits()) { pt -= 0.5; inner.style.fontSize = `${pt}pt` }
    } else if (trimmed) {
      const inner = el.firstElementChild as HTMLElement
      inner.style.fontSize = `${pt}pt`
    }
    setFitPt(pt)
    const inner = el.firstElementChild as HTMLElement
    setOverflow(!!trimmed && (inner.scrollHeight > inner.clientHeight + 1 || inner.scrollWidth > inner.clientWidth + 1))
  }, [trimmed, cfg])

  // When the print direction changes, turn the preview so the text reads upright (view only)
  useEffect(() => { setViewRot(((360 - cfg.rotation) % 360) as Rotation) }, [cfg.rotation])

  // keep the on-preview editor in sync when the text is changed from elsewhere (e.g. cleared)
  useEffect(() => {
    const el = editRef.current
    if (el && el.innerText.replace(/\n$/, '') !== text) el.innerText = text
  }, [text])

  // preview scale
  useEffect(() => {
    function measure() { if (previewWrap.current) setPreviewW(previewWrap.current.clientWidth); setWinH(window.innerHeight) }
    measure(); window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure)
  }, [])

  const box = useMemo(() => labelBoxStyle(cfg), [cfg])
  const labelPxW = box.outerW * 96, labelPxH = box.outerH * 96
  const viewSwap = viewRot === 90 || viewRot === 270
  const dispW = viewSwap ? labelPxH : labelPxW, dispH = viewSwap ? labelPxW : labelPxH
  const maxPreviewH = previewW < 560 ? 340 : Math.max(340, winH * 0.62)
  const autoZoom = Math.min(5, Math.max(0.2, Math.min((previewW - 24) / dispW, maxPreviewH / dispH)))
  const z = zoom || autoZoom

  // inner box un-rotated dimensions for the off-screen measurer
  const swap = cfg.rotation === 90 || cfg.rotation === 270
  const measureStyle: React.CSSProperties = {
    position: 'absolute', left: -99999, top: 0, visibility: 'hidden', pointerEvents: 'none',
    width: `${swap ? box.outerH : box.outerW}in`, height: `${swap ? box.outerW : box.outerH}in`,
  }

  function print() {
    if (!trimmed) { flash('Type something to print', true); return }
    if (overflow) { flash('⚠️ Text is bigger than the label — turn on Auto-fit or lower the size', true); return }
    const b = labelBoxStyle(cfg)
    const innerCss = `position:absolute;left:0;top:0;width:${(b.inner.width as string)};height:${(b.inner.height as string)};` +
      (b.inner.transform ? `transform:${b.inner.transform};` : '') + `transform-origin:${b.inner.transformOrigin};`
    const ts = textStyle(cfg, fitPt)
    const textCss = `box-sizing:border-box;width:100%;height:100%;padding:${toIn(cfg.margin, cfg.unit)}in;overflow:hidden;display:flex;flex-direction:column;` +
      `justify-content:${ts.justifyContent};text-align:${cfg.align};font-family:${cfg.fontFamily.replace(/"/g, "'")};font-weight:${cfg.bold ? 800 : 400};` +
      `font-size:${fitPt}pt;line-height:${cfg.lineHeight};color:#000;word-break:break-word;white-space:pre-wrap;`
    const one = `<div class="tag"><div style="${innerCss}"><div style="${textCss}">${esc(trimmed)}</div></div></div>`
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Tags</title><style>
      @page { size: ${b.outerW}in ${b.outerH}in; margin: 0 }
      html, body { margin: 0; padding: 0; background: #fff }
      .tag { position: relative; width: ${b.outerW}in; height: ${b.outerH}in; overflow: hidden; page-break-after: always; break-after: page }
      .tag:last-child { page-break-after: auto; break-after: auto }
    </style></head><body>${Array.from({ length: Math.max(1, Math.min(500, copies)) }, () => one).join('')}</body></html>`
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    document.body.appendChild(frame)
    const doc = frame.contentDocument!
    doc.open(); doc.write(html); doc.close()
    setTimeout(() => {
      frame.contentWindow?.focus(); frame.contentWindow?.print()
      setTimeout(() => frame.remove(), 60000)
    }, 250)
  }

  if (!user) return null

  const card: React.CSSProperties = { background: '#fff', border: `1.5px solid ${border}`, borderRadius: 14, padding: 14, marginBottom: 12 }
  const lab: React.CSSProperties = { fontSize: 11, fontWeight: 800, color: amberD, marginBottom: 4, display: 'block' }
  const ctl: React.CSSProperties = { width: '100%', padding: '7px 9px', border: `1.5px solid ${border}`, borderRadius: 8, fontSize: 14, background: '#fff', boxSizing: 'border-box' }
  const chip = (on: boolean): React.CSSProperties => ({ padding: '6px 11px', borderRadius: 999, fontSize: 12, fontWeight: 800, cursor: 'pointer', border: `1.5px solid ${on ? amber : '#e5e7eb'}`, background: on ? '#fdecc8' : '#fff', color: on ? amberD : '#9ca3af' })

  return (
    <div style={{ minHeight: '100vh', background: amberL, fontFamily: 'Inter, sans-serif' }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 100, background: amber, color: '#fff', padding: '10px 14px', paddingTop: 'calc(10px + env(safe-area-inset-top))', display: 'flex', alignItems: 'center', gap: 10 }}>
        <button onClick={() => router.push('/selector')} style={{ background: 'rgba(255,255,255,0.22)', border: 'none', color: '#fff', borderRadius: 6, padding: '5px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>← Home</button>
        <span style={{ fontSize: 17, fontWeight: 900, letterSpacing: '0.06em' }}>🏷 TAGS</span>
        <button onClick={print} style={{ marginLeft: 'auto', background: '#fff', color: amberD, border: 'none', borderRadius: 8, padding: '8px 18px', fontWeight: 900, fontSize: 14, cursor: 'pointer' }}>🖨 Print{copies > 1 ? ` ×${copies}` : ''}</button>
      </div>

      <style>{`
        .tg-layout { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 14px; max-width: 1400px; margin: 0 auto; padding: 14px; align-items: start; }
        .tg-preview { position: sticky; top: 64px; }
        @media (max-width: 800px) { .tg-layout { grid-template-columns: 1fr; padding: 10px; } .tg-preview { position: static; order: -1; } }
        .tg-layout select, .tg-layout input, .tg-layout textarea { width: auto; }
        .tg-edit:empty::before { content: attr(data-ph); color: #cbd5e1; font-weight: 400; }
      `}</style>

      <div className="tg-layout">
        {/* ── Left: live preview (bigger) ── */}
        <div className="tg-preview">
          <div style={card}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8, gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 900, color: amberD }}>👀 Preview</span>
              <span style={{ fontSize: 11, color: '#9ca3af' }}>{cfg.width} × {cfg.height} {cfg.unit}{cfg.rotation ? ` · rotated ${cfg.rotation}°` : ''}</span>
              <span style={{ marginLeft: 'auto', fontSize: 11, color: '#6b7280' }}>{trimmed ? `${Math.round(fitPt * 10) / 10} pt` : ''}</span>
            </div>
            <div ref={previewWrap} style={{ background: '#e5e7eb', borderRadius: 10, padding: 12, display: 'flex', justifyContent: 'center', overflow: 'auto' }}>
              <div style={{ position: 'relative', width: dispW * z, height: dispH * z, flexShrink: 0 }}>
                <div style={{ position: 'absolute', left: (dispW * z - labelPxW * z) / 2, top: (dispH * z - labelPxH * z) / 2, width: labelPxW * z, height: labelPxH * z, transform: `rotate(${viewRot}deg)`, boxShadow: '0 2px 10px rgba(0,0,0,0.25)' }}>
                  <div style={{ position: 'relative', width: `${box.outerW}in`, height: `${box.outerH}in`, background: '#fff', overflow: 'hidden', transform: `scale(${z})`, transformOrigin: 'top left', outline: overflow ? '3px solid #dc2626' : 'none', borderRadius: 4 }}>
                    <div style={box.inner}>
                      <div style={{ ...textStyle(cfg, fitPt), cursor: 'text' }} onClick={() => editRef.current?.focus()}>
                        <div ref={editRef} className="tg-edit" contentEditable suppressContentEditableWarning spellCheck={false} data-ph="Type your tag here"
                          onInput={e => { const t = (e.currentTarget as HTMLDivElement).innerText; setText(t === '\n' ? '' : t.replace(/\n$/, '')) }}
                          style={{ outline: 'none', width: '100%', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            {overflow && <div style={{ marginTop: 8, fontSize: 12, fontWeight: 800, color: '#dc2626' }}>⚠️ Text doesn&apos;t fit — it would be cut off. Turn on Auto-fit or lower the size.</div>}
            <div style={{ display: 'flex', gap: 6, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, color: '#6b7280', fontWeight: 700 }}>Zoom</span>
              <button onClick={() => setZoom(0)} style={chip(zoom === 0)}>Fit</button>
              {[1, 1.5, 2].map(x => <button key={x} onClick={() => setZoom(x)} style={chip(zoom === x)}>{x}×</button>)}
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, color: '#6b7280', fontWeight: 700 }}>View only</span>
              <button onClick={() => setViewRot(((viewRot + 90) % 360) as Rotation)} style={chip(viewRot !== 0)}>🔄 Turn preview</button>
              {(cfg.rotation === 90 || cfg.rotation === 270) && <button onClick={() => setViewRot(((360 - cfg.rotation) % 360) as Rotation)} style={chip(viewRot === (360 - cfg.rotation) % 360)}>👓 Read upright</button>}
              {viewRot !== 0 && <button onClick={() => setViewRot(0)} style={chip(false)}>Reset</button>}
            </div>
            {viewRot !== 0 && <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 6 }}>Only the preview is turned — the printed tag isn&apos;t affected.</div>}
          </div>

          <div style={card}>
            <label style={lab}>What should the tag say? <span style={{ fontWeight: 600, color: '#9ca3af' }}>(or just type on the preview)</span></label>
            <textarea value={text} onChange={e => setText(e.target.value)} rows={5} placeholder={'Type here — each line prints on its own line'}
              style={{ ...ctl, width: '100%', fontSize: 16, resize: 'vertical', fontFamily: 'inherit' }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ ...lab, marginBottom: 0 }}>Text size</label>
              <button onClick={() => set('fontSize', Math.max(4, Math.round((cfg.fontSize - 1) * 10) / 10))} style={{ ...chip(false), padding: '4px 13px', fontSize: 16 }}>−</button>
              <input type="number" min={4} max={200} value={cfg.fontSize} onChange={e => set('fontSize', parseFloat(e.target.value) || 12)} style={{ ...ctl, width: 66, textAlign: 'center' }} />
              <button onClick={() => set('fontSize', Math.min(200, Math.round((cfg.fontSize + 1) * 10) / 10))} style={{ ...chip(false), padding: '4px 13px', fontSize: 16 }}>+</button>
              <span style={{ fontSize: 11, color: '#9ca3af' }}>pt</span>
              <button onClick={() => set('autoFit', !cfg.autoFit)} style={chip(cfg.autoFit)}>{cfg.autoFit ? '✓ ' : ''}Auto-fit</button>
            </div>
            <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>{cfg.autoFit ? 'Auto-fit shrinks the text to fit — this is the biggest it will go.' : 'Fixed size — the preview turns red if it won\'t fit.'}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ ...lab, marginBottom: 0 }}>Line spacing</label>
              <button onClick={() => set('lineHeight', Math.max(0.7, Math.round((cfg.lineHeight - 0.05) * 100) / 100))} style={{ ...chip(false), padding: '4px 13px', fontSize: 16 }}>−</button>
              <input type="number" step="0.05" min={0.7} max={3} value={cfg.lineHeight} onChange={e => set('lineHeight', parseFloat(e.target.value) || 1.1)} style={{ ...ctl, width: 66, textAlign: 'center' }} />
              <button onClick={() => set('lineHeight', Math.min(3, Math.round((cfg.lineHeight + 0.05) * 100) / 100))} style={{ ...chip(false), padding: '4px 13px', fontSize: 16 }}>+</button>
              <span style={{ fontSize: 11, color: '#9ca3af' }}>tighter ↔ looser</span>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 10, alignItems: 'center' }}>
              <label style={{ ...lab, marginBottom: 0 }}>Copies</label>
              <input type="number" min={1} max={500} value={copies} onChange={e => setCopies(Math.max(1, parseInt(e.target.value) || 1))} style={{ ...ctl, width: 80 }} />
            </div>
          </div>

          <div style={{ ...card, fontSize: 12, color: '#6b7280', lineHeight: 1.5 }}>
            <b style={{ color: amberD }}>Printing tips</b>
            <div>In the print window pick your label printer, set paper size to match the label, margins to <b>None</b>, and scale to <b>100%</b>. The preview is shown at true proportions of the label.</div>
          </div>
        </div>
        {/* ── Right: controls ── */}
        <div>
          {setupMissing && (
            <div style={{ background: '#fef3c7', border: '1.5px solid #fcd34d', borderRadius: 12, padding: 12, marginBottom: 12, fontSize: 12, color: '#78350f' }}>
              <b>Optional setup:</b> to keep your printers on your account (and on every device), run this once in Supabase. Until then they save on this device only.
              <pre style={{ background: '#fff', padding: 8, borderRadius: 6, overflowX: 'auto', marginTop: 6, fontSize: 11 }}>{`create table if not exists tag_printers (
  id uuid primary key default gen_random_uuid(),
  userid text not null,
  name text not null,
  config jsonb not null default '{}',
  created_at timestamptz default now()
);
alter table tag_printers enable row level security;
create policy "tag_printers all" on tag_printers for all using (true) with check (true);`}</pre>
            </div>
          )}

          <div style={card}>
            <label style={lab}>↻ Print direction — flip the text sideways</label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {([[0, 'Normal'], [90, 'Sideways ↻'], [270, 'Sideways ↺']] as [Rotation, string][]).map(([r, l]) => (
                <button key={r} onClick={() => set('rotation', r)} style={chip(cfg.rotation === r)}>{l}</button>
              ))}
            </div>
            <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 6 }}>Changes just this print. To make a printer always print sideways, open ⚙️ Setup and tap Update.</div>
          </div>

          <div style={card}>
            <label style={lab}>🖨 Printing on</label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {printers.length === 0 && <span style={{ fontSize: 12, color: '#9ca3af' }}>No printer saved yet — finish the setup below.</span>}
              {printers.map(p => (
                <button key={p.id} onClick={() => { selectPrinter(p); setShowSetup(false) }} style={chip(p.id === activeId)}>{p.name}{p.local ? ' 💾' : ''}</button>
              ))}
            </div>
            {!showSetup && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {activeId && <button onClick={() => setShowSetup(true)} style={{ background: '#fff', color: amberD, border: `1.5px solid ${border}`, borderRadius: 8, padding: '6px 11px', fontWeight: 800, fontSize: 12, cursor: 'pointer' }}>⚙️ Edit this printer</button>}
                <button onClick={() => { setActiveId(''); setNameInput(''); setCfg(DEFAULT_CONFIG); setShowSetup(true) }}
                  style={{ background: '#fdecc8', color: amberD, border: `1.5px dashed ${amber}`, borderRadius: 8, padding: '6px 11px', fontWeight: 800, fontSize: 12, cursor: 'pointer' }}>+ Add new printer</button>
              </div>
            )}
          </div>

          {showSetup && (<>
          <div style={{ ...card, border: `2px solid ${amber}`, background: '#fffdf8' }}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 14, fontWeight: 900, color: amberD }}>⚙️ {activeId ? 'Edit printer' : 'New printer setup'}</span>
              {printers.length > 0 && <button onClick={() => { setShowSetup(false); const cur = printers.find(p => p.id === activeId); if (cur) selectPrinter(cur) }}
                style={{ marginLeft: 'auto', background: 'none', border: 'none', color: '#9ca3af', fontWeight: 800, cursor: 'pointer', fontSize: 12 }}>Close ✕</button>}
            </div>
            <label style={lab}>Name this printer</label>
            <input value={nameInput} onChange={e => setNameInput(e.target.value)} placeholder="e.g. Zebra back room 2×1" style={{ ...ctl, marginBottom: 8 }} />
            <div style={{ fontSize: 11, color: '#9ca3af', marginBottom: 10 }}>Set the label size and text style below, then save. After that this section tucks away.</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {activeId && <button onClick={() => savePrinter(false)} style={{ background: amber, color: '#fff', border: 'none', borderRadius: 8, padding: '8px 14px', fontWeight: 900, cursor: 'pointer' }}>Save changes</button>}
              <button onClick={() => savePrinter(true)} style={activeId ? { background: '#fdecc8', color: amberD, border: `1.5px solid ${amber}`, borderRadius: 8, padding: '8px 12px', fontWeight: 800, cursor: 'pointer' } : { background: amber, color: '#fff', border: 'none', borderRadius: 8, padding: '8px 14px', fontWeight: 900, cursor: 'pointer' }}>{activeId ? 'Save as new printer' : 'Save printer'}</button>
              {activeId && <button onClick={deletePrinter} style={{ background: '#fee2e2', color: '#b91c1c', border: 'none', borderRadius: 8, padding: '8px 10px', fontWeight: 800, cursor: 'pointer' }}>🗑 Delete</button>}
            </div>
          </div>

          <div style={card}>
            <label style={lab}>Label size</label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {PRESETS.map(p => <button key={p.label} onClick={() => setCfg(c => ({ ...c, width: p.w, height: p.h, unit: p.unit, margin: p.unit === 'mm' ? 2 : 0.08 }))} style={chip(cfg.width === p.w && cfg.height === p.h && cfg.unit === p.unit)}>{p.label}</button>)}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 90px', gap: 8 }}>
              <div><label style={lab}>Width</label><input type="number" step="0.05" value={cfg.width} onChange={e => set('width', parseFloat(e.target.value) || 0.5)} style={ctl} /></div>
              <div><label style={lab}>Height</label><input type="number" step="0.05" value={cfg.height} onChange={e => set('height', parseFloat(e.target.value) || 0.5)} style={ctl} /></div>
              <div><label style={lab}>Unit</label>
                <select value={cfg.unit} onChange={e => {
                  const u = e.target.value as Unit
                  if (u === cfg.unit) return
                  const f = u === 'mm' ? 25.4 : 1 / 25.4
                  setCfg(c => ({ ...c, unit: u, width: Math.round(c.width * f * 100) / 100, height: Math.round(c.height * f * 100) / 100, margin: Math.round(c.margin * f * 100) / 100 }))
                }} style={ctl}><option value="in">inches</option><option value="mm">mm</option></select>
              </div>
            </div>
          </div>

          <div style={card}>
            <label style={lab}>Text style</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
              <div><label style={lab}>Font</label>
                <select value={cfg.fontFamily} onChange={e => set('fontFamily', e.target.value)} style={ctl}>{FONTS.map(f => <option key={f.label} value={f.css}>{f.label}</option>)}</select></div>
              <div><label style={lab}>{cfg.autoFit ? 'Biggest size (pt)' : 'Size (pt)'}</label>
                <input type="number" min={4} max={200} value={cfg.fontSize} onChange={e => set('fontSize', parseFloat(e.target.value) || 12)} style={ctl} /></div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              <button onClick={() => set('autoFit', !cfg.autoFit)} style={chip(cfg.autoFit)}>{cfg.autoFit ? '✓ ' : ''}Auto-fit to label</button>
              <button onClick={() => set('bold', !cfg.bold)} style={chip(cfg.bold)}>{cfg.bold ? '✓ ' : ''}Bold</button>
            </div>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <div><label style={lab}>Across</label>
                <div style={{ display: 'flex', gap: 5 }}>{(['left', 'center', 'right'] as Align[]).map(a => <button key={a} onClick={() => set('align', a)} style={chip(cfg.align === a)}>{a}</button>)}</div></div>
              <div><label style={lab}>Up / down</label>
                <div style={{ display: 'flex', gap: 5 }}>{(['top', 'middle', 'bottom'] as VAlign[]).map(a => <button key={a} onClick={() => set('valign', a)} style={chip(cfg.valign === a)}>{a}</button>)}</div></div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
              <div><label style={lab}>Margin ({cfg.unit})</label><input type="number" step="0.01" min={0} value={cfg.margin} onChange={e => set('margin', parseFloat(e.target.value) || 0)} style={ctl} /></div>
              <div><label style={lab}>Line spacing</label><input type="number" step="0.05" min={0.8} max={2} value={cfg.lineHeight} onChange={e => set('lineHeight', parseFloat(e.target.value) || 1.1)} style={ctl} /></div>
            </div>
          </div>
          </>)}
        </div>

      </div>

      {/* hidden measurer used by auto-fit */}
      <div ref={measureRef} style={measureStyle} aria-hidden>
        <div style={textStyle(cfg, cfg.fontSize)}>{trimmed}</div>
      </div>

      {toast && <div style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', background: toast.err ? '#b91c1c' : '#065f46', color: '#fff', padding: '10px 18px', borderRadius: 9, fontSize: 13, fontWeight: 700, zIndex: 2000, maxWidth: '90vw' }}>{toast.msg}</div>}
    </div>
  )
}
