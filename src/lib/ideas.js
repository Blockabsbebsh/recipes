/**
 * Three meal ideas, each with a reason you can check by looking.
 *
 * No scores to learn: the household cooks a few times a week and most
 * recipes have never been made, so history alone says little. Instead each
 * slot answers one plain question:
 *
 *   - overlap: what uses up the fresh things already being bought?
 *   - variety: what kind of meal is missing from the plan?
 *   - new:     what have we never tried?
 *   - usual:   a favourite (cooked 2+ times) not had in three weeks.
 *              Fills a slot only when another has nothing to offer.
 *
 * Picks among equals are shuffled by a seed (the day plus taps on "Kitos"),
 * so the ideas change daily, stay put within a day, and are the same on both
 * phones until someone asks for others.
 *
 * Entry shape: { id, title, dishType, ingredientIds: string[], cooked: string[] }
 * where `cooked` holds the ISO dates the recipe was cooked.
 */

/** Ingredients that go off. Sharing salt or soy sauce is not a reason. */
export const FRESH_SECTIONS = new Set(['Produce', 'Dairy & alternatives', 'Frozen', 'Bakery'])

const DAY = 86_400_000
const RECENT_DAYS = 14
const USUAL_GAP_DAYS = 21
const CATCH_ALL = 'Kita'

/** Stable per-seed order: FNV-1a over seed and id. */
function rank(seed, id) {
  let hash = 2166136261
  for (const char of `${seed}:${id}`) {
    hash ^= char.codePointAt(0)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

const shuffled = (entries, seed) => entries.slice().sort((a, b) => rank(seed, a.id) - rank(seed, b.id))
const lastOf = (entry) => entry.cooked.length ? Math.max(...entry.cooked.map(date => new Date(date).getTime())) : null

/**
 * @param entries   all active recipes, in the shape above
 * @param planned   { ids: Set, dishTypes: Set, freshIngredients: Map<id, name> }
 *                  from what is on the menu or in the basket
 * @param hidden    Set of recipe ids put away with "Ne dabar"
 * @param seed      string; same seed, same ideas
 */
export function pickIdeas(entries, { planned, hidden = new Set(), seed = '', now = Date.now() }) {
  const eligible = entries.filter(entry => {
    if (planned.ids.has(entry.id) || hidden.has(entry.id)) return false
    const last = lastOf(entry)
    return last === null || now - last >= RECENT_DAYS * DAY
  })
  const taken = new Set()
  const ideas = []
  const take = (entry, kind, reason) => { taken.add(entry.id); ideas.push({ entry, kind, reason }) }
  const free = (list) => shuffled(list.filter(entry => !taken.has(entry.id)), seed)

  // Overlap: most shared fresh ingredients wins; the shuffle breaks ties.
  if (planned.freshIngredients.size) {
    const scored = free(eligible)
      .map(entry => ({ entry, shared: [...new Set(entry.ingredientIds)].filter(id => planned.freshIngredients.has(id)) }))
      .filter(item => item.shared.length > 0)
      .sort((a, b) => b.shared.length - a.shared.length)
    if (scored[0]) {
      const names = scored[0].shared.map(id => planned.freshIngredients.get(id)).slice(0, 3)
      take(scored[0].entry, 'overlap', `Panaudos: ${names.join(', ')}`)
    }
  }

  // Variety: a dish type nothing planned has. With nothing planned, any type.
  const missing = free(eligible).filter(entry => entry.dishType && entry.dishType !== CATCH_ALL && !planned.dishTypes.has(entry.dishType))
  if (missing[0]) take(missing[0], 'variety', planned.dishTypes.size ? `Meniu dar nėra: ${missing[0].dishType.toLowerCase()}` : missing[0].dishType)

  const untried = free(eligible).filter(entry => entry.cooked.length === 0)
  if (untried[0]) take(untried[0], 'new', 'Dar neišbandyta')

  // Fill any empty slot: favourites first, then anything not recently cooked.
  const usual = free(eligible).filter(entry => entry.cooked.length >= 2 && now - lastOf(entry) >= USUAL_GAP_DAYS * DAY)
  for (const entry of usual) {
    if (ideas.length >= 3) break
    take(entry, 'usual', `Mėgstamas · gaminta ${entry.cooked.length} k.`)
  }
  for (const entry of free(eligible)) {
    if (ideas.length >= 3) break
    take(entry, 'any', entry.cooked.length ? 'Seniai gaminta' : 'Dar neišbandyta')
  }
  return ideas
}
