"use client";

import Link from "next/link";
import { useId, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { ArrowUpRight, Cake, ClipboardList, Mail, Pencil, UserRound } from "lucide-react";
import { Avatar } from "@/components/nutrio/Avatar";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ageOn, AVATARS, isRealDate, NAME_MAX, NOTES_MAX, type Draft } from "@/lib/profile";
import type { FormProps } from "./ProfileView";

export type ActivePlan = { name: string; since: string };

const DAYS = [1, 2, 3, 4, 5, 6, 7];

// "Información general": who the user is, the active plan and what they want to tell the nutritionist.
export function GeneralCard({ draft, errors, today, set, plan }: FormProps & { plan: ActivePlan | null }) {
  const notes = useId();
  const [picking, setPicking] = useState(false);
  const birth = draft.birth_date;
  const age = today && isRealDate(birth) && birth <= today ? ageOn(birth, today) : null;
  return (
    <section className="pf-card" aria-labelledby={`${notes}-title`}>
      <h2 id={`${notes}-title`}>
        <span className="nt-icon-badge" aria-hidden><UserRound /></span> Información general
      </h2>
      <div className="pf-who">
        <button type="button" className="pf-photo-btn" aria-label="Cambiar imagen de perfil" onClick={() => setPicking(true)}>
          <Avatar className="pf-photo" name={draft.name} avatar={draft.avatar} />
          <span className="pf-photo-edit" aria-hidden><Pencil size={16} /></span>
        </button>
        <TextField field="name" label="Nombre" icon={<UserRound />} error={errors.name} value={draft.name} maxLength={NAME_MAX} autoComplete="name" onChange={(event) => set({ name: event.target.value })} />
      </div>
      <TextField field="email" label="Correo" icon={<Mail />} error={errors.email} type="email" value={draft.email} autoComplete="email" onChange={(event) => set({ email: event.target.value })} />
      <TextField field="birth_date" label="Fecha de nacimiento" icon={<Cake />} error={errors.birth_date} type="date" value={birth} autoComplete="bday" onChange={(event) => set({ birth_date: event.target.value })}>
        <span className="pf-age">{age === null ? "" : age === 1 ? "1 año" : `${age} años`}</span>
      </TextField>
      <div className="pf-plan">
        {plan ? (
          <Link href="/plans">
            <span className="nt-icon-badge" aria-hidden><ClipboardList /></span>
            <span><strong>{plan.name}</strong> <small>{plan.since}</small></span>
            <ArrowUpRight size={20} aria-hidden />
          </Link>
        ) : (
          <>
            <p>Aún no tienes un plan activo.</p>
            <Link href="/plans" className="pf-link">Ir a Planes</Link>
          </>
        )}
      </div>
      <fieldset className="pf-days">
        <legend>Días de ejercicio por semana</legend>
        {DAYS.map((days) => (
          <label key={days} data-in={days <= draft.activity_goal_days ? "" : undefined}>
            <input type="radio" name="activity_goal_days" aria-label={days === 1 ? "1 día" : `${days} días`} checked={draft.activity_goal_days === days} onChange={() => set({ activity_goal_days: days })} />
            <span aria-hidden>{days}</span>
          </label>
        ))}
      </fieldset>
      <div className="pf-notes">
        <div className="pf-row">
          <label htmlFor={notes}>Notas para tu próxima consulta</label>
          <small>{draft.notes.length}/{NOTES_MAX}</small>
        </div>
        <textarea id={notes} data-field="notes" rows={4} maxLength={NOTES_MAX} value={draft.notes} placeholder="Dudas, molestias o cambios que quieras comentar" onChange={(event) => set({ notes: event.target.value })} />
      </div>
      <AvatarPicker open={picking} onOpenChange={setPicking} name={draft.name} value={draft.avatar} onPick={(avatar) => set({ avatar })} />
    </section>
  );
}

type TextFieldProps = { field: keyof Draft; label: string; icon: ReactNode; error?: string; children?: ReactNode } & ComponentPropsWithoutRef<"input">;

function TextField({ field, label, icon, error, children, ...input }: TextFieldProps) {
  const id = useId();
  return (
    <div className="pf-text">
      <label htmlFor={id}>{label}</label>
      <div className="pf-input">
        <span aria-hidden>{icon}</span>
        <input id={id} data-field={field} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} {...input} />
        {children}
      </div>
      {error && <p id={`${id}-error`} className="pf-error">{error}</p>}
    </div>
  );
}

function AvatarPicker({ open, onOpenChange, name, value, onPick }: { open: boolean; onOpenChange: (open: boolean) => void; name: string; value: string | null; onPick: (avatar: string | null) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* The dialog is rendered outside the page, so it brings the layout's tokens with it. */}
      <DialogContent className="nt pf-dialog" showCloseButton={false}>
        <DialogTitle>Elige tu imagen</DialogTitle>
        <div className="pf-picker">
          {[null, ...Object.keys(AVATARS)].map((avatar) => (
            <button key={avatar ?? "initial"} type="button" aria-pressed={avatar === value} aria-label={avatar === null ? "Usar tu inicial" : AVATARS[avatar as keyof typeof AVATARS]} onClick={() => onPick(avatar)}>
              <Avatar className="pf-photo" name={name} avatar={avatar} />
            </button>
          ))}
        </div>
        <button type="button" className="pf-primary nt-glass is-ink" onClick={() => onOpenChange(false)}>Listo</button>
      </DialogContent>
    </Dialog>
  );
}
