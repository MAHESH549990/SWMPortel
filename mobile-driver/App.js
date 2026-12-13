import './src/location-task';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, SafeAreaView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { ACTIVE_TRACKING_KEY, apiRequest, clearAccessToken, getAccessToken, mobileLogin } from './src/api';
import { hasLocationTask, startPickupTracking, stopPickupTracking } from './src/location-task';

const palette = { ink: '#172a26', muted: '#4f625c', forest: '#17453d', forestDeep: '#12352f', canvas: '#f2f4f1', paper: '#ffffff', line: '#d3ddd7', greenPale: '#e4eee7', red: '#913f35' };

function Button({ title, onPress, disabled, secondary = false }) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, secondary && styles.buttonSecondary, disabled && styles.buttonDisabled, pressed && !disabled && styles.buttonPressed]}>
    <Text style={[styles.buttonText, secondary && styles.buttonSecondaryText]}>{title}</Text>
  </Pressable>;
}

function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setError(''); setBusy(true);
    try { await onLogin(email, password); }
    catch (caught) { setError(caught.message || 'Sign in could not be completed.'); }
    finally { setBusy(false); }
  }
  return <KeyboardAvoidingView style={styles.loginWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={styles.brandRow}><View style={styles.brandIcon}><Text style={styles.brandIconText}>S</Text></View><Text style={styles.brand}>SWM <Text style={styles.brandLight}>DRIVER</Text></Text></View>
    <Text style={styles.eyebrow}>COLLECTION OPERATIONS</Text>
    <Text style={styles.title}>Your route,{"\n"}in view.</Text>
    <Text style={styles.subtitle}>Sign in with the driver account provided by your organization.</Text>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <Text style={styles.label}>Work email</Text>
    <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" placeholder="driver@organization.com" placeholderTextColor="#74857d" style={styles.input}/>
    <Text style={[styles.label, styles.passwordLabel]}>Password</Text>
    <TextInput value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" textContentType="password" placeholder="Your password" placeholderTextColor="#74857d" style={styles.input}/>
    <View style={styles.loginButton}><Button title={busy ? 'Signing in…' : 'Sign in'} onPress={submit} disabled={busy || !email || !password}/></View>
    <Text style={styles.privacy}>Location is shared only for an assigned pickup after you consent and grant phone permissions.</Text>
  </KeyboardAvoidingView>;
}

function PickupCard({ item, tracking, trackingRunning, busy, onStart, onStop }) {
  const isCurrent = tracking?.pickupId === item.id;
  const status = item.status.replaceAll('_', ' ');
  return <View style={styles.pickupCard}>
    <View style={styles.cardTop}><View style={styles.cardBadge}><Text style={styles.cardBadgeText}>PICKUP {item.id}</Text></View><Text style={styles.status}>{status}</Text></View>
    <Text style={styles.clientName}>{item.clientName}</Text>
    <Text style={styles.pickupDetail}>{item.scheduledAt ? new Date(item.scheduledAt).toLocaleString() : item.desiredDate || 'Schedule to be confirmed'}</Text>
    {!!item.vehicleNumber && <Text style={styles.pickupDetail}>Vehicle · {item.vehicleNumber}</Text>}
    <Text style={styles.allocationLabel}>ASSIGNED MATERIAL</Text>
    {item.allocations.map((allocation) => <Text key={allocation.dailyLogId} style={styles.allocation}>{allocation.categoryName} · {allocation.requestedWeightKg.toLocaleString()} kg</Text>)}
    <View style={styles.cardAction}>
      {isCurrent ? <><Text style={styles.sharingState}>{trackingRunning ? '● Location sharing is active' : 'Location sharing is paused on this device'}</Text><Button title={busy ? (trackingRunning ? 'Stopping…' : 'Resuming…') : (trackingRunning ? 'Stop sharing' : 'Resume sharing')} onPress={() => trackingRunning ? onStop(tracking) : onStart(item.id)} disabled={busy} secondary/></>
        : <Button title={busy ? 'Starting…' : 'Start location sharing'} onPress={() => onStart(item.id)} disabled={busy || Boolean(tracking) || item.status === 'completed'}/>}
    </View>
    {tracking && !isCurrent && <Text style={styles.smallNote}>Stop the current pickup share before starting another.</Text>}
  </View>;
}

