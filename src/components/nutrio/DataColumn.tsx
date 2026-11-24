"use client";

import { useId, useRef, type CSSProperties, type ReactNode } from "react";
import { ClipboardList, ConciergeBell, Flame, Gauge, Package, Utensils } from "lucide-react";
import { useShell } from "@/components/app/AppShell";
import { metricReadouts, type DialReadout, type Metrics, type Period } from "@/lib/metrics";
import { kpiContexts, streakText } from "@/lib/kpis";
import type { GoalRow } from "@/lib/weight-goal";
import { Card, IconBadge, SegmentedTabs } from "./primitives";
import DetentDial from "./DetentDial";
import { showEndLabels } from "./dial-logic";
import { PesoTile } from "./PesoTile";
import { RollingNumber } from "./RollingNumber";
import { useDialSize } from "./useDialSize";

/* ---------- KPI tiles (§5.4) ---------- */

export type Kpis = { streak: { current: number; best: number }; plans: number; recipes: number; pendingGroceries: number };
export type KpiContexts = ReturnType<typeof kpiContexts>;

type Tile = { label: string; value: number; context: string; title?: string; icon: ReactNode; unit?: string; phrase?: string };

/** `planName` is the full name of the active plan, shown on hover of the Planes line (which only says since when it exists). */
export function KpiRow({ kpis, contexts, planName }: { kpis: Kpis; contexts: KpiContexts; planName: string | null }) {
  const streak = streakText(kpis.streak);
  const tiles: Tile[] = [
    // The flame is decorative: the tile reads as one phrase (REQ-29), so its visible parts are aria-hidden.
    { label: "Racha", value: kpis.streak.current, context: streak.context, unit: streak.unit, phrase: `Racha, ${streak.value}, ${streak.context}`, icon: <Flame /> },
    { label: "Planes", value: kpis.plans, context: contexts.plan, title: planName ?? undefined, icon: <ClipboardList /> },
    { label: "Recetas", value: kpis.recipes, context: contexts.recipes, icon: <ConciergeBell /> },
    { label: "Compras", value: kpis.pendingGroceries, context: contexts.groceries, icon: <Package /> }
  ];
  return (
    <div className="nt-kpis" role="list" aria-label="Resumen">
      {tiles.map((tile, index) => {
        const hidden = tile.phrase ? true : undefined;
        return (
          <Card as="div" tone="glass" key={tile.label} className={tile.phrase ? "nt-kpi nt-kpi-streak" : "nt-kpi"} role="listitem" style={{ "--i": index } as CSSProperties}>
            <IconBadge>{tile.icon}</IconBadge>
            <span className="nt-kpi-text">
              {tile.phrase && <span className="sr-only">{tile.phrase}</span>}
              <span className="nt-kpi-label" aria-hidden={hidden}>{tile.label}</span>
              {/* The number rolls once its own tile has landed (450 ms entrance). Racha shows a real zero, not a dash. */}
              <span className="nt-kpi-figure" aria-hidden={hidden}>
                <RollingNumber value={tile.value} minDigits={tile.unit ? 1 : 2} delay={index * 60 + 450} dashForZero={!tile.unit} />
                {tile.unit && <span className="nt-kpi-unit">{tile.unit}</span>}
              </span>
              <span className="nt-kpi-context" title={tile.title ?? tile.context} aria-hidden={hidden}>{tile.context}</span>
            </span>
          </Card>
        );
      })}
    </div>
  );
}

/* ---------- Métricas (§5.5) ---------- */

const PERIODS: { value: Period; label: string }[] = [
  { value: "week", label: "Semana" },
  { value: "month", label: "Mes" },
  { value: "year", label: "Año" },
  { value: "all", label: "Histórico" }
];

type MetricsProps = {
  period: Period;
  onPeriod: (period: Period) => void;
  metrics: Metrics;
  weightGoal: number | null;
  goalRow: GoalRow | null;
  today: string;
  onSaveWeight: (date: string, kg: number, keepalive?: boolean) => Promise<{ replaced_weight_kg: number | null }>;
  onRestoreWeight: (date: string, body: { today: string; weight_kg: number | null }) => Promise<void>;
};

