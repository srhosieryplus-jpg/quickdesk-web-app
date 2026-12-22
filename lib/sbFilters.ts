// Season Book — custom filters / columns / sort, saved per user as their "default view".

export interface SbRow {
  id: string
  brand: string
  store: string
  drop_num: number
  units: number | null
  initial_total: number | null
  deposit: number | null
  duties: number | null
  shipping: number | null
  cc_fee: number | null
  balance_due: number | null
  invoice_num: string | null
  order_num: string | null
  is_cancelled: boolean | null
  invoice_file_url: string | null
  invoice_files: { url: string }[] | null
  packing_slips: { url: string }[] | null
}

export type FilterOp = 'has' | 'empty' | 'gt' | 'lt' | 'eq' | 'contains' | 'is'

export interface SbFilter {
  field: string
  op: FilterOp
  value?: string
}

export interface SbView {
  filters: SbFilter[]
  match?: 'all' | 'any'   // all = every filter must match (default), any = at least one
  columns: string[]
  sort: { field: string; dir: 'asc' | 'desc' } | null
}

// Columns people can show/hide (Brand and Store are always shown)
export const SB_COLUMNS: { key: string; label: string }[] = [
  { key: 'log',      label: 'Log #' },
  { key: 'order',    label: 'Order #' },
  { key: 'invoice',  label: 'Invoice #' },
  { key: 'pdf',      label: 'PDF' },
  { key: 'units',    label: 'Units' },
  { key: 'total',    label: 'Total' },
  { key: 'deposits', label: 'Deposits' },
  { key: 'duties',   label: 'Duties' },
  { key: 'shipping', label: 'Shipping' },
  { key: 'cc',       label: 'CC Fee' },
  { key: 'balance',  label: 'Balance Due' },
]

// What everyone sees today
export const DEFAULT_COLUMNS = ['log', 'order', 'pdf', 'units', 'total', 'deposits', 'balance']

export const EMPTY_VIEW: SbView = { filters: [], columns: DEFAULT_COLUMNS, sort: null }

type FieldKind = 'number' | 'text' | 'file' | 'store' | 'drop' | 'status'

export const SB_FIELDS: { key: string; label: string; kind: FieldKind }[] = [
  { key: 'shipping',      label: 'Shipping',      kind: 'number' },
  { key: 'duties',        label: 'Duties',        kind: 'number' },
  { key: 'cc_fee',        label: 'CC Fee',        kind: 'number' },
  { key: 'deposit',       label: 'Deposit',       kind: 'number' },
  { key: 'balance_due',   label: 'Balance Due',   kind: 'number' },
  { key: 'initial_total', label: 'Initial Total', kind: 'number' },
  { key: 'units',         label: 'Units',         kind: 'number' },
  { key: 'invoice_num',   label: 'Invoice #',     kind: 'text' },
  { key: 'order_num',     label: 'Order #',       kind: 'text' },
  { key: 'pdf',           label: 'Invoice PDF',   kind: 'file' },
  { key: 'slip',          label: 'Packing slip',  kind: 'file' },
  { key: 'store',         label: 'Store',         kind: 'store' },
  { key: 'drop_num',      label: 'Log #',         kind: 'drop' },
  { key: 'status',        label: 'Payment status', kind: 'status' },
]

export const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: 'paid',      label: 'Fully paid' },
  { value: 'partial',   label: 'Partly paid' },
  { value: 'unpaid',    label: 'Unpaid (no deposit)' },
  { value: 'blank',     label: 'Blank — awaiting invoice' },
  { value: 'cancelled', label: 'Cancelled' },
]

export function fieldKind(key: string): FieldKind {
  return SB_FIELDS.find(f => f.key === key)?.kind ?? 'number'
}

export function opsFor(kind: FieldKind): { op: FilterOp; label: string }[] {
  switch (kind) {
    case 'number': return [
      { op: 'has', label: 'has a value' }, { op: 'empty', label: 'is empty / $0' },
      { op: 'gt', label: 'is more than' }, { op: 'lt', label: 'is less than' }, { op: 'eq', label: 'equals' },
    ]
    case 'text': return [
      { op: 'has', label: 'is filled in' }, { op: 'empty', label: 'is empty' }, { op: 'contains', label: 'contains' },
    ]
    case 'file': return [{ op: 'has', label: 'is attached' }, { op: 'empty', label: 'is missing' }]
    default: return [{ op: 'is', label: 'is' }]
  }
}

