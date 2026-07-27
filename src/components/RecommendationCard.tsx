import { AlertTriangle, Check, ChevronRight, ShieldCheck, Sparkles } from "lucide-react";
import type { Recommendation } from "../../shared/types";

export function RecommendationCard({ recommendation: r, rank, imageUrl }: { recommendation: Recommendation; rank: number; imageUrl: string }) {
  const primary = rank === 1;
  return <article className={`recommendation-card ${primary ? "primary" : "fallback"}`}>
    {primary && <div className="primary-ribbon"><Sparkles /> PRIMARY</div>}
    <div className="rec-top">
      <div className="rec-rank">{rank}</div>
      <div className="rec-portrait"><img src={imageUrl}/><span>P{r.brawler.power}</span></div>
      <div className="rec-identity"><h3>{r.brawler.name}</h3><p>{r.role} · {r.lane}</p></div>
      <div className="score-ring" style={{ "--score": `${r.score * 3.6}deg` } as React.CSSProperties}><div><strong>{Math.round(r.score)}</strong><span>SCORE</span></div></div>
    </div>
    {primary && <>
      <div className="confidence-row"><div><ShieldCheck/><span>{Math.round(r.confidence)}% confidence</span></div><span className="evidence-pill">{r.evidenceLevel.replaceAll("-", " ")}</span></div>
      <div className="factor-grid">
        {Object.entries(r.breakdown).map(([label, value]) => <div key={label} className="factor"><div><span>{label}</span><b>{Math.round(value)}</b></div><div className="factor-track"><i style={{ width: `${value}%` }}/></div></div>)}
      </div>
      <ul className="reason-list">{r.reasons.map(reason => <li key={reason}><Check />{reason}</li>)}</ul>
      {r.warnings.map(warning => <div className="warning" key={warning}><AlertTriangle />{warning}</div>)}
    </>}
    {!primary && <div className="fallback-summary"><span>{r.reasons[0]}</span><ChevronRight /></div>}
  </article>;
}
