import { Router } from 'express';
import { env } from '../config/env.js';
import { canTestContact } from '../integrations/email.js';
import { clientProfileSchema } from '../validators/client-profile.js';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { loadDynamicFieldDefinitions, validateDynamicFieldValues } from '../services/dynamic-fields.js';

const router = Router();

const fieldsFrom = (profile) => ({
  company_name: profile.companyName, address: profile.address,
  geofence_min_lat: profile.geofence.minLat, geofence_min_lng: profile.geofence.minLng,
  geofence_max_lat: profile.geofence.maxLat, geofence_max_lng: profile.geofence.maxLng,
  products_manufactured: profile.productsManufactured,
  production_capacity: profile.productionCapacity,
  production_capacity_unit: profile.productionCapacityUnit,
  cpcb_portal_id: profile.cpcbPortalId, manpower: profile.manpower,
  other_details: profile.otherDetails, custom_fields: JSON.stringify(profile.customFields), custom_fields_version: profile.customFieldsVersion,
});

async function replaceContacts(connection, profileId, contacts) {
  await connection.execute('DELETE FROM client_profile_contacts WHERE profile_id = ?', [profileId]);
  for (const [index, contact] of contacts.entries()) {
    await connection.execute(
      'INSERT INTO client_profile_contacts (profile_id, contact_order, name, designation, mobile, email) VALUES (?, ?, ?, ?, ?, ?)',
      [profileId, index + 1, contact.name || null, contact.designation || null, contact.mobile || null, contact.email || null],
    );
  }
}

async function updateProfile(connection, profileId, profile, status) {
  const fields = fieldsFrom(profile);
  await connection.execute(
    `UPDATE client_profiles SET company_name=?, address=?, geofence_min_lat=?, geofence_min_lng=?, geofence_max_lat=?, geofence_max_lng=?, products_manufactured=?, production_capacity=?, production_capacity_unit=?, cpcb_portal_id=?, manpower=?, other_details=?, custom_fields=?, custom_fields_version=?, onboarding_status=?, version=version+1 WHERE id=?`,
    [...Object.values(fields), status, profileId],
  );
  await replaceContacts(connection, profileId, profile.contacts);
}

router.use(requireUser);
router.get('/me/profile', requireRole('client'), async (req, res, next) => {
  try {
    const [[profileRows], [fields]] = await Promise.all([pool.execute('SELECT p.*, p.id AS profile_record_id FROM client_profiles p WHERE p.client_user_id=? LIMIT 1', [req.user.id]), pool.execute("SELECT field_key,label,field_type,is_required,options,schema_version FROM dynamic_field_definitions WHERE form_key='form1' AND active=1 ORDER BY sort_order,id LIMIT 40")]);
    const profile = profileRows[0];
    const dynamicFields = fields.map((field) => ({ ...field, isRequired: Boolean(field.is_required), schemaVersion: Number(field.schema_version), options: typeof field.options === 'string' ? JSON.parse(field.options) : field.options || [] }));
    const pickupEmail = { enabled: env.email.enabled, codeRequired: env.requirePickupOtp };
    if (!profile) return res.json({ data: { profile: null, pendingRequest: null, fields: dynamicFields, pickupEmail } });
    const profileId = profile.profile_record_id ?? profile.id ?? profile.ID;
    if (profileId == null) throw new TypeError('Client profile primary key was not returned by the database.');
    const [[contacts], [pendingRows], [lastReviewRows]] = await Promise.all([
      pool.execute('SELECT contact_order, name, designation, mobile, email, mobile_verified_at, email_verified_at FROM client_profile_contacts WHERE profile_id=? ORDER BY contact_order', [profileId]),
      pool.execute("SELECT id, request_type, status, reason, created_at FROM client_profile_requests WHERE profile_id=? AND status='pending' ORDER BY id DESC LIMIT 1", [profileId]),
      pool.execute("SELECT id, request_type, status, reason, review_remarks, proposed_profile, reviewed_at FROM client_profile_requests WHERE profile_id=? AND status IN ('approved','rejected') ORDER BY id DESC LIMIT 1", [profileId]),
    ]);
    if (profile.onboarding_status === 'approved' && Number(contacts[0]?.contact_order) === 1 &&
        canTestContact(req, contacts[0].email)) {
      pickupEmail.enabled = true;
      pickupEmail.testOnly = true;
    }
    const pending = pendingRows[0];
    const lastReview = lastReviewRows[0];
    if (lastReview?.proposed_profile && typeof lastReview.proposed_profile === 'string') lastReview.proposed_profile = JSON.parse(lastReview.proposed_profile);
    res.json({ data: { pickupEmail, fields: dynamicFields, profile: {
      id: Number(profileId), companyName: profile.company_name || '', address: profile.address || '',
      geofence: { minLat: profile.geofence_min_lat == null ? null : Number(profile.geofence_min_lat), minLng: profile.geofence_min_lng == null ? null : Number(profile.geofence_min_lng), maxLat: profile.geofence_max_lat == null ? null : Number(profile.geofence_max_lat), maxLng: profile.geofence_max_lng == null ? null : Number(profile.geofence_max_lng) },
      contacts: Array.from({ length: 3 }, (_, i) => { const c = contacts[i]; return { name: c?.name || '', designation: c?.designation || '', mobile: c?.mobile || '', email: c?.email || '', mobileVerified: Boolean(c?.mobile_verified_at), emailVerified: Boolean(c?.email_verified_at) }; }),
      productsManufactured: profile.products_manufactured || '', productionCapacity: profile.production_capacity == null ? null : Number(profile.production_capacity), productionCapacityUnit: profile.production_capacity_unit || '', cpcbPortalId: profile.cpcb_portal_id || '', manpower: profile.manpower == null ? null : Number(profile.manpower), otherDetails: profile.other_details || '', customFields: typeof profile.custom_fields === 'string' ? JSON.parse(profile.custom_fields) : profile.custom_fields || {}, customFieldsVersion: Number(profile.custom_fields_version || 1), onboardingStatus: profile.onboarding_status, reviewRemarks: profile.review_remarks || '', version: Number(profile.version), updatedAt: profile.updated_at,
    }, pendingRequest: pending ? { ...pending, id: Number(pending.id) } : null, lastReview: lastReview ? { ...lastReview, id: Number(lastReview.id) } : null } });
  } catch (error) { next(error); }
});

