import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

// Server-side only — uses service role key to bypass RLS
export async function POST() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) {
    return NextResponse.json({ error: 'Missing env vars' }, { status: 500 })
  }

  const supabase = createClient(url, serviceKey)

  // 1. Sum all payments by ledger_id
  const { data: payments, error: pErr } = await supabase
    .from('season_payments')
    .select('ledger_id, amount')
  if (pErr) return NextResponse.json({ error: pErr.message }, { status: 500 })

  const sums: Record<string, number> = {}
  for (const p of payments ?? []) {
    sums[p.ledger_id] = (sums[p.ledger_id] || 0) + p.amount
  }

  const ids = Object.keys(sums)
  if (ids.length === 0) return NextResponse.json({ fixed: 0, skipped: 0 })

  // 2. Fetch those ledger rows
  const { data: rows, error: rErr } = await supabase
    .from('season_ledger')
    .select('id, deposit, balance_due, initial_total, duties, shipping, cc_fee')
    .in('id', ids)
  if (rErr) return NextResponse.json({ error: rErr.message }, { status: 500 })

  let fixed = 0, skipped = 0
  const fixedRows: { id: string; oldDeposit: number; newDeposit: number }[] = []

  for (const row of rows ?? []) {
    const totalDep = sums[row.id]
    if (Math.abs((row.deposit ?? 0) - totalDep) < 0.01) { skipped++; continue }

    const bal = (row.initial_total ?? 0) - totalDep + (row.duties ?? 0) + (row.shipping ?? 0) + (row.cc_fee ?? 0)
    const { error } = await supabase
      .from('season_ledger')
      .update({ deposit: totalDep, balance_due: bal, updated_at: new Date().toISOString() })
      .eq('id', row.id)

    if (error) {
      console.error('sync-deposits update error for', row.id, error.message)
    } else {
      fixedRows.push({ id: row.id, oldDeposit: row.deposit ?? 0, newDeposit: totalDep })
      fixed++
    }
  }

  return NextResponse.json({ fixed, skipped, fixedRows })
}
