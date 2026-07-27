import { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, ArrowRight, BarChart3, BookOpen, CheckCircle2, ChevronDown, CircleHelp, CloudDownload, Crosshair, Database, Download, Gauge, RotateCcw, Search, Settings, ShieldBan, Sparkles, Swords, Target, Trophy, UserRound, Users, Wifi, X } from "lucide-react";
import type { DraftState, GameMap, InventoryBrawler, MatchupOverview, PlayerProfile, RankTier, Recommendation, RecommendationResponse, SavedPlayer } from "../shared/types";
import { brawlerImageUrl, isRankedMode, rankFormat } from "../shared/types";
import { api } from "./api";
import { AnalyticsView } from "./components/AnalyticsView";
import { RecommendationCard } from "./components/RecommendationCard";

type View = "draft" | "analytics" | "settings";
type SelectionTarget = "ban" | "ally" | "enemy" | "prepick";
type BoardSlot = { team: "ally" | "enemy"; index: number } | null;
type FilledBoardSlot = NonNullable<BoardSlot>;

const ranks: RankTier[] = ["bronze", "silver", "gold", "diamond", "mythic", "legendary", "masters", "pro"];
const initialDraft: DraftState = { rank: "mythic", mapId: 15000001, side: "A", pickSlot: 1, phase: "pick", bans: [], allyPicks: [], enemyPicks: [], allyPrePicks: [], allyQueue: [] };

const pretty = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const orderedDraftSlots = (side: DraftState["side"]): FilledBoardSlot[] => side === "A"
  ? [{ team: "ally", index: 0 }, { team: "enemy", index: 0 }, { team: "enemy", index: 1 }, { team: "ally", index: 1 }, { team: "ally", index: 2 }, { team: "enemy", index: 2 }]
  : [{ team: "enemy", index: 0 }, { team: "ally", index: 0 }, { team: "ally", index: 1 }, { team: "enemy", index: 1 }, { team: "enemy", index: 2 }, { team: "ally", index: 2 }];