router.put('/me/profile', requireCsrf, requireRole('client'), async (req, res, next) => {
  const intent = req.body?.intent;
  const { intent: _intent, ...candidate } = req.body || {};
  const parsed = clientProfileSchema.safeParse(candidate);
  if (!parsed.success || !['draft', 'submit'].includes(intent)) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.success ? 'Choose save draft or submit for review.' : parsed.error.issues[0]?.message || 'Check the profile fields and try again.' } });
  const profile = parsed.data;
  const isComplete = Boolean(profile.companyName && profile.address && profile.productsManufactured && profile.productionCapacity !== null && profile.productionCapacityUnit && profile.cpcbPortalId && profile.manpower !== null && profile.contacts[0].name && profile.contacts[0].mobile);
  if (intent === 'submit' && !isComplete) return res.status(422).json({ error: { code: 'PROFILE_INCOMPLETE', message: 'Complete company, address, products, capacity, CPCB ID, manpower, and the primary contact before submitting.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const definitions = await loadDynamicFieldDefinitions(connection, 'form1');
    const custom = validateDynamicFieldValues(definitions, profile.customFields, { requireRequired: intent === 'submit' });
    if (custom.error) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_CUSTOM_FIELDS', message: custom.error } }); }
    profile.customFields = custom.values;
    profile.customFieldsVersion = custom.schemaVersion;
    const [[existing]] = await connection.execute('SELECT * FROM client_profiles WHERE client_user_id=? FOR UPDATE', [req.user.id]);
    if (existing) {
      const [[pending]] = await connection.execute("SELECT id FROM client_profile_requests WHERE profile_id=? AND status='pending' LIMIT 1", [existing.id]);
      if (pending) { await connection.rollback(); return res.status(409).json({ error: { code: 'PROFILE_REVIEW_PENDING', message: 'A profile request is already awaiting administrator review.' } }); }
      if (existing.onboarding_status !== 'draft') {
        if (intent === 'draft') { await connection.rollback(); return res.status(409).json({ error: { code: 'REVIEW_REQUIRED', message: 'Changes to a submitted profile must be sent for administrator review.' } }); }
        if (profile.version !== Number(existing.version)) { await connection.rollback(); return res.status(409).json({ error: { code: 'STALE_PROFILE', message: 'This profile changed since it was loaded. Reload before requesting an edit.' } }); }
        await connection.execute("INSERT INTO client_profile_requests (profile_id, requested_by, request_type, base_version, proposed_profile, reason) VALUES (?, ?, 'edit', ?, ?, ?)", [existing.id, req.user.id, existing.version, JSON.stringify(profile), profile.reason || null]);
        await connection.commit();
        return res.status(202).json({ data: { status: 'pending_review' }, message: 'Your profile changes were sent to an administrator for review.' });
      }
      await updateProfile(connection, existing.id, profile, intent === 'submit' ? 'pending_review' : 'draft');
      if (intent === 'submit') await connection.execute("INSERT INTO client_profile_requests (profile_id, requested_by, request_type, base_version, proposed_profile) VALUES (?, ?, 'initial', ?, ?)", [existing.id, req.user.id, Number(existing.version) + 1, JSON.stringify(profile)]);
    } else {
      const values = fieldsFrom(profile);
      const [result] = await connection.execute(
        `INSERT INTO client_profiles (client_user_id, company_name, address, geofence_min_lat, geofence_min_lng, geofence_max_lat, geofence_max_lng, products_manufactured, production_capacity, production_capacity_unit, cpcb_portal_id, manpower, other_details, custom_fields, custom_fields_version, onboarding_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user.id, ...Object.values(values), intent === 'submit' ? 'pending_review' : 'draft'],
      );
      await replaceContacts(connection, result.insertId, profile.contacts);
      if (intent === 'submit') await connection.execute("INSERT INTO client_profile_requests (profile_id, requested_by, request_type, base_version, proposed_profile) VALUES (?, ?, 'initial', 1, ?)", [result.insertId, req.user.id, JSON.stringify(profile)]);
    }
    await connection.commit();
    res.status(intent === 'submit' ? 202 : 200).json({ data: { status: intent === 'submit' ? 'pending_review' : 'draft' }, message: intent === 'submit' ? 'Your client profile was sent for administrator review.' : 'Your draft profile was saved.' });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

export default router;
