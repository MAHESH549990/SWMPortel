import { notifyUser } from './notifications.js';
import { stampBags } from './bags.js';

export async function latestRevision(db, pickupId) {
  const [[row]] = await db.execute('SELECT id FROM pickup_corrections WHERE pickup_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE', [pickupId]);
  return Number(row?.id || 0);
}

// Called only after locking the pickup and checking admin or supervisor scope.
export async function reviewRevision(db, req, res, pickup, input) {
  const pickupId = pickup.id;
  if (await latestRevision(db,pickupId) !== (input.revision ?? 0)) {
    await db.rollback();
    res.status(409).json({error:{code:'STALE_REVIEW',message:'The evidence changed. Reload and review the new submission.'}});
    return true;
  }
  if (input.decision !== 'correction') return false;
  const [[submission]] = await db.execute('SELECT * FROM pickup_driver_submissions WHERE pickup_id=? FOR UPDATE',[pickupId]);
  const [[photo]] = await db.execute('SELECT * FROM pickup_photos WHERE pickup_id=? AND driver_user_id=? FOR UPDATE',[pickupId,pickup.driver_user_id]);
  const [sources] = await db.execute('SELECT daily_waste_log_id,requested_weight_kg,collected_weight_kg FROM pickup_log_allocations WHERE pickup_id=? ORDER BY daily_waste_log_id FOR UPDATE',[pickupId]);
  if (!photo || !sources.length || submission.client_confirmation_status === 'confirmed') {
    await db.rollback();
    res.status(409).json({error:{code:'CORRECTION_UNAVAILABLE',message:'This pickup cannot be reopened.'}});
    return true;
  }
  const [result] = await db.execute(
    `INSERT INTO pickup_corrections (pickup_id,requested_by,reason,submission_json,allocations_json,storage_key,mime_type,byte_size,sha256,uploaded_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [pickupId,req.user.id,input.remarks,JSON.stringify(submission),JSON.stringify(sources),photo.storage_key,photo.mime_type,photo.byte_size,photo.sha256,photo.uploaded_at]);
  await db.execute("UPDATE auth_challenges SET consumed_at=UTC_TIMESTAMP() WHERE purpose='pickup_confirmation' AND resource_id=? AND consumed_at IS NULL",[pickupId]);
  await db.execute("UPDATE pickups SET status='assigned' WHERE id=?",[pickupId]);
  await db.execute(`UPDATE pickup_driver_submissions SET review_status='correction_requested',review_remarks=?,reviewed_at=UTC_TIMESTAMP(),
    reviewer_user_id=?,photo_status='replacement_required' WHERE pickup_id=?`, [input.remarks,req.user.id,pickupId]);
  await stampBags(db,pickupId,req.user.id,'correction_requested');
  await db.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
    [req.user.id,pickup.client_user_id,'pickup.correction_requested',JSON.stringify({pickupId,revision:result.insertId}),req.requestId]);
  await notifyUser(db, { userId: pickup.driver_user_id, eventKey: 'pickup.correction:' + result.insertId,
    severity: 'warning', title: 'Correction requested for pickup #' + pickupId, message:input.remarks, href:'/driver/pickups' });
  await db.commit();
  res.json({data:{id:pickupId,status:'assigned',revision:Number(result.insertId)},message:'Evidence saved. The assigned driver can submit a correction.'});
  return true;
}

export const parseSnapshot = value => typeof value === 'string' ? JSON.parse(value) : value;
