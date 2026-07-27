import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowDownRight, ArrowUpRight, Award, CalendarDays, ChevronDown, Crosshair, Download, Flame, Gauge, Map, SlidersHorizontal, Sparkles, Target, TrendingUp, Trophy, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AnalyticsOverview, GameMap, ImprovementInsight, PlayerProfile } from "../../shared/types";
import { api } from "../api";

const pct = (value: number) => `${Math.round(value)}%`;

export function AnalyticsView({ profile, maps }: { profile: PlayerProfile | null; maps: GameMap[] }) {
  const [period, setPeriod] = useState("all");
  const [mode, setMode] = useState("");
  const [mapId, setMapId] = useState("");
  const [brawlerId, setBrawlerId] = useState("");
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [mapRows, setMapRows] = useState<any[]>([]);
  const [brawlerRows, setBrawlerRows] = useState<any[]>([]);
  const [insights, setInsights] = useState<ImprovementInsight[]>([]);
  const [calibration, setCalibration] = useState<any[]>([]);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (period !== "all") params.set("days", period);
    if (mode) params.set("mode", mode);
    if (mapId) params.set("mapId", mapId);
    if (brawlerId) params.set("brawlerId", brawlerId);
    const value = params.toString(); return value ? `?${value}` : "";
  }, [period, mode, mapId, brawlerId]);

  useEffect(() => {
    Promise.all([api.overview(query), api.mapAnalytics(query), api.brawlerAnalytics(query), api.improvements(query), api.calibration(query)])
      .then(([o, m, b, i, c]) => { setOverview(o); setMapRows(m); setBrawlerRows(b); setInsights(i); setCalibration(c); });
  }, [query]);

  const modes = [...new Set(maps.map(m => m.mode))].sort();
  const chartRows = brawlerRows.slice(0, 8).map(row => ({ name: row.name, "Win rate": Math.round(row.winRate), Games: row.games }));

  return <div className="analytics-page">
    <section className="analytics-filter card"><div className="filter-title"><SlidersHorizontal/><div><strong>Focus your analysis</strong><span>Every panel updates together</span></div></div>
      <Select value={period} onChange={setPeriod} options={[{value:"all",label:"All collected"},{value:"7",label:"Last 7 days"},{value:"30",label:"Last 30 days"}]} icon={<CalendarDays/>}/>
      <Select value={mode} onChange={setMode} options={[{value:"",label:"All modes"},...modes.map(v=>({value:v,label:v}))]} icon={<Target/>}/>
      <Select value={mapId} onChange={setMapId} options={[{value:"",label:"All maps"},...maps.map(v=>({value:String(v.id),label:v.name}))]} icon={<Map/>}/>
      <Select value={brawlerId} onChange={setBrawlerId} options={[{value:"",label:"All brawlers"},...(profile?.brawlers ?? []).map(v=>({value:String(v.id),label:v.name}))]} icon={<Crosshair/>}/>
      <a className="export-small" href="/api/analytics/export"><Download/> CSV</a>
    </section>

    <div className="metric-grid">
      <Metric icon={<Trophy/>} label="Ranked win rate" value={overview ? pct(overview.winRate) : "—"} sub={overview ? `${pct(overview.confidenceLow)}–${pct(overview.confidenceHigh)} confidence interval` : ""} tone="violet" />
      <Metric icon={<Gauge/>} label="Games collected" value={String(overview?.games ?? 0)} sub={`${overview?.wins ?? 0} victories in this view`} tone="cyan" />
      <Metric icon={<TrendingUp/>} label="Recent trend" value={`${(overview?.trend ?? 0) >= 0 ? "+" : ""}${Math.round(overview?.trend ?? 0)}%`} sub={(overview?.trend ?? 0) >= 0 ? "Improving versus prior half" : "Below your prior half"} tone={(overview?.trend ?? 0) >= 0 ? "green" : "red"} />
      <Metric icon={<Flame/>} label="Best win streak" value={String(overview?.longestStreak ?? 0)} sub={`${overview?.currentStreak ?? 0} current · ${overview?.mostPlayed?.name ?? "No main yet"} most played`} tone="amber" />
    </div>

    <div className="analytics-grid-main">
      <section className="chart-card card"><div className="section-heading"><div><p className="eyebrow">BRAWLER FORM</p><h2>Performance vs volume</h2></div><div className="legend-inline"><span className="dot violet"/>Win rate <span className="dot muted"/>Games</div></div>
        <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartRows} margin={{top:12,right:4,left:-22,bottom:6}}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#20263a"/><XAxis dataKey="name" tick={{fill:"#8790aa",fontSize:11}} axisLine={false} tickLine={false}/><YAxis domain={[0,100]} tick={{fill:"#69728b",fontSize:11}} axisLine={false} tickLine={false}/><Tooltip contentStyle={{background:"#111629",border:"1px solid #2b3350",borderRadius:12}}/><Bar dataKey="Win rate" radius={[5,5,0,0]} fill="#8d6bff"/><Bar dataKey="Games" radius={[5,5,0,0]} fill="#313a55"/></BarChart></ResponsiveContainer></div>
      </section>
      <section className="habit-card card"><div className="section-heading"><div><p className="eyebrow">DRAFT DISCIPLINE</p><h2>Advice impact</h2></div><Sparkles/></div>
        <div className="donut" style={{"--value":`${overview?.followRate ?? 0}%`} as React.CSSProperties}><div><strong>{pct(overview?.followRate ?? 0)}</strong><span>follow rate</span></div></div>
        <div className="compare-row"><div><span>Following advice</span><strong>{pct(overview?.followedWinRate ?? 0)}</strong></div><ArrowUpRight/><div><span>Overriding</span><strong>{pct(overview?.overriddenWinRate ?? 0)}</strong></div></div>
        <p className="muted-copy">This is correlation, not proof. Review the draft context before changing how much you trust a recommendation.</p>
      </section>
    </div>

    <div className="analytics-grid-lower">
      <section className="table-card card"><div className="section-heading"><div><p className="eyebrow">MAP REPORT</p><h2>Where you win</h2></div><Map/></div><div className="performance-table"><div className="table-head"><span>Map</span><span>Games</span><span>Win rate</span></div>{mapRows.slice(0,8).map(row => <div className="table-row" key={row.id}><strong>{row.name}</strong><span>{row.games}</span><div><div className="mini-track"><i style={{width:`${row.winRate}%`}}/></div><b>{pct(row.winRate)}</b></div></div>)}</div></section>
      <section className="insights-card card"><div className="section-heading"><div><p className="eyebrow">COACHING QUEUE</p><h2>Highest-impact work</h2></div><Award/></div><div className="insight-list">{insights.slice(0,5).map((item,index)=><article key={`${item.mapName}-${item.brawlerName}`} className={item.type === "insufficient-evidence" ? "low-evidence" : ""}><div className="insight-rank">{index+1}</div><div><strong>{item.brawlerName} · {item.mapName}</strong><p>{item.suggestion}</p><span>{item.games} games · {pct(item.winRate)} vs {pct(item.baseline)} baseline</span></div><div className="lost"><b>{item.estimatedLostWins.toFixed(1)}</b><span>lost wins</span></div></article>)}</div></section>
    </div>

    {calibration.length > 0 && <section className="calibration card"><div><p className="eyebrow">MODEL CHECK</p><h2>Forecast calibration</h2><p>Predicted confidence should converge toward actual results as the local sample grows.</p></div><div className="calibration-buckets">{calibration.map(row=><div key={row.bucket}><span>{row.bucket}</span><strong>{pct(row.actual)}</strong><small>{row.games} games actual</small><div className="cal-track"><i style={{width:`${row.actual}%`}}/></div></div>)}</div></section>}
  </div>;
}

function Select({value,onChange,options,icon}:{value:string;onChange:(value:string)=>void;options:{value:string;label:string}[];icon:React.ReactNode}) { return <label className="analytics-select">{icon}<select value={value} onChange={e=>onChange(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select><ChevronDown/></label>; }
function Metric({icon,label,value,sub,tone}:{icon:React.ReactNode;label:string;value:string;sub:string;tone:string}) { return <article className={`metric-card card ${tone}`}><div className="metric-icon">{icon}</div><div><span>{label}</span><strong>{value}</strong><small>{sub}</small></div></article>; }
