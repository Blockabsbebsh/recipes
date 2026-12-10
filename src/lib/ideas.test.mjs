import assert from 'node:assert/strict'
import test from 'node:test'
import { pickIdeas } from './ideas.js'

const NOW = Date.parse('2026-12-10T12:00:00Z')
const ago = (days) => new Date(NOW - days * 86_400_000).toISOString()
const r = (id, dishType, ingredientIds = [], cooked = []) => ({ id, title: id, dishType, ingredientIds, cooked })
const nothing = { ids: new Set(), dishTypes: new Set(), freshIngredients: new Map() }

test('overlap picks the recipe sharing most fresh ingredients and names them', () => {
  const entries = [r('a', 'Sriubos', ['tofu']), r('b', 'Makaronai', ['tofu', 'carrot']), r('plan', 'Kita', ['tofu', 'carrot'])]
  const planned = { ids: new Set(['plan']), dishTypes: new Set(['Kita']), freshIngredients: new Map([['tofu', 'Tofu'], ['carrot', 'Morkos']]) }
  const [first] = pickIdeas(entries, { planned, now: NOW })
  assert.equal(first.kind, 'overlap')
  assert.equal(first.entry.id, 'b')
  assert.equal(first.reason, 'Panaudos: Tofu, Morkos')
})

test('variety skips planned dish types and the catch-all', () => {
  const entries = [r('soup', 'Sriubos', [], [ago(30)]), r('other', 'Kita', [], [ago(30)]), r('pasta', 'Makaronai', [], [ago(30)])]
  const planned = { ...nothing, dishTypes: new Set(['Sriubos']) }
  const variety = pickIdeas(entries, { planned, now: NOW }).find(idea => idea.kind === 'variety')
  assert.equal(variety.entry.id, 'pasta')
})

test('never suggests planned, hidden or recently cooked recipes, and never twice', () => {
  const entries = [r('planned', 'Sriubos'), r('hidden', 'Sriubos'), r('recent', 'Sriubos', [], [ago(3)]), r('x', 'Salotos'), r('y', 'Makaronai'), r('z', 'Sriubos')]
  const ideas = pickIdeas(entries, { planned: { ...nothing, ids: new Set(['planned']) }, hidden: new Set(['hidden']), now: NOW })
  const ids = ideas.map(idea => idea.entry.id)
  assert.deepEqual([...ids].sort(), ['x', 'y', 'z'])
})

test('same seed gives the same ideas; another seed can differ', () => {
  const entries = Array.from({ length: 30 }, (_, i) => r(`r${i}`, ['Sriubos', 'Salotos', 'Makaronai'][i % 3]))
  const one = pickIdeas(entries, { planned: nothing, seed: 'day1', now: NOW }).map(idea => idea.entry.id)
  assert.deepEqual(pickIdeas(entries, { planned: nothing, seed: 'day1', now: NOW }).map(idea => idea.entry.id), one)
  const seeds = ['a', 'b', 'c', 'd', 'e'].map(seed => pickIdeas(entries, { planned: nothing, seed, now: NOW }).map(idea => idea.entry.id).join())
  assert.ok(new Set(seeds).size > 1)
})

test('a favourite fills the slot an empty basket leaves', () => {
  const entries = [r('fav', 'Sriubos', [], [ago(40), ago(80)]), r('once', 'Sriubos', [], [ago(40)])]
  const ideas = pickIdeas(entries, { planned: { ...nothing, dishTypes: new Set(['Sriubos']) }, now: NOW })
  assert.equal(ideas[0].kind, 'usual')
  assert.equal(ideas[0].entry.id, 'fav')
})
