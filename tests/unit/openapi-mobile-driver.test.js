import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const spec = JSON.parse(await readFile(new URL('../../docs/api/openapi.json', import.meta.url), 'utf8'));

function operation(path, method) {
  const item = spec.paths[path]?.[method];
  assert.ok(item, `OpenAPI operation is missing: ${method.toUpperCase()} ${path}`);
  return item;
}

test('driver mobile login is driver-only bearer auth with a short-lived secure token response', () => {
  const login = operation('/api/v1/auth/mobile/login', 'post');
  assert.deepEqual(login.security, []);
  assert.match(login.description, /active driver role only/);
  assert.equal(login.requestBody.content['application/json'].schema.$ref, '#/components/schemas/LoginRequest');
  const response = spec.components.schemas.MobileLoginResponse.properties.data.properties;
  assert.equal(response.accessToken.minLength, 43);
  assert.equal(response.accessToken.maxLength, 43);
  assert.equal(response.tokenType.const, 'Bearer');

  const logout = operation('/api/v1/auth/mobile/logout', 'post');
  assert.deepEqual(logout.security, [{ mobileBearer: [] }]);
});

test('native driver APIs accept bearer sessions and can revoke GPS capability after login expiry', () => {
  const me = operation('/api/v1/auth/me', 'get');
  assert.deepEqual(me.security, [{ sessionCookie: [] }, { mobileBearer: [] }]);
  const list = operation('/api/v1/driver/pickups', 'get');
  assert.deepEqual(list.security, [{ sessionCookie: [] }, { mobileBearer: [] }]);
  for (const suffix of ['start', 'stop']) {
    const item = operation(`/api/v1/driver/pickups/{pickupId}/tracking/${suffix}`, 'post');
    assert.deepEqual(item.security, [{ sessionCookie: [] }, { mobileBearer: [] }]);
    assert.equal(item.parameters.find((parameter) => parameter.name === 'pickupId').required, true);
    assert.equal(item.parameters.find((parameter) => parameter.name === 'X-CSRF-Token').required, false);
  }
  const stop = operation('/api/v1/location-ingest/{sessionId}/stop', 'post');
  assert.deepEqual(stop.security, []);
  assert.ok(stop.parameters.some((parameter) => parameter.name === 'X-SWM-Tracking-Token' && parameter.required));
  assert.equal(stop.responses['200'].content['application/json'].schema.$ref, '#/components/schemas/DriverLocationStopResponse');
});

test('all OpenAPI references resolve and all operation IDs remain unique', () => {
  const ids = [];
  const refs = [];
  for (const path of Object.values(spec.paths)) {
    for (const item of Object.values(path)) {
      if (item.operationId) ids.push(item.operationId);
      for (const response of Object.values(item.responses || {})) {
        const schemaRef = response.content?.['application/json']?.schema?.$ref;
        if (schemaRef) refs.push(schemaRef);
      }
    }
  }
  assert.equal(new Set(ids).size, ids.length);
  for (const ref of refs) assert.ok(spec.components.schemas[ref.replace('#/components/schemas/', '')], `Missing schema ${ref}`);
});
