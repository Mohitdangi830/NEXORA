export interface GeoLocationRecord {
  city: string;
  state: string;
  country: string;
  lat: number;
  lng: number;
  aliases?: string[];
}

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface GeoInput {
  city?: string | null;
  state?: string | null;
  country?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export const LOCATION_DIRECTORY: GeoLocationRecord[] = [
  // India
  { city: 'Bengaluru', state: 'Karnataka', country: 'India', lat: 12.9716, lng: 77.5946, aliases: ['Bangalore'] },
  { city: 'Mysuru', state: 'Karnataka', country: 'India', lat: 12.2958, lng: 76.6394, aliases: ['Mysore'] },
  { city: 'Mangaluru', state: 'Karnataka', country: 'India', lat: 12.9141, lng: 74.856, aliases: ['Mangalore'] },
  { city: 'Mumbai', state: 'Maharashtra', country: 'India', lat: 19.076, lng: 72.8777, aliases: ['Bombay', 'Navi Mumbai', 'Thane'] },
  { city: 'Pune', state: 'Maharashtra', country: 'India', lat: 18.5204, lng: 73.8567 },
  { city: 'Nagpur', state: 'Maharashtra', country: 'India', lat: 21.1458, lng: 79.0882 },
  { city: 'Nashik', state: 'Maharashtra', country: 'India', lat: 19.9975, lng: 73.7898 },
  { city: 'New Delhi', state: 'Delhi', country: 'India', lat: 28.6139, lng: 77.209, aliases: ['Delhi', 'NCR'] },
  { city: 'Noida', state: 'Uttar Pradesh', country: 'India', lat: 28.5355, lng: 77.391, aliases: ['Greater Noida'] },
  { city: 'Ghaziabad', state: 'Uttar Pradesh', country: 'India', lat: 28.6692, lng: 77.4538 },
  { city: 'Lucknow', state: 'Uttar Pradesh', country: 'India', lat: 26.8467, lng: 80.9462 },
  { city: 'Kanpur', state: 'Uttar Pradesh', country: 'India', lat: 26.4499, lng: 80.3319 },
  { city: 'Varanasi', state: 'Uttar Pradesh', country: 'India', lat: 25.3176, lng: 82.9739 },
  { city: 'Agra', state: 'Uttar Pradesh', country: 'India', lat: 27.1767, lng: 78.0081 },
  { city: 'Prayagraj', state: 'Uttar Pradesh', country: 'India', lat: 25.4358, lng: 81.8463, aliases: ['Allahabad'] },
  { city: 'Gurugram', state: 'Haryana', country: 'India', lat: 28.4595, lng: 77.0266, aliases: ['Gurgaon'] },
  { city: 'Faridabad', state: 'Haryana', country: 'India', lat: 28.4089, lng: 77.3178 },
  { city: 'Chandigarh', state: 'Chandigarh', country: 'India', lat: 30.7333, lng: 76.7794, aliases: ['Mohali'] },
  { city: 'Rajpura', state: 'Punjab', country: 'India', lat: 30.484, lng: 76.594, aliases: ['Chitkara University'] },
  { city: 'Patiala', state: 'Punjab', country: 'India', lat: 30.3398, lng: 76.3869 },
  { city: 'Amritsar', state: 'Punjab', country: 'India', lat: 31.634, lng: 74.8723 },
  { city: 'Ludhiana', state: 'Punjab', country: 'India', lat: 30.901, lng: 75.8573 },
  { city: 'Jalandhar', state: 'Punjab', country: 'India', lat: 31.326, lng: 75.5762 },
  { city: 'Hamirpur', state: 'Himachal Pradesh', country: 'India', lat: 31.6862, lng: 76.5213, aliases: ['NIT Hamirpur'] },
  { city: 'Shimla', state: 'Himachal Pradesh', country: 'India', lat: 31.1048, lng: 77.1734 },
  { city: 'Hyderabad', state: 'Telangana', country: 'India', lat: 17.385, lng: 78.4867 },
  { city: 'Warangal', state: 'Telangana', country: 'India', lat: 17.9689, lng: 79.5941 },
  { city: 'Chennai', state: 'Tamil Nadu', country: 'India', lat: 13.0827, lng: 80.2707, aliases: ['Madras', 'VIT Chennai'] },
  { city: 'Coimbatore', state: 'Tamil Nadu', country: 'India', lat: 11.0168, lng: 76.9558 },
  { city: 'Madurai', state: 'Tamil Nadu', country: 'India', lat: 9.9252, lng: 78.1198 },
  { city: 'Vellore', state: 'Tamil Nadu', country: 'India', lat: 12.9165, lng: 79.1325, aliases: ['VIT Vellore'] },
  { city: 'Tiruchengode', state: 'Tamil Nadu', country: 'India', lat: 11.3806, lng: 77.8944, aliases: ['KSR Kalvi Nagar', 'Namakkal'] },
  { city: 'Kolkata', state: 'West Bengal', country: 'India', lat: 22.5726, lng: 88.3639, aliases: ['Calcutta'] },
  { city: 'Kharagpur', state: 'West Bengal', country: 'India', lat: 22.346, lng: 87.232 },
  { city: 'Ahmedabad', state: 'Gujarat', country: 'India', lat: 23.0225, lng: 72.5714 },
  { city: 'Gandhinagar', state: 'Gujarat', country: 'India', lat: 23.2156, lng: 72.6369 },
  { city: 'Surat', state: 'Gujarat', country: 'India', lat: 21.1702, lng: 72.8311 },
  { city: 'Vadodara', state: 'Gujarat', country: 'India', lat: 22.3072, lng: 73.1812, aliases: ['Baroda'] },
  { city: 'Jaipur', state: 'Rajasthan', country: 'India', lat: 26.9124, lng: 75.7873 },
  { city: 'Udaipur', state: 'Rajasthan', country: 'India', lat: 24.5854, lng: 73.7125 },
  { city: 'Jodhpur', state: 'Rajasthan', country: 'India', lat: 26.2389, lng: 73.0243 },
  { city: 'Kota', state: 'Rajasthan', country: 'India', lat: 25.2138, lng: 75.8648 },
  { city: 'Indore', state: 'Madhya Pradesh', country: 'India', lat: 22.7196, lng: 75.8577 },
  { city: 'Bhopal', state: 'Madhya Pradesh', country: 'India', lat: 23.2599, lng: 77.4126 },
  { city: 'Gwalior', state: 'Madhya Pradesh', country: 'India', lat: 26.2183, lng: 78.1828 },
  { city: 'Jabalpur', state: 'Madhya Pradesh', country: 'India', lat: 23.1815, lng: 79.9864 },
  { city: 'Panaji', state: 'Goa', country: 'India', lat: 15.4909, lng: 73.8278, aliases: ['Goa'] },
  { city: 'Kochi', state: 'Kerala', country: 'India', lat: 9.9312, lng: 76.2673, aliases: ['Cochin'] },
  { city: 'Thiruvananthapuram', state: 'Kerala', country: 'India', lat: 8.5241, lng: 76.9366, aliases: ['Trivandrum'] },
  { city: 'Thrissur', state: 'Kerala', country: 'India', lat: 10.5276, lng: 76.2144 },
  { city: 'Kozhikode', state: 'Kerala', country: 'India', lat: 11.2588, lng: 75.7804, aliases: ['Calicut'] },
  { city: 'Bhubaneswar', state: 'Odisha', country: 'India', lat: 20.2961, lng: 85.8245 },
  { city: 'Rourkela', state: 'Odisha', country: 'India', lat: 22.2604, lng: 84.8536, aliases: ['NIT Rourkela'] },
  { city: 'Patna', state: 'Bihar', country: 'India', lat: 25.5941, lng: 85.1376 },
  { city: 'Visakhapatnam', state: 'Andhra Pradesh', country: 'India', lat: 17.6868, lng: 83.2185, aliases: ['Vizag'] },
  { city: 'Vijayawada', state: 'Andhra Pradesh', country: 'India', lat: 16.5062, lng: 80.648 },
  { city: 'Dehradun', state: 'Uttarakhand', country: 'India', lat: 30.3165, lng: 78.0322 },
  { city: 'Roorkee', state: 'Uttarakhand', country: 'India', lat: 29.8543, lng: 77.888 },
  { city: 'Guwahati', state: 'Assam', country: 'India', lat: 26.1445, lng: 91.7362 },
  { city: 'Raipur', state: 'Chhattisgarh', country: 'India', lat: 21.2514, lng: 81.6296 },
  { city: 'Ranchi', state: 'Jharkhand', country: 'India', lat: 23.3441, lng: 85.3096 },

  // United States
  { city: 'San Francisco', state: 'California', country: 'United States', lat: 37.7749, lng: -122.4194, aliases: ['SF'] },
  { city: 'San Jose', state: 'California', country: 'United States', lat: 37.3382, lng: -121.8863 },
  { city: 'Santa Clara', state: 'California', country: 'United States', lat: 37.3541, lng: -121.9552, aliases: ['Santa Clara Convention Center'] },
  { city: 'Pleasanton', state: 'California', country: 'United States', lat: 37.6624, lng: -121.8747 },
  { city: 'Los Angeles', state: 'California', country: 'United States', lat: 34.0522, lng: -118.2437, aliases: ['UCLA', 'USC'] },
  { city: 'San Diego', state: 'California', country: 'United States', lat: 32.7157, lng: -117.1611 },
  { city: 'La Jolla', state: 'California', country: 'United States', lat: 32.8328, lng: -117.2713, aliases: ['UC San Diego'] },
  { city: 'Isla Vista', state: 'California', country: 'United States', lat: 34.4133, lng: -119.861, aliases: ['Santa Barbara', 'UCSB'] },
  { city: 'Berkeley', state: 'California', country: 'United States', lat: 37.8715, lng: -122.273 },
  { city: 'Stanford', state: 'California', country: 'United States', lat: 37.4275, lng: -122.1697, aliases: ['Palo Alto'] },
  { city: 'New York', state: 'New York', country: 'United States', lat: 40.7128, lng: -74.006, aliases: ['NYC', 'New York City', 'Manhattan', 'Brooklyn'] },
  { city: 'Vestal', state: 'New York', country: 'United States', lat: 42.0851, lng: -76.0538, aliases: ['Binghamton'] },
  { city: 'Seattle', state: 'Washington', country: 'United States', lat: 47.6062, lng: -122.3321 },
  { city: 'Austin', state: 'Texas', country: 'United States', lat: 30.2672, lng: -97.7431 },
  { city: 'Dallas', state: 'Texas', country: 'United States', lat: 32.7767, lng: -96.797 },
  { city: 'Houston', state: 'Texas', country: 'United States', lat: 29.7604, lng: -95.3698 },
  { city: 'College Station', state: 'Texas', country: 'United States', lat: 30.628, lng: -96.3344 },
  { city: 'Boston', state: 'Massachusetts', country: 'United States', lat: 42.3601, lng: -71.0589, aliases: ['Cambridge MA', 'MIT'] },
  { city: 'Chicago', state: 'Illinois', country: 'United States', lat: 41.8781, lng: -87.6298 },
  { city: 'Atlanta', state: 'Georgia', country: 'United States', lat: 33.749, lng: -84.388 },
  { city: 'Miami', state: 'Florida', country: 'United States', lat: 25.7617, lng: -80.1918 },
  { city: 'Gainesville', state: 'Florida', country: 'United States', lat: 29.6516, lng: -82.3248 },
  { city: 'Denver', state: 'Colorado', country: 'United States', lat: 39.7392, lng: -104.9903 },
  { city: 'Washington', state: 'District of Columbia', country: 'United States', lat: 38.9072, lng: -77.0369, aliases: ['Washington DC', 'Washington, DC'] },
  { city: 'Alexandria', state: 'Virginia', country: 'United States', lat: 38.8048, lng: -77.0469 },
  { city: 'College Park', state: 'Maryland', country: 'United States', lat: 38.9897, lng: -76.9378, aliases: ['University of Maryland'] },
  { city: 'West Lafayette', state: 'Indiana', country: 'United States', lat: 40.4259, lng: -86.9081, aliases: ['Purdue'] },
  { city: 'Pittsburgh', state: 'Pennsylvania', country: 'United States', lat: 40.4406, lng: -79.9959 },
  { city: 'Philadelphia', state: 'Pennsylvania', country: 'United States', lat: 39.9526, lng: -75.1652 },
  { city: 'Ann Arbor', state: 'Michigan', country: 'United States', lat: 42.2808, lng: -83.743 },

  // Canada
  { city: 'Toronto', state: 'Ontario', country: 'Canada', lat: 43.6532, lng: -79.3832 },
  { city: 'North York', state: 'Ontario', country: 'Canada', lat: 43.7615, lng: -79.4111 },
  { city: 'Waterloo', state: 'Ontario', country: 'Canada', lat: 43.4643, lng: -80.5204 },
  { city: 'London', state: 'Ontario', country: 'Canada', lat: 42.9849, lng: -81.2453 },
  { city: 'Hamilton', state: 'Ontario', country: 'Canada', lat: 43.2557, lng: -79.8711 },
  { city: 'Ottawa', state: 'Ontario', country: 'Canada', lat: 45.4215, lng: -75.6972 },
  { city: 'Kingston', state: 'Ontario', country: 'Canada', lat: 44.2312, lng: -76.486 },
  { city: 'Oshawa', state: 'Ontario', country: 'Canada', lat: 43.8971, lng: -78.8658 },
  { city: 'Vancouver', state: 'British Columbia', country: 'Canada', lat: 49.2827, lng: -123.1207 },
  { city: 'Montreal', state: 'Quebec', country: 'Canada', lat: 45.5017, lng: -73.5673 },
  { city: 'Calgary', state: 'Alberta', country: 'Canada', lat: 51.0447, lng: -114.0719 },

  // United Kingdom
  { city: 'London', state: 'England', country: 'United Kingdom', lat: 51.5072, lng: -0.1276 },
  { city: 'Manchester', state: 'England', country: 'United Kingdom', lat: 53.4808, lng: -2.2426 },
  { city: 'Cambridge', state: 'England', country: 'United Kingdom', lat: 52.2053, lng: 0.1218 },
  { city: 'Oxford', state: 'England', country: 'United Kingdom', lat: 51.752, lng: -1.2577 },
  { city: 'Leeds', state: 'West Yorkshire', country: 'United Kingdom', lat: 53.8008, lng: -1.5491 },
  { city: 'Edinburgh', state: 'Scotland', country: 'United Kingdom', lat: 55.9533, lng: -3.1883 },
  { city: 'Bristol', state: 'England', country: 'United Kingdom', lat: 51.4545, lng: -2.5879 },

  // Europe
  { city: 'Berlin', state: 'Berlin', country: 'Germany', lat: 52.52, lng: 13.405 },
  { city: 'Munich', state: 'Bavaria', country: 'Germany', lat: 48.1351, lng: 11.582 },
  { city: 'Hamburg', state: 'Hamburg', country: 'Germany', lat: 53.5511, lng: 9.9937 },
  { city: 'Paris', state: 'Ile-de-France', country: 'France', lat: 48.8566, lng: 2.3522 },
  { city: 'Amsterdam', state: 'North Holland', country: 'Netherlands', lat: 52.3676, lng: 4.9041 },
  { city: 'Zurich', state: 'Zurich', country: 'Switzerland', lat: 47.3769, lng: 8.5417 },
  { city: 'Dublin', state: 'Leinster', country: 'Ireland', lat: 53.3498, lng: -6.2603 },
  { city: 'Madrid', state: 'Madrid', country: 'Spain', lat: 40.4168, lng: -3.7038 },
  { city: 'Barcelona', state: 'Catalonia', country: 'Spain', lat: 41.3874, lng: 2.1686 },
  { city: 'Lisbon', state: 'Lisbon', country: 'Portugal', lat: 38.7223, lng: -9.1393 },
  { city: 'Stockholm', state: 'Stockholm', country: 'Sweden', lat: 59.3293, lng: 18.0686 },
  { city: 'Warsaw', state: 'Masovia', country: 'Poland', lat: 52.2297, lng: 21.0122 },

  // Asia-Pacific & Middle East
  { city: 'Singapore', state: 'Central Region', country: 'Singapore', lat: 1.3521, lng: 103.8198 },
  { city: 'Chiang Mai', state: 'Chiang Mai', country: 'Thailand', lat: 18.7883, lng: 98.9853, aliases: ['Chang Wat Chiang Mai'] },
  { city: 'Bangkok', state: 'Bangkok', country: 'Thailand', lat: 13.7563, lng: 100.5018 },
  { city: 'Kuala Lumpur', state: 'Kuala Lumpur', country: 'Malaysia', lat: 3.139, lng: 101.6869 },
  { city: 'Tokyo', state: 'Tokyo', country: 'Japan', lat: 35.6762, lng: 139.6503 },
  { city: 'Osaka', state: 'Osaka', country: 'Japan', lat: 34.6937, lng: 135.5023 },
  { city: 'Seoul', state: 'Seoul', country: 'South Korea', lat: 37.5665, lng: 126.978 },
  { city: 'Sydney', state: 'New South Wales', country: 'Australia', lat: -33.8688, lng: 151.2093 },
  { city: 'Melbourne', state: 'Victoria', country: 'Australia', lat: -37.8136, lng: 144.9631 },
  { city: 'Brisbane', state: 'Queensland', country: 'Australia', lat: -27.4705, lng: 153.026 },
  { city: 'Dubai', state: 'Dubai', country: 'United Arab Emirates', lat: 25.2048, lng: 55.2708 },
  { city: 'Abu Dhabi', state: 'Abu Dhabi', country: 'United Arab Emirates', lat: 24.4539, lng: 54.3773 },
  { city: 'Riyadh', state: 'Riyadh', country: 'Saudi Arabia', lat: 24.7136, lng: 46.6753 },

  // Latin America & Africa
  { city: 'Sao Paulo', state: 'Sao Paulo', country: 'Brazil', lat: -23.5505, lng: -46.6333, aliases: ['São Paulo'] },
  { city: 'Mexico City', state: 'CDMX', country: 'Mexico', lat: 19.4326, lng: -99.1332 },
  { city: 'Buenos Aires', state: 'Buenos Aires', country: 'Argentina', lat: -34.6037, lng: -58.3816 },
  { city: 'Lagos', state: 'Lagos', country: 'Nigeria', lat: 6.5244, lng: 3.3792 },
  { city: 'Nairobi', state: 'Nairobi', country: 'Kenya', lat: -1.2921, lng: 36.8219 },
  { city: 'Cape Town', state: 'Western Cape', country: 'South Africa', lat: -33.9249, lng: 18.4241 },
];

const COUNTRY_ALIASES: Record<string, string> = {
  us: 'United States',
  usa: 'United States',
  'u.s.': 'United States',
  'u.s.a.': 'United States',
  'united states of america': 'United States',
  in: 'India',
  ind: 'India',
  bharat: 'India',
  ca: 'Canada',
  can: 'Canada',
  gb: 'United Kingdom',
  uk: 'United Kingdom',
  'u.k.': 'United Kingdom',
  england: 'United Kingdom',
  de: 'Germany',
  fr: 'France',
  nl: 'Netherlands',
  ch: 'Switzerland',
  ie: 'Ireland',
  es: 'Spain',
  pt: 'Portugal',
  se: 'Sweden',
  pl: 'Poland',
  sg: 'Singapore',
  th: 'Thailand',
  my: 'Malaysia',
  jp: 'Japan',
  kr: 'South Korea',
  au: 'Australia',
  ae: 'United Arab Emirates',
  uae: 'United Arab Emirates',
  'u.a.e.': 'United Arab Emirates',
  sa: 'Saudi Arabia',
  br: 'Brazil',
  mx: 'Mexico',
  ar: 'Argentina',
  ng: 'Nigeria',
  ke: 'Kenya',
  za: 'South Africa',
};

const STATE_ALIASES: Record<string, string> = {
  // US states
  al: 'Alabama',
  ak: 'Alaska',
  az: 'Arizona',
  ar: 'Arkansas',
  ca: 'California',
  co: 'Colorado',
  ct: 'Connecticut',
  de: 'Delaware',
  dc: 'District of Columbia',
  fl: 'Florida',
  ga: 'Georgia',
  hi: 'Hawaii',
  id: 'Idaho',
  il: 'Illinois',
  in: 'Indiana',
  ia: 'Iowa',
  ks: 'Kansas',
  ky: 'Kentucky',
  la: 'Louisiana',
  me: 'Maine',
  md: 'Maryland',
  ma: 'Massachusetts',
  mi: 'Michigan',
  mn: 'Minnesota',
  ms: 'Mississippi',
  mo: 'Missouri',
  mt: 'Montana',
  ne: 'Nebraska',
  nv: 'Nevada',
  nh: 'New Hampshire',
  nj: 'New Jersey',
  nm: 'New Mexico',
  ny: 'New York',
  nc: 'North Carolina',
  nd: 'North Dakota',
  oh: 'Ohio',
  ok: 'Oklahoma',
  or: 'Oregon',
  pa: 'Pennsylvania',
  ri: 'Rhode Island',
  sc: 'South Carolina',
  sd: 'South Dakota',
  tn: 'Tennessee',
  tx: 'Texas',
  ut: 'Utah',
  vt: 'Vermont',
  va: 'Virginia',
  wa: 'Washington',
  wv: 'West Virginia',
  wi: 'Wisconsin',
  wy: 'Wyoming',
  // Canada provinces
  on: 'Ontario',
  bc: 'British Columbia',
  qc: 'Quebec',
  ab: 'Alberta',
  // India states & UTs
  mp: 'Madhya Pradesh',
  mh: 'Maharashtra',
  ka: 'Karnataka',
  up: 'Uttar Pradesh',
  dl: 'Delhi',
  gj: 'Gujarat',
  rj: 'Rajasthan',
  wb: 'West Bengal',
  pb: 'Punjab',
  kl: 'Kerala',
  hp: 'Himachal Pradesh',
  ts: 'Telangana',
  tg: 'Telangana',
  ap: 'Andhra Pradesh',
  hr: 'Haryana',
  uk: 'Uttarakhand',
  od: 'Odisha',
  // Misc normalized
  'chang wat chiang mai': 'Chiang Mai',
};

export function normalizeGeoToken(value?: string | null): string {
  return (value || '').trim().toLowerCase();
}

export function normalizeCountryName(value?: string | null): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  const alias = COUNTRY_ALIASES[trimmed.toLowerCase()];
  return alias || trimmed;
}

