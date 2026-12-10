import { pool } from '../db/pool.js';

const forbidden = (res) => res.status(403).json({ error: { code: 'MRF_ACCESS_DENIED', message: 'An administrator has not granted MRF operator access to this account.' } });
const notFound = (res) => res.status(404).json({ error: { code: 'MRF_RECORD_NOT_FOUND', message: 'The facility or record was not found in your assigned scope.' } });

export function requireMrfFacilityScope(resolveFacilityId, { resolveClientUserId } = {}) {
  return async (req, res, next) => {
    if (req.user?.role === 'admin') return next();
    if (req.user?.role !== 'supervisor') return forbidden(res);

    try {
      const [[permission]] = await pool.execute(
        "SELECT user_id FROM user_tab_permissions WHERE user_id=? AND tab_key='mrf_operations' LIMIT 1",
        [req.user.id],
      );
      if (!permission) return forbidden(res);

      const rawFacilityId = await resolveFacilityId(req);
      const facilityId = Number(rawFacilityId);
      if (!Number.isSafeInteger(facilityId) || facilityId < 1) return notFound(res);
      const [[scope]] = await pool.execute(
        'SELECT facility_id FROM user_facility_scopes WHERE user_id=? AND facility_id=? LIMIT 1',
        [req.user.id, facilityId],
      );
      if (!scope) return notFound(res);

      if (resolveClientUserId) {
        const rawClientUserId = await resolveClientUserId(req);
        const clientUserId = Number(rawClientUserId);
        if (!Number.isSafeInteger(clientUserId) || clientUserId < 1) return notFound(res);
        const [[clientScope]] = await pool.execute(
          'SELECT client_user_id FROM user_client_scopes WHERE user_id=? AND client_user_id=? LIMIT 1',
          [req.user.id, clientUserId],
        );
        if (!clientScope) return notFound(res);
      }

      req.mrfFacilityId = facilityId;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