export default function App() {
  const [view, setView] = useState<View>("draft");
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [teamProfiles, setTeamProfiles] = useState<PlayerProfile[]>([]);
  const [savedPlayers, setSavedPlayers] = useState<SavedPlayer[]>([]);
  const [activePlayerTag, setActivePlayerTag] = useState<string>();
  const [maps, setMaps] = useState<GameMap[]>([]);
  const [draft, setDraft] = useState<DraftState>(initialDraft);
  const [selectedMode, setSelectedMode] = useState("");
  const [boardSlot, setBoardSlot] = useState<BoardSlot>(null);
  const [target, setTarget] = useState<SelectionTarget>("ban");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<RecommendationResponse | null>(null);
  const [matchupOverview, setMatchupOverview] = useState<MatchupOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [meta, setMeta] = useState<any>(null);

  useEffect(() => {
    Promise.all([api.profile(), api.team(), api.savedPlayers(), api.maps(), api.metaStatus()]).then(([p, team, saved, m, status]) => {
      setProfile(p); setTeamProfiles(team); setSavedPlayers(saved); setActivePlayerTag(p.tag); setMaps(m); setMeta(status);
      const first = m.find(map => map.ranked && isRankedMode(map.mode));
      setSelectedMode(first?.mode ?? "");
      setDraft(current => ({ ...current, rank: p?.currentRank ?? current.rank, mapId: first?.id ?? current.mapId, allyQueue: [p.tag, ...team.map(member => member.tag)].slice(0, 3) }));
    }).catch(error => setNotice(error.message)).finally(() => setLoading(false));
  }, []);

  const kind: "pick" | "ban" = target === "ban" ? "ban" : "pick";
  useEffect(() => {
    if (!profile || !maps.length || view !== "draft") return;
    const timer = window.setTimeout(() => api.recommend(draft, kind, activePlayerTag).then(setResult).catch(error => setNotice(error.message)), 80);
    return () => window.clearTimeout(timer);
  }, [draft, kind, profile, maps.length, view, activePlayerTag]);

  useEffect(() => {
    if (draft.allyPicks.length !== 3 || draft.enemyPicks.length !== 3 || view !== "draft") {
      setMatchupOverview(null);
      return;
    }
    const timer = window.setTimeout(() => api.matchupOverview(draft).then(setMatchupOverview).catch(() => setMatchupOverview(null)), 80);
    return () => window.clearTimeout(timer);
  }, [draft, view]);

  const selectedMap = maps.find(m => m.id === draft.mapId) ?? maps[0];
  const rankedMaps = useMemo(() => maps.filter(map => map.ranked && isRankedMode(map.mode)), [maps]);
  const modes = useMemo(() => [...new Set(rankedMaps.map(map => map.mode))].sort(), [rankedMaps]);
  const modeMaps = useMemo(() => rankedMaps.filter(map => map.mode === selectedMode), [rankedMaps, selectedMode]);
  const unavailable = useMemo(() => new Set([...draft.bans, ...draft.allyPicks, ...draft.enemyPicks]), [draft]);
  const activeProfile = [profile, ...teamProfiles].find(member => member?.tag === activePlayerTag) ?? profile;
  const knownTeamBrawlers = [...(profile?.brawlers ?? []), ...teamProfiles.flatMap(member => member.brawlers)];
  const recommendationOrder = new Map((result?.kind === kind && (target === "ban" || target === "ally") ? result.recommendations : []).map((recommendation, index) => [recommendation.brawler.id, index]));
  const selectedForTarget = target === "ban" ? draft.bans : target === "ally" ? draft.allyPicks : target === "enemy" ? draft.enemyPicks : draft.allyPrePicks;
  const filteredBrawlers = (activeProfile?.brawlers ?? []).filter(b => b.name.toLowerCase().includes(query.toLowerCase())).sort((a, b) => {
    const aRecommendation = recommendationOrder.get(a.id) ?? 999;
    const bRecommendation = recommendationOrder.get(b.id) ?? 999;
    return aRecommendation - bRecommendation || b.power - a.power || a.name.localeCompare(b.name);
  });

  function toggleBrawler(id: number) {
    const key = target === "ban" ? "bans" : target === "ally" ? "allyPicks" : target === "enemy" ? "enemyPicks" : "allyPrePicks";
    const list = draft[key];
    if (list.includes(id)) {
      setDraft({ ...draft, [key]: list.filter(item => item !== id) });
      return;
    }
    if (target !== "prepick" && unavailable.has(id)) return;
    if (target !== "ally" && target !== "enemy") {
      setDraft({ ...draft, [key]: [...list, id] });
      return;
    }
    if (list.length >= 3 && !(boardSlot?.team === target && boardSlot.index < 3)) return;

    const selectedIndex = boardSlot?.team === target ? Math.min(boardSlot.index, list.length) : list.length;
    const nextList = [...list];
    if (selectedIndex < nextList.length) nextList[selectedIndex] = id;
    else nextList.push(id);
    const nextDraft = { ...draft, [key]: nextList } as DraftState;
    setDraft(nextDraft);
    setQuery("");

    const queue = orderedDraftSlots(draft.side);
    const currentPosition = queue.findIndex(slot => slot.team === target && slot.index === selectedIndex);
    const isFilled = (slot: FilledBoardSlot) => (slot.team === "ally" ? nextDraft.allyPicks : nextDraft.enemyPicks)[slot.index] != null;
    const nextSlot = [...queue.slice(currentPosition + 1), ...queue.slice(0, currentPosition)].find(slot => !isFilled(slot)) ?? null;
    setBoardSlot(nextSlot);
    if (nextSlot) setTarget(nextSlot.team);
  }

  function resetDraft() {
    const first = rankedMaps[0];
    setSelectedMode(first?.mode ?? selectedMode);
    setDraft({ ...initialDraft, rank: profile?.currentRank ?? "mythic", mapId: first?.id ?? initialDraft.mapId, allyQueue: draft.allyQueue });
    setTarget(rankFormat(profile?.currentRank ?? "mythic") === "all-pick" ? "ally" : "ban");
    setBoardSlot(null); setQuery(""); setResult(null); setNotice("");
  }

  function changeMode(mode: string) {
    const first = rankedMaps.find(map => map.mode === mode);
    setSelectedMode(mode);
    if (first) setDraft(current => ({ ...current, mapId: first.id }));
  }

  function changeRank(rank: RankTier) {
    const format = rankFormat(rank);
    setDraft(current => ({ ...current, rank }));
    if (format === "all-pick" && target === "ban") setTarget("ally");
    if (format !== "ban-turn-pick" && target === "enemy") setTarget("ally");
  }

  function selectActivePlayer(tag: string) {
    setActivePlayerTag(tag);
    const slot = draft.allyQueue?.indexOf(tag) ?? -1;
    if (slot >= 0) setDraft(current => ({ ...current, pickSlot: (slot + 1) as 1 | 2 | 3 }));
  }

  function setQueueSlot(slot: number, tag: string) {
    setDraft(current => {
      const queue = [...(current.allyQueue ?? [])];
      while (queue.length < 3) queue.push("");
      const existing = tag ? queue.indexOf(tag) : -1;
      if (existing >= 0) queue[existing] = queue[slot];
      queue[slot] = tag;
      const activeSlot = queue.indexOf(activePlayerTag ?? "");
      return { ...current, allyQueue: queue, pickSlot: activeSlot >= 0 ? (activeSlot + 1) as 1 | 2 | 3 : current.pickSlot };
    });
  }

  function chooseBoardSlot(team: "ally" | "enemy", index: number) {
    setBoardSlot({ team, index });
    setTarget(team);
    if (team === "ally") {
      const assignedTag = draft.allyQueue?.[index];
      if (assignedTag && [profile, ...teamProfiles].some(member => member?.tag === assignedTag)) setActivePlayerTag(assignedTag);
    }
  }

  const pickNumber = (team: "ally" | "enemy", index: number) => {
    const starts = (draft.side === "A" && team === "ally") || (draft.side === "B" && team === "enemy");
    return starts ? [1, 4, 5][index] : [2, 3, 6][index];
  };

  function applyTeamProfiles(next: PlayerProfile[]) {
    setTeamProfiles(next);
    setDraft(current => ({ ...current, allyQueue: [profile?.tag, ...next.map(member => member.tag)].filter(Boolean).slice(0, 3) as string[] }));
    if (activePlayerTag && activePlayerTag !== profile?.tag && !next.some(member => member.tag === activePlayerTag)) setActivePlayerTag(profile?.tag);
  }

  if (loading) return <div className="boot"><div className="brand-mark"><Crosshair /></div><span>Loading DraftLab…</span></div>;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Crosshair /></div><div><strong>Draft<span>Lab</span></strong><small>Ranked intelligence</small></div></div>
        <nav>
          <button className={view === "draft" ? "active" : ""} onClick={() => setView("draft")}><Swords /> Live Draft</button>
          <button className={view === "analytics" ? "active" : ""} onClick={() => setView("analytics")}><BarChart3 /> My Ranked</button>
          <button className={view === "settings" ? "active" : ""} onClick={() => setView("settings")}><Settings /> Data & Setup</button>
        </nav>
        <div className="sidebar-bottom">
          <div className="mini-profile"><div className="avatar">{profile?.name.slice(0, 1)}</div><div><strong>{profile?.name}</strong><small>{profile?.source === "demo" ? "Demo data · " : ""}{profile?.tag} · {profile?.trophies.toLocaleString()} trophies</small></div></div>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div><p className="eyebrow">{view === "draft" ? "LIVE COMPANION" : view === "analytics" ? "PERFORMANCE CENTER" : "LOCAL DATA"}</p><h1>{view === "draft" ? "Ranked Draft" : view === "analytics" ? "My Ranked" : "Data & Setup"}</h1></div>
          <div className="top-actions">
            <div className={`freshness ${meta?.snapshot?.stale ? "stale" : ""}`}><Wifi /> {meta?.snapshot?.stale ? "Meta stale" : "Meta current"}<small>{meta?.statRows?.toLocaleString()} signals</small></div>
            {view === "draft" && <button className="ghost-button" onClick={resetDraft}><RotateCcw /> Reset</button>}
          </div>
        </header>

        {notice && <div className="notice"><CircleHelp /><span>{notice}</span><button onClick={() => setNotice("")}><X /></button></div>}

        {view === "draft" && <div className="draft-page">
          <section className="setup-strip card">
            <label className="field"><span><b>1</b> MODE</span><div className="select-wrap compact"><Target /><select value={selectedMode} onChange={e => changeMode(e.target.value)}>{modes.map(mode => <option key={mode} value={mode}>{mode}</option>)}</select><ChevronDown /></div></label>
            <label className="field map-field"><span><b>2</b> MAP</span><div className="select-wrap"><img src={selectedMap?.imageUrl} /><select value={draft.mapId} onChange={e => setDraft({ ...draft, mapId: Number(e.target.value) })}>{modeMaps.map(map => <option key={map.id} value={map.id}>{map.name}</option>)}</select><ChevronDown /></div></label>
            <label className="field"><span><b>3</b> RANK {profile?.currentRank === draft.rank && <em className="api-value">FROM API</em>}</span><div className="select-wrap compact"><select value={draft.rank} onChange={e => changeRank(e.target.value as RankTier)}>{ranks.map(rank => <option key={rank} value={rank}>{pretty(rank)}</option>)}</select><ChevronDown /></div></label>
            <div className="setup-choice"><span><b>4</b> WHO STARTS?</span><div className="segmented"><button className={draft.side === "A" ? "active blue" : ""} onClick={() => setDraft({ ...draft, side: "A" })}>Our team</button><button className={draft.side === "B" ? "active red" : ""} onClick={() => setDraft({ ...draft, side: "B" })}>Other team</button></div></div>
            <div className="slot-picker"><span><b>5</b> TEAM QUEUE</span>{[0,1,2].map(slot => <label key={slot}><small>#{slot + 1}</small><select value={draft.allyQueue?.[slot] ?? ""} onChange={e => setQueueSlot(slot, e.target.value)}><option value="">Unknown</option>{[profile, ...teamProfiles].filter(Boolean).map(member => <option key={member!.tag} value={member!.tag}>{member!.name}</option>)}</select></label>)}</div>
            <div className="format-label"><Sparkles /><span>{rankFormat(draft.rank).replaceAll("-", " ")}</span></div>
          </section>

          <section className="draft-board card">
            <div className="board-team ally-team"><div className="board-team-title"><Users/><div><span>OUR TEAM</span><strong>{draft.side === "A" ? "First pick" : "Second pick"}</strong></div></div><div className="board-slots">{[0,1,2].map(index => {
              const b = knownTeamBrawlers.find(item => item.id === draft.allyPicks[index]);
              return <button key={index} className={`board-slot ally ${draft.pickSlot === index + 1 ? "you" : ""} ${boardSlot?.team === "ally" && boardSlot.index === index ? "active" : ""}`} onClick={() => chooseBoardSlot("ally", index)}><span className="turn-number">#{pickNumber("ally", index)}</span>{b ? <><img src={brawlerImageUrl(b.id)}/><strong>{b.name}</strong></> : <><span className="empty-pick">+</span><strong>Team slot {index + 1}</strong></>}{draft.pickSlot === index + 1 && <em>YOU</em>}</button>;
            })}</div></div>
            <div className="draft-versus"><Swords/><span>DRAFT ORDER</span></div>
            <div className="board-team enemy-team"><div className="board-team-title"><Crosshair/><div><span>OTHER TEAM</span><strong>{draft.side === "B" ? "First pick" : "Second pick"}</strong></div></div><div className="board-slots">{[0,1,2].map(index => {
              const b = knownTeamBrawlers.find(item => item.id === draft.enemyPicks[index]);
              return <button key={index} className={`board-slot enemy ${boardSlot?.team === "enemy" && boardSlot.index === index ? "active" : ""}`} onClick={() => chooseBoardSlot("enemy", index)}><span className="turn-number">#{pickNumber("enemy", index)}</span>{b ? <><img src={brawlerImageUrl(b.id)}/><strong>{b.name}</strong></> : <><span className="empty-pick">+</span><strong>Enemy slot {index + 1}</strong></>}</button>;
            })}</div></div>
          </section>

          {matchupOverview && <section className={`matchup-overview card ${matchupOverview.verdict}`}>
            <div className="matchup-summary">
              <div><p className="eyebrow">FULL DRAFT FORECAST</p><h2>Match-up overview</h2><span>{matchupOverview.evidence} · {matchupOverview.confidence}% model confidence</span></div>
              <div className="matchup-total"><small>{matchupOverview.verdict === "advantage" ? "OUR WIN PROBABILITY" : matchupOverview.verdict === "disadvantage" ? "ENEMY FAVORED" : "EVEN FORECAST"}</small><strong>{matchupOverview.allyScore}%<i>–</i>{matchupOverview.enemyScore}%</strong></div>
            </div>
            <div className="matchup-factors">
              <div><span>MAP META</span><strong>{matchupOverview.breakdown.meta.ally}<i>–</i>{matchupOverview.breakdown.meta.enemy}</strong><small>OURS&nbsp;&nbsp;&nbsp;ENEMY</small></div>
              <div><span>DIRECT MATCHUPS</span><strong>{matchupOverview.breakdown.matchup.ally}<i>–</i>{matchupOverview.breakdown.matchup.enemy}</strong><small>OURS&nbsp;&nbsp;&nbsp;ENEMY</small></div>
              <div><span>TEAM SYNERGY</span><strong>{matchupOverview.breakdown.synergy.ally}<i>–</i>{matchupOverview.breakdown.synergy.enemy}</strong><small>OURS&nbsp;&nbsp;&nbsp;ENEMY</small></div>
            </div>
            <div className="matchup-highlights">
              <article className="highlight-card positive"><CheckCircle2/><div><span>PRESSURE HERE</span><strong>{matchupOverview.bestAdvantage.allyName} into {matchupOverview.bestAdvantage.enemyName}</strong><p>{matchupOverview.bestAdvantage.reason}</p></div><b>{matchupOverview.bestAdvantage.score}</b></article>
              <article className="highlight-card negative"><AlertTriangle/><div><span>BIGGEST THREAT</span><strong>{matchupOverview.biggestThreat.enemyName}</strong><p>Prefer {matchupOverview.biggestThreat.allyName} as the answer · {matchupOverview.biggestThreat.reason}</p></div><b>{matchupOverview.biggestThreat.score}</b></article>
            </div>
            <div className="game-plan-grid">
              <section><div className="plan-title"><Target/><div><span>LANE PLAN</span><strong>Preferred matchups</strong></div></div><div className="preferred-matchups">{matchupOverview.preferredMatchups.map(item => <div key={`${item.allyId}-${item.enemyId}`}><div><img src={brawlerImageUrl(item.allyId)}/><strong>{item.allyName}</strong></div><ArrowRight/><div><img src={brawlerImageUrl(item.enemyId)}/><strong>{item.enemyName}</strong></div><b className={item.score >= 55 ? "positive" : item.score <= 45 ? "negative" : ""}>{item.score}</b></div>)}</div></section>
              <section><div className="plan-title"><Sparkles/><div><span>HOW TO WIN</span><strong>Team game plan</strong></div></div><ul className="action-list positive">{matchupOverview.winConditions.map(item => <li key={item}><CheckCircle2/>{item}</li>)}</ul></section>
              <section><div className="plan-title"><AlertTriangle/><div><span>DO NOT IGNORE</span><strong>Draft risks</strong></div></div><ul className="action-list negative">{matchupOverview.risks.map(item => <li key={item}><AlertTriangle/>{item}</li>)}</ul></section>
            </div>
          </section>}

          <div className="draft-grid">
            <section className="picker-panel card">
              <div className="section-heading"><div><p className="eyebrow">DRAFT INPUT</p><h2>Build the board</h2></div><span className="step-count">{unavailable.size} locked</span></div>
              <label className="field"><span>RECOMMEND FOR</span><div className="select-wrap compact"><Users /><select value={activePlayerTag ?? ""} onChange={e => selectActivePlayer(e.target.value)}>{[profile, ...teamProfiles].filter(Boolean).map(member => { const slot = draft.allyQueue?.indexOf(member!.tag) ?? -1; return <option key={member!.tag} value={member!.tag}>{member!.name} · {slot >= 0 ? `queue #${slot + 1}` : "not queued"}</option> })}</select><ChevronDown /></div></label>
              <div className="target-tabs">
                {rankFormat(draft.rank) !== "all-pick" && <button className={target === "ban" ? "active ban" : ""} onClick={() => setTarget("ban")}><ShieldBan /> Bans <b>{draft.bans.length}</b></button>}
                <button className={target === "ally" ? "active ally" : ""} onClick={() => setTarget("ally")}><Users /> Allies <b>{draft.allyPicks.length}</b></button>
                {rankFormat(draft.rank) === "ban-turn-pick" && <button className={target === "enemy" ? "active enemy" : ""} onClick={() => setTarget("enemy")}><Crosshair /> Enemies <b>{draft.enemyPicks.length}</b></button>}
                <button className={target === "prepick" ? "active prepick" : ""} onClick={() => setTarget("prepick")}><Sparkles /> Pre-pick</button>
              </div>
              <div className="selection-row">
                {(target === "ban" ? draft.bans : target === "ally" ? draft.allyPicks : target === "enemy" ? draft.enemyPicks : draft.allyPrePicks).map(id => {
                  const b = knownTeamBrawlers.find(item => item.id === id); return b ? <button key={id} className="selected-token" onClick={() => toggleBrawler(id)}><img src={brawlerImageUrl(b.id)}/><span>{b.name}</span><X /></button> : null;
                })}
                {!(target === "ban" ? draft.bans : target === "ally" ? draft.allyPicks : target === "enemy" ? draft.enemyPicks : draft.allyPrePicks).length && <span className="empty-selection">Tap brawlers below to add {target === "prepick" ? "an ally intention" : target === "ban" ? "bans" : `${target} picks`}.</span>}
              </div>
              <div className="search-box"><Search /><input value={query} onChange={e => setQuery(e.target.value)} onKeyDown={event => {
                const first = filteredBrawlers.find(brawler => {
                  if (selectedForTarget.includes(brawler.id)) return false;
                  return target === "prepick" || !unavailable.has(brawler.id);
                });
                if (event.key === "Tab" && !event.shiftKey && event.currentTarget.value && first) {
                  event.preventDefault();
                  window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-brawler-id="${first.id}"]`)?.focus());
                  return;
                }
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                if (!first) return;
                event.preventDefault();
                toggleBrawler(first.id);
                setQuery("");
              }} placeholder="Search brawlers…" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}/><kbd>↵ first · Tab browse</kbd></div>
              <div className="brawler-grid">
                {filteredBrawlers.map(b => {
                  const selected = (target === "ban" ? draft.bans : target === "ally" ? draft.allyPicks : target === "enemy" ? draft.enemyPicks : draft.allyPrePicks).includes(b.id);
                  const locked = target !== "prepick" && unavailable.has(b.id) && !selected;
                  const suggestionRank = recommendationOrder.get(b.id);
                  return <button key={b.id} data-brawler-id={b.id} className={`brawler-tile ${suggestionRank != null ? "suggested" : ""} ${selected ? `selected ${target}` : ""} ${locked ? "locked" : ""}`} onClick={() => toggleBrawler(b.id)} disabled={locked} title={`${b.name} · Power ${b.power}${suggestionRank != null ? ` · Recommendation #${suggestionRank + 1}` : ""}`}><div className="portrait"><img src={brawlerImageUrl(b.id)}/>{suggestionRank != null && <span className="suggestion-badge">REC {suggestionRank + 1}</span>}<span className={`power ${b.power < (draft.rank === "mythic" || ranks.indexOf(draft.rank) > 4 ? 11 : 9) ? "low" : ""}`}>{b.power}</span></div><span>{b.name}</span></button>;
                })}
              </div>
            </section>

            <section className="recommend-panel">
              <div className="recommend-header"><div><p className="eyebrow">{kind === "ban" ? "BAN NOW" : "BEST PICK"}</p><h2>{result?.map.name ?? "Recommendation"}</h2></div><div className="live-badge"><span/>LIVE</div></div>
              {result?.recommendations.map((rec, index) => <RecommendationCard key={rec.brawler.id} recommendation={rec} rank={index + 1} imageUrl={brawlerImageUrl(rec.brawler.id)} />)}
              {!result?.recommendations.length && <div className="empty-card"><Gauge/><h3>No eligible picks</h3><p>Remove a ban or sync more Power-level eligible brawlers.</p></div>}
              <div className="model-note"><Database /><div><strong>Why this result?</strong><p>Exact-map evidence is blended with matchup, team fit, pick safety, your weighted history, and owned equipment.</p></div></div>
            </section>
          </div>
        </div>}

        {view === "analytics" && <AnalyticsView profile={profile} maps={maps} />}
        {view === "settings" && <SettingsView profile={profile} teamProfiles={teamProfiles} savedPlayers={savedPlayers} meta={meta} onProfile={setProfile} onTeamProfiles={applyTeamProfiles} onSavedPlayers={setSavedPlayers} onMeta={setMeta} onNotice={setNotice} />}
      </main>
    </div>
  );
}

function SettingsView({ profile, teamProfiles, savedPlayers, meta, onProfile, onTeamProfiles, onSavedPlayers, onMeta, onNotice }: { profile: PlayerProfile | null; teamProfiles: PlayerProfile[]; savedPlayers: SavedPlayer[]; meta: any; onProfile: (p: PlayerProfile) => void; onTeamProfiles: (p: PlayerProfile[]) => void; onSavedPlayers: (p: SavedPlayer[]) => void; onMeta: (m: any) => void; onNotice: (s: string) => void }) {
  const [tag, setTag] = useState(profile?.tag === "#DEMO" ? "" : profile?.tag ?? "");
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState(profile?.brawlers[0]?.id ?? 0);
  const [teammateTags, setTeammateTags] = useState([teamProfiles[0]?.tag ?? "", teamProfiles[1]?.tag ?? ""]);
  async function syncProfile() { setBusy(true); try { const result = await api.syncProfile(tag); onProfile(result.profile); onSavedPlayers(await api.savedPlayers()); onNotice(`Profile synced. Imported ${result.importedMatches} recent Ranked matches.`); } catch (e) { onNotice((e as Error).message); } finally { setBusy(false); } }
  async function syncTeam() { const tags = teammateTags.filter(Boolean); if (!tags.length) return onNotice("Enter at least one teammate player tag."); setBusy(true); try { const result = await api.syncTeam(tags); onTeamProfiles(result.profiles); onSavedPlayers(await api.savedPlayers()); onNotice(`Saved ${result.profiles.length} teammate roster${result.profiles.length === 1 ? "" : "s"}; recommendations now use their Power levels and owned equipment.`); } catch (e) { onNotice((e as Error).message); } finally { setBusy(false); } }
  async function resetTeam() { setBusy(true); try { await api.resetTeam(); onTeamProfiles([]); setTeammateTags(["", ""]); onNotice("Solo mode restored. Teammate tags remain saved for quick reuse."); } catch (e) { onNotice((e as Error).message); } finally { setBusy(false); } }
  async function syncMeta() { setBusy(true); try { await api.syncMeta(); const status = await api.metaStatus(); onMeta(status); onNotice("Map catalog refreshed; the last valid statistical snapshot was preserved."); } catch (e) { onNotice((e as Error).message); } finally { setBusy(false); } }
  async function syncBrawlTools() { setBusy(true); try { const result = await api.syncBrawlTools(); onMeta(await api.metaStatus()); onNotice(`BrawlTools imported ${result.imported} current-map rows across ${result.rankedMaps} Ranked maps.`); } catch (e) { onNotice((e as Error).message); } finally { setBusy(false); } }
  async function collectOfficial() { setBusy(true); try { const result = await api.runCollector(20); onMeta(await api.metaStatus()); onNotice(`Collector added ${result.insertedBattles} Ranked battles and discovered ${result.discoveredPlayers} players.`); } catch (e) { onNotice((e as Error).message); } finally { setBusy(false); } }
  async function importMeta(file?: File) { if (!file) return; setBusy(true); try { const result = await api.importMeta(await file.text(), file.name); onMeta(await api.metaStatus()); onNotice(`Imported ${result.imported} exact-map meta rows.`); } catch (e) { onNotice((e as Error).message); } finally { setBusy(false); } }
  async function restore(file?: File) { if (!file) return; setBusy(true); try { await api.restoreBackup(JSON.parse(await file.text())); onProfile(await api.profile()); onMeta(await api.metaStatus()); onNotice("Local DraftLab backup restored."); } catch (e) { onNotice((e as Error).message); } finally { setBusy(false); } }
  async function changePower(power: number) { const brawler = profile?.brawlers.find(b => b.id === editId); if (!brawler || !profile) return; const updated = { ...brawler, power }; await api.updateBrawler(updated); onProfile({ ...profile, brawlers: profile.brawlers.map(b => b.id === editId ? updated : b) }); onNotice(`${brawler.name} updated to Power ${power}.`); }
  return <div className="settings-grid">
    <section className="settings-card card"><div className="settings-icon violet"><UserRound /></div><div><p className="eyebrow">PLAYER DATA</p><h2>Connect your profile</h2><p>Uses Supercell when available, then automatically falls back to BrawlTools’ public profile and battle-log endpoints without an API token or IP allowlist. Previously used tags stay saved locally.</p></div><datalist id="saved-player-tags">{savedPlayers.map(player => <option key={player.tag} value={player.tag}>{player.name}</option>)}</datalist><div className="inline-form"><input list="saved-player-tags" value={tag} onChange={e => setTag(e.target.value)} placeholder="#PLAYER_TAG"/><button className="primary-button" disabled={busy || !tag} onClick={syncProfile}><CloudDownload /> Sync profile</button></div>{savedPlayers.length > 0 && <div className="recent-players">{savedPlayers.slice(0, 8).map(player => <button key={player.tag} className={tag === player.tag ? "active" : ""} onClick={() => setTag(player.tag)}><strong>{player.name}</strong><span>{player.tag}</span></button>)}</div>}<div className="info-row"><span>Saved players</span><strong>{savedPlayers.length}</strong></div></section>
    <section className="settings-card card"><div className="settings-icon violet"><Users /></div><div><p className="eyebrow">PREMADE TEAM</p><h2>Sync one or two teammates</h2><p>Store teammates’ public rosters locally. You can return to solo use without deleting their saved tags.</p></div><div className="inline-form"><input list="saved-player-tags" value={teammateTags[0]} onChange={e => setTeammateTags(tags => [e.target.value, tags[1]])} placeholder="#TEAMMATE_1"/><input list="saved-player-tags" value={teammateTags[1]} onChange={e => setTeammateTags(tags => [tags[0], e.target.value])} placeholder="#TEAMMATE_2"/><button className="primary-button" disabled={busy} onClick={syncTeam}><CloudDownload /> Sync team</button><button className="ghost-button" disabled={busy || teamProfiles.length === 0} onClick={resetTeam}><UserRound /> Go solo</button></div><div className="info-row"><span>Active teammates</span><strong>{teamProfiles.length}/2</strong></div><div className="info-row"><span>Saved players</span><strong>{savedPlayers.length}</strong></div></section>
    <section className="settings-card card"><div className="settings-icon cyan"><Database /></div><div><p className="eyebrow">GLOBAL META</p><h2>BrawlTools map meta</h2><p>Uses BrawlTools’ active-map catalog, mode details, brawler roles, and published high-bracket map win rates.</p></div><div className="button-row"><button className="primary-button cyan" disabled={busy} onClick={syncBrawlTools}><Database /> Sync BrawlTools</button><label className="ghost-button file-button"><CloudDownload /> Import CSV<input type="file" accept=".csv,text/csv" onChange={e => importMeta(e.target.files?.[0])}/></label></div><div className="info-row"><span>BrawlTools</span><strong>Free public API · high bracket</strong></div><div className="info-row"><span>Snapshot</span><strong>{meta?.snapshot?.id}</strong></div></section>
    <section className="settings-card card wide"><div className="settings-icon cyan"><Activity /></div><div><p className="eyebrow">INDEPENDENT DATASET</p><h2>Official API collector</h2><p>Polls queued public battle logs, deduplicates Ranked battles, discovers participants, and derives exact-map win/use rates every 20 minutes.</p></div><div className="collector-actions"><button className="primary-button" disabled={busy || !meta?.collector?.officialConfigured} onClick={collectOfficial}><CloudDownload /> Collect now</button><div className="collector-stats"><span><b>{meta?.collector?.observedBattles ?? 0}</b> battles</span><span><b>{meta?.collector?.queuedPlayers ?? 0}</b> queued players</span><span><b>{meta?.collector?.polledPlayers ?? 0}</b> polled</span></div></div></section>
    <section className="settings-card card wide"><div className="settings-icon violet"><Sparkles /></div><div><p className="eyebrow">INVENTORY CORRECTION</p><h2>Fix missing upgrade data</h2><p>Correct a brawler’s Power level when newly released inventory fields have not reached the public API yet.</p></div><div className="inventory-editor"><select value={editId} onChange={e => setEditId(Number(e.target.value))}>{profile?.brawlers.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select><select value={profile?.brawlers.find(b => b.id === editId)?.power ?? 1} onChange={e => changePower(Number(e.target.value))}>{Array.from({length:11},(_,i)=><option key={i+1} value={i+1}>Power {i+1}</option>)}</select></div></section>
    <section className="settings-card card wide"><div className="settings-icon amber"><Download /></div><div><p className="eyebrow">PORTABILITY</p><h2>Own your local data</h2><p>Export Ranked history or back up and restore the complete local profile, snapshots, drafts, and analytics database.</p></div><div className="button-row"><a className="ghost-button export-link" href="/api/analytics/export"><Download /> Ranked CSV</a><a className="ghost-button export-link" href="/api/backup"><Database /> Full backup</a><label className="ghost-button file-button"><CloudDownload /> Restore<input type="file" accept=".json,application/json" onChange={e => restore(e.target.files?.[0])}/></label></div></section>
    <section className="disclaimer"><BookOpen /><p>This material is unofficial and is not endorsed by Supercell. For more information see Supercell's Fan Content Policy: <a href="https://supercell.com/en/fan-content-policy/" target="_blank" rel="noreferrer">www.supercell.com/fan-content-policy</a>. DraftLab is a read-only guide and does not automate or modify Brawl Stars.</p></section>
  </div>;
}
