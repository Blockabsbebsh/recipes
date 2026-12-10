import { useMemo, useState } from 'react'
import { dishTypeFor } from '../lib/categories'
import { FRESH_SECTIONS, pickIdeas } from '../lib/ideas'
import type { IdeaKind } from '../lib/ideas'
import type { QueueEntry, Recipe, RosterEntry, VocabularyIngredient } from '../lib/types'
import { CloseIcon, PlusIcon } from './icons'

const HIDE_DAYS = 7
const hiddenKey = (householdId: string) => `recipes:ideas-hidden:v1:${householdId}`

function readHidden(householdId: string): Record<string, number> {
  try {
    const stored = JSON.parse(localStorage.getItem(hiddenKey(householdId)) ?? '{}') as Record<string, number>
    return Object.fromEntries(Object.entries(stored).filter(([, until]) => until > Date.now()))
  } catch { return {} }
}

const KIND_LABEL: Record<IdeaKind, string> = {
  overlap: 'Tinka prie krepšelio',
  variety: 'Kas nors kito',
  new: 'Naujiena',
  usual: 'Mėgstamas',
  any: 'Idėja',
}

/**
 * Three ideas at the top of Receptai, or — in the basket — the one recipe
 * that shares the most fresh ingredients with it, with a quick add.
 */
export function IdeasCard({ variant = 'cards', householdId, recipes, roster, queue, vocabulary, onOpen, onQueue }: {
  variant?: 'cards' | 'basket'
  onQueue?: (recipe: Recipe) => void
  householdId: string
  recipes: Recipe[]
  roster: RosterEntry[]
  queue: QueueEntry[]
  vocabulary: VocabularyIngredient[]
  onOpen: (recipe: Recipe) => void
}) {
  const [shuffles, setShuffles] = useState(0)
  const [hidden, setHidden] = useState(() => readHidden(householdId))
  const day = new Date().toDateString()

  const ideas = useMemo(() => {
    const cooked = new Map<string, string[]>()
    for (const entry of roster) {
      if (entry.status !== 'cooked' || !entry.resolved_at) continue
      cooked.set(entry.recipe_id, [...(cooked.get(entry.recipe_id) ?? []), entry.resolved_at])
    }
    const byId = new Map(recipes.map(recipe => [recipe.id, recipe]))
    const fresh = new Map(vocabulary.filter(item => FRESH_SECTIONS.has(item.section)).map(item => [item.id, item.name]))
    const plannedIds = new Set([...roster.filter(entry => entry.status === 'ready').map(entry => entry.recipe_id), ...queue.map(entry => entry.recipe_id)])
    const plannedRecipes = [...plannedIds].map(id => byId.get(id)).filter((recipe): recipe is Recipe => !!recipe)
    // Only what is still to be bought: the menu's ingredients are already
    // in the kitchen, and the label says "Tinka prie krepšelio".
    const freshIngredients = new Map<string, string>()
    for (const entry of queue) for (const item of byId.get(entry.recipe_id)?.recipe_ingredients ?? []) {
      const name = fresh.get(item.ingredient_id)
      if (name) freshIngredients.set(item.ingredient_id, name)
    }
    const entries = recipes.map(recipe => ({
      id: recipe.id, title: recipe.title, recipe, dishType: dishTypeFor(recipe),
      ingredientIds: recipe.recipe_ingredients.map(item => item.ingredient_id), cooked: cooked.get(recipe.id) ?? [],
    }))
    return pickIdeas(entries, {
      planned: { ids: plannedIds, dishTypes: new Set(plannedRecipes.map(dishTypeFor)), freshIngredients },
      hidden: new Set(Object.keys(hidden)),
      seed: `${day}#${shuffles}`,
    })
  }, [recipes, roster, queue, vocabulary, hidden, day, shuffles])

  function hide(id: string) {
    const next = { ...hidden, [id]: Date.now() + HIDE_DAYS * 86_400_000 }
    setHidden(next)
    try { localStorage.setItem(hiddenKey(householdId), JSON.stringify(next)) } catch { /* private mode */ }
  }

  if (variant === 'basket') {
    const idea = ideas.find(item => item.kind === 'overlap')
    if (!idea) return null
    return (
      <div className="basket-idea">
        <button className="basket-idea-open" onClick={() => onOpen(idea.entry.recipe)}>
          <small>Tinka prie krepšelio</small>
          <strong>{idea.entry.title}</strong>
          <span>{idea.reason}</span>
        </button>
        <button className="basket-idea-add" aria-label={`Į krepšelį: „${idea.entry.title}“`} onClick={() => onQueue?.(idea.entry.recipe)}><PlusIcon size={18} /></button>
        <button className="basket-idea-hide" aria-label={`Ne dabar: „${idea.entry.title}“`} onClick={() => hide(idea.entry.id)}><CloseIcon size={16} /></button>
      </div>
    )
  }
  if (ideas.length === 0) return null
  return (
    <section className="ideas" aria-label="Idėjos">
      <div className="section-heading"><h2>Ką gaminti?</h2><button className="text-button" onClick={() => setShuffles(n => n + 1)}>Kitos</button></div>
      <div className="ideas-list">
        {ideas.map(({ entry, kind, reason }) => (
          <div className="idea" data-kind={kind} key={entry.id}>
            <button className="idea-open" onClick={() => onOpen(entry.recipe)}>
              <small>{KIND_LABEL[kind]}</small>
              <strong>{entry.title}</strong>
              <span>{reason}</span>
            </button>
            <button className="idea-hide" aria-label={`Ne dabar: „${entry.title}“`} title="Ne dabar (savaitei)" onClick={() => hide(entry.id)}><CloseIcon size={16} /></button>
          </div>
        ))}
      </div>
    </section>
  )
}
