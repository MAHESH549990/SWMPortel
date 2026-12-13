import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const spec = JSON.parse(await readFile(new URL('../../docs/api/openapi.json', import.meta.url), 'utf8'));
const gpsOperations = [
  ['/api/v1/admin/pickups/tracking', 'get'],
  ['/api/v1/driver/pickups/{pickupId}/tracking/start', 'post'],
  ['/api/v1/driver/pickups/{pickupId}/tracking/stop', 'post'],
  ['/api/v1/location-ingest/{sessionId}', 'post'],
  ['/api/v1/staff/pickup-tracking', 'get'],
];

function operation(path, method) {
  const result = spec.paths[path]?.[method];
  assert.ok(result, `OpenAPI operation is missing: ${method.toUpperCase()} ${path}`);
  return result;
}

test('pickup photo and timeline expose only authorized evidence and optional approved bounds', () => {
  const path = '/api/v1/pickup-evidence/{pickupId}';
  const photo = operation(path + '/photo', 'get');
  const timeline = operation(path + '/timeline', 'get');
  for (const endpoint of [photo, timeline]) {
    assert.deepEqual(endpoint.security, [{ sessionCookie: [] }, { mobileBearer: [] }]);
    assert.ok(endpoint.responses[404]);
  }
  assert.deepEqual(photo.parameters.find(p => p.name === 'copy').schema.enum, ['stamped']);
  assert.equal(photo.responses[200].content['application/pdf'], undefined);
  assert.ok(photo.responses[409]);
  const event = timeline.responses[200].content['application/json'].schema.properties.data.properties.events.items;
  assert.deepEqual(Object.keys(event.properties), ['label', 'at', 'weightKg']);
  assert.equal(event.additionalProperties, false);
  const bounds = spec.components.schemas.PickupTrackingSession.properties.approvedBounds;
  assert.deepEqual(bounds.required, ['south', 'west', 'north', 'east']);
});

test('documents all five implemented GPS operations with unique operation IDs', () => {
  const allIds = Object.values(spec.paths).flatMap((path) => Object.values(path))
    .map((item) => item.operationId).filter(Boolean);
  assert.equal(new Set(allIds).size, allIds.length, 'OpenAPI operation IDs must be unique');

  for (const [path, method] of gpsOperations) {
    const item = operation(path, method);
    assert.ok(item.operationId);
    assert.ok(item.responses['200'] || item.responses['201'] || item.responses['202']);
    assert.ok(item.responses['200']?.content?.['application/json']?.schema?.$ref
      || item.responses['201']?.content?.['application/json']?.schema?.$ref
      || item.responses['202']?.content?.['application/json']?.schema?.$ref);
  }
});

test('GPS contract matches explicit consent, CSRF, and the capability-token location upload', () => {
  const start = operation('/api/v1/driver/pickups/{pickupId}/tracking/start', 'post');
  assert.equal(start.requestBody.content['application/json'].schema.$ref, '#/components/schemas/DriverTrackingConsentRequest');
  assert.equal(spec.components.schemas.DriverTrackingConsentRequest.properties.consent.const, true);
  const startCsrf = start.parameters.find((item) => item.name === 'X-CSRF-Token');
  assert.equal(startCsrf.required, false, 'mobile bearer sessions do not use cookie CSRF');
  assert.match(startCsrf.description, /Required for a web cookie session/);
  assert.deepEqual(start.security, [{ sessionCookie: [] }, { mobileBearer: [] }]);

  const stop = operation('/api/v1/driver/pickups/{pickupId}/tracking/stop', 'post');
  const stopCsrf = stop.parameters.find((item) => item.name === 'X-CSRF-Token');
  assert.equal(stopCsrf.required, false, 'mobile bearer sessions do not use cookie CSRF');
  assert.match(stopCsrf.description, /Required for a web cookie session/);
  assert.deepEqual(stop.security, [{ sessionCookie: [] }, { mobileBearer: [] }]);

  const ingest = operation('/api/v1/location-ingest/{sessionId}', 'post');
  assert.deepEqual(ingest.security, []);
  assert.ok(ingest.parameters.some((item) => item.name === 'X-SWM-Tracking-Token' && item.required));
  assert.equal(ingest.requestBody.content['application/json'].schema.$ref, '#/components/schemas/DriverLocationPointRequest');
  const point = spec.components.schemas.DriverLocationPointRequest;
  assert.deepEqual(point.required, ['latitude', 'longitude', 'accuracy', 'time']);
  assert.equal(point.properties.latitude.minimum, -90);
  assert.equal(point.properties.latitude.maximum, 90);
  assert.equal(point.properties.longitude.minimum, -180);
  assert.equal(point.properties.longitude.maximum, 180);
  assert.equal(point.properties.accuracy.maximum, 5000);
});

test('GPS response references resolve and scoped tracking documents supervisor-only access', () => {
  const staff = operation('/api/v1/staff/pickup-tracking', 'get');
  assert.match(staff.description, /Supervisor/);
  assert.match(staff.description, /municipal staff are denied/);
  for (const [path, method] of gpsOperations) {
    const item = operation(path, method);
    const success = item.responses['200'] || item.responses['201'] || item.responses['202'];
    const ref = success.content['application/json'].schema.$ref;
    assert.ok(spec.components.schemas[ref.split('/').at(-1)], `Missing response schema ${ref}`);
  }

  const unresolved = [];
  const visit = (value) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    if (typeof value.$ref === 'string' && value.$ref.startsWith('#/components/schemas/')) {
      const name = value.$ref.split('/').at(-1);
      if (!spec.components.schemas[name]) unresolved.push(value.$ref);
    }
    Object.values(value).forEach(visit);
  };
  visit(spec);
  assert.deepEqual(unresolved, []);
});
