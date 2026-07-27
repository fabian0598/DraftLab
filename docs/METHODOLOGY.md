# Recommendation methodology

DraftLab produces model estimates, not guaranteed outcomes. It deliberately keeps the bold score, confidence, and win-probability labels while documenting how they are computed.

## Evidence hierarchy

For each brawler, evidence falls back from exact map to map archetype plus mode, mode, then overall. Rank-specific official observations are preferred when available. Observed games use their weighted sample count. A neutral 50% prior has weight 24 on an exact map and 36 on broader fallbacks. A matching BrawlTools top-list value is a bounded prior with weight 20 on an exact map and 8 on broader evidence; it is not treated as observed games.

BrawlTools does not publish a per-brawler pick rate or sample size for these lists, so DraftLab keeps those fields unknown. The official collector uses a 35-day window and 14-day half-life by default.

## Pick score

The base pick score combines adjusted map strength (35%), visible-enemy matchup (25%), ally-role fit (15%), draft safety (10%), and owned-loadout completeness (5%). The weights are rescaled when personal evidence is included. Personal performance receives 0–20% according to evidence confidence and uses a 45-day half-life plus Bayesian shrinkage. Missing required Buffies may subtract a documented penalty.

## Ban score

Ban advice combines adjusted map strength (45%), map-specific observed pick rate when available (up to 25%, gated by above-neutral performance), threat into the visible draft (20%), and denial value (10%). Exact-map BrawlTools presence can add a bounded bonus. A brawler the first-pick team can secure receives a 30% ban-score reduction.

## Forecast and confidence

A complete-draft forecast blends team map strength (45%), direct matchup cells (35%), and role synergy (20%). The strength difference is mapped through a logistic curve to the displayed win probability. This is a model output and is not empirically calibrated as a betting probability.

Recommendation confidence is clamped to 25–96% and rises with observed sample size and personal evidence; an overall-only fallback is penalized. Complete-draft confidence is clamped to 35–90% and rises with exact-map coverage and sample size.

## Synthetic demo data

The initial `#DEMO` profile, history, and bundled baseline are synthetic fixtures for an immediately usable offline demonstration. The CLI and companion identify the demo source. Demo values must not be presented as current live evidence, research results, or benchmark performance.

## Review discipline

The small hand-authored matchup and role-counter tables are visible in `server/matchups.ts`. Changes to weights, priors, thresholds, or those rules require tests and an update to this document.