export function normalizeStateName(value?: string | null, country?: string | null): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  // Avoid ambiguous 2-letter codes across countries
  if (lower === 'tn') {
    const c = normalizeCountryName(country).toLowerCase();
    return c === 'india' ? 'Tamil Nadu' : 'Tennessee';
  }
  if (lower === 'in') {
    const c = normalizeCountryName(country).toLowerCase();
    return c === 'united states' ? 'Indiana' : trimmed;
  }
  if (lower === 'ca') {
    const c = normalizeCountryName(country).toLowerCase();
    return c === 'united states' || !c ? 'California' : trimmed;
  }
  return STATE_ALIASES[lower] || trimmed;
}

/**
 * Great-circle distance between two lat/lng points in kilometers (Haversine formula).
 */
export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) return `${Math.max(0.1, Number(km.toFixed(1)))} km`;
  if (km < 100) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString()} km`;
}

export function composeLocationDisplay(
  city?: string | null,
  state?: string | null,
  country?: string | null,
  fallback?: string | null
): string {
  const parts = [city?.trim(), state?.trim(), country?.trim()].filter(Boolean) as string[];
  const deduped: string[] = [];
  for (const part of parts) {
    if (!deduped.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      deduped.push(part);
    }
  }
  if (deduped.length > 0) return deduped.join(', ');
  return (fallback || '').trim();
}

export function findDirectoryMatch(query: {
  city?: string | null;
  state?: string | null;
  country?: string | null;
  location?: string | null;
}): GeoLocationRecord | null {
  const countryNorm = normalizeCountryName(query.country);
  const stateNorm = normalizeStateName(query.state, countryNorm);
  const cityTok = normalizeGeoToken(query.city);
  const stateTok = normalizeGeoToken(stateNorm);
  const countryTok = normalizeGeoToken(countryNorm);
  const locTok = normalizeGeoToken(query.location);

  if (cityTok) {
    // 1. Exact city + country (+ state if given)
    const exact = LOCATION_DIRECTORY.find((entry) => {
      const cityMatch =
        entry.city.toLowerCase() === cityTok ||
        (entry.aliases || []).some((a) => a.toLowerCase() === cityTok);
      if (!cityMatch) return false;
      if (countryTok && entry.country.toLowerCase() !== countryTok) return false;
      if (stateTok && entry.state.toLowerCase() !== stateTok) return false;
      return true;
    });
    if (exact) return exact;

    // 2. City + country (ignoring state spelling variance)
    if (countryTok) {
      const cityCountry = LOCATION_DIRECTORY.find(
        (entry) =>
          entry.country.toLowerCase() === countryTok &&
          (entry.city.toLowerCase() === cityTok ||
            (entry.aliases || []).some((a) => a.toLowerCase() === cityTok))
      );
      if (cityCountry) return cityCountry;
    }

    // 3. City-only match
    const cityOnly = LOCATION_DIRECTORY.find(
      (entry) =>
        entry.city.toLowerCase() === cityTok ||
        (entry.aliases || []).some((a) => a.toLowerCase() === cityTok)
    );
    if (cityOnly) return cityOnly;
  }

  // 4. Match tokens or substrings inside free-text location string
  if (locTok && !['online', 'remote', 'virtual', 'global', 'worldwide'].includes(locTok)) {
    const tokens = locTok
      .split(/[,–\-|/]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    for (const token of tokens) {
      const match = LOCATION_DIRECTORY.find((entry) => {
        if (countryTok && entry.country.toLowerCase() !== countryTok) return false;
        return (
          entry.city.toLowerCase() === token ||
          (entry.aliases || []).some((a) => a.toLowerCase() === token)
        );
      });
      if (match) return match;
    }

    const substringMatch = LOCATION_DIRECTORY.find((entry) => {
      if (countryTok && entry.country.toLowerCase() !== countryTok) return false;
      if (entry.city.length >= 4 && locTok.includes(entry.city.toLowerCase())) return true;
      return (entry.aliases || []).some((a) => a.length >= 4 && locTok.includes(a.toLowerCase()));
    });
    if (substringMatch) return substringMatch;
  }

  // 5. State + Country fallback (e.g. "Goa, India" or a smaller town in an existing state)
  if (stateTok) {
    const stateMatch = LOCATION_DIRECTORY.find(
      (entry) =>
        entry.state.toLowerCase() === stateTok &&
        (!countryTok || entry.country.toLowerCase() === countryTok)
    );
    if (stateMatch) return stateMatch;
  }

  return null;
}

/**
 * Extracts normalized { country, state, city } from structured fields or legacy/external location text.
 */
export function extractLocationParts(input: GeoInput): {
  country: string;
  state: string;
  city: string;
} {
  let country = normalizeCountryName(input.country);
  let state = normalizeStateName(input.state, country);
  let city = (input.city || '').trim();

  if (!country || !state || !city) {
    const dirMatch = findDirectoryMatch({
      city,
      state,
      country,
      location: input.location,
    });
    if (dirMatch) {
      if (!country) country = dirMatch.country;
      if (!state) state = dirMatch.state;
      // Only fill city from directory if input city was missing and the match wasn't just a state-level fallback
      if (!city) {
        const locLower = normalizeGeoToken(input.location);
        const cityExplicit =
          locLower.includes(dirMatch.city.toLowerCase()) ||
          (dirMatch.aliases || []).some((a) => locLower.includes(a.toLowerCase()));
        if (cityExplicit || dirMatch.city.toLowerCase() === dirMatch.state.toLowerCase()) {
          city = dirMatch.city;
        }
      }
    }
  }

  if ((!country || !state || !city) && input.location) {
    const cleanLoc = input.location.trim();
    if (cleanLoc && !['online', 'remote', 'virtual', 'global', 'worldwide'].includes(cleanLoc.toLowerCase())) {
      const parts = cleanLoc
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 3) {
        const lastCountry = normalizeCountryName(parts[parts.length - 1]);
        if (!country) country = lastCountry;
        if (!state) state = normalizeStateName(parts[parts.length - 2], country);
        if (!city) city = parts[parts.length - 3];
      } else if (parts.length === 2) {
        const secondCountry = normalizeCountryName(parts[1]);
        const isKnownCountry = LOCATION_DIRECTORY.some(
          (e) => e.country.toLowerCase() === secondCountry.toLowerCase()
        );
        if (isKnownCountry) {
          if (!country) country = secondCountry;
          const firstAsState = normalizeStateName(parts[0], country);
          const isKnownState = LOCATION_DIRECTORY.some(
            (e) =>
              e.country.toLowerCase() === country.toLowerCase() &&
              e.state.toLowerCase() === firstAsState.toLowerCase()
          );
          if (isKnownState && !state) {
            state = firstAsState;
          } else if (!city) {
            city = parts[0];
          }
        } else {
          if (!city) city = parts[0];
          if (!state) state = normalizeStateName(parts[1], country);
        }
      }
    }
  }

  return { country, state, city };
}

export function resolveCoords(input: GeoInput): Coordinates | null {
  if (
    typeof input.latitude === 'number' &&
    Number.isFinite(input.latitude) &&
    typeof input.longitude === 'number' &&
    Number.isFinite(input.longitude)
  ) {
    return { lat: input.latitude, lng: input.longitude };
  }

  const match = findDirectoryMatch({
    city: input.city,
    state: input.state,
    country: input.country,
    location: input.location,
  });
  if (match) {
    return { lat: match.lat, lng: match.lng };
  }

  return null;
}

export function findNearestDirectoryCity(lat: number, lng: number, maxKm = 80): GeoLocationRecord | null {
  let closest: GeoLocationRecord | null = null;
  let bestDist = Infinity;
  for (const entry of LOCATION_DIRECTORY) {
    const dist = haversineDistanceKm(lat, lng, entry.lat, entry.lng);
    if (dist < bestDist && dist <= maxKm) {
      bestDist = dist;
      closest = entry;
    }
  }
  return closest;
}
