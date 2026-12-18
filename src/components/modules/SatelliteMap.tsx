import React, { useEffect, useMemo, useRef, useState } from 'react';

declare global {
  interface Window { L?: any; }
}

type GISLocation = {
  id: string; name: string; lat: number | string; lng: number | string;
  description?: string; zoneType?: string; utm?: string;
  safetyStatus: 'SAFE' | 'WARNING' | 'ALERT'; activeHazards: number;
};

type Props = { locations: GISLocation[] };

const MAP_STYLES = {
  satellite: {
    label: 'Satelit',
    url: 'https://api.maptiler.com/maps/satellite-v4/{z}/{x}/{y}.jpg?key={key}',
  },
  hybrid: {
    label: 'Hybrid',
    url: 'https://api.maptiler.com/maps/hybrid-v4/{z}/{x}/{y}.jpg?key={key}',
  },
  streets: {
    label: 'Peta Jalan',
    url: 'https://api.maptiler.com/maps/streets-v4/{z}/{x}/{y}.png?key={key}',
  },
} as const;

type MapStyle = keyof typeof MAP_STYLES;
const ATTRIBUTION = '&copy; <a href="https://www.maptiler.com/copyright/" target="_blank" rel="noreferrer">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>';

function loadLeaflet(): Promise<any> {
  if (window.L) return Promise.resolve(window.L);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-hdos-leaflet]');
    if (existing) {
      existing.addEventListener('load', () => window.L ? resolve(window.L) : reject(new Error('Leaflet gagal dimuat.')), { once: true });
      existing.addEventListener('error', () => reject(new Error('Leaflet gagal dimuat.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.dataset.hdosLeaflet = 'true';
    script.onload = () => window.L ? resolve(window.L) : reject(new Error('Leaflet gagal diinisialisasi.'));
    script.onerror = () => reject(new Error('Library peta tidak dapat diakses.'));
    document.head.appendChild(script);
  });
}

export const SatelliteMap: React.FC<Props> = ({ locations }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);
  const markersRef = useRef<any>(null);
  const [style, setStyle] = useState<MapStyle>('satellite');
  const [error, setError] = useState('');
  const key = String(import.meta.env.VITE_MAPTILER_KEY || '').trim();

  const validLocations = useMemo(() => locations.filter(location => {
    const lat = Number(location.lat), lng = Number(location.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
  }), [locations]);

  useEffect(() => {
    if (!key || !containerRef.current || mapRef.current) return;
    let cancelled = false;
    loadLeaflet().then(L => {
      if (cancelled || !containerRef.current || mapRef.current) return;
      const first = validLocations[0];
      const center: [number, number] = first ? [Number(first.lat), Number(first.lng)] : [-2.5, 118];
      const map = L.map(containerRef.current, { zoomControl: true, preferCanvas: true }).setView(center, first ? 13 : 5);
      mapRef.current = map;
      layerRef.current = L.tileLayer(MAP_STYLES[style].url.replace('{key}', encodeURIComponent(key)), {
        minZoom: 1, maxZoom: 19, tileSize: 256, attribution: ATTRIBUTION,
        crossOrigin: true, updateWhenIdle: true, keepBuffer: 2,
      }).addTo(map);
      markersRef.current = L.layerGroup().addTo(map);
      window.setTimeout(() => map.invalidateSize(), 100);
    }).catch(e => setError(e instanceof Error ? e.message : 'Peta tidak dapat dimuat.'));
    return () => { cancelled = true; };
  }, [key]);

  useEffect(() => {
    const L = window.L, map = mapRef.current;
    if (!L || !map || !markersRef.current) return;
    markersRef.current.clearLayers();
    validLocations.forEach(location => {
      const color = location.safetyStatus === 'ALERT' ? '#dc2626' : location.safetyStatus === 'WARNING' ? '#d97706' : '#059669';
      const marker = L.circleMarker([Number(location.lat), Number(location.lng)], {
        radius: 9, color: '#fff', weight: 2, fillColor: color, fillOpacity: .95,
      });
      const popup = '<div style="font:13px/1.5 system-ui;min-width:180px"><b>' + escapeHtml(location.name) + '</b><br>Status: <b style="color:' + color + '">' + location.safetyStatus + '</b><br>Temuan aktif: ' + location.activeHazards + (location.description ? '<br>' + escapeHtml(location.description) : '') + '</div>';
      marker.bindPopup(popup).addTo(markersRef.current);
    });
    if (validLocations.length === 1) map.setView([Number(validLocations[0].lat), Number(validLocations[0].lng)], Math.max(map.getZoom(), 13));
    else if (validLocations.length > 1) map.fitBounds(L.latLngBounds(validLocations.map(l => [Number(l.lat), Number(l.lng)])), { padding: [28, 28], maxZoom: 15 });
  }, [validLocations]);

  useEffect(() => {
    const L = window.L, map = mapRef.current;
    if (!L || !map || !key) return;
    if (layerRef.current) map.removeLayer(layerRef.current);
    layerRef.current = L.tileLayer(MAP_STYLES[style].url.replace('{key}', encodeURIComponent(key)), {
      minZoom: 1, maxZoom: 19, tileSize: 256, attribution: ATTRIBUTION,
      crossOrigin: true, updateWhenIdle: true, keepBuffer: 2,
    }).addTo(map);
  }, [style, key]);

  useEffect(() => () => {
    if (mapRef.current) mapRef.current.remove();
    mapRef.current = null; layerRef.current = null; markersRef.current = null;
  }, []);

  if (!key) return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <strong>Citra satelit belum diaktifkan.</strong>
      <p className="mt-1">Integrasi sudah disiapkan, tetapi HDOS memerlukan API key MapTiler dari paket komersial yang sah. Setelah key dipasang sebagai GitHub Actions Secret <code>VITE_MAPTILER_KEY</code>, peta satelit dan overlay area akan aktif.</p>
      <p className="mt-2 text-xs">Peta koordinat master tetap tersedia di bawah ini. Jangan gunakan API key Free untuk operasional produksi perusahaan.</p>
      <a className="mt-2 inline-block underline" href="https://www.maptiler.com/cloud/pricing/" target="_blank" rel="noreferrer">Lihat paket dan lisensi MapTiler</a>
    </div>
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-stone-300 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 p-2">
        <div className="flex gap-1" role="group" aria-label="Jenis peta">
          {(Object.keys(MAP_STYLES) as MapStyle[]).map(item => (
            <button key={item} type="button" onClick={() => setStyle(item)} aria-pressed={style === item}
              className={`rounded-lg px-3 py-2 text-xs font-semibold ${style === item ? 'bg-rose-800 text-white' : 'bg-white text-stone-700 border border-stone-300'}`}>
              {MAP_STYLES[item].label}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-stone-600">{validLocations.length} area terpetakan</span>
      </div>
      <div ref={containerRef} className="h-[440px] w-full bg-stone-100 sm:h-[560px]" aria-label="Peta GIS satelit operasional" />
      {error && <div role="alert" className="p-3 text-sm text-red-700">{error}</div>}
      <div className="flex flex-wrap gap-3 border-t border-stone-200 px-3 py-2 text-[11px] text-stone-700">
        <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-600" />Aman</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-600" />Perhatian</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-red-600" />Alert</span>
        <span className="ml-auto">© MapTiler · © OpenStreetMap contributors</span>
      </div>
    </div>
  );
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
}
