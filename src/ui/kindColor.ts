// Per-part hue: the layer's hue, spread a little across the parts in it so neighbours are told apart.
import { COMPONENTS } from '../engine/registry';
import { CATEGORY_HUE, type Category } from '../engine/types';

const SPREAD = 36; // degrees across a whole layer
const hues = new Map<string, number>();
const byCat = new Map<Category, string[]>();
for (const c of COMPONENTS) byCat.set(c.category, [...(byCat.get(c.category) ?? []), c.type]);
for (const [cat, types] of byCat) {
  const step = types.length > 1 ? Math.min(8, SPREAD / (types.length - 1)) : 0;
  types.forEach((t, i) => hues.set(t, Math.round((CATEGORY_HUE[cat] + (i - (types.length - 1) / 2) * step + 360) % 360)));
}

/** OKLCH hue for a part type (falls back to its layer's hue). */
export const kindHue = (type: string, category: Category) => hues.get(type) ?? CATEGORY_HUE[category];
