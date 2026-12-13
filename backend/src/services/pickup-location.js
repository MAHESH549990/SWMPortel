import { pool } from '../db/pool.js';

export function approvedBounds(row) {
  const bounds = [row.geofence_min_lat, row.geofence_min_lng, row.geofence_max_lat, row.geofence_max_lng];
  if (bounds.some(v => v == null || !Number.isFinite(Number(v)))) return null;
  const [south, west, north, east] = bounds.map(Number);
  return { south, west, north, east };
}

// Delivery can be delayed. Display the latest capture in this consent window,
// even when an older point arrived later. Keep subqueries out of TiDB JOIN ON.
export async function getLatestPickupPoints(sessionIds, executor = pool) {
  const ids = [...new Set(sessionIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!ids.length) return new Map();

  const placeholders = ids.map(() => '?').join(',');
  const [rows] = await executor.execute(
    `SELECT tracking_session_id,latitude,longitude,accuracy_m,captured_at,geofence_status
     FROM (
       SELECT p.tracking_session_id,p.latitude,p.longitude,p.accuracy_m,p.captured_at,p.geofence_status,
              ROW_NUMBER() OVER (PARTITION BY p.tracking_session_id ORDER BY p.captured_at DESC,p.id DESC) AS recency
       FROM pickup_location_points p
       JOIN pickup_location_tracking_sessions s ON s.id=p.tracking_session_id
       WHERE p.tracking_session_id IN (${placeholders}) AND p.captured_at >= s.consented_at
     ) ranked WHERE recency=1`,
    ids,
  );
  return new Map(rows.map((row) => [Number(row.tracking_session_id), row]));
}
