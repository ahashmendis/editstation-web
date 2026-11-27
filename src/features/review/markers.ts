/**
 * Groups timeline markers that would sit closer than a marker width (16px) apart (pure, unit tested). At
 * 375px a 3-minute video puts comments a second apart about 2px apart, so separate markers would
 * overlap and be impossible to tap. A cluster seeks to its first comment; every comment stays
 * reachable on its own in the comment list.
 */

export type MarkerInput = { id: string; positionMs: number };

export type MarkerCluster = {
  /** Stable key: the first comment's id. */
  key: string;
  /** Where the marker sits and where selecting it seeks: the cluster's first comment. */
  positionMs: number;
  lastPositionMs: number;
  /** 0..100 along the track. */
  leftPercent: number;
  ids: string[];
};

export const MIN_MARKER_GAP_PX = 16;

export function clusterMarkers(
  markers: MarkerInput[],
  durationMs: number,
  trackWidthPx: number,
  minGapPx: number = MIN_MARKER_GAP_PX,
): MarkerCluster[] {
  if (!(durationMs > 0) || markers.length === 0) return [];
  // Without a measured width yet, assume a phone-sized track (safe: clusters more, never less).
  const width = trackWidthPx > 0 ? trackWidthPx : 320;
  const percentOf = (ms: number) => Math.min(100, Math.max(0, (ms / durationMs) * 100));
  const sorted = [...markers].sort(
    (a, b) => a.positionMs - b.positionMs || a.id.localeCompare(b.id),
  );
  const clusters: MarkerCluster[] = [];
  for (const marker of sorted) {
    const current = clusters.at(-1);
    const gapPx = current
      ? ((percentOf(marker.positionMs) - current.leftPercent) / 100) * width
      : Infinity;
    if (current && gapPx < minGapPx) {
      current.ids.push(marker.id);
      current.lastPositionMs = marker.positionMs;
    } else {
      clusters.push({
        key: marker.id,
        positionMs: marker.positionMs,
        lastPositionMs: marker.positionMs,
        leftPercent: percentOf(marker.positionMs),
        ids: [marker.id],
      });
    }
  }
  return clusters;
}
