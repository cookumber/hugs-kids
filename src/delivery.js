/* Delivery fees by distance from the shop.
   Fee = DELIVERY_BASE + DELIVERY_PER_KM x straight-line km, rounded to the nearest 50 Birr.
   Defaults (100 + 30/km) give 250 Birr for 22 Mazoria -> Civil Service University (about 5 km),
   the price the shop last paid. Change them in wrangler.toml. */

// Areas members can pick when they don't share their location. Approximate centres:
// fine for pricing in 50 Birr steps, and the member's exact location is better.
export const AREAS = [
  ["4 Kilo", 9.0335, 38.7630], ["6 Kilo", 9.0450, 38.7610], ["Ayat", 9.0300, 38.8850],
  ["Bole Atlas", 8.9975, 38.7830], ["Bole Medhanialem", 8.9960, 38.7870], ["Bole Rwanda", 8.9940, 38.8000],
  ["CMC", 9.0215, 38.8490], ["Civil Service University", 9.0231, 38.8322], ["Gerji", 8.9955, 38.8150],
  ["Gofa", 8.9825, 38.7450], ["Gotera", 8.9850, 38.7570], ["Haya Hulet", 9.0130, 38.7800],
  ["Jemo", 8.9580, 38.7080], ["Kazanchis", 9.0180, 38.7660], ["Kotebe", 9.0340, 38.8600],
  ["Lebu", 8.9550, 38.7230], ["Megenagna", 9.0200, 38.8020], ["Merkato", 9.0300, 38.7400],
  ["Mexico", 9.0100, 38.7450], ["Old Airport", 8.9850, 38.7270], ["Piassa", 9.0350, 38.7520],
  ["Sarbet", 8.9950, 38.7350], ["Saris", 8.9600, 38.7580], ["Summit", 8.9970, 38.8620],
];

export function deliveryConfig(env) {
  const lat = parseFloat(env.SHOP_LAT), lng = parseFloat(env.SHOP_LNG);
  return {
    on: String(env.DELIVERY || "on") !== "off" && Number.isFinite(lat) && Number.isFinite(lng),
    lat, lng,
    base: parseInt(env.DELIVERY_BASE || "100", 10) || 0,
    perKm: parseInt(env.DELIVERY_PER_KM || "30", 10) || 0,
    maxKm: parseFloat(env.DELIVERY_MAX_KM || "15") || 15,
  };
}

export function km(aLat, aLng, bLat, bLng) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* Returns { km, fee } or { km, fee: null } when it's too far to quote. */
export function quote(cfg, lat, lng) {
  const d = km(cfg.lat, cfg.lng, lat, lng);
  if (d > cfg.maxKm) return { km: d, fee: null };
  return { km: d, fee: Math.max(cfg.base, Math.round((cfg.base + cfg.perKm * d) / 50) * 50) };
}
