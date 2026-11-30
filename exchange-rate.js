const STORAGE_KEY = 'bv.eurHufRate';
const ECB_RATE_URL = 'https://data-api.ecb.europa.eu/service/data/EXR/D.HUF.EUR.SP00.A?lastNObservations=1&format=csvdata';

function validRate(value) {
  if (typeof value?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.date)) return null;
  const day = new Date(value.date + 'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.date) return null;
  if (!Number.isFinite(value.rate) || value.rate <= 0) return null;
  return { date: value.date, rate: value.rate };
}

export function readExchangeRate(storage) {
  try { return validRate(JSON.parse((storage ?? globalThis.localStorage).getItem(STORAGE_KEY))); }
  catch { return null; }
}

async function fetchEcbRate(fetcher) {
  const response = await fetcher(ECB_RATE_URL, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const [header, line] = (await response.text()).trim().split(/\r?\n/, 2);
  if (!line) return null;
  // The leading observation columns are the series key, date, and a numeric rate.
  const fields = header.split(',');
  const row = line.split(',');
  if (row[fields.indexOf('KEY')] !== 'EXR.D.HUF.EUR.SP00.A') return null;
  return validRate({ date: row[fields.indexOf('TIME_PERIOD')], rate: Number(row[fields.indexOf('OBS_VALUE')]) });
}

export async function refreshExchangeRate(previous, { storage, fetcher = fetch } = {}) {
  let fresh;
  try { fresh = await fetchEcbRate(fetcher); } catch { /* keep the last published rate */ }

  // Another tab may have stored a newer observation during the request.
  const saved = readExchangeRate(storage);
  const current = validRate(previous);
  const latest = saved && (!current || saved.date >= current.date) ? saved : current;
  if (!fresh || (latest && fresh.date < latest.date)) return latest;
  if (fresh.date !== saved?.date || fresh.rate !== saved?.rate) {
    try { (storage ?? globalThis.localStorage).setItem(STORAGE_KEY, JSON.stringify(fresh)); }
    catch { /* the rate is still usable for this session */ }
  }
  return fresh;
}
