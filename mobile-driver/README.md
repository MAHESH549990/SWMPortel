# SWM Driver mobile app

This is the native companion for driver pickup assignments and consent-based GPS sharing. It uses the existing Node API; no mobile-specific database migration is needed. The server stores the mobile bearer session as a keyed hash in `web_sessions`, and the separate pickup upload capability is stored as a hash in the GPS session table.

## Configure the API URL

Copy `.env.example` to `.env` in this directory and set `EXPO_PUBLIC_API_BASE_URL` to the deployed Render API URL. Use HTTPS for any real phone or production build. For local emulators, use the address documented in `.env.example`; a physical phone must use a reachable LAN IP or deployed HTTPS address.

The backend deployment must include `/api/v1/auth/mobile/login`, `/api/v1/auth/mobile/logout`, the driver pickup endpoints, and migration 014. The driver must be provisioned by an administrator; public signup cannot create a driver role.

## Install and run a native build

From this directory:

```sh
npm ci
npm run typecheck
npx expo install --check
npx expo run:android
```

Android requires Android Studio and an installed Android SDK. iPhone builds require macOS and Xcode:

```sh
npx expo run:ios
```

For internal signed builds, create/link an Expo EAS project and follow the Expo account/signing prompts, then use `eas build --profile preview --platform android` or `eas build --profile preview --platform ios`. Do not commit `.env`, signing keys, EAS tokens, or production credentials.

Expo Go is not sufficient for background location. Use a native development or internal build so the OS location service and foreground service are included.

## Driver location flow

1. The driver signs in with an active account created by an administrator.
2. The driver opens an assigned pickup and chooses **Start location sharing**.
3. The app explains the purpose and asks the OS for foreground and background location permission.
4. Android shows a persistent foreground-service notification while sharing. iPhone shows the system location indicator. The app sends pickup-scoped points about every 15 seconds when the OS and network allow it.
5. The driver can stop sharing from the pickup card. This revokes the upload capability even if the bearer login has expired.

Location points are sent live and are not queued for offline replay. If the network is unavailable, the next point is attempted on a later update. The driver app stops sharing when the user taps Stop or when the server closes the pickup/session.

Background delivery while the phone is locked requires the driver to grant the relevant platform permission. Android manufacturers may throttle background work. iOS may suspend or defer background delivery. Force-quitting the app can stop updates; no mobile app can promise continuous GPS after the user force-closes it or the operating system terminates it. Test on real Android and iPhone devices before organizational rollout.
