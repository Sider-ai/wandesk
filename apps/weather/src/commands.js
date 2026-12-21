const coords = { lat: 'number [-90,90]', lon: 'number [-180,180]' };

function checkCoordinates({ lat, lon }) {
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180)
    throw new Error('Invalid latitude or longitude');
}

function requireCity(wx, cityId) {
  if (!wx.cities.some(city => city.id === cityId)) throw new Error('Unknown cityId');
}

export function register(add, change) {
  add('project.overview', 'Inspect active city and weather status', {}, ({ active, cities, loading, error, sky, isDay }) =>
    ({ active, count: cities.length, loading, error, sky, isDay }));
  change('project.save', 'Save the city list to Wandesk KV', {}, async ({ cities }) => {
    if (!cities.length) throw new Error('Cities are still loading');
    await window.wandesk.kv.set('cities', cities);
    return { saved: true };
  });
  add('query.search', 'Find city candidates by name', { query: 'string' }, async (wx, { query }) => {
    if (typeof query !== 'string' || !query.trim()) throw new Error('Expected a city name');
    return { results: await wx.searchCities(query.trim()) };
  });
  add('query.current', 'Read displayed current conditions', {}, ({ active, forecast, cond, loading, error }) =>
    ({ active, now: forecast?.now ?? null, condition: cond, loading, error }));
  add('query.forecast', 'Get live conditions and seven days for coordinates or refresh the active city',
    { lat: 'optional number [-90,90]', lon: 'optional number [-180,180]' }, async (wx, args) => {
      const location = args.lat === undefined && args.lon === undefined ? wx.active : args;
      if (!location) throw new Error('Cities are still loading');
      checkCoordinates(location);
      const { lat, lon } = location;
      const forecast = location === wx.active
        ? await wx.loadForecast(lat, lon)
        : await wx.fetchForecast(lat, lon);
      return { lat, lon, ...forecast };
    });
  add('city.list', 'List saved cities and selection', {}, ({ cities, activeId }) => ({ cities, activeId }));
  change('city.add', 'Save and select a city or reuse a nearby favorite', { name: 'string', ...coords },
    async (wx, { name, lat, lon }) => {
      if (!wx.cities.length) throw new Error('Cities are still loading');
      if (typeof name !== 'string' || !name.trim()) throw new Error('Expected a city name');
      checkCoordinates({ lat, lon });
      return { cityId: await wx.addCity({ name: name.trim(), lat, lon }) };
    });
  const saved = { cityId: 'numeric saved city ID' };
  change('city.switch', 'Display a saved city', saved, (wx, { cityId }) => {
    requireCity(wx, cityId);
    wx.switchCity(cityId);
    return { cityId };
  });
  change('city.default', 'Set the startup city', saved, async (wx, { cityId }) => {
    requireCity(wx, cityId);
    await wx.makeDefault(cityId);
    return { cityId };
  });
  change('city.remove', 'Delete a saved city', saved, async (wx, { cityId }) => {
    requireCity(wx, cityId);
    if (wx.cities.length === 1) throw new Error('Keep at least one city');
    await wx.removeCity(cityId);
    return { cityId };
  });
  change('view.search', 'Open city search with an optional query', { query: 'optional string' }, (wx, { query = '' }) => {
    if (typeof query !== 'string') throw new Error('Expected a string');
    wx.setQuery(query);
    wx.setSearchOpen(true);
    return { searchOpen: true };
  });
  change('view.close', 'Close city search', {}, wx => {
    wx.closeSearch();
    return { searchOpen: false };
  });
}
