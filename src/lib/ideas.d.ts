export type IdeaEntry = { id: string; title: string; dishType: string; ingredientIds: string[]; cooked: string[] }
export type IdeaKind = 'overlap' | 'variety' | 'new' | 'usual' | 'any'
export const FRESH_SECTIONS: Set<string>
export function pickIdeas<T extends IdeaEntry>(entries: T[], options: {
  planned: { ids: Set<string>; dishTypes: Set<string>; freshIngredients: Map<string, string> }
  hidden?: Set<string>
  seed?: string
  now?: number
}): { entry: T; kind: IdeaKind; reason: string }[]
