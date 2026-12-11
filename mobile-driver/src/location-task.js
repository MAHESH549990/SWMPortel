import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import { ACTIVE_TRACKING_KEY, apiRequest } from './api.js';

export const LOCATION_TASK = 'swm-driver-active-pickup-location-v1';

async function sendPoint(tracking, point) {
  const response = await fetch(tracking.uploadUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-SWM-Tracking-Token': tracking.uploadToken },
    body: JSON.stringify(point),
  });
  if (response.status === 401 || response.status === 410) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => {});
    await SecureStore.deleteItemAsync(ACTIVE_TRACKING_KEY);
    return 'revoked';
  }
  if (!response.ok) throw new Error(`Location upload returned ${response.status}`);
  return 'sent';
}

if (!TaskManager.isTaskDefined(LOCATION_TASK)) {
  TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
    if (error) return;
    const trackingValue = await SecureStore.getItemAsync(ACTIVE_TRACKING_KEY);
    if (!trackingValue) return;
    let tracking;
    try { tracking = JSON.parse(trackingValue); } catch { return; }
    if (!tracking?.uploadUrl || !tracking?.uploadToken || !Number.isSafeInteger(tracking.sessionId)) return;

    const incoming = (data?.locations || []).map(({ coords, timestamp }) => ({
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracy: Math.max(1, Number(coords.accuracy) || 1),
      speed: Number.isFinite(coords.speed) && coords.speed >= 0 ? coords.speed : null,
      bearing: Number.isFinite(coords.heading) && coords.heading >= 0 ? coords.heading : null,
      time: Math.floor(Number(timestamp)),
    })).filter((point) => Number.isFinite(point.time) && point.time > 0);
    if (!incoming.length) return;

    for (const point of incoming) {
      try {
        const outcome = await sendPoint(tracking, point);
        if (outcome === 'revoked') return;
      } catch { return; }
    }
  });
}

export async function hasLocationTask() {
  return Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
}

export async function beginLocationTask() {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (foreground.status !== 'granted') throw new Error('Allow location while using the app to start pickup sharing.');
  const background = await Location.requestBackgroundPermissionsAsync();
  if (background.status !== 'granted') throw new Error('Allow background location to keep sharing while your phone is locked.');
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 15000,
    distanceInterval: 10,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    activityType: Location.ActivityType.AutomotiveNavigation,
    foregroundService: {
      notificationTitle: 'SWM pickup location is active',
      notificationBody: 'Location is being shared for your assigned pickup. Stop sharing in the driver app.',
      notificationColor: '#17453d',
    },
  });
}

export async function endLocationTask() {
  if (await hasLocationTask()) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
}

export async function startPickupTracking(token, pickupId) {
  const response = await apiRequest(`/api/v1/driver/pickups/${pickupId}/tracking/start`, {
    token, method: 'POST', body: { consent: true },
  });
  const tracking = { pickupId, ...response.data };
  await SecureStore.setItemAsync(ACTIVE_TRACKING_KEY, JSON.stringify(tracking), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  try {
    await beginLocationTask();
  } catch (error) {
    await apiRequest(`/api/v1/driver/pickups/${pickupId}/tracking/stop`, { token, method: 'POST' }).catch(() => {});
    await SecureStore.deleteItemAsync(ACTIVE_TRACKING_KEY);
    throw error;
  }
  return tracking;
}

export async function stopPickupTracking(tracking) {
  await endLocationTask();
  await apiRequest(`/api/v1/location-ingest/${tracking.sessionId}/stop`, {
    method: 'POST', headers: { 'X-SWM-Tracking-Token': tracking.uploadToken },
  });
  await SecureStore.deleteItemAsync(ACTIVE_TRACKING_KEY);
}
