// Runs supabase/functions/barbora-products/index.ts unchanged, the way the
// hosted Edge Runtime does with verify_jwt on: a request reaches the handler
// only with a valid, unexpired token signed by this server's JWT secret.
//
// index.ts calls Deno.serve() itself when imported, so Deno.serve is wrapped
// before the import: the handler it registers is put behind the check and on
// the port nginx expects.

const secret = Deno.env.get('JWT_SECRET')
if (!secret) throw new Error('JWT_SECRET is not set')

const key = await crypto.subtle.importKey(
  'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'],
)

function base64url(part: string): Uint8Array {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))
}

/** True for a well-formed HS256 token with a good signature that has not expired,
 *  issued to a signed-in user (or the service role). The anon key is not enough. */
export async function authorised(header: string | null, now = Date.now()): Promise<boolean> {
  const token = (header ?? '').replace(/^Bearer\s+/i, '')
  const parts = token.split('.')
  if (parts.length !== 3) return false
  try {
    const head = JSON.parse(new TextDecoder().decode(base64url(parts[0])))
    if (head.alg !== 'HS256') return false
    const ok = await crypto.subtle.verify(
      'HMAC', key, base64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    )
    if (!ok) return false
    const claims = JSON.parse(new TextDecoder().decode(base64url(parts[1])))
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) return false
    return claims.role === 'authenticated' || claims.role === 'service_role'
  } catch {
    return false
  }
}

type Handler = (req: Request) => Response | Promise<Response>
const serve = Deno.serve.bind(Deno)

// deno-lint-ignore no-explicit-any
;(Deno as any).serve = (handler: Handler) =>
  serve({ hostname: '0.0.0.0', port: 9000 }, async (req: Request) => {
    // Preflight carries no token, on the hosted runtime too.
    if (req.method !== 'OPTIONS' && !(await authorised(req.headers.get('authorization')))) {
      return Response.json({ code: 401, message: 'Invalid JWT' }, { status: 401 })
    }
    return handler(req)
  })

await import('/repo/supabase/functions/barbora-products/index.ts')
