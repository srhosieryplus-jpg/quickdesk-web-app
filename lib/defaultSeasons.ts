import { supabase } from '@/lib/supabase'

// Which season each module opens on. Edited in Settings → Default Seasons.
export const SEASON_MODULES = [
  { id: 'season_book', label: 'Season Book', icon: '📒', bg: '#ddd6fe', color: '#5b21b6' },
  { id: 'edit_sheet',  label: 'Edit Sheet',  icon: '✏️', bg: '#fce7f3', color: '#831843' },
  { id: 'error_forms', label: 'Error Forms', icon: '⚠',  bg: '#fecaca', color: '#991b1b' },
  { id: 'show_orders', label: 'Show Orders', icon: '🎪', bg: '#fde2e4', color: '#9d4a5c' },
] as const

export const FALLBACK_SEASON = 'SS27'

export async function loadDefaultSeasons(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.from('app_config').select('value').eq('key', 'default_seasons').maybeSingle()
    return data?.value ? JSON.parse(data.value) : {}
  } catch { return {} }
}

export async function getDefaultSeason(moduleId: string): Promise<string> {
  const all = await loadDefaultSeasons()
  return all[moduleId] || FALLBACK_SEASON
}

// Store IDs that appear as checkboxes in Show Orders (empty/unset = all stores)
export async function loadShowOrderStores(): Promise<string[]> {
  try {
    const { data } = await supabase.from('app_config').select('value').eq('key', 'show_order_stores').maybeSingle()
    return data?.value ? JSON.parse(data.value) : []
  } catch { return [] }
}
