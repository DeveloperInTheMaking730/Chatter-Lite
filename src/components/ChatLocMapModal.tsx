import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Compass,
  Crosshair,
  Lock,
  MapPinOff,
  Navigation,
  RefreshCw,
  Route,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { CHATLOC_PRIVACY_NOTICE, formatLatLng } from '../lib/chatLoc';
import type { ChatLocationData } from '../types/chat';

const OPENFREEMAP_LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

function createKeylessOsmFallbackStyle(isDark: boolean): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': isDark ? '#0f172a' : '#e2e8f0',
        },
      },
      {
        id: 'osm-tiles',
        type: 'raster',
        source: 'osm',
        paint: {
          'raster-opacity': isDark ? 0.72 : 0.95,
        },
      },
    ],
  };
}

function isWebGLAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGL2RenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

function createPinElement(label: string, accent: 'primary' | 'peer'): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.alignItems = 'center';
  wrapper.style.pointerEvents = 'none';

  const badge = document.createElement('div');
  badge.textContent = label;
  badge.style.padding = '2px 7px';
  badge.style.marginBottom = '4px';
  badge.style.borderRadius = '9999px';
  badge.style.fontSize = '11px';
  badge.style.fontWeight = '700';
  badge.style.letterSpacing = '0.01em';
  badge.style.whiteSpace = 'nowrap';
  badge.style.color = '#ffffff';
  badge.style.background = accent === 'primary' ? '#2563eb' : '#059669';
  badge.style.boxShadow = '0 4px 12px rgba(15,23,42,0.35)';

  const dot = document.createElement('div');
  dot.style.width = '18px';
  dot.style.height = '18px';
  dot.style.borderRadius = '9999px';
  dot.style.background = accent === 'primary' ? '#2563eb' : '#10b981';
  dot.style.border = '3px solid #ffffff';
  dot.style.boxShadow =
    accent === 'primary'
      ? '0 0 0 6px rgba(37,99,235,0.24), 0 4px 10px rgba(15,23,42,0.4)'
      : '0 0 0 5px rgba(16,185,129,0.22), 0 4px 10px rgba(15,23,42,0.35)';

  wrapper.appendChild(badge);
  wrapper.appendChild(dot);
  return wrapper;
}

interface ChatLocMapModalProps {
  isOpen: boolean;
  isDark: boolean;
  senderName: string;
  isMine: boolean;
  location: ChatLocationData;
  peerLocation?: ChatLocationData | null;
  peerLabel?: string;
  isRunningQuinnGo: boolean;
  quinnGoError: string | null;
  onRunQuinnGo: () => void;
  onStopSharing?: () => void;
  onClose: () => void;
}

