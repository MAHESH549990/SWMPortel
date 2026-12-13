// An unavailable accuracy reading is not evidence of a precise pickup.
export function fromLocation(location) {
  const { coords, timestamp } = location ?? {};
  if (!coords || !Number.isFinite(timestamp) || !Number.isSafeInteger(Math.floor(timestamp)) || timestamp < 1) return null;
  const { latitude, longitude, accuracy, speed, heading } = coords;
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 5000) return null;
  return {
    latitude, longitude, accuracy,
    speed: Number.isFinite(speed) && speed >= 0 && speed <= 150 ? speed : null,
    bearing: Number.isFinite(heading) && heading >= 0 && heading <= 360 ? heading : null,
    time: Math.floor(timestamp),
  };
}
