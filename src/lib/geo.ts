export * from '../../shared/geo.ts';
import {
  composeLocationDisplay,
  findDirectoryMatch,
  findNearestDirectoryCity,
  normalizeCountryName,
  normalizeStateName,
} from '../../shared/geo.ts';

/**
 * Resolves coordinates from city/state/country using the built-in directory first,
 * then falls back to OpenStreetMap Nominatim (no API key required).
 */
export async function geocodeLocation(query: {
  city?: string;
  state?: string;
  country?: string;
  location?: string;
}): Promise<{ lat: number; lng: number; city?: string; state?: string; country?: string } | null> {
  const local = findDirectoryMatch(query);
  if (local) {
    return {
      lat: local.lat,
      lng: local.lng,
      city: local.city,
      state: local.state,
      country: local.country,
    };
  }

  const searchText = composeLocationDisplay(query.city, query.state, query.country, query.location);
  if (!searchText || ['online', 'remote', 'virtual', 'global'].includes(searchText.toLowerCase())) {
    return null;
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&q=${encodeURIComponent(searchText)}`,
      {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      }
    );
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      lat: string;
      lon: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        state?: string;
        country?: string;
      };
    }>;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const first = rows[0];
    const lat = Number(first.lat);
    const lng = Number(first.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const country = normalizeCountryName(first.address?.country || query.country);
    const state = normalizeStateName(first.address?.state || query.state, country);
    return {
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5)),
      city: first.address?.city || first.address?.town || first.address?.village || query.city,
      state,
      country,
    };
  } catch {
    return null;
  }
}

/**
 * Reverse-geocodes coordinates into a human-friendly place label.
 */
export async function reverseGeocodeLabel(lat: number, lng: number): Promise<string> {
  const nearby = findNearestDirectoryCity(lat, lng, 45);
  if (nearby) {
    return `${nearby.city}, ${nearby.state}, ${nearby.country}`;
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
      {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      }
    );
    window.clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        address?: {
          city?: string;
          town?: string;
          village?: string;
          county?: string;
          state?: string;
          country?: string;
        };
      };
      const country = normalizeCountryName(data.address?.country);
      const state = normalizeStateName(data.address?.state, country);
      const city = data.address?.city || data.address?.town || data.address?.village || data.address?.county;
      const label = composeLocationDisplay(city, state, country);
      if (label) return label;
    }
  } catch {
    // Fall back to formatted coordinates
  }

  return `${lat.toFixed(3)}°, ${lng.toFixed(3)}°`;
}