export default function App() {
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [pickups, setPickups] = useState([]);
  const [tracking, setTracking] = useState(null);
  const [trackingRunning, setTrackingRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadPickups = useCallback(async (sessionToken) => {
    const response = await apiRequest('/api/v1/driver/pickups', { token: sessionToken });
    setPickups(response.data.pickups || []);
  }, []);

  useEffect(() => {
    let mounted = true;
    async function restore() {
      try {
        // A pickup capability outlives a login. Restore the stop action even
        // if the account token has expired or the phone is offline.
        const [savedTracking, taskActive] = await Promise.all([
          SecureStore.getItemAsync(ACTIVE_TRACKING_KEY),
          hasLocationTask(),
        ]);
        if (!mounted) return;
        if (savedTracking) {
          setTracking(JSON.parse(savedTracking));
          setTrackingRunning(taskActive);
        }
        const savedToken = await getAccessToken();
        if (!savedToken) return;
        const me = await apiRequest('/api/v1/auth/me', { token: savedToken });
        if (!mounted) return;
        const currentUser = me.data.user;
        if (currentUser.role !== 'driver') throw new Error('This app is for driver accounts only.');
        setToken(savedToken); setUser(currentUser);
        await loadPickups(savedToken);
      } catch (caught) {
        if (caught.status === 401) await clearAccessToken();
        if (mounted) setError(caught.message || 'Your session has expired. Sign in again.');
      } finally { if (mounted) setLoading(false); }
    }
    restore();
    return () => { mounted = false; };
  }, [loadPickups]);

  async function signIn(email, password) {
    const currentUser = await mobileLogin(email, password);
    if (currentUser.role !== 'driver') { await clearAccessToken(); throw new Error('The driver app is available to driver accounts only.'); }
    const sessionToken = await getAccessToken();
    setToken(sessionToken); setUser(currentUser); setError('');
    await loadPickups(sessionToken);
  }

  async function startSharing(pickupId) {
    setBusy(true); setError('');
    try {
      const current = await startPickupTracking(token, pickupId);
      setTracking(current); setTrackingRunning(true);
      await loadPickups(token);
    } catch (caught) { setError(caught.message || 'Location sharing could not start.'); }
    finally { setBusy(false); }
  }

  async function stopSharing(current) {
    setBusy(true); setError('');
    try {
      await stopPickupTracking(current);
      setTracking(null); setTrackingRunning(false);
      if (token) await loadPickups(token).catch(caught => setError(caught.message));
    } catch (caught) {
      setTrackingRunning(await hasLocationTask());
      setError(`${caught.message} Stop could not be confirmed. Retry when connected.`);
    }
    finally { setBusy(false); }
  }

  async function signOut() {
    if (tracking) return setError('Stop location sharing before signing out.');
    setBusy(true);
    try {
      await apiRequest('/api/v1/auth/mobile/logout', { token, method: 'POST' }).catch(caught => {
        if (caught.status !== 401) throw caught;
      });
      await clearAccessToken(); setToken(null); setUser(null); setPickups([]); setError('');
    } catch (caught) { setError(caught.message || 'Sign out could not be completed.'); }
    finally { setBusy(false); }
  }

  if (loading) return <SafeAreaView style={styles.center}><StatusBar barStyle="dark-content"/><ActivityIndicator color={palette.forest}/><Text style={styles.loadingText}>Opening driver workspace…</Text></SafeAreaView>;
  if ((!token || !user) && tracking) return <SafeAreaView style={styles.center}>
    <Text style={styles.trackingTitle}>{trackingRunning ? 'Pickup sharing is active' : 'Check location sharing'}</Text>
    <Text style={styles.trackingText}>Stop this pickup session before signing in again.</Text>
    {!!error && <Text accessibilityRole="alert" style={styles.errorBanner}>{error}</Text>}
    <Button title={busy ? 'Stopping…' : 'Stop sharing'} onPress={() => stopSharing(tracking)} disabled={busy}/>
  </SafeAreaView>;
  if (!token || !user) return <SafeAreaView style={styles.loginScreen}><StatusBar barStyle="light-content"/><Login onLogin={signIn}/></SafeAreaView>;
  return <SafeAreaView style={styles.screen}>
    <StatusBar barStyle="dark-content"/>
    <View style={styles.header}><View><Text style={styles.headerEyebrow}>SWM PORTAL · DRIVER</Text><Text style={styles.headerTitle}>Pickup operations</Text></View><Pressable onPress={signOut} disabled={busy || Boolean(tracking)} style={styles.signOut}><Text style={styles.signOutText}>Sign out</Text></Pressable></View>
    <FlatList
      data={pickups}
      keyExtractor={(item) => String(item.id)}
      contentContainerStyle={styles.listContent}
      refreshing={busy}
      onRefresh={() => loadPickups(token).catch((caught) => setError(caught.message))}
      ListHeaderComponent={<>
        <View style={styles.welcome}><Text style={styles.welcomeEyebrow}>SIGNED IN AS</Text><Text style={styles.welcomeName}>{user.name}</Text><Text style={styles.welcomeText}>Your assigned collections and location-sharing controls.</Text></View>
        {tracking && <View style={[styles.trackingBanner, !trackingRunning && styles.pausedBanner]}>
          <Text style={styles.trackingTitle}>{trackingRunning ? 'Location sharing active' : 'Check location sharing'}</Text>
          <Text style={styles.trackingText}>Pickup {tracking.pickupId} · Background updates depend on device permissions.</Text>
          {(!trackingRunning || !pickups.some(item => item.id === tracking.pickupId)) &&
            <Button title="Stop sharing" onPress={() => stopSharing(tracking)} disabled={busy} secondary/>}
        </View>}
        {!!error && <Text accessibilityRole="alert" style={styles.errorBanner}>{error}</Text>}
        <View style={styles.sectionHeader}><View><Text style={styles.sectionEyebrow}>TODAY’S WORK</Text><Text style={styles.sectionTitle}>Assigned pickups</Text></View><Pressable onPress={() => loadPickups(token).catch((caught) => setError(caught.message))} accessibilityRole="button" style={styles.refresh}><Text style={styles.refreshText}>Refresh</Text></Pressable></View>
      </>}
      ListEmptyComponent={<View style={styles.empty}><Text style={styles.emptyTitle}>No assigned pickups</Text><Text style={styles.emptyText}>New collection assignments from your organization will appear here.</Text></View>}
      renderItem={({ item }) => <PickupCard item={item} tracking={tracking} trackingRunning={trackingRunning} busy={busy} onStart={startSharing} onStop={stopSharing}/>}
      ListFooterComponent={<Text style={styles.footer}>Location is collected only for an assigned pickup while sharing is active. Mobile operating systems may pause updates or stop them if you force close the app.</Text>}
    />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: palette.canvas },
  loadingText: { color: palette.muted, fontSize: 14 },
  loginScreen: { flex: 1, backgroundColor: palette.forestDeep },
  loginWrap: { flex: 1, justifyContent: 'center', width: '100%', maxWidth: 540, alignSelf: 'center', paddingHorizontal: 26, paddingVertical: 32 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 44 },
  brandIcon: { width: 40, height: 40, borderWidth: 1, borderColor: '#b7d1bf', borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  brandIconText: { color: '#d7e8dc', fontSize: 20, fontWeight: '700' },
  brand: { color: '#fff', fontSize: 16, fontWeight: '700', letterSpacing: 1 },
  brandLight: { color: '#c4d8ca', fontWeight: '500' },
  eyebrow: { color: '#c1d7c8', fontSize: 11, fontWeight: '700', letterSpacing: 1.2 },
  title: { marginTop: 14, color: '#fff', fontSize: 45, fontWeight: '700', lineHeight: 50, letterSpacing: -1.6 },
  subtitle: { marginTop: 12, marginBottom: 28, color: '#e2ece5', fontSize: 15, lineHeight: 22 },
  label: { marginBottom: 8, color: '#e8f0ea', fontSize: 14, fontWeight: '600' },
  passwordLabel: { marginTop: 18 },
  input: { minHeight: 50, paddingHorizontal: 14, borderWidth: 1, borderColor: '#91aa9b', borderRadius: 8, backgroundColor: '#fff', color: palette.ink, fontSize: 16 },
  loginButton: { marginTop: 24 },
  privacy: { marginTop: 24, color: '#c1d7c8', fontSize: 12, lineHeight: 18 },
  screen: { flex: 1, backgroundColor: palette.canvas },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderColor: palette.line, backgroundColor: palette.paper },
  headerEyebrow: { color: palette.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  headerTitle: { marginTop: 3, color: palette.ink, fontSize: 20, fontWeight: '700' },
  signOut: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  signOutText: { color: palette.forest, fontWeight: '700', fontSize: 13 },
  listContent: { padding: 16, paddingBottom: 26, gap: 12 },
  welcome: { padding: 20, borderRadius: 12, backgroundColor: palette.forest },
  welcomeEyebrow: { color: '#c6dbce', fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  welcomeName: { marginTop: 6, color: '#fff', fontSize: 23, fontWeight: '700' },
  welcomeText: { marginTop: 5, color: '#e1eee5', fontSize: 13, lineHeight: 19 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, marginBottom: 2 },
  sectionEyebrow: { color: palette.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  sectionTitle: { marginTop: 3, color: palette.ink, fontSize: 21, fontWeight: '700' },
  refresh: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  refreshText: { color: palette.forest, fontSize: 13, fontWeight: '700' },
  pickupCard: { padding: 17, borderWidth: 1, borderColor: palette.line, borderRadius: 11, backgroundColor: palette.paper },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardBadge: { paddingVertical: 5, paddingHorizontal: 8, borderRadius: 5, backgroundColor: palette.greenPale },
  cardBadgeText: { color: palette.forest, fontSize: 10, fontWeight: '700', letterSpacing: .5 },
  status: { color: palette.muted, fontSize: 12, fontWeight: '600', textTransform: 'capitalize' },
  clientName: { marginTop: 14, color: palette.ink, fontSize: 19, fontWeight: '700' },
  pickupDetail: { marginTop: 4, color: palette.muted, fontSize: 13 },
  allocationLabel: { marginTop: 15, color: palette.muted, fontSize: 10, fontWeight: '700', letterSpacing: .8 },
  allocation: { marginTop: 5, color: palette.ink, fontSize: 14 },
  cardAction: { gap: 8, marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderColor: '#e5ebe7' },
  sharingState: { color: palette.forest, fontSize: 13, fontWeight: '700' },
  smallNote: { marginTop: 8, color: palette.muted, fontSize: 12 },
  button: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderColor: palette.forest, borderRadius: 8, backgroundColor: palette.forest },
  buttonSecondary: { backgroundColor: palette.paper },
  buttonDisabled: { opacity: .55 },
  buttonPressed: { opacity: .84 },
  buttonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  buttonSecondaryText: { color: palette.forest },
  trackingBanner: { gap: 6, padding: 15, borderWidth: 1, borderColor: '#a9c8b1', borderRadius: 9, backgroundColor: '#e8f2ea' },
  pausedBanner: { borderColor: '#d9c495', backgroundColor: '#fbf3e2' },
  trackingTitle: { color: palette.forestDeep, fontSize: 15, fontWeight: '700' },
  trackingText: { color: palette.muted, fontSize: 12, lineHeight: 18 },
  empty: { padding: 20, borderWidth: 1, borderColor: palette.line, borderRadius: 10, backgroundColor: palette.paper },
  emptyTitle: { color: palette.ink, fontSize: 16, fontWeight: '700' },
  emptyText: { marginTop: 7, color: palette.muted, fontSize: 13, lineHeight: 19 },
  error: { marginTop: 12, color: '#ffd6cf', fontSize: 13, lineHeight: 19 },
  errorBanner: { padding: 13, borderWidth: 1, borderColor: '#e2c0bb', borderRadius: 8, backgroundColor: '#faeae7', color: palette.red, fontSize: 13, lineHeight: 19 },
  footer: { marginTop: 4, padding: 12, color: palette.muted, fontSize: 11, lineHeight: 17 },
});
