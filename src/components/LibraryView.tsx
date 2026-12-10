import { useEffect, useMemo, useState } from 'react'
import { cuisineFor, dishTypeFor, recipeTagNames } from '../lib/categories'
import { normalizeTitle } from '../lib/parser'
import { daysSinceCooked, facetCounts, orderLibrary } from '../lib/library'
import { groupAccent } from '../lib/palette'
import type { Recipe } from '../lib/types'
import { ChevronIcon, CloseIcon, FilterIcon, SearchIcon } from './icons'

function useCalendarDay() {
  const [day, setDay] = useState(() => new Date().toDateString())
  useEffect(() => {
    let timer: number
    const refresh = () => {
      const now = new Date()
      setDay(now.toDateString())
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 50)
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh) }
  }, [])
  return day
}

const UNTRIED = '__untried'

/**
 * Search first, one row of chips second. One chip at a time: a type, or
 * "Neišbandyti". Cuisines are left to the search, which already matches them
 * ("italų", "korėj"), so there is no second axis to keep in your head.
 */
export function LibraryView({ recipes, categories, lastCooked, expanded, onExpandedChange, onAdd, readyIds, queuedIds, ideas }: {
  ideas: React.ReactNode
  recipes: Recipe[]; categories: string[]; lastCooked: (id: string) => string | null
  expanded: string | null; onExpandedChange: (id: string | null) => void; onAdd: () => void
  readyIds: Set<string>; queuedIds: Set<string>
}) {
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState<string | null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const day = useCalendarDay()
  const needle = normalizeTitle(search)
  const entries = useMemo(() => recipes.map(recipe => ({ recipe, id: recipe.id, title: recipe.title,
    dishType: dishTypeFor(recipe), cuisine: cuisineFor(recipe), lastCooked: lastCooked(recipe.id) })), [recipes, lastCooked])
  const matches = entries.filter(entry => !needle || normalizeTitle(`${entry.title} ${entry.recipe.recipe_ingredients.map(item => item.item).join(' ')} ${recipeTagNames(entry.recipe).join(' ')}`).includes(needle))
  const untried = matches.filter(entry => !entry.lastCooked)
  const typeOptions = facetCounts(matches, 'dishType', categories)
  const chips = [{ name: UNTRIED, label: 'Neišbandyti', count: untried.length }, ...typeOptions.map(option => ({ ...option, label: option.name }))]
    .filter(option => option.count > 0)
  // A chip the search has emptied stops filtering rather than showing nothing.
  const active = chip && chips.some(option => option.name === chip) ? chip : null
  const filtered = active === UNTRIED ? untried : active ? matches.filter(entry => entry.dishType === active) : matches
  const shown = orderLibrary(filtered, 'title')
  const today = new Date(day)
  return <div className="page-stack library-page">
    <div className="library-head">
      <div className="search-field"><SearchIcon size={20} /><input className="search" type="search" aria-label="Ieškoti receptų ar produktų" placeholder="Receptas, produktas, virtuvė…" value={search} onChange={event => setSearch(event.target.value)} />
        {search && <button className="search-clear" aria-label="Išvalyti paiešką" onClick={() => setSearch('')}><CloseIcon size={16} /></button>}</div>
      <div className="filter-bar">
        <button className={`filter-toggle ${filtersOpen ? 'open' : ''}`} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(open => !open)}>
          <FilterIcon size={17} /> {active ? chips.find(option => option.name === active)?.label : 'Visi receptai'} <span>{shown.length}</span>
        </button>
        {active && <button className="filter-clear" aria-label="Rodyti visus" onClick={() => setChip(null)}><CloseIcon size={16} /></button>}
      </div>
      {filtersOpen && <div className="filter-chips" role="group" aria-label="Rodyti">
        <button className={!active ? 'active' : ''} aria-pressed={!active} onClick={() => { setChip(null); setFiltersOpen(false) }}>Visi <span>{matches.length}</span></button>
        {chips.map(option => <button key={option.name} className={active === option.name ? 'active' : ''} aria-pressed={active === option.name}
          onClick={() => { setChip(active === option.name ? null : option.name); setFiltersOpen(false) }}>{option.label} <span>{option.count}</span></button>)}
      </div>}
    </div>
    {!needle && !active && ideas}
    {shown.length === 0 ? <div className="empty-state"><h2>{recipes.length ? 'Nieko nerasta' : 'Receptų nėra'}</h2><p>{recipes.length ? 'Pabandykite kitą paiešką.' : 'Pridėkite pirmą receptą arba importuokite turimą sąrašą.'}</p>{!recipes.length && <button className="button primary" onClick={onAdd}>Pridėti receptą</button>}</div> :
      <div className="recipe-list">{shown.map(entry => {
        const days = entry.lastCooked ? daysSinceCooked(entry.lastCooked, today) : null
        const state = readyIds.has(entry.id) ? 'Meniu' : queuedIds.has(entry.id) ? 'Krepšelyje' : days === null ? null : days === 0 ? 'Gaminta šiandien' : days === 1 ? 'Gaminta vakar' : `Gaminta prieš ${days} d.`
        return <button className={`recipe-row ${expanded === entry.id ? 'expanded' : ''}`} data-accent={groupAccent(entry.dishType)} key={entry.id} aria-haspopup="dialog" onClick={() => onExpandedChange(entry.id)}>
          <span className="cat-dot" aria-hidden="true" />
          <span className="recipe-row-copy"><strong>{entry.title}</strong>
            <small>{active && active !== UNTRIED ? entry.cuisine : entry.dishType}{state && <> · <em className={readyIds.has(entry.id) || queuedIds.has(entry.id) ? 'planned' : ''}>{state}</em></>}</small></span>
          <ChevronIcon size={16} />
        </button>
      })}</div>}
  </div>
}
