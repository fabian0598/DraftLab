import type { GameMap } from "../shared/types.js";
import { isRankedMode } from "../shared/types.js";

export type RankedMapEvidence = { mapId: number; battleTime: string };

export function applyRecentRankedMapEvidence(maps: GameMap[], evidence: RankedMapEvidence[], now = Date.now(), windowDays = 7) {
  const cutoff = now - Math.max(1, windowDays) * 864e5;
  const observed = new Set(evidence.filter(row => Date.parse(row.battleTime) >= cutoff).map(row => row.mapId));
  return maps.map(map => !map.ranked && observed.has(map.id) && isRankedMode(map.mode) ? { ...map, ranked: true } : map);
}
