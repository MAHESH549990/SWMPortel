import { pool } from '../db/pool.js';

// Fetch each session's most recently received point without a correlated
// subquery in JOIN ... ON (TiDB does not support that form).
export async function getLatestPickupPoints(sessionIds, executor = pool) {
  const ids = [...new Set(sessionIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!ids.length) return new Map();

  const placeholders = ids.map(() => '?').join(',');
  const [rows] = await executor.execute(
    `SELECT point.tracking_session_id,point.latitude,point.longitude,point.accuracy_m,
        point.captured_at,point.geofence_status
     FROM pickup_location_points point
     JOIN (
       SELECT tracking_session_id,MAX(id) AS latest_point_id
       FROM pickup_location_points
       WHERE tracking_session_id IN (${placeholders})
       GROUP BY tracking_session_id
     ) latest ON latest.latest_point_id=point.id`,
    ids,
  );
  return new Map(rows.map((row) => [Number(row.tracking_session_id), row]));
}
