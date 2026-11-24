"use client";

import Link from "next/link";
import type { ComponentPropsWithoutRef, KeyboardEvent, ReactNode } from "react";
import "./tokens.css";
import "./primitives.css";

/* Base pieces of the redesigned layout (alt-dashboard Fase 1). Colours and radii come only from tokens.css. */

type IconButtonProps = { label: string; children: ReactNode; active?: boolean; badge?: string | number; href?: string; dark?: boolean; hideTitle?: boolean } & Omit<ComponentPropsWithoutRef<"button">, "children">;

// 44 px circular icon-only button; `label` becomes aria-label and tooltip (`hideTitle` drops the tooltip). With `href` it renders a link.
export function IconButton({ label, children, active, badge, href, dark, hideTitle, className = "", ...rest }: IconButtonProps) {
  const cls = `nt-icon-btn${active ? " is-active" : ""}${dark ? " is-dark" : ""} ${className}`.trim();
  const inner = (
    <>
      {children}
      {badge !== undefined && <span className="nt-badge" aria-hidden>{badge}</span>}
    </>
  );
  if (href)
    return (
      <Link href={href} className={cls} aria-label={label} title={hideTitle ? undefined : label} aria-current={active ? "page" : undefined}>
        {inner}
      </Link>
    );
  return (
    <button type="button" className={cls} aria-label={label} title={hideTitle ? undefined : label} {...rest}>
      {inner}
    </button>
  );
}

type PillTone = "outline" | "surface" | "yellow" | "ink" | "success";
export function Pill({ tone = "outline", children, className = "", ...rest }: { tone?: PillTone; children: ReactNode } & ComponentPropsWithoutRef<"span">) {
  return (
    <span className={`nt-pill tone-${tone} ${className}`.trim()} {...rest}>
      {children}
    </span>
  );
}

// "glass" is the frosted material of the icon buttons (.nt-glass) on a card.
type CardTone = "white" | "black" | "yellow" | "sky" | "glass";
export function Card({ tone = "white", as: Tag = "section", className = "", children, ...rest }: { tone?: CardTone; as?: "section" | "div" | "article"; children: ReactNode } & ComponentPropsWithoutRef<"section">) {
  return (
    <Tag className={`nt-card ${tone === "glass" ? "nt-glass" : `tone-${tone}`} ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  );
}

// Circle with a thin border holding an icon (card headers, KPI tiles).
export function IconBadge({ children, onInk }: { children: ReactNode; onInk?: boolean }) {
  return (
    <span className={`nt-icon-badge${onInk ? " on-ink" : ""}`} aria-hidden>
      {children}
    </span>
  );
}

// Pill tabs with roving arrow-key navigation (WAI-ARIA tabs pattern).
export function SegmentedTabs<T extends string>({ tabs, value, onChange, label, onInk }: { tabs: { value: T; label: string }[]; value: T; onChange: (value: T) => void; label: string; onInk?: boolean }) {
  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    onChange(next.value);
    const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button");
    buttons?.[(index + step + tabs.length) % tabs.length]?.focus();
  }
  return (
    <div className={`nt-tabs${onInk ? " on-ink" : ""}`} role="tablist" aria-label={label}>
      {tabs.map((tab, index) => {
        const selected = tab.value === value;
        return (
          <button key={tab.value} type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} className={selected ? "is-active" : undefined} onClick={() => onChange(tab.value)} onKeyDown={(event) => onKey(event, index)}>
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

// Dotted progress bar like "Current preparation": groups of dot columns, filled up to `ratio`.
export function DottedProgress({ ratio, groups = 5, columns = 4, rows = 3 }: { ratio: number; groups?: number; columns?: number; rows?: number }) {
  const total = groups * columns;
  const filled = Math.round(Math.max(0, Math.min(1, ratio)) * total);
  return (
    <span className="nt-dots" aria-hidden style={{ ["--rows" as string]: rows }}>
      {Array.from({ length: groups }, (_, group) => (
        <span key={group} className="nt-dots-group">
          {Array.from({ length: columns }, (_, col) => {
            const index = group * columns + col;
            return (
              <span key={col} className={index < filled ? "nt-dots-col is-on" : "nt-dots-col"}>
                {Array.from({ length: rows }, (_, row) => (
                  <i key={row} />
                ))}
              </span>
            );
          })}
        </span>
      ))}
    </span>
  );
}

// Big number with a smaller unit, e.g. "68" + "%".
export function Figure({ value, unit, className = "" }: { value: ReactNode; unit?: string; className?: string }) {
  return (
    <span className={`nt-figure ${className}`.trim()}>
      {value}
      {unit && <small>{unit}</small>}
    </span>
  );
}
