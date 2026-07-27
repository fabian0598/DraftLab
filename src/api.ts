import type { AnalyticsOverview, DraftState, GameMap, ImprovementInsight, MatchupOverview, PlayerProfile, RecommendationResponse, SavedPlayer } from "../shared/types";

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  // Fastify correctly rejects an empty body advertised as JSON. Only label requests
  // as JSON when this client actually sends a JSON payload.
  if (options?.body != null && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(url, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body as T;
}

export const api = {
  health: () => request<any>("/api/health"),
  profile: () => request<PlayerProfile>("/api/profile"),
  savedPlayers: () => request<SavedPlayer[]>("/api/profile/saved"),
  team: () => request<PlayerProfile[]>("/api/team"),
  syncProfile: (playerTag: string) => request<any>("/api/profile/sync", { method: "POST", body: JSON.stringify({ playerTag }) }),
  syncTeam: (playerTags: string[]) => request<{ profiles: PlayerProfile[] }>("/api/team/sync", { method: "POST", body: JSON.stringify({ playerTags }) }),
  resetTeam: () => request<{ ok: boolean; profiles: PlayerProfile[] }>("/api/team/reset", { method: "POST", body: "{}" }),
  maps: () => request<GameMap[]>("/api/maps"),
  metaStatus: () => request<any>("/api/meta/status"),
  syncMeta: () => request<any>("/api/meta/sync", { method: "POST" }),
  syncBrawlTools: () => request<any>("/api/meta/brawltools/sync", { method: "POST" }),
  runCollector: (limit = 20) => request<any>("/api/collector/run", { method: "POST", body: JSON.stringify({ limit }) }),
  importMeta: (csv: string, source: string) => request<any>("/api/meta/import", { method: "POST", body: JSON.stringify({ csv, source }) }),
  updateBrawler: (brawler: any) => request<any>(`/api/profile/brawlers/${brawler.id}`, { method: "PATCH", body: JSON.stringify(brawler) }),
  restoreBackup: (backup: any) => request<any>("/api/backup/restore", { method: "POST", body: JSON.stringify(backup) }),
  recommend: (draft: DraftState, kind: "pick" | "ban", playerTag?: string) => request<RecommendationResponse>("/api/recommend", { method: "POST", body: JSON.stringify({ draft, kind, playerTag }) }),
  matchupOverview: (draft: DraftState) => request<MatchupOverview>("/api/matchups/overview", { method: "POST", body: JSON.stringify({ draft }) }),
  overview: (query = "") => request<AnalyticsOverview>(`/api/analytics/overview${query}`),
  mapAnalytics: (query = "") => request<any[]>(`/api/analytics/maps${query}`),
  brawlerAnalytics: (query = "") => request<any[]>(`/api/analytics/brawlers${query}`),
  improvements: (query = "") => request<ImprovementInsight[]>(`/api/analytics/improvements${query}`),
  calibration: (query = "") => request<any[]>(`/api/analytics/calibration${query}`)
};
