import * as SecureStore from 'expo-secure-store';

const ACCESS_TOKEN_KEY = 'swm.driver.access-token.v1';
export const ACTIVE_TRACKING_KEY = 'swm.driver.active-tracking.v1';
const API_BASE = String(process.env.EXPO_PUBLIC_API_BASE_URL || '').replace(/\/$/, '');

if (!API_BASE) throw new Error('Set EXPO_PUBLIC_API_BASE_URL before starting the SWM Driver app.');

export async function getAccessToken() {
  return SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
}

export async function saveAccessToken(token) {
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, token, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function clearAccessToken() {
  await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
}

/**
 * @param {string} path
 * @param {{token?: string, method?: string, body?: unknown, headers?: Record<string,string>}} [options]
 */
export async function apiRequest(path, { token, method = 'GET', body, headers = {} } = {}) {
  /** @type {Record<string,string>} */
  const requestHeaders = { Accept: 'application/json', ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  if (token) requestHeaders.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the SWM Portal. Check the network and API URL.');
  }
  let payload;
  try { payload = await response.json(); } catch { throw new Error('The server returned an unreadable response.'); }
  if (!response.ok) {
    const error = new Error(payload?.error?.message || 'The request could not be completed.');
    throw Object.assign(error, { status: response.status, code: payload?.error?.code });
  }
  return payload;
}

export async function mobileLogin(email, password) {
  const response = await apiRequest('/api/v1/auth/mobile/login', {
    method: 'POST', body: { email: email.trim().toLowerCase(), password },
  });
  await saveAccessToken(response.data.accessToken);
  return response.data.user;
}
