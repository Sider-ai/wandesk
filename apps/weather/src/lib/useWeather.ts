// Weather — state, data fetching, city management, and search all live in this
// hook; index only assembles the layout.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as data from '../db';
import { DEFAULT_CITY, FORECAST_URL, GEO_URL, SKY_GRADIENT, describe, parseForecast, parseGeo } from './weather';
import type { Candidate, City, Forecast, SkyKind } from './types';

async function fetchForecast(lat: number, lon: number) {
  const res = await fetch(FORECAST_URL(lat, lon));
  if (!res.ok) throw new Error(`Request failed (HTTP ${res.status})`);
  return parseForecast(await res.text());
}

export function useWeather(appId: string, lang: string) {
  const [cities, setCities] = useState<City[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [morphKey, setMorphKey] = useState(0); // bumps to re-trigger entrance/morph on city change

  // search UI
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Candidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState('');
  const searchSeq = useRef(0);

  const active = useMemo(() => cities.find((c) => c.id === activeId) ?? null, [cities, activeId]);

  // ── initial load: read saved cities, seed a default if empty ──
  useEffect(() => {
    (async () => {
      let rows = await data.loadCities(appId);
      if (rows.length === 0) {
        const id = await data.insertCity(appId, DEFAULT_CITY.name, DEFAULT_CITY.lat, DEFAULT_CITY.lon, 1, 0);
        rows = [{ id, name: DEFAULT_CITY.name, lat: DEFAULT_CITY.lat, lon: DEFAULT_CITY.lon, is_default: 1, sort: 0 }];
      }
      setCities(rows);
      setActiveId((rows.find((c) => c.is_default === 1) ?? rows[0])?.id ?? null);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const forecastSeq = useRef(0);
  useEffect(() => {
    setForecast(null);
    if (active) void loadForecast(active.lat, active.lon).catch(() => {});
  }, [activeId]);

  async function loadForecast(lat: number, lon: number) {
    const seq = ++forecastSeq.current;
    setLoading(true);
    setError('');
    try {
      const next = await fetchForecast(lat, lon);
      if (seq === forecastSeq.current) {
        setForecast(next);
        setMorphKey((k) => k + 1);
      }
      return next;
    } catch (e) {
      if (seq === forecastSeq.current) {
        setError(e instanceof SyntaxError ? 'The weather service returned an error'
          : e instanceof TypeError ? 'Failed to fetch'
          : e instanceof Error ? e.message : 'The network seems unreliable right now');
      }
      throw e;
    } finally {
      if (seq === forecastSeq.current) setLoading(false);
    }
  }

  const retry = () => { if (active) void loadForecast(active.lat, active.lon).catch(() => {}); };

  // ── city search (geocoding) ──
  async function searchCities(term: string) {
    const searchLang = /[\u4e00-\u9fff]/.test(term)
      ? 'zh'
      : /[\u3040-\u30ff]/.test(term)
        ? 'ja'
        : /[\uac00-\ud7af]/.test(term)
          ? 'ko'
          : lang;
    const res = await fetch(GEO_URL(term, searchLang));
    if (!res.ok) throw new Error('Search failed, try again later');
    let items = parseGeo(await res.text());
    if (items.length === 0 && searchLang.split('-')[0] !== 'en') {
      const fb = await fetch(GEO_URL(term, 'en'));
      if (fb.ok) items = parseGeo(await fb.text());
    }
    return items;
  }

  async function runSearch(q: string) {
    const term = q.trim();
    if (!term) { setResults([]); setSearchErr(''); setSearching(false); return; }
    const seq = ++searchSeq.current;
    setSearching(true);
    setSearchErr('');
    try {
      const items = await searchCities(term);
      if (seq !== searchSeq.current) return;
      setResults(items);
    } catch {
      if (seq === searchSeq.current) {
        setSearchErr("Couldn't understand the search results");
        setResults([]);
      }
    } finally {
      if (seq === searchSeq.current) setSearching(false);
    }
  }

  useEffect(() => {
    if (!searchOpen) return;
    const id = setTimeout(() => runSearch(query), 350); // debounce
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, searchOpen, lang]);

  function closeSearch() { setSearchOpen(false); setQuery(''); setResults([]); setSearchErr(''); }

  async function addCity(c: Candidate) {
    const dup = cities.find((x) => Math.abs(x.lat - c.lat) < 0.01 && Math.abs(x.lon - c.lon) < 0.01);
    if (dup) { setActiveId(dup.id); closeSearch(); return dup.id; }
    const nextSort = cities.reduce((m, x) => Math.max(m, x.sort), 0) + 1;
    const id = await data.insertCity(appId, c.name, c.lat, c.lon, 0, nextSort);
    setCities((s) => [...s, { id, name: c.name, lat: c.lat, lon: c.lon, is_default: 0, sort: nextSort }]);
    setActiveId(id);
    closeSearch();
    return id;
  }

  async function removeCity(id: number) {
    const remaining = cities.filter((c) => c.id !== id);
    await data.deleteCity(appId, id);
    const removed = cities.find((c) => c.id === id);
    if (removed?.is_default === 1 && remaining[0]) {
      await data.setDefaultCity(appId, remaining[0].id);
      remaining[0] = { ...remaining[0], is_default: 1 };
    }
    setCities(remaining);
    if (activeId === id) {
      setActiveId(remaining[0]?.id ?? null);
      if (!remaining[0]) { setForecast(null); setError(''); }
    }
  }

  async function makeDefault(id: number) {
    await data.setDefaultCity(appId, id);
    setCities((s) => s.map((c) => ({ ...c, is_default: c.id === id ? 1 : 0 })));
  }

  const switchCity = (id: number) => { if (id !== activeId) setActiveId(id); };

  // ── derive theme ──
  const cond = forecast ? describe(forecast.now.code, forecast.now.isDay) : null;
  const sky: SkyKind = cond?.sky ?? 'cloud';
  const isDay = forecast?.now.isDay ?? true;
  const bg = SKY_GRADIENT[sky][isDay ? 'day' : 'night'];

  // shared min/max across the 7 days → drives hi-lo bar geometry
  const range = useMemo(() => {
    const days = forecast?.days ?? [];
    if (days.length === 0) return { lo: 0, hi: 1 };
    let lo = Infinity, hi = -Infinity;
    for (const d of days) { if (d.min < lo) lo = d.min; if (d.max > hi) hi = d.max; }
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi === lo) return { lo, hi: lo + 1 };
    return { lo, hi };
  }, [forecast]);
  const frac = (t: number) => (t - range.lo) / (range.hi - range.lo);

  return {
    cities, activeId, active, forecast, loading, error, morphKey,
    searchOpen, setSearchOpen, query, setQuery, results, searching, searchErr,
    cond, sky, isDay, bg, frac,
    fetchForecast, searchCities, loadForecast, retry, addCity, removeCity, makeDefault, switchCity, closeSearch,
  };
}

export type WeatherState = ReturnType<typeof useWeather>;
