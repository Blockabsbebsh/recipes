// The one small service beside PostgREST and GoTrue. It does two jobs the
// hosted platform did:
//
//   POST /functions/v1/barbora-products  runs supabase/functions/barbora-products
//        unchanged, behind the check the hosted runtime's verify_jwt does.
//   GET  /live/v1?household=<id>&token=<access token>
//        a Server-Sent Events stream: one `change` event whenever that
//        household's data changes (selfhost/db/live.sql), in place of
//        Supabase Realtime. The app reloads on each.
//
// Tokens are HS256, signed with JWT_SECRET by GoTrue.

import postgres from 'npm:postgres@3.4.7'

const secret = Deno.env.get('JWT_SECRET')
const dbUrl = Deno.env.get('DATABASE_URL')
if (!secret || !dbUrl) throw new Error('JWT_SECRET and DATABASE_URL are required')

const key = await crypto.subtle.importKey(
  'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'],
)

function base64url(part: string): Uint8Array {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))
}

type Claims = { sub?: string; role?: string; exp?: number }

/** The claims of a well-formed, correctly signed, unexpired HS256 token issued
 *  to a signed-in user (or the service role); null otherwise. The anon key is
 *  not enough. */
export async function verify(token: string, now = Date.now()): Promise<Claims | null> {
  const parts = token.replace(/^Bearer\s+/i, '').split('.')
  if (parts.length !== 3) return null
  try {
    const head = JSON.parse(new TextDecoder().decode(base64url(parts[0])))
    if (head.alg !== 'HS256') return null
    const ok = await crypto.subtle.verify(
      'HMAC', key, base64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    )
    if (!ok) return null
    const claims = JSON.parse(new TextDecoder().decode(base64url(parts[1]))) as Claims
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) return null
    return claims.role === 'authenticated' || claims.role === 'service_role' ? claims : null
  } catch {
    return null
  }
}

// ---------- the Barbora function ----------

// index.ts calls Deno.serve(handler) when imported; keep the handler instead.
type Handler = (req: Request) => Response | Promise<Response>
let barbora: Handler | null = null
const realServe = Deno.serve.bind(Deno)
// deno-lint-ignore no-explicit-any
;(Deno as any).serve = (handler: Handler) => { barbora = handler }
await import('/repo/supabase/functions/barbora-products/index.ts')
// deno-lint-ignore no-explicit-any
;(Deno as any).serve = realServe
if (!barbora) throw new Error('barbora-products did not register a handler')

// ---------- live updates ----------

const sql = postgres(dbUrl, { max: 2, idle_timeout: 0 })
const listeners = new Map<string, Set<() => void>>()  // household id -> open streams

await sql.listen('household_changes', (household) => {
  for (const ping of listeners.get(household) ?? []) ping()
}, () => {
  // (Re)connected: anything may have changed while the listener was away.
  for (const set of listeners.values()) for (const ping of set) ping()
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_STREAMS = 50  // two people with a few tabs; a ceiling under a bug

function live(url: URL): Response | Promise<Response> {
  return (async () => {
    const household = url.searchParams.get('household') ?? ''
    const claims = await verify(url.searchParams.get('token') ?? '')
    if (!claims?.sub || !UUID.test(household)) return new Response('unauthorised', { status: 401 })
    const [member] = await sql`select 1 from public.household_members
                               where household_id = ${household} and user_id = ${claims.sub}`
    if (!member) return new Response('not a member', { status: 403 })
    let open = 0
    for (const set of listeners.values()) open += set.size
    if (open >= MAX_STREAMS) return new Response('busy', { status: 503 })

    const encoder = new TextEncoder()
    let ping: () => void, beat: number, expire: number
    const stream = new ReadableStream({
      start(controller) {
        const send = (text: string) => {
          try { controller.enqueue(encoder.encode(text)) } catch { close() }
        }
        const close = () => {
          clearInterval(beat); clearTimeout(expire)
          listeners.get(household)?.delete(ping)
          if (listeners.get(household)?.size === 0) listeners.delete(household)
          try { controller.close() } catch { /* already closed */ }
        }
        ping = () => send('event: change\ndata: {}\n\n')
        if (!listeners.has(household)) listeners.set(household, new Set())
        listeners.get(household)!.add(ping)
        send('retry: 5000\nevent: ready\ndata: {}\n\n')
        beat = setInterval(() => send(': keep-alive\n\n'), 25_000)
        // A stream outlives no token: the app reconnects with a fresh one.
        expire = setTimeout(close, Math.max(0, claims.exp! * 1000 - Date.now()))
      },
      cancel() {
        clearInterval(beat); clearTimeout(expire)
        listeners.get(household)?.delete(ping)
        if (listeners.get(household)?.size === 0) listeners.delete(household)
      },
    })
    return new Response(stream, {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
    })
  })()
}

realServe({ hostname: '0.0.0.0', port: 9000 }, async (req) => {
  const url = new URL(req.url)
  if (url.pathname === '/live/v1' && req.method === 'GET') return live(url)
  if (url.pathname === '/functions/v1/barbora-products') {
    // Preflight carries no token, on the hosted runtime too.
    if (req.method !== 'OPTIONS' && !(await verify(req.headers.get('authorization') ?? ''))) {
      return Response.json({ code: 401, message: 'Invalid JWT' }, { status: 401 })
    }
    return barbora!(req)
  }
  if (url.pathname === '/health') return new Response('ok')
  return new Response('not found', { status: 404 })
})
