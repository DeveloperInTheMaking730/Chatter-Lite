import type { QuinnGoInsight } from '../types/chat';

export const CHATLOC_PRIVACY_NOTICE =
  'Chatter-Lite is private—no one else, not even Chatter-Lite itself, knows the information you share';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface OsrmLegSummary {
  durationSec: number;
  distanceMeters: number;
}

export interface OsrmTwoWayResult {
  forward: OsrmLegSummary | null;
  reverse: OsrmLegSummary | null;
  twoWayAvailable: boolean;
}

export function formatLatLng(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function haversineDistanceMeters(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDurationMinutes(seconds?: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const totalMins = Math.max(1, Math.round(seconds / 60));
  if (totalMins < 60) {
    return `${totalMins} min`;
  }
  const hrs = Math.floor(totalMins / 60);
  const rem = totalMins % 60;
  return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

async function fetchOsrmSingleLeg(from: LatLngPoint, to: LatLngPoint): Promise<OsrmLegSummary | null> {
  const url = `https://router.project-osrm.org/route/v1/driving/${from.lng.toFixed(6)},${from.lat.toFixed(
    6
  )};${to.lng.toFixed(6)},${to.lat.toFixed(6)}?overview=false`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7500),
  });
  if (!res.ok) {
    return null;
  }
  const data = (await res.json().catch(() => null)) as {
    code?: string;
    routes?: Array<{ duration?: number; distance?: number }>;
  } | null;
  const route = data?.routes?.[0];
  if (
    !route ||
    typeof route.duration !== 'number' ||
    !Number.isFinite(route.duration) ||
    typeof route.distance !== 'number' ||
    !Number.isFinite(route.distance)
  ) {
    return null;
  }
  return {
    durationSec: route.duration,
    distanceMeters: route.distance,
  };
}

async function pingOsrmNearestRoad(point: LatLngPoint): Promise<void> {
  const url = `https://router.project-osrm.org/nearest/v1/driving/${point.lng.toFixed(
    6
  )},${point.lat.toFixed(6)}?number=1`;
  await fetch(url, { signal: AbortSignal.timeout(6000) }).catch(() => null);
}

/**
 * Fetches free OSRM two-way driving ETAs (A -> B and B -> A) in parallel.
 * When only one coordinate is known, checks OSRM nearest-road status cleanly without inventing a second user location.
 */
export async function fetchOsrmTwoWayEtas(
  senderCoords: LatLngPoint,
  peerCoords: LatLngPoint | null
): Promise<OsrmTwoWayResult> {
  if (!peerCoords) {
    await pingOsrmNearestRoad(senderCoords);
    return {
      forward: null,
      reverse: null,
      twoWayAvailable: false,
    };
  }

  const [forward, reverse] = await Promise.all([
    fetchOsrmSingleLeg(senderCoords, peerCoords).catch(() => null),
    fetchOsrmSingleLeg(peerCoords, senderCoords).catch(() => null),
  ]);

  return {
    forward,
    reverse,
    twoWayAvailable: Boolean(forward || reverse),
  };
}

/**
 * Queries Browser geolocation once on-demand if we want the local viewer's coordinates
 * to compute two-way OSRM ETAs against a peer's ChatLoc pin.
 */
export function getOneShotCurrentPosition(timeoutMs = 5500): Promise<LatLngPoint | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => resolve(null),
      {
        enableHighAccuracy: true,
        maximumAge: 15_000,
        timeout: timeoutMs,
      }
    );
  });
}

/**
 * Makes a single call to Quinn's existing Gemini API (/api/quinn/chat)
 * combining OSRM two-way ETAs and quick area facts.
 */
export async function fetchQuinnGoInsights(params: {
  senderLabel: string;
  senderCoords: LatLngPoint;
  peerLabel: string;
  peerCoords: LatLngPoint | null;
}): Promise<QuinnGoInsight> {
  const { senderLabel, senderCoords, peerLabel, peerCoords } = params;
  const osrm = await fetchOsrmTwoWayEtas(senderCoords, peerCoords);

  const forwardEtaMin = osrm.forward ? Math.max(1, Math.round(osrm.forward.durationSec / 60)) : null;
  const forwardDistanceKm = osrm.forward
    ? Math.round((osrm.forward.distanceMeters / 1000) * 10) / 10
    : null;
  const reverseEtaMin = osrm.reverse ? Math.max(1, Math.round(osrm.reverse.durationSec / 60)) : null;
  const reverseDistanceKm = osrm.reverse
    ? Math.round((osrm.reverse.distanceMeters / 1000) * 10) / 10
    : null;

  const promptLines = [
    'QuinnGo Live Route & Area Brief:',
    `- ${senderLabel} coordinates: ${senderCoords.lat.toFixed(5)}, ${senderCoords.lng.toFixed(5)}`,
    peerCoords
      ? `- ${peerLabel} coordinates: ${peerCoords.lat.toFixed(5)}, ${peerCoords.lng.toFixed(5)}`
      : `- ${peerLabel} has not shared coordinates yet.`,
    osrm.forward
      ? `- OSRM driving ETA (${senderLabel} -> ${peerLabel}): ${forwardEtaMin} min (${forwardDistanceKm} km)`
      : `- OSRM driving ETA (${senderLabel} -> ${peerLabel}): unavailable`,
    osrm.reverse
      ? `- OSRM driving ETA (${peerLabel} -> ${senderLabel}): ${reverseEtaMin} min (${reverseDistanceKm} km)`
      : `- OSRM driving ETA (${peerLabel} -> ${senderLabel}): unavailable`,
    'Reply in plain text (concise, max 4 short lines, no markdown headings or bullet asterisks):',
    'Line 1: State arrival times for both users cleanly using the OSRM times above (or note if one user still needs to share ChatLoc).',
    'Lines 2-3: Share 2 quick, accurate local area facts (neighborhood, landmarks, or geography) near these coordinates.',
  ];

  const res = await fetch('/api/quinn/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: promptLines.join('\n'),
      adaptiveStyle: false,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
  if (!res.ok) {
    throw new Error(data.error || `QuinnGo request failed (${res.status}).`);
  }

  const summary = typeof data.reply === 'string' ? data.reply.trim() : '';
  if (!summary) {
    throw new Error('Quinn returned an empty QuinnGo response.');
  }

  return {
    fetchedAt: Date.now(),
    summary,
    senderLabel,
    peerLabel,
    forwardEtaMin,
    forwardDistanceKm,
    reverseEtaMin,
    reverseDistanceKm,
    twoWayAvailable: osrm.twoWayAvailable,
  };
}
