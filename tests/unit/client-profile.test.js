import test from 'node:test';
import assert from 'node:assert/strict';
import { clientProfileSchema } from '../../backend/src/validators/client-profile.js';

const validProfile = () => ({
  companyName: 'Example Works', address: 'Industrial Area, India',
  geofence: { minLat: null, minLng: null, maxLat: null, maxLng: null },
  contacts: [
    { name: 'A User', designation: 'Manager', mobile: '+91 98765 43210', email: 'a@example.org' },
    { name: '', designation: '', mobile: '', email: '' },
    { name: '', designation: '', mobile: '', email: '' },
  ],
  productsManufactured: 'Steel components', productionCapacity: 2.5,
  productionCapacityUnit: 'tonnes/year', cpcbPortalId: 'PORTAL-123', manpower: 40,
  otherDetails: '', customFields: {}, reason: '', version: 1,
});

test('accepts a complete profile with three contacts and optional geofence', () => {
  const parsed = clientProfileSchema.safeParse(validProfile());
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.contacts.length, 3);
});

test('rejects partial or reversed geofence bounds', () => {
  const partial = validProfile();
  partial.geofence.minLat = 20;
  assert.equal(clientProfileSchema.safeParse(partial).success, false);
  const reversed = validProfile();
  reversed.geofence = { minLat: 25, minLng: 75, maxLat: 20, maxLng: 80 };
  assert.equal(clientProfileSchema.safeParse(reversed).success, false);
});

test('rejects invalid contact details, negative quantities, and unexpected fields', () => {
  const badContact = validProfile();
  badContact.contacts[0].mobile = 'call me';
  assert.equal(clientProfileSchema.safeParse(badContact).success, false);
  const badCapacity = validProfile();
  badCapacity.productionCapacity = -1;
  assert.equal(clientProfileSchema.safeParse(badCapacity).success, false);
  const extra = { ...validProfile(), role: 'admin' };
  assert.equal(clientProfileSchema.safeParse(extra).success, false);
});
