import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Draw only the authorized pickup geometry. No requests for third-party
// street tiles, analytics or reverse geocoding are made from this map.
function PositionMap({ session, stale }) {
  const target = useRef(null);
  const chart = useRef(null);
  const layers = useRef(null);
  const previous = useRef(null);
  const [fit, setFit] = useState(0);
  const { sessionId, latitude, longitude, accuracyM, approvedBounds, trackingStatus } = session;
  useEffect(() => {
    const map = L.map(target.current, {
      attributionControl: false, scrollWheelZoom: false, maxZoom: 20, minZoom: 2,
      zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false,
    });
    chart.current = map;
    layers.current = L.layerGroup().addTo(map);
    L.control.scale({ imperial: false, maxWidth: 110 }).addTo(map);
    const grid = L.layerGroup().addTo(map);
    const draw = () => {
      grid.clearLayers();
      const bounds = map.getBounds();
      const step = 10 ** Math.floor(Math.log10(Math.max(0.000001, bounds.getEast() - bounds.getWest()) / 2));
      const increment = step * ((bounds.getEast() - bounds.getWest()) / step > 10 ? 5 : 1);
      const precision = Math.max(0, -Math.floor(Math.log10(increment)));
      const style = { color: '#8eaaa0', weight: 1, opacity: 0.38, interactive: false };
      for (let x = Math.ceil(bounds.getWest() / increment) * increment; x <= bounds.getEast(); x += increment) {
        L.polyline([[bounds.getSouth(), x], [bounds.getNorth(), x]], style).addTo(grid);
        const label = map.containerPointToLatLng([map.latLngToContainerPoint([0, x]).x, 15]);
        L.tooltip({ permanent: true, direction: 'center', className: 'coordinate-tick' })
          .setLatLng(label).setContent(x.toFixed(precision) + '°').addTo(grid);
      }
      const latStep = Math.max(increment, (bounds.getNorth() - bounds.getSouth()) / 12);
      for (let y = Math.ceil(bounds.getSouth() / latStep) * latStep; y <= bounds.getNorth(); y += latStep) {
        L.polyline([[y, bounds.getWest()], [y, bounds.getEast()]], style).addTo(grid);
      }
    };
    map.on('moveend', draw);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(target.current);
    return () => { observer.disconnect(); map.off('moveend', draw); map.remove(); previous.current = null; };
  }, []);
  useEffect(() => {
    const map = chart.current;
    const group = layers.current.clearLayers();
    const position = L.latLng(latitude, longitude);
    const bounds = position.toBounds(Math.max(120, accuracyM * 3));
    if (approvedBounds) {
      const { south, west, north, east } = approvedBounds;
      const area = L.latLngBounds([south, west], [north, east]);
      bounds.extend(area);
      L.rectangle(area, { color: '#176149', weight: 2, dashArray: '7 4', fillOpacity: 0.12, interactive: false }).addTo(group);
    }
    const color = stale || trackingStatus !== 'active' ? '#92510a' : '#135d9a';
    if (accuracyM) L.circle(position, { radius: accuracyM, color, weight: 1, fillOpacity: 0.16 }).addTo(group);
    L.circleMarker(position, { radius: 8, color: 'white', weight: 3, fillColor: color, fillOpacity: 1 }).addTo(group);
    if (previous.current !== sessionId + '-' + fit) {
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 18, animate: false });
      previous.current = sessionId + '-' + fit;
    } else if (!map.getBounds().contains(position)) map.panTo(position, { animate: false });
  }, [sessionId, latitude, longitude, accuracyM, approvedBounds, trackingStatus, stale, fit]);
  return <div className="position-map-frame">
    <div className="position-map" ref={target} role="region" aria-label="Driver location, accuracy radius and approved collection area"/>
    <span className="map-north" aria-hidden="true">↑ N</span>
    <button type="button" onClick={() => setFit(value => value + 1)}>Fit pickup area</button>
  </div>;
}

export default function PickupMap({ sessions }) {
  const [selected, setSelected] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const located = sessions.filter(item => item.latitude != null && item.longitude != null && item.capturedAt);
  if (!located.length) return null;
  const session = located.find(item => String(item.sessionId) === selected) || located[0];
  const seconds = Math.max(0, Math.floor((now - Date.parse(session.capturedAt)) / 1000));
  const stale = seconds > 60;
  const state = session.trackingStatus === 'paused' ? 'Sharing paused' : stale ? 'Stale position' : 'Sharing active';
  return <section className="position-panel">
    <div className="position-details">
      <span className="eyebrow">PICKUP LOCATION</span>
      <label>Driver and vehicle
        <select value={session.sessionId} onChange={event => setSelected(event.target.value)}>
          {located.map(item => <option key={item.sessionId} value={item.sessionId}>#{item.pickupId} · {item.driverName} · {item.vehicleNumber}</option>)}
        </select>
      </label>
      <h3>{session.clientName}</h3>
      <p>{state} · {seconds < 60 ? seconds + ' sec' : Math.floor(seconds / 60) + ' min'} ago</p>
      <p>{session.latitude.toFixed(6)}, {session.longitude.toFixed(6)}<br/>Reported accuracy ±{session.accuracyM} m</p>
      <p className="position-boundary">{session.approvedBounds
        ? 'Approved area · ' + (session.geofenceStatus || 'unknown').replaceAll('_', ' ')
        : 'No approved area on file'}</p>
      <small>North is up. The circle shows reported GPS accuracy. A location alone cannot prove collection.</small>
    </div>
    <PositionMap session={session} stale={stale}/>
  </section>;
}
