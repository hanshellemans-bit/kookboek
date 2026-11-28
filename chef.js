// "Suggesties van de chef": first version of the scoring algorithm. Meant to be refined later.
//
// Every part is 0..1:
//   stars   : (rating - 1) / 4; unrated = 0.5 (neutral)
//   recency : never made = 0.9; otherwise days since last made / 90, capped at 1 (made today = 0)
//   season  : share of the recipe's Belgian produce that is in season now; no such produce = 0.5 (neutral)
//   eco     : uses at least one of the leftovers in your ECO Cooking list = 1, otherwise 0
//   link    : uses a "probable leftover" of a dish on your menu (🔗) that is NOT in your ECO list = 1, otherwise 0
//
// Links: a dish on the menu can list "probable leftovers" (x-likelyLeftovers, e.g. a bunch of spring onions). Other recipes that use
// exactly those items get the eco boost and a 🔗 line. Only that field counts: sharing a main ingredient (chicken) never links.
//
// score = 0.65 * (wStars*stars + wRecency*recency + wSeason*season) + 0.25 * eco + 0.10 * link
// A leftover in your list = 25 points; a link only = 10 points (less than ECO, and less than the season can give); without both, 65 is the maximum.

import { seasonInfo } from './season.js';
import { lineMatches } from './leftovers.js';
import { agoText, daysBetween, ymd } from './util.js';

// DEFAULT weights. The ones in use can be changed in the settings (⚙ > Algoritme) and are stored as `algoWeights`.
export const WEIGHTS = { stars: 0.40, recency: 0.35, season: 0.25 };
export const ECO_POINTS = 0.25;            // share of the score (25 of 100) for using a leftover from your ECO list
export const LINK_POINTS = 0.10;           // share for using only a linked (🔗) item: deliberately lower than eco and than the season

let active = { ...WEIGHTS };
export const getWeights = () => ({ ...active });

/** Scale to a total of 1. Negative or non-numeric values count as 0; all zero (or missing) = the defaults. */
export function normalizeWeights(w, defaults) {
  const keys = Object.keys(defaults);
  const vals = keys.map(k => Math.max(0, Number(w?.[k]) || 0));
  const sum = vals.reduce((a, b) => a + b, 0);
  return sum ? Object.fromEntries(keys.map((k, i) => [k, vals[i] / sum])) : { ...defaults };
}

/** Use these weights from now on: { stars, recency, season } (null = defaults). Older saved { plain: {...}, eco: {...} } uses its `plain` part. */
export function setWeights(saved) {
  active = normalizeWeights(saved?.plain ?? saved, WEIGHTS);
}
export const RECENCY_FULL_DAYS = 90;       // after this many days a recipe counts as "due again"
export const NEVER_MADE_RECENCY = 0.9;

/** Which of the leftovers does this recipe use? */
export function ecoMatches(recipe, leftovers = []) {
  const lines = recipe.recipeIngredient ?? [];
  return leftovers.filter(l => lines.some(line => lineMatches(l, line)));
}

export function scoreRecipe(recipe, { lastCooked, today = ymd(new Date()), month = new Date().getMonth() + 1, leftovers = [], links = [] }) {
  const rating = recipe['x-rating'] || 0;
  const stars = rating ? (rating - 1) / 4 : 0.5;

  const days = lastCooked ? daysBetween(lastCooked, today) : null;
  const recency = days == null ? NEVER_MADE_RECENCY : Math.min(1, Math.max(0, days) / RECENCY_FULL_DAYS);

  const season = seasonInfo(recipe, month);
  const seasonScore = season.score ?? 0.5;

  // links: probable leftovers of OTHER dishes on the menu; the leftover list usually has them too (auto-added), so count each item once
  const myLinks = links.filter(l => l.fromId !== recipe.identifier);
  const inList = item => leftovers.some(x => x.toLowerCase() === item.toLowerCase());
  const leftoverHits = ecoMatches(recipe, leftovers);
  const linkHits = ecoMatches(recipe, [...new Set(myLinks.map(l => l.item))]);          // linked items this recipe uses
  const matched = [...leftoverHits];
  for (const x of linkHits) if (!matched.some(m => m.toLowerCase() === x.toLowerCase())) matched.push(x);
  const eco = leftoverHits.length || linkHits.some(inList) ? 1 : 0;                      // an item that is both linked and in your list counts once, as eco
  const link = linkHits.some(x => !inList(x)) ? 1 : 0;

  const w = active;
  const score = (1 - ECO_POINTS - LINK_POINTS) * (w.stars * stars + w.recency * recency + w.season * seasonScore) + ECO_POINTS * eco + LINK_POINTS * link;

  const why = [];
  const lines = recipe.recipeIngredient ?? [];
  const byDish = new Map();                                   // 🔗 per dish: which of its probable leftovers does this recipe use?
  for (const l of myLinks) if (lines.some(line => lineMatches(l.item, line))) byDish.set(l.from, [...(byDish.get(l.from) ?? []), l.item]);
  for (const [from, items] of byDish) why.push(`🔗 sluit aan bij ${from}: ${[...new Set(items)].join(', ')}`);
  const linkedItems = new Set([...byDish.values()].flat().map(x => x.toLowerCase()));
  const own = matched.filter(m => !linkedItems.has(m.toLowerCase()));
  if (own.length) why.push('🌿 gebruikt je overschotten: ' + own.join(', '));
  why.push(days == null ? '🍽 nog nooit gemaakt' : `🍽 laatst gemaakt ${agoText(days)}`);
  if (season.inSeason.length) why.push('🌱 in seizoen: ' + season.inSeason.join(', '));
  if (season.outSeason.length) why.push('⚠ buiten seizoen: ' + season.outSeason.join(', '));

  return { score, parts: { stars, recency, season: seasonScore, eco, link }, why, matched, linked: [...byDish.keys()] };
}

/**
 * Best `limit` recipes first. `lastCookedOf(id)` returns 'YYYY-MM-DD' or undefined; `leftovers` = the ECO Cooking list;
 * `links` = [{ item, from: 'Dish name', fromId }] probable leftovers of the dishes on the menu.
 */
export function chefSuggestions(recipes, lastCookedOf, limit = 8, now = new Date(), leftovers = [], links = []) {
  const ctx = { today: ymd(now), month: now.getMonth() + 1, leftovers, links };
  return recipes
    .map(recipe => ({ recipe, ...scoreRecipe(recipe, { ...ctx, lastCooked: lastCookedOf(recipe.identifier) }) }))
    .sort((a, b) => b.score - a.score || a.recipe.name.localeCompare(b.recipe.name, 'nl'))
    .slice(0, limit);
}
