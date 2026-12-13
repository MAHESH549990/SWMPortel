// An excess on one source must never cancel out a shortage on another.
export async function canAcceptPickup(connection, pickup) {
  if (pickup.gps_check !== 'inside' || pickup.photo_status !== 'uploaded') return false;
  const [[evidence]] = await connection.execute(
    `SELECT COUNT(*) AS sources,
       SUM(CASE WHEN a.collected_weight_kg IS NULL OR a.requested_weight_kg <> a.collected_weight_kg
                     OR a.requested_weight_kg <= 0 THEN 1 ELSE 0 END) AS mismatches,
       SUM(a.collected_weight_kg) AS collected,
       (SELECT COUNT(*) FROM pickup_photos WHERE pickup_id=? AND driver_user_id=?) AS photos
     FROM pickup_log_allocations a WHERE a.pickup_id=?`,
    [pickup.id, pickup.driver_user_id, pickup.id],
  );
  return Number(evidence.sources) > 0 && Number(evidence.mismatches) === 0 &&
    Number(evidence.photos) === 1 && Number(evidence.collected) === Number(pickup.actual_weight_kg);
}
