"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { Check, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { dateKey } from "@/components/dashboard/food";
import { useToday } from "@/components/nutrio/useToday";
import { api } from "@/lib/client/api";
import { changesOf, draftOf, firstToMeasure, validateProfile, VALUES, type Draft, type ProfileData, type Refusal, type ValueKey } from "@/lib/profile";
import { BodyCard } from "./BodyCard";
import { GeneralCard, type ActivePlan } from "./GeneralCard";
import { Medirme } from "./Medirme";
import { useLeaveGuard } from "./useLeaveGuard";
import "@/components/nutrio/primitives.css";
import "./profile.css";

export type Errors = Partial<Record<Refusal["field"], string>>;
/** What both cards need: the draft being edited, what is stored, and the messages of the refused fields. */
export type FormProps = {
  draft: Draft;
  saved: ProfileData;
  errors: Errors;
  /** The browser's day; null until the page is interactive, so the server and the first client render agree. */
  today: string | null;
  set: (values: Partial<Draft>) => void;
};

const DISCARDED = "nt-profile-discarded";

/** Moves the fields that still hold `base` to `next`, and keeps the ones edited since. */
function rebase(draft: Draft, base: Draft, next: Draft): Draft {
  return Object.fromEntries(Object.entries(next).map(([key, value]) => [key, draft[key as keyof Draft] === base[key as keyof Draft] ? value : draft[key as keyof Draft]])) as Draft;
}

// The Perfil page (specs/profile): one draft over the saved profile, saved together or not at all.
export function ProfileView({ initial, plan }: { initial: ProfileData; plan: ActivePlan | null }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => draftOf(initial));
  // Messages show from the first refused save and then follow what is typed.
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const day = useToday();
  const today = ready ? day : null;
  useEffect(() => {
    setReady(true);
    // "Fijar mi meta" opens /perfil#meta-de-peso. Next looks for the anchor while the loading screen is still up and
    // finds nothing, so the page scrolls to it once it is there.
    const anchor = window.location.hash.slice(1);
    if (anchor) document.getElementById(anchor)?.scrollIntoView();
  }, []);

  // A refresh (after a save, or another tab's) brings the stored profile: untouched fields follow it, edits stay.
  const known = useRef(initial);
  useEffect(() => {
    const base = draftOf(known.current);
    known.current = initial;
    setSaved(initial);
    setDraft((current) => rebase(current, base, draftOf(initial)));
  }, [initial]);

  const changes = changesOf(saved, draft);
  const count = Object.keys(changes).length;
  const refusals = checked && today ? validateProfile(changes, { weight: saved.weight?.kg ?? null, today }) : [];
  const errors: Errors = Object.fromEntries(refusals.map((item) => [item.field, item.message]));

  // Medirme takes the cards' place; they stay mounted and hidden, so what opened it is still there to return to (REQ-21).
  const [measuring, setMeasuring] = useState<ValueKey | null>(null);
  const opener = useRef<{ focus: HTMLElement | null; scroll: number } | null>(null);
  function measure(key: ValueKey = firstToMeasure(saved.records)) {
    opener.current = { focus: document.activeElement as HTMLElement | null, scroll: window.scrollY };
    setMeasuring(key);
  }
  /** Leaves the field first: one removed while focused never blurs, and would stay half typed (REQ-7). */
  function show(key: ValueKey | null) {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setMeasuring(key);
  }
  const open = measuring !== null;
  useLayoutEffect(() => {
    if (open) return;
    const back = opener.current;
    opener.current = null;
    if (!back) return;
    window.scrollTo(0, back.scroll);
    back.focus?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Not while the focus is in something else that closes with Escape (a dialog, the assistant).
      if (event.key === "Escape" && !event.defaultPrevented && (event.target === document.body || form.current?.contains(event.target as Node))) show(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);
  useLeaveGuard(count > 0, { open, close: () => show(null) });
  // The undo belongs to this page: it goes with it.
  useEffect(() => () => void toast.dismiss(DISCARDED), []);
  const set = (values: Partial<Draft>) => setDraft((current) => ({ ...current, ...values }));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !count) return;
    // Read now, not from the render: a page left open past midnight saves on the day of the save.
    const now = dateKey(new Date());
    const found = validateProfile(changes, { weight: saved.weight?.kg ?? null, today: now });
    if (found.length) {
      const { field } = found[0];
      // Medirme shows the refused value; a general field is on the page, so it closes.
      const value = field === "direction" ? "goal_kg" : VALUES.find((key) => key === field);
      flushSync(() => {
        setChecked(true);
        if (measuring) show(value ?? null);
      });
      const fields = [...(form.current?.querySelectorAll<HTMLElement>(`[data-field="${field}"]`) ?? [])];
      fields.find((node) => node.getClientRects().length > 0)?.focus();
      return;
    }
    setBusy(true);
    const sent = draft;
    try {
      const { profile } = (await api("/api/profile", { method: "PUT", body: JSON.stringify({ today: now, changes }) })) as { profile: ProfileData };
      known.current = profile;
      setSaved(profile);
      setDraft((current) => rebase(current, sent, draftOf(profile)));
      setChecked(false);
      toast.success("Perfil guardado");
      // The top bar's name and picture come from the server.
      router.refresh();
    } catch (error) {
      // The operation and the error only: never what was typed (NFR Privacy).
      console.error("[perfil]", { op: "save-profile" }, error);
      toast.error("No se pudo guardar tu perfil");
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    // While a save is under way its values are about to be the saved ones: discarding would turn back what it stores.
    if (busy) return;
    const base = draftOf(saved);
    setDraft(base);
    setChecked(false);
    // "Descartar" goes away with the changes, so focus moves beside it.
    saveButton.current?.focus();
    // Undoing brings back every discarded field that was not edited again meanwhile.
    toast("Cambios descartados", { id: DISCARDED, duration: 8000, action: { label: "Deshacer", onClick: () => setDraft((current) => rebase(current, base, draft)) } });
  }

  const props: FormProps = { draft, saved, errors, today, set };
  return (
    <form ref={form} className="pf" onSubmit={save} noValidate data-ready={ready ? "" : undefined}>
      <div className="pf-head">
        <h1>Perfil</h1>
        <div className="pf-save" data-dirty={count ? "" : undefined}>
          <span className="pf-state" role="status">
            {count === 0 ? "Todo guardado" : count === 1 ? "1 cambio sin guardar" : `${count} cambios sin guardar`}
          </span>
          {count > 0 && (
            <button type="button" className="pf-ghost" aria-disabled={busy || undefined} onClick={discard}>
              <RotateCcw size={18} aria-hidden />
              <span>Descartar</span>
            </button>
          )}
          {/* aria-disabled, not disabled: a button that disables itself while focused would drop focus to <body>. */}
          <button ref={saveButton} type="submit" className="pf-primary nt-glass is-ink" aria-disabled={busy || !count || undefined}>
            <Check size={18} aria-hidden /> Guardar
          </button>
        </div>
      </div>
      {measuring && <Medirme {...props} field={measuring} onField={setMeasuring} onDone={() => show(null)} />}
      <div className="pf-grid" hidden={open}>
        <GeneralCard {...props} plan={plan} />
        <BodyCard {...props} onMeasure={measure} />
      </div>
    </form>
  );
}
