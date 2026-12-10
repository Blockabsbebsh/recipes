// End-to-end check of the self-hosted stack through the gateway, with the
// app's own client library: accounts, sign-up refused, household create and
// join, row security between households, a transactional RPC, a live update
// reaching the other member, and the Barbora function behind its token check.
// Makes three throwaway accounts and deletes them (and their data) at the end.
//
// Run by scripts/smoke.sh, inside the compose network.

import { createClient } from '@supabase/supabase-js'

const { GATEWAY = 'http://gateway:8080', AUTH = 'http://auth:9999', ANON_KEY, SERVICE_ROLE_KEY } = process.env
const stamp = Date.now()
const made = []
let failures = 0
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures++
}
const client = () => createClient(GATEWAY, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

async function admin(path, method, body) {
  const res = await fetch(`${AUTH}/admin/${path}`, {
    method,
    headers: { authorization: `Bearer ${SERVICE_ROLE_KEY}`, apikey: SERVICE_ROLE_KEY, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`admin ${path}: ${res.status} ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

async function user(name) {
  const email = `smoke-${name}-${stamp}@example.invalid`
  const password = `pw-${stamp}-${name}`
  const created = await admin('users', 'POST', { email, password, email_confirm: true })
  made.push(created.id)
  const c = client()
  const { data, error } = await c.auth.signInWithPassword({ email, password })
  if (error) throw error
  return { c, id: data.user.id, token: data.session.access_token }
}

try {
  const signup = await client().auth.signUp({ email: `smoke-signup-${stamp}@example.invalid`, password: 'whatever-123456' })
  check(!!signup.error, 'sign-up is refused')

  const blocked = await fetch(`${GATEWAY}/auth/v1/admin/users`, { headers: { apikey: SERVICE_ROLE_KEY, authorization: `Bearer ${SERVICE_ROLE_KEY}` } })
  check(blocked.status === 403, 'admin API is not reachable through the gateway')

  const a = await user('a'), b = await user('b'), outsider = await user('c')
  check(true, 'accounts sign in with a password')

  const { data: home, error: homeError } = await a.c.from('households').insert({ name: 'Smoke', owner_id: a.id })
    .select('id, invite_code').single()
  check(!homeError && !!home?.invite_code, `household created with an invite code${homeError ? `: ${homeError.message}` : ''}`)
  const { error: memberError } = await a.c.from('household_members').insert({ household_id: home.id, user_id: a.id, display_name: 'A' })
  check(!memberError, `owner joins as a member${memberError ? `: ${memberError.message}` : ''}`)

  const { data: joined, error: joinError } = await b.c.rpc('join_household', { p_invite_code: home.invite_code, p_display_name: 'B' })
  check(!joinError && !!joined, `second account joins by invite code${joinError ? `: ${joinError.message}` : ''}`)

  // B listens the way useHouseholdData does, then A writes.
  const heard = new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 15000)
    b.c.realtime.setAuth(b.token)
    b.c.channel(`household:${home.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recipes', filter: `household_id=eq.${home.id}` },
        () => { clearTimeout(timer); resolve(true) })
      // Realtime confirms the database side separately, once it is listening.
      .on('system', {}, (msg) => {
        if (msg.extension === 'postgres_changes') {
          if (msg.status === 'ok') void write()
          else console.log('realtime:', JSON.stringify(msg))
        }
      })
      .subscribe((status, err) => status !== 'SUBSCRIBED' && console.log('realtime:', status, err?.message ?? ''))
  })
  async function write() {
    const { error } = await a.c.rpc('save_recipe', {
      p_household_id: home.id, p_recipe_id: null, p_expected_updated_at: null, p_title: 'Cepelinai',
      p_notes: null, p_source_url: null, p_ingredient_names: ['bulvės', 'mėsa'], p_tag_names: [], p_add_to_queue: true,
    })
    check(!error, `save_recipe RPC${error ? `: ${error.message}` : ''}`)
  }
  check(await heard, 'the other member hears the change live')

  const { data: seen } = await b.c.from('recipes').select('title, recipe_ingredients(item)').eq('household_id', home.id)
  check(seen?.length === 1 && seen[0].recipe_ingredients.length === 2, 'the other member reads the recipe and its ingredients')
  const { data: hidden } = await outsider.c.from('recipes').select('id')
  check(Array.isArray(hidden) && hidden.length === 0, 'an account outside the household sees nothing')

  const fn = (token) => fetch(`${GATEWAY}/functions/v1/barbora-products`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, apikey: ANON_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'pienas', limit: 2 }),
  })
  check((await fn(ANON_KEY)).status === 401, 'Barbora function refuses the anon key')
  const priced = await fn(a.token)
  const body = await priced.json()
  check(priced.status === 200 && Array.isArray(body.results), `Barbora function answers a signed-in user (${body.results?.length ?? 0} matches)`)

  await b.c.removeAllChannels()
} catch (error) {
  check(false, String(error?.stack ?? error))
} finally {
  // Households do not cascade from their owner; remove them first.
  if (made.length) {
    const service = createClient(GATEWAY, SERVICE_ROLE_KEY, { auth: { persistSession: false } })
    const { error } = await service.from('households').delete().in('owner_id', made)
    if (error) check(false, `cleanup households: ${error.message}`)
  }
  for (const id of made) await admin(`users/${id}`, 'DELETE').catch((e) => check(false, `cleanup: ${e}`))
}
console.log(failures ? `${failures} failed` : 'all passed')
process.exit(failures ? 1 : 0)