export default function ChatLocMapModal({
  isOpen,
  isDark,
  senderName,
  isMine,
  location,
  peerLocation,
  peerLabel = 'Peer',
  isRunningQuinnGo,
  quinnGoError,
  onRunQuinnGo,
  onStopSharing,
  onClose,
}: ChatLocMapModalProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const primaryMarkerRef = useRef<maplibregl.Marker | null>(null);
  const peerMarkerRef = useRef<maplibregl.Marker | null>(null);
  const primaryRenderedPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const peerRenderedPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const glideFrameRef = useRef<number | null>(null);
  const peerGlideFrameRef = useRef<number | null>(null);
  const usedFallbackStyleRef = useRef(false);

  const [followPin, setFollowPin] = useState(true);
  const followPinRef = useRef(followPin);
  followPinRef.current = followPin;

  const [mapReady, setMapReady] = useState(false);
  const [webglUnsupported, setWebglUnsupported] = useState(false);
  const [styleErrorNote, setStyleErrorNote] = useState<string | null>(null);

  const primaryCoords = useMemo<[number, number]>(
    () => [location.lng, location.lat],
    [location.lat, location.lng]
  );

  const trailCoords = useMemo<[number, number][]>(() => {
    const pts = location.trail.map((p): [number, number] => [p.lng, p.lat]);
    if (pts.length === 0) {
      return [[location.lng, location.lat]];
    }
    const last = pts[pts.length - 1];
    if (last[0] !== location.lng || last[1] !== location.lat) {
      pts.push([location.lng, location.lat]);
    }
    return pts;
  }, [location.lat, location.lng, location.trail]);

  const peerTrailCoords = useMemo<[number, number][]>(() => {
    if (!peerLocation) return [];
    const pts = peerLocation.trail.map((p): [number, number] => [p.lng, p.lat]);
    if (pts.length === 0) {
      return [[peerLocation.lng, peerLocation.lat]];
    }
    const last = pts[pts.length - 1];
    if (last[0] !== peerLocation.lng || last[1] !== peerLocation.lat) {
      pts.push([peerLocation.lng, peerLocation.lat]);
    }
    return pts;
  }, [peerLocation]);

  const trailCoordsRef = useRef(trailCoords);
  trailCoordsRef.current = trailCoords;
  const peerTrailCoordsRef = useRef(peerTrailCoords);
  peerTrailCoordsRef.current = peerTrailCoords;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Initialize lazy-loaded keyless 3D MapLibre GL map (pitch: 60)
  useEffect(() => {
    if (!isOpen || !location.active || !mapContainerRef.current) return;

    if (!isWebGLAvailable()) {
      setWebglUnsupported(true);
      return;
    }

    setWebglUnsupported(false);
    setMapReady(false);
    setStyleErrorNote(null);
    usedFallbackStyleRef.current = false;

    const initialCenter: [number, number] = [location.lng, location.lat];
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: OPENFREEMAP_LIBERTY_STYLE,
        center: initialCenter,
        zoom: 16.4,
        pitch: 60,
        bearing: -18,
        canvasContextAttributes: { antialias: true },
        attributionControl: false,
      });
    } catch {
      setWebglUnsupported(true);
      return;
    }

    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const ensureTrailAndBuildingLayers = () => {
      try {
        if (!map.getSource('chatloc-trail')) {
          map.addSource('chatloc-trail', {
            type: 'geojson',
            data: {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: trailCoordsRef.current,
              },
            },
          });
        }
        if (!map.getLayer('chatloc-trail-glow')) {
          map.addLayer({
            id: 'chatloc-trail-glow',
            type: 'line',
            source: 'chatloc-trail',
            layout: {
              'line-cap': 'round',
              'line-join': 'round',
            },
            paint: {
              'line-color': '#60a5fa',
              'line-width': 9,
              'line-opacity': 0.28,
            },
          });
        }
        if (!map.getLayer('chatloc-trail-line')) {
          map.addLayer({
            id: 'chatloc-trail-line',
            type: 'line',
            source: 'chatloc-trail',
            layout: {
              'line-cap': 'round',
              'line-join': 'round',
            },
            paint: {
              'line-color': '#2563eb',
              'line-width': 4,
              'line-opacity': 0.95,
            },
          });
        }

        if (!map.getSource('chatloc-peer-trail')) {
          map.addSource('chatloc-peer-trail', {
            type: 'geojson',
            data: {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: peerTrailCoordsRef.current,
              },
            },
          });
        }
        if (!map.getLayer('chatloc-peer-trail-line')) {
          map.addLayer({
            id: 'chatloc-peer-trail-line',
            type: 'line',
            source: 'chatloc-peer-trail',
            layout: {
              'line-cap': 'round',
              'line-join': 'round',
            },
            paint: {
              'line-color': '#10b981',
              'line-width': 3.5,
              'line-dasharray': [2, 1.5],
              'line-opacity': 0.9,
            },
          });
        }

        // Ensure 3D fill-extrusion buildings layer if OpenMapTiles vector source is loaded
        const styleSpec = map.getStyle();
        const styleLayers = (styleSpec?.layers ?? []) as Array<{
          id: string;
          type: string;
          layout?: Record<string, unknown>;
        }>;
        const has3dLayer = styleLayers.some((layer) => layer.type === 'fill-extrusion');
        if (
          !has3dLayer &&
          !map.getLayer('chatloc-3d-buildings') &&
          styleSpec?.sources &&
          'openmaptiles' in styleSpec.sources
        ) {
          const firstSymbolLayer = styleLayers.find(
            (l) => l.type === 'symbol' && l.layout && 'text-field' in l.layout
          )?.id;
          map.addLayer(
            {
              id: 'chatloc-3d-buildings',
              source: 'openmaptiles',
              'source-layer': 'building',
              type: 'fill-extrusion',
              minzoom: 14,
              paint: {
                'fill-extrusion-color': isDark ? '#334155' : '#cbd5e1',
                'fill-extrusion-height': [
                  'coalesce',
                  ['get', 'render_height'],
                  ['get', 'height'],
                  14,
                ],
                'fill-extrusion-base': [
                  'coalesce',
                  ['get', 'render_min_height'],
                  ['get', 'min_height'],
                  0,
                ],
                'fill-extrusion-opacity': 0.84,
              },
            },
            firstSymbolLayer
          );
        }
      } catch {
        // Ignore layer attach error on partial style swaps
      }
    };

    map.on('style.load', () => {
      ensureTrailAndBuildingLayers();
      setMapReady(true);
    });

    map.on('error', () => {
      if (!usedFallbackStyleRef.current) {
        usedFallbackStyleRef.current = true;
        setStyleErrorNote('Using keyless OpenStreetMap fallback tiles');
        try {
          map.setStyle(createKeylessOsmFallbackStyle(isDark));
        } catch {
          // Ignore style switch error
        }
      }
    });

    const primaryEl = createPinElement(isMine ? 'You' : senderName, 'primary');
    const primaryMarker = new maplibregl.Marker({ element: primaryEl, anchor: 'bottom' })
      .setLngLat(initialCenter)
      .addTo(map);
    primaryMarkerRef.current = primaryMarker;
    primaryRenderedPosRef.current = { lat: location.lat, lng: location.lng };

    if (peerLocation) {
      const peerEl = createPinElement(peerLabel, 'peer');
      const peerMarker = new maplibregl.Marker({ element: peerEl, anchor: 'bottom' })
        .setLngLat([peerLocation.lng, peerLocation.lat])
        .addTo(map);
      peerMarkerRef.current = peerMarker;
      peerRenderedPosRef.current = { lat: peerLocation.lat, lng: peerLocation.lng };
    }

    return () => {
      if (glideFrameRef.current !== null) {
        window.cancelAnimationFrame(glideFrameRef.current);
        glideFrameRef.current = null;
      }
      if (peerGlideFrameRef.current !== null) {
        window.cancelAnimationFrame(peerGlideFrameRef.current);
        peerGlideFrameRef.current = null;
      }
      primaryMarkerRef.current?.remove();
      primaryMarkerRef.current = null;
      peerMarkerRef.current?.remove();
      peerMarkerRef.current = null;
      primaryRenderedPosRef.current = null;
      peerRenderedPosRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // Intentionally initialize map when modal opens, sharing is active, or theme polarity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isDark, location.active]);

  // Update primary gliding pin + live trail smoothly on coordinate updates
  useEffect(() => {
    const map = mapRef.current;
    const marker = primaryMarkerRef.current;
    if (!isOpen || !map || !marker) return;

    const trailSource = map.getSource('chatloc-trail') as maplibregl.GeoJSONSource | undefined;
    if (trailSource) {
      trailSource.setData({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: trailCoords,
        },
      });
    }

    const from = primaryRenderedPosRef.current ?? { lat: location.lat, lng: location.lng };
    const to = { lat: location.lat, lng: location.lng };
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (glideFrameRef.current !== null) {
      window.cancelAnimationFrame(glideFrameRef.current);
      glideFrameRef.current = null;
    }

    if (prefersReducedMotion || (from.lat === to.lat && from.lng === to.lng)) {
      marker.setLngLat([to.lng, to.lat]);
      primaryRenderedPosRef.current = to;
    } else {
      const durationMs = 680;
      const startTime = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        const curLat = from.lat + (to.lat - from.lat) * eased;
        const curLng = from.lng + (to.lng - from.lng) * eased;
        marker.setLngLat([curLng, curLat]);
        primaryRenderedPosRef.current = { lat: curLat, lng: curLng };
        if (t < 1) {
          glideFrameRef.current = window.requestAnimationFrame(step);
        } else {
          glideFrameRef.current = null;
        }
      };
      glideFrameRef.current = window.requestAnimationFrame(step);
    }

    if (followPinRef.current) {
      map.easeTo({
        center: primaryCoords,
        pitch: 60,
        duration: prefersReducedMotion ? 0 : 700,
      });
    }
  }, [isOpen, location.lat, location.lng, primaryCoords, trailCoords, mapReady]);

  // Update peer gliding pin + trail if peer also shares location
  useEffect(() => {
    const map = mapRef.current;
    if (!isOpen || !map) return;

    const peerTrailSource = map.getSource('chatloc-peer-trail') as
      | maplibregl.GeoJSONSource
      | undefined;
    if (peerTrailSource) {
      peerTrailSource.setData({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: peerTrailCoords,
        },
      });
    }

    if (!peerLocation) {
      peerMarkerRef.current?.remove();
      peerMarkerRef.current = null;
      peerRenderedPosRef.current = null;
      return;
    }

    if (!peerMarkerRef.current) {
      const peerEl = createPinElement(peerLabel, 'peer');
      peerMarkerRef.current = new maplibregl.Marker({ element: peerEl, anchor: 'bottom' })
        .setLngLat([peerLocation.lng, peerLocation.lat])
        .addTo(map);
      peerRenderedPosRef.current = { lat: peerLocation.lat, lng: peerLocation.lng };
      return;
    }

    const peerBadgeEl = peerMarkerRef.current.getElement().firstElementChild;
    if (peerBadgeEl && peerBadgeEl.textContent !== peerLabel) {
      peerBadgeEl.textContent = peerLabel;
    }

    const from = peerRenderedPosRef.current ?? {
      lat: peerLocation.lat,
      lng: peerLocation.lng,
    };
    const to = { lat: peerLocation.lat, lng: peerLocation.lng };
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (peerGlideFrameRef.current !== null) {
      window.cancelAnimationFrame(peerGlideFrameRef.current);
      peerGlideFrameRef.current = null;
    }

    if (prefersReducedMotion || (from.lat === to.lat && from.lng === to.lng)) {
      peerMarkerRef.current.setLngLat([to.lng, to.lat]);
      peerRenderedPosRef.current = to;
    } else {
      const durationMs = 680;
      const startTime = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        const curLat = from.lat + (to.lat - from.lat) * eased;
        const curLng = from.lng + (to.lng - from.lng) * eased;
        peerMarkerRef.current?.setLngLat([curLng, curLat]);
        peerRenderedPosRef.current = { lat: curLat, lng: curLng };
        if (t < 1) {
          peerGlideFrameRef.current = window.requestAnimationFrame(step);
        } else {
          peerGlideFrameRef.current = null;
        }
      };
      peerGlideFrameRef.current = window.requestAnimationFrame(step);
    }
  }, [isOpen, peerLabel, peerLocation, peerTrailCoords, mapReady]);

  if (!isOpen) return null;

  const handleRecenter3D = () => {
    setFollowPin(true);
    mapRef.current?.easeTo({
      center: [location.lng, location.lat],
      zoom: 16.5,
      pitch: 60,
      bearing: -18,
      duration: 600,
    });
  };

  // Normalized SVG coordinate trail preview for headless/non-WebGL environments
  const renderSvgTrailFallback = () => {
    const pts = location.trail.length > 0 ? location.trail : [{ lat: location.lat, lng: location.lng, t: location.updatedAt }];
    const lats = pts.map((p) => p.lat);
    const lngs = pts.map((p) => p.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const spanLat = Math.max(0.0005, maxLat - minLat);
    const spanLng = Math.max(0.0005, maxLng - minLng);

    const project = (lat: number, lng: number) => {
      const x = 36 + ((lng - minLng) / spanLng) * 248;
      const y = 144 - ((lat - minLat) / spanLat) * 108;
      return { x, y };
    };

    const polyPoints = pts
      .map((p) => {
        const pt = project(p.lat, p.lng);
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(' ');
    const head = project(location.lat, location.lng);

    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-slate-900 p-6 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-950/90 p-5 shadow-xl">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
            <span className="font-semibold text-blue-400">3D MapLibre Canvas (WebGL unavailable)</span>
            <span className="font-mono tabular-nums">pitch: 60°</span>
          </div>
          <svg
            viewBox="0 0 320 180"
            className="mt-3 h-44 w-full rounded-xl border border-slate-800 bg-slate-900"
            aria-label="Live location trail preview"
          >
            <polyline
              fill="none"
              stroke="#2563eb"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polyPoints}
            />
            <circle cx={head.x} cy={head.y} r="7" fill="#2563eb" stroke="#ffffff" strokeWidth="2.5" />
          </svg>
          <p className="mt-3 text-xs text-slate-400">
            Live coordinates and trail are streaming in real time; 3D WebGL extrusions require a WebGL-enabled browser context.
          </p>
        </div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ChatLoc 3D Map Viewer"
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 backdrop-blur-xs sm:p-4"
    >
      <div className="animate-modal-enter relative flex h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Navigation className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                  ChatLoc · {isMine ? 'Your Live Location' : `${senderName}'s Live Location`}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    location.active
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {location.active ? (
                    <>
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      <span>Streaming</span>
                    </>
                  ) : (
                    <span>Stopped</span>
                  )}
                </span>
              </div>
              <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {formatLatLng(location.lat, location.lng)}
                {typeof location.accuracyMeters === 'number'
                  ? ` · ±${Math.round(location.accuracyMeters)}m`
                  : ''}
                {` · ${location.trail.length} trail pt${location.trail.length === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {location.active && (
              <>
                <button
                  type="button"
                  onClick={() => setFollowPin((prev) => !prev)}
                  aria-pressed={followPin}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    followPin
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  <span>{followPin ? 'Following' : 'Free Pan'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleRecenter3D}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  <Compass className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>3D View</span>
                </button>
              </>
            )}

            {isMine && location.active && onStopSharing && (
              <button
                type="button"
                onClick={onStopSharing}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300 whitespace-nowrap"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close 3D map viewer"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 3D Map Canvas + Floating QuinnGo Card, or Location Ended view */}
        {!location.active ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center bg-slate-50 p-6 text-center dark:bg-slate-950">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-600 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              <MapPinOff className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-slate-100">
              Location ended
            </h3>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {isMine
                ? 'You stopped sharing your live location.'
                : `${senderName} stopped sharing their live location.`}{' '}
              Stopped at{' '}
              {new Date(location.updatedAt).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              })}
              .
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              Close
            </button>
          </div>
        ) : (
          <div className="relative min-h-0 flex-1 overflow-hidden bg-slate-100 dark:bg-slate-950">
            {webglUnsupported ? (
              renderSvgTrailFallback()
            ) : (
              <div
                ref={mapContainerRef}
                data-testid="chatloc-maplibre-container"
                className="h-full w-full"
              />
            )}

            {/* Privacy Notice Pill / Ribbon */}
            <div className="pointer-events-none absolute top-3 left-3 z-10 max-w-[min(24rem,calc(100%-5rem))]">
              <div className="inline-flex items-start gap-1.5 rounded-xl border border-slate-200/90 bg-white/92 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 shadow-md backdrop-blur-xs dark:border-slate-700/90 dark:bg-slate-900/90 dark:text-slate-200">
                <Lock className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{CHATLOC_PRIVACY_NOTICE}</span>
              </div>
              {styleErrorNote && (
                <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/95 px-2.5 py-1 text-[11px] font-medium text-amber-800 shadow-xs dark:border-amber-800 dark:bg-amber-950/90 dark:text-amber-300">
                  <span>{styleErrorNote}</span>
                </div>
              )}
            </div>

            {/* Floating On-Demand QuinnGo Map Card */}
            <div className="pointer-events-auto absolute right-3 bottom-3 left-3 z-10 sm:right-auto sm:max-w-md">
              <div className="rounded-2xl border border-slate-200/95 bg-white/95 p-3.5 shadow-2xl backdrop-blur-sm dark:border-slate-700/95 dark:bg-slate-900/95">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                      <Route className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        QuinnGo Route &amp; Area Brief
                      </p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        Two-way OSRM ETAs + local area facts
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isRunningQuinnGo}
                    onClick={onRunQuinnGo}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
                  >
                    {isRunningQuinnGo ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>{isRunningQuinnGo ? 'Checking...' : 'QuinnGo'}</span>
                  </button>
                </div>

                {quinnGoError && (
                  <p
                    role="alert"
                    className="mt-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                  >
                    {quinnGoError}
                  </p>
                )}

                {location.quinnGo && (
                  <div className="mt-2.5 space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    {location.quinnGo.twoWayAvailable && (
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800/70">
                          <span className="block truncate text-slate-500 dark:text-slate-400">
                            {location.quinnGo.senderLabel} → {location.quinnGo.peerLabel}
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                            {location.quinnGo.forwardEtaMin != null
                              ? `${location.quinnGo.forwardEtaMin} min`
                              : '—'}
                            {location.quinnGo.forwardDistanceKm != null
                              ? ` · ${location.quinnGo.forwardDistanceKm} km`
                              : ''}
                          </span>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800/70">
                          <span className="block truncate text-slate-500 dark:text-slate-400">
                            {location.quinnGo.peerLabel} → {location.quinnGo.senderLabel}
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                            {location.quinnGo.reverseEtaMin != null
                              ? `${location.quinnGo.reverseEtaMin} min`
                              : '—'}
                            {location.quinnGo.reverseDistanceKm != null
                              ? ` · ${location.quinnGo.reverseDistanceKm} km`
                              : ''}
                          </span>
                        </div>
                      </div>
                    )}
                    <p className="whitespace-pre-line text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                      {location.quinnGo.summary}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
