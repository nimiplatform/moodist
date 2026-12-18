import { sounds } from '@/data/sounds';

export interface MoodistSoundDescriptor {
  readonly id: string;
  readonly label: string;
  readonly categoryId: string;
  readonly categoryTitle: string;
}

let cachedCatalog: readonly MoodistSoundDescriptor[] | null = null;
let cachedById: ReadonlyMap<string, MoodistSoundDescriptor> | null = null;

export function getMoodistSoundCatalog(): readonly MoodistSoundDescriptor[] {
  if (cachedCatalog) {
    return cachedCatalog;
  }
  const items: MoodistSoundDescriptor[] = [];
  for (const category of sounds.categories) {
    for (const sound of category.sounds) {
      items.push({
        id: sound.id,
        label: sound.label,
        categoryId: category.id,
        categoryTitle: category.title,
      });
    }
  }
  cachedCatalog = items;
  cachedById = new Map(items.map(item => [item.id, item]));
  return cachedCatalog;
}

export function getMoodistSoundById(
  id: string,
): MoodistSoundDescriptor | undefined {
  if (!cachedById) {
    getMoodistSoundCatalog();
  }
  return cachedById?.get(id);
}

export function formatMoodistCatalogForPrompt(
  catalog: readonly MoodistSoundDescriptor[] = getMoodistSoundCatalog(),
): string {
  const byCategory = new Map<string, string[]>();
  for (const item of catalog) {
    const list = byCategory.get(item.categoryTitle) ?? [];
    list.push(`${item.id} (${item.label})`);
    byCategory.set(item.categoryTitle, list);
  }
  const lines: string[] = [];
  for (const [categoryTitle, entries] of byCategory) {
    lines.push(`- ${categoryTitle}: ${entries.join(', ')}`);
  }
  return lines.join('\n');
}
