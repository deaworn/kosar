// Open Food Facts product metadata, separate from verified shop offers.
const fold = (value) => String(value ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();

const aliases = new Map(Object.entries({
  csoki: 'csokolade', csoky: 'csokolade', krumpli: 'burgonya', krumpi: 'burgonya',
  jogurt: 'joghurt', pirospaprika: 'fuszerpaprika', almaecet: 'apple cider vinegar',
  husz: 'hus', kecsap: 'ketchup', majones: 'majonez'
}));
const normalizeQuery = (text) => text.replace(/\bpiros paprika\b/g, 'pirospaprika')
  .replace(/\balma ecet\b/g, 'almaecet')
  .replace(/\bvoros bor\b/g, 'vorosbor').split(' ').map((word) => aliases.get(word) ?? word).join(' ');

function joinedTokens(words) {
  return words.flatMap((word, i) => [
    word,
    ...(i + 1 < words.length ? [word + words[i + 1]] : []),
    ...(i + 2 < words.length ? [word + words[i + 1] + words[i + 2]] : [])
  ]);
}

function editDistance(word, token) {
  let previous = Array.from({ length: token.length + 1 }, (_, i) => i);
  let twoBack;
  for (let i = 1; i <= word.length; i++) {
    const current = [i];
    for (let j = 1; j <= token.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1,
        previous[j - 1] + Number(word[i - 1] !== token[j - 1]));
      if (i > 1 && j > 1 && word[i - 1] === token[j - 2] && word[i - 2] === token[j - 1]) {
        current[j] = Math.min(current[j], twoBack[j - 2] + 1);
      }
    }
    twoBack = previous;
    previous = current;
  }
  return previous[token.length];
}

function fuzzyCost(word, tokens, cache) {
  if (word.length < 3 || !/^[a-z]+$/.test(word)) return Infinity;
  const limit = word.length >= 5 ? 2 : 1;
  let best = Infinity;
  for (const token of tokens) {
    if (token.length < 3 || Math.abs(word.length - token.length) > limit || !/^[a-z]+$/.test(token)) continue;
    const key = word + ':' + token;
    if (!cache.has(key)) cache.set(key, editDistance(word, token));
    const distance = cache.get(key);
    if (distance <= limit) best = Math.min(best, 12 + distance * 3);
  }
  return best;
}

function termCost(word, row, fuzzyCache) {
  if (row.nameWords.includes(word)) return 0;
  if (row.nameSpans.includes(word)) return 1;
  if (row.brandWords.includes(word)) return 3;
  if (word.length >= 3 && row.nameWords.some((token) => token.startsWith(word))) return 8;
  if (word.length >= 3 && row.brandWords.some((token) => token.startsWith(word))) return 10;
  return fuzzyCache ? fuzzyCost(word, row.nameWords, fuzzyCache) : Infinity;
}

export function indexHuCatalog(catalog) {
  if (catalog?.country !== 'HU' || !Array.isArray(catalog.products)) return [];
  return catalog.products.flatMap((row) => {
    if (!Array.isArray(row) || row.length !== 4 || !row.every((value) => typeof value === 'string')) return [];
    const [gtin, name, brand, quantity] = row;
    if (!/^\d{14}$/.test(gtin) || !name.trim()) return [];
    const normalizedName = fold(name);
    const nameWords = normalizedName.replace(/\bfeketebors\b/g, 'fekete bors').split(' ').map((word) => word === 'csoki' ? 'csokolade' : word);
    const brandWords = fold(brand).split(' ');
    return [{ gtin, name, brand, quantity, normalizedName, nameWords, brandWords, nameSpans: joinedTokens(nameWords) }];
  });
}

function nameRank(row, normalized, words, compact, fuzzyCache) {
  if (row.normalizedName === normalized) return -4;
  if (row.nameSpans.includes(compact) && words.length > 1) return -1;
  if (compact.length >= 5 && row.nameSpans.some((token) => token.startsWith(compact))) {
    // A compact prefix can bridge spaces inside a compound without beating full words.
    if (!words.every((word) => row.nameWords.includes(word))) return 8;
  }
  return words.reduce((rank, word) => rank + termCost(word, row, fuzzyCache), 0);
}

function collectMatches(index, original, normalized, fuzzyCache) {
  const words = normalized.split(' ');
  const compact = words.join('');
  const chocolateQuery = words.includes('csokolade');
  const qualifiers = chocolateQuery ? words.filter((word) => word !== 'csokolade') : [];
  const matches = [];
  for (const row of index) {
    if (row.normalizedName === original) {
      matches.push({ row, rank: -100 });
      continue;
    }
    if (original.length === 2) {
      const rank = row.nameWords.includes(original) ? 0
        : row.normalizedName.startsWith(original) ? 8 : Infinity;
      if (Number.isFinite(rank)) matches.push({ row, rank });
      continue;
    }
    let rank = nameRank(row, normalized, words, compact, fuzzyCache);
    if (chocolateQuery) {
      // The catalog has no category field. Recognize standalone chocolate from product names.
      const chocolate = row.nameWords.some((word) => /^(?:tej|et|feher)?csokolade$/.test(word));
      const dessert = /\b(?:puding\w*|muzli\w*|jegkrem\w*|zabkasa\w*|keksz\w*|tejberizs\w*|rizskasa\w*|granola\w*|nyul|mikulas|izu)\b/.test(row.normalizedName);
      if (chocolate && !dessert) {
        const qualifierCost = qualifiers.reduce((sum, word) =>
          sum + (row.nameWords.includes(word + 'csokolade') ? 0 : termCost(word, row, fuzzyCache)), 0);
        const colloquialPenalty = /\bcsoki\b/.test(row.normalizedName) ? 2 : 0;
        rank = Math.min(rank, qualifierCost) + colloquialPenalty;
      } else {
        rank += 12;
      }
    }
    if (Number.isFinite(rank)) matches.push({ row, rank });
  }
  return matches;
}

export function searchHuCatalog(index, query, country) {
  if (country !== 'hu') return [];
  const raw = String(query ?? '').trim();
  const original = fold(raw);
  if (original.length < 2) return [];
  const barcode = /^\d{8,14}$/.test(raw) ? raw.padStart(14, '0') : '';
  const normalized = normalizeQuery(original);
  let matches = barcode ? index.filter((row) => row.gtin === barcode).map((row) => ({ row, rank: 0 }))
    : collectMatches(index, original, normalized);
  if (!barcode && original.length > 2 && matches.length === 0) {
    matches = collectMatches(index, original, normalized, new Map());
  }
  return matches.sort((a, b) => a.rank - b.rank || a.row.name.length - b.row.name.length)
    .slice(0, 6).map(({ row: { gtin, name, brand, quantity } }) => ({ gtin, name, brand, quantity }));
}