export function defaultFilter(field: string): SbFilter {
  const kind = fieldKind(field)
  const op = opsFor(kind)[0].op
  return { field, op, value: kind === 'status' ? 'unpaid' : '' }
}

const num = (v: number | null | undefined) => (typeof v === 'number' ? v : 0)

function status(r: SbRow): string {
  if (r.is_cancelled) return 'cancelled'
  const total = num(r.initial_total), dep = num(r.deposit), bal = num(r.balance_due)
  if (!r.units && !total && !dep) return 'blank'
  if (total > 0 && bal <= 0.001) return 'paid'
  if (dep > 0 && bal > 0.001) return 'partial'
  return 'unpaid'
}

function matches(r: SbRow, f: SbFilter): boolean {
  const kind = fieldKind(f.field)
  if (kind === 'number') {
    const v = num((r as unknown as Record<string, number | null>)[f.field])
    const n = parseFloat(f.value ?? '')
    switch (f.op) {
      case 'has': return v !== 0
      case 'empty': return v === 0
      case 'gt': return isNaN(n) ? true : v > n
      case 'lt': return isNaN(n) ? true : v < n
      case 'eq': return isNaN(n) ? true : Math.abs(v - n) < 0.005
    }
  }
  if (kind === 'text') {
    const v = ((r as unknown as Record<string, string | null>)[f.field] ?? '').trim()
    if (f.op === 'has') return v !== ''
    if (f.op === 'empty') return v === ''
    return !f.value || v.toLowerCase().includes(f.value.toLowerCase())
  }
  if (kind === 'file') {
    const has = f.field === 'pdf'
      ? !!r.invoice_file_url || (r.invoice_files?.length ?? 0) > 0
      : (r.packing_slips?.length ?? 0) > 0
    return f.op === 'has' ? has : !has
  }
  if (kind === 'store') return !f.value || r.store === f.value
  if (kind === 'drop') return !f.value || String(r.drop_num) === f.value.replace(/\D/g, '')
  if (kind === 'status') return !f.value || status(r) === f.value
  return true
}

export function isViewActive(v: SbView): boolean {
  return v.filters.length > 0 || !!v.sort
}

export function applyView<T extends SbRow>(rows: T[], v: SbView): T[] {
  const anyMode = v.match === 'any'
  let out = v.filters.length
    ? rows.filter(r => anyMode ? v.filters.some(f => matches(r, f)) : v.filters.every(f => matches(r, f)))
    : rows
  if (v.sort) {
    const { field, dir } = v.sort
    const mul = dir === 'asc' ? 1 : -1
    const val = (r: T): number | string => {
      const x = (r as unknown as Record<string, unknown>)[field]
      return typeof x === 'number' ? x : x == null ? '' : String(x).toLowerCase()
    }
    out = [...out].sort((a, b) => {
      const x = val(a), y = val(b)
      return (x < y ? -1 : x > y ? 1 : 0) * mul
    })
  }
  return out
}

export function summarize(rows: SbRow[]) {
  const live = rows.filter(r => !r.is_cancelled)
  const sum = (k: 'units' | 'initial_total' | 'deposit' | 'duties' | 'shipping' | 'cc_fee' | 'balance_due') =>
    live.reduce((s, r) => s + num(r[k]), 0)
  return {
    count: rows.length,
    units: sum('units'), total: sum('initial_total'), deposit: sum('deposit'),
    duties: sum('duties'), shipping: sum('shipping'), cc: sum('cc_fee'), balance: sum('balance_due'),
  }
}

export function sanitizeView(raw: unknown): SbView {
  const v = (raw ?? {}) as Partial<SbView>
  const valid = new Set(SB_COLUMNS.map(c => c.key))
  const cols = Array.isArray(v.columns) ? v.columns.filter(c => valid.has(c)) : DEFAULT_COLUMNS
  return {
    filters: Array.isArray(v.filters) ? v.filters.filter(f => f && SB_FIELDS.some(x => x.key === f.field)) : [],
    match: v.match === 'any' ? 'any' : 'all',
    columns: cols.length ? cols : DEFAULT_COLUMNS,
    sort: v.sort && v.sort.field ? v.sort : null,
  }
}
