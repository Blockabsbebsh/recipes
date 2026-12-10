import { supabase } from './supabase'

const TABLES = ['recipes', 'recipe_ingredients', 'recipe_tags', 'tags', 'roster_entries', 'shopping_queue', 'ingredients']

/**
 * Calls `onChange` whenever anything in the household changes, from either
 * phone. Returns the unsubscribe.
 *
 * On hosted Supabase that is a Realtime channel. On the home server
 * (VITE_LIVE=sse, see selfhost/README.md) it is a plain Server-Sent Events
 * stream from selfhost/live/server.ts, which carries no data, only "something
 * changed": the caller reloads either way. The stream needs the current access
 * token, which expires, so every reconnect asks for a fresh one; and a
 * reconnect also counts as a change, because events sent while the phone was
 * asleep are gone.
 */
export function watchHousehold(householdId: string, onChange: () => void): () => void {
  if (import.meta.env.VITE_LIVE === 'sse') return watchStream(householdId, onChange)

  const channel = supabase.channel(`household:${householdId}`)
  TABLES.forEach((table) => {
    channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `household_id=eq.${householdId}` }, onChange)
  })
  channel.subscribe()
  return () => void supabase.removeChannel(channel)
}

function watchStream(householdId: string, onChange: () => void): () => void {
  let source: EventSource | null = null
  let retry: number | undefined
  let stopped = false
  let first = true

  async function connect() {
    if (stopped) return
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (stopped) return
    if (!token) {
      retry = window.setTimeout(connect, 5000)
      return
    }
    const url = `/live/v1?household=${encodeURIComponent(householdId)}&token=${encodeURIComponent(token)}`
    source = new EventSource(url)
    source.addEventListener('change', onChange)
    source.addEventListener('ready', () => {
      // The initial load covers the first connection; later ones catch up.
      if (!first) onChange()
      first = false
    })
    // The browser's own retry would reuse the old token, so take over.
    source.onerror = () => {
      source?.close()
      source = null
      window.clearTimeout(retry)
      retry = window.setTimeout(connect, 3000)
    }
  }

  void connect()
  return () => {
    stopped = true
    window.clearTimeout(retry)
    source?.close()
  }
}
