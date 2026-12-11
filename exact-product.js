import { fold } from './dictionary.js';

// Older vision returned a generic label for the photographed Panfiocco.
// The packaging matches Auchan SKU 885546; Latinum lists the white 400 g
// Panfiocco as 8003490045935, distinct from the whole-grain 400 g package.
const rob = Object.freeze({ id: 'roberto-panfiocco-white-400', gtin: '8003490045935',
  hu: 'Panfiocco', url: 'https://auchan.hu/shop/roberto-panfiocco-kenyer-olivaolajjal-400-g.p-885546' });
export function exactProduct(it, country) {
  if (country !== 'hu') return null;
  const brand = fold(it.brand).trim();
  const hu = fold(it.hu).trim();
  const de = fold(it.de).trim();
  const code = String(it.barcode || '').replace(/^0+/, '');
  const legacy = brand === 'roberto' && /^(?:tomegkenyer szeletelt|szeletelt tomegkenyer)$/.test(hu) && de === 'toastbrot';
  if (code === rob.gtin || (!code && legacy)) return rob;
  // This generic vision label alone cannot distinguish the Argeta varieties.
  if (!code && brand === 'argeta' && hu === 'majkrem' && /^hahnchen[ -]+aufstrich$/.test(de)) {
    return { id: 'argeta-variant-unidentified', unresolved: true };
  }
  return null;
}
export function legacyAutomaticOffer(it, country) {
  const product = exactProduct(it, country);
  return !!product && !it.offer?.picked && it.offer?.exactProduct !== product.id;
}
