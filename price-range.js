import { packFromText, toCandidate } from './candidates.js';

const units = {
  kg: ['mass', 1000], g: ['mass', 1],
  liter: ['volume', 1000], l: ['volume', 1000], cl: ['volume', 10], ml: ['volume', 1],
  db: ['pieces', 1], darab: ['pieces', 1], stück: ['pieces', 1], stueck: ['pieces', 1], stk: ['pieces', 1], st: ['pieces', 1],
};
const quantityPattern = /^(?:(\d+)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)?\s*(kg|g|liter|ml|cl|l|darab|db|stück|stueck|stk|st)\.?$/iu;
const perUnitPattern = /^(?:(?:\/|per|je|pro)\s*)?(kg|g|liter|ml|cl|l)\.?$/iu;

function parseQuantity(text) {
  const match = String(text ?? '').trim().match(quantityPattern);
  if (!match) return null;
  const [, multiple, amount, unit] = match;
  const [kind, scale] = units[unit.toLowerCase()];
  const size = Number(multiple || 1) * Number((amount || '1').replace(',', '.')) * scale;
  if (!(Number.isFinite(size) && size > 0)) return null;
  if (kind === 'pieces' && !Number.isInteger(size)) return null;
  return { kind, size };
}

function offerCost(raw, group, requested, currency) {
  if (!raw || typeof raw !== 'object') return null;
  const price = raw.price;
  const currencyCode = price?.currency || raw.currency || group?.price?.currency || group?.currency || 'EUR';
  if (currencyCode !== currency || raw.available === false || raw.onlineAvailable === false || price?.onlineAvailable === false) return null;

  const candidate = toCandidate({
    ...raw,
    stores: undefined,
    name: raw.name || group?.name || group?.link?.name,
    store: raw.store || group?.store,
    unit: raw.unit ?? group?.unit,
    currency: currencyCode,
  });
  if (!candidate || !Number.isFinite(candidate.price) || candidate.price <= 0) return null;
  if (!requested) return candidate.price;

  const unit = String(price?.unit || raw.unit || group?.price?.unit || group?.unit || '').trim();
  const perUnit = unit.match(perUnitPattern);
  const pack = parseQuantity(perUnit?.[1] || unit)
    ?? parseQuantity(packFromText(unit) || candidate.unit)
    ?? parseQuantity(packFromText(candidate.name));
  if (!pack || pack.kind !== requested.kind) return null;

  // A bare "/ kg" price describes a measured amount. With a sized pack,
  // buying a fraction of the pack could underestimate the checkout price.
  const factor = requested.size / pack.size;
  const packs = perUnit ? factor : Math.ceil(factor - Number.EPSILON * factor);
  const total = Math.round((candidate.price * packs + Number.EPSILON) * 100) / 100;
  return Number.isFinite(total) && total > 0 ? total : null;
}

/**
 * Price bounds for one requested quantity, before multiplying by the row's count.
 * Only inspected comparable shop offers contribute. Store/supplier fees are separate.
 */
export function unpickedPriceRange(item, currency) {
  if (currency !== 'EUR' && currency !== 'HUF') return null;
  const qty = String(item?.qty ?? '').trim();
  const requested = qty ? parseQuantity(qty) : null;
  if (qty && !requested) return null;

  const candidates = Array.isArray(item?.offer?.candidates) ? item.offer.candidates : [];
  const variants = Array.isArray(item?.offer?.variants) ? item.offer.variants : [];
  const costs = [...candidates, ...variants].flatMap((group) => {
    const stores = Array.isArray(group?.stores) && group.stores.length ? group.stores : [group];
    return stores.map((store) => offerCost(store, group, requested, currency)).filter((cost) => cost !== null);
  });
  return costs.length ? { min: Math.min(...costs), max: Math.max(...costs) } : null;
}