export function MetricsCard({ period, onPeriod, metrics, weightGoal, goalRow, today, onSaveWeight, onRestoreWeight }: MetricsProps) {
  const dials = metricReadouts(metrics);
  return (
    <Card tone="black" className="nt-metrics" aria-labelledby="nt-metrics-title">
      <header className="nt-card-head">
        <IconBadge>
          <Gauge />
        </IconBadge>
        <h2 id="nt-metrics-title">Métricas</h2>
        <SegmentedTabs tabs={PERIODS} value={period} onChange={onPeriod} label="Periodo" onInk />
      </header>
      <div className="nt-gauges" role="tabpanel" aria-label={PERIODS.find((item) => item.value === period)?.label}>
        <DialTile label="Adherencia" accent="var(--nt-yellow-accent)" dial={dials.adherence} longestReadout={4} />
        <DialTile label="Calorías" accent="var(--nt-sky-accent)" dial={dials.calories} longestReadout={estimateLength(dials.calories)} />
        <DialTile label="Proteína" accent="var(--nt-dial-white)" dial={dials.protein} longestReadout={estimateLength(dials.protein)} />
        <PesoTile weight={metrics.weight.current} goal={weightGoal} row={goalRow} today={today} save={onSaveWeight} restore={onRestoreWeight} />
      </div>
    </Card>
  );
}

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
/** "≈ " plus the target: the longest the estimate readout gets in any period, so its font does not change with the tab. */
const estimateLength = (dial: DialReadout) => Math.max(dial.readout.length, dial.valueText === "Sin datos" ? 0 : `≈ ${whole(dial.max)}`.length);

/**
 * Adherencia, Calorías or Proteína: a read-only dial (specs/metric-dials), its name and, under it, the line with the unit.
 * The dial's size comes from CSS (dashboard.css); only the end labels need it here, so the tile measures the box.
 */
function DialTile({ label, accent, dial, longestReadout }: { label: string; accent: string; dial: DialReadout; longestReadout: number }) {
  const labelId = useId();
  const tile = useRef<HTMLDivElement>(null);
  const size = useDialSize(tile);
  const endLabels = size !== null && showEndLabels(size, whole(dial.max).length);
  return (
    <div ref={tile} className="nt-gauge-tile nt-dial-tile" style={{ "--nt-dial-accent": accent, "--nt-dial-n": Math.max(longestReadout, 1) } as CSSProperties}>
      <DetentDial
        labelledBy={labelId}
        min={dial.min}
        max={dial.max}
        step={(dial.max - dial.min) / 40}
        value={dial.value}
        readout={dial.readout}
        valueText={dial.valueText}
        readOnly
        endLabels={endLabels}
        formatEnd={whole}
      />
      <span id={labelId} className="nt-gauge-label">{label}</span>
      {/* The unit lives on this line; the dial's value text already says it all to a screen reader. */}
      <span className="nt-dial-line" aria-hidden="true">{dial.line}</span>
    </div>
  );
}

/* ---------- Sky card (§5.6) ---------- */

type ComplianceCounts = { planned: number; done: number; unmarked: number; pending: number };

/** Cumplimiento del plan: real counts since the plan began (spec dashboard-real-data REQ-12 to REQ-15). `since` is the "Desde …" header. */
export function ComplianceCard({ counts, since, hasPlan }: { counts: ComplianceCounts; since: string; hasPlan: boolean }) {
  const { openUpload } = useShell();
  const { planned, done, unmarked, pending } = counts;
  const stats = [
    { label: "Cumplidas", value: done, dot: "done" },
    { label: "Sin marcar", value: unmarked, dot: "unmarked" },
    { label: "Pendientes", value: pending, dot: "pending" }
  ];
  return (
    <Card tone="sky" className="nt-comp" aria-labelledby="nt-comp-title">
      <header className="nt-card-head">
        <IconBadge>
          <Utensils />
        </IconBadge>
        <h2 id="nt-comp-title">Cumplimiento del plan</h2>
        {hasPlan && <span className="nt-since nt-push">{since}</span>}
      </header>
      {hasPlan ? (
        <>
          <div className="nt-arc">
            {/* pathLength 100 makes the dash length the percentage, whatever the arc's size. */}
            <svg viewBox="0 0 200 104" preserveAspectRatio="xMidYMax meet" role="img" aria-label={`${done} de ${planned} comidas cumplidas`}>
              <path className="nt-arc-track" d="M10 100 A90 90 0 0 1 190 100" fill="none" pathLength={100} />
              {done > 0 && <path className="nt-arc-fill" d="M10 100 A90 90 0 0 1 190 100" fill="none" pathLength={100} strokeDasharray={`${Math.min(100, (done / planned) * 100)} 100`} />}
            </svg>
            <p className="nt-arc-total">
              <b>{planned}</b>
              <span>Planificadas</span>
            </p>
          </div>
          <dl className="nt-comp-stats">
            {stats.map((stat) => (
              <div key={stat.label}>
                <dt>
                  <i className={`nt-dot-${stat.dot}`} aria-hidden /> {stat.label}
                </dt>
                <dd>{stat.value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <div className="nt-today-empty">
          <p>Sin plan activo</p>
          <button type="button" className="nt-link" onClick={openUpload}>
            Subir plan
          </button>
        </div>
      )}
    </Card>
  );
}
