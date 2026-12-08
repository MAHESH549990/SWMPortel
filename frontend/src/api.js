let csrfToken = '';

export class ApiError extends Error {
  constructor(message, status = 0, code = 'REQUEST_FAILED') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function decode(response) {
  let payload;
  try { payload = await response.json(); }
  catch { throw new ApiError('The server returned an unreadable response.', response.status); }
  if (!response.ok) {
    throw new ApiError(payload?.error?.message || 'The request could not be completed.', response.status, payload?.error?.code);
  }
  return payload;
}

export async function getCsrfToken() {
  if (!csrfToken) {
    const payload = await decode(await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' }));
    csrfToken = payload.csrfToken;
  }
  return csrfToken;
}

export async function apiGet(path) {
  return decode(await fetch(path, { credentials: 'same-origin', headers: { Accept: 'application/json' } }));
}

export async function apiMutate(path, method, body) {
  const token = await getCsrfToken();
  const payload = await decode(await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': token },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  if (payload?.data?.csrfToken) csrfToken = payload.data.csrfToken;
  return payload;
}

export async function apiUpload(path, file, metadata) {
  const token = await getCsrfToken();
  const headers = { 'Content-Type': file.type, Accept: 'application/json', 'X-CSRF-Token': token };
  if (metadata) headers['X-Document-Metadata'] = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(metadata))));
  return decode(await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: file,
  }));
}

export function replaceCsrfToken(token) { csrfToken = token || ''; }
