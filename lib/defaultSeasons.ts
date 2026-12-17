import { supabase } from '@/lib/supabase'

// Which season each module opens on. Edited in Settings → Default Seasons.
export const SEASON_MODULES = [
  { id: 'season_book', label: 'Season Book' },
  { id: 'edit_sheet',  label: 'Edit Sheet' },
  { id: 'error_forms', label: 'Error Forms' },
  { id: 'show_orders', label: 'Show Orders' },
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
