import { createHash } from 'node:crypto';

export function hashTrackingToken(token) {
  return createHash('sha256').update(String(token)).digest();
}

export function classifyPickupGeofence(latitude, longitude, profile) {
  if (!profile || [profile.geofence_min_lat, profile.geofence_min_lng, profile.geofence_max_lat, profile.geofence_max_lng].some((value) => value == null)) return 'no_geofence';
  const inside = latitude >= Number(profile.geofence_min_lat)
    && latitude <= Number(profile.geofence_max_lat)
    && longitude >= Number(profile.geofence_min_lng)
    && longitude <= Number(profile.geofence_max_lng);
  return inside ? 'inside' : 'outside';
}

export function locationCapturedAt(epochMilliseconds) {
  const value = Number(epochMilliseconds);
  if (!Number.isSafeInteger(value) || value < 1) return null;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date : null;
}
