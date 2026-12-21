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

const ATTRIBUTION = '<a href="https://dataspace.copernicus.eu/" target="_blank" rel="noreferrer">Copernicus Data Space Ecosystem</a> — Sentinel-2';

function loadLeaflet(): Promise<any> {
  const loadStylesheet = (): Promise<void> => new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLLinkElement>('link[data-hdos-leaflet-style]');
    if (existing) {
      if (existing.dataset.loaded === 'true' || existing.sheet) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Style peta gagal dimuat.')), { once: true });
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    link.dataset.hdosLeafletStyle = 'true';
    link.onload = () => { link.dataset.loaded = 'true'; resolve(); };
    link.onerror = () => reject(new Error('Style peta tidak dapat diakses.'));
    document.head.appendChild(link);
  });

  const loadScript = (): Promise<any> => {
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
  };

  return loadStylesheet().then(loadScript);
}

export const SatelliteMap: React.FC<Props> = ({ locations }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);
  const markersRef = useRef<any>(null);
  const [error, setError] = useState('');
  const instanceId = String(import.meta.env.VITE_COPERNICUS_INSTANCE_ID || '').trim();
  const layerName = String(import.meta.env.VITE_COPERNICUS_LAYER || 'TRUE_COLOR').trim();
  const tileUrl = instanceId
    ? `https://sh.dataspace.copernicus.eu/ogc/wmts/${encodeURIComponent(instanceId)}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${encodeURIComponent(layerName)}&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=PopularWebMercator256&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`
    : '';

  const validLocations = useMemo(() => locations.filter(location => {
    const lat = Number(location.lat), lng = Number(location.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
  }), [locations]);

  useEffect(() => {
    if (!tileUrl || !containerRef.current || mapRef.current) return;
    let cancelled = false;
    loadLeaflet().then(L => {
      if (cancelled || !containerRef.current || mapRef.current) return;
      const first = validLocations[0];
      const center: [number, number] = first ? [Number(first.lat), Number(first.lng)] : [-2.5, 118];
      const map = L.map(containerRef.current, { zoomControl: true, preferCanvas: true }).setView(center, first ? 13 : 5);
      mapRef.current = map;
      layerRef.current = L.tileLayer(tileUrl, {
        minZoom: 1, maxZoom: 19, tileSize: 256, attribution: ATTRIBUTION,
        crossOrigin: true, updateWhenIdle: true, keepBuffer: 2,
      }).addTo(map);
      markersRef.current = L.layerGroup().addTo(map);
      window.setTimeout(() => map.invalidateSize(), 100);
    }).catch(e => setError(e instanceof Error ? e.message : 'Peta tidak dapat dimuat.'));
    return () => { cancelled = true; };
  }, [tileUrl]);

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

  useEffect(() => () => {
    if (mapRef.current) mapRef.current.remove();
    mapRef.current = null; layerRef.current = null; markersRef.current = null;
  }, []);

  if (!instanceId) return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <strong>Layer satelit gratis Copernicus siap dikonfigurasi.</strong>
      <p className="mt-1">Data Sentinel-2 boleh digunakan untuk keperluan komersial. Untuk menampilkan layer WMTS, HDOS memerlukan Instance ID dan nama layer dari akun Copernicus Data Space.</p>
      <p className="mt-2 text-xs">Resolusi Sentinel-2 hingga 10 meter. Citra dipengaruhi tutupan awan dan jadwal lintasan satelit; bukan citra real-time atau untuk navigasi keselamatan.</p>
      <a className="mt-2 inline-block underline" href="https://shapps.dataspace.copernicus.eu/" target="_blank" rel="noreferrer">Buka Sentinel Hub Copernicus</a>
    </div>
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-stone-300 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 p-2">
        <div className="rounded-lg bg-rose-800 px-3 py-2 text-xs font-semibold text-white">Satelit Sentinel-2</div>
        <span className="text-[11px] text-stone-600">{validLocations.length} area terpetakan</span>
      </div>
      <div ref={containerRef} className="h-[440px] w-full bg-stone-100 sm:h-[560px]" aria-label="Peta GIS satelit operasional" />
      {error && <div role="alert" className="p-3 text-sm text-red-700">{error}</div>}
      <div className="flex flex-wrap gap-3 border-t border-stone-200 px-3 py-2 text-[11px] text-stone-700">
        <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-600" />Aman</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-600" />Perhatian</span>
        <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-red-600" />Alert</span>
        <span className="ml-auto">© Copernicus Sentinel-2 — European Union</span>
      </div>
    </div>
  );
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
}
