// Weather — native WanDesk KV storage for saved cities.
import type { City } from './lib/types';

const kv = () => (window as any).wandesk?.kv;

export async function loadCities(_appId: string): Promise<City[]> {
  try {
    const raw = await kv()?.get('cities');
    const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? JSON.parse(raw) : [];
    return (list as City[]).sort((a, b) => a.sort - b.sort || a.id - b.id);
  } catch {
    return [];
  }
}

async function saveCities(list: City[]) {
  await kv()?.set('cities', list);
}

export async function insertCity(_appId: string, name: string, lat: number, lon: number, isDefault: number, sort: number): Promise<number> {
  const list = await loadCities(_appId);
  const id = Date.now() + Math.floor(Math.random() * 1000);
  list.push({ id, name, lat, lon, is_default: isDefault, sort });
  await saveCities(list);
  return id;
}

export async function deleteCity(_appId: string, id: number) {
  const list = await loadCities(_appId);
  await saveCities(list.filter((c) => c.id !== id));
}

export async function setDefaultCity(_appId: string, id: number) {
  const list = await loadCities(_appId);
  await saveCities(list.map((c) => ({ ...c, is_default: c.id === id ? 1 : 0 })));
}
