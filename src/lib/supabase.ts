import { createClient } from '@supabase/supabase-js'

// A relative URL ("/") means the API is served from the app's own origin, as
// on the home server (selfhost/README.md).
const projectUrl = new URL(
  import.meta.env.VITE_SUPABASE_URL || 'https://malrgdecuaqtkwnloixa.supabase.co',
  window.location.origin,
).href.replace(/\/$/, '')
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_wzHWvsBVgNH12u2Y_W7lKw_RWRxPhJG'

export const supabase = createClient(projectUrl, publishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})
