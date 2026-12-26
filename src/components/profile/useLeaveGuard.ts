"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { confirmDialog } from "@/components/app/feedback";

const ask = () => confirmDialog("Tienes cambios sin guardar", "Si sales ahora, se pierden.", "Salir sin guardar", "Seguir editando");

let leaveQuestion: (() => Promise<boolean>) | null = null;
/** For the exits that are not links ("Cerrar sesión"): true when there is nothing to lose, or the user accepts losing it. */
export const confirmLeave = () => leaveQuestion?.() ?? Promise.resolve(true);

/** Marks the extra history entry in its state, so a reload or a refresh still knows it is there. */
const MARK = "ntLeaveGuard";
const isMarked = () => Boolean(window.history.state?.[MARK]);
// Next leaves alone an entry whose state carries its own keys, so these are copied along with the mark.
const marked = () => ({ ...window.history.state, [MARK]: true });

/**
 * Asks before losing unsaved changes (specs/profile REQ-15): app links, the browser's back and "Cerrar sesión" ask with
 * the app's dialog; closing or reloading shows the browser's own warning.
 *
 * The browser's back cannot be cancelled, so with the first change the page adds a second history entry for itself: back
 * lands on the first one, the page is still mounted, and it can ask. A link replaces the extra entry instead of adding
 * one after it, so it never stays in the history.
 *
 * `layer` is something open over the page (Medirme): back closes it first, through the same extra entry.
 */
// shortcut: jumping several entries at once (a long press on back) leaves without asking, as the browser gives no way to stop it.
export function useLeaveGuard(dirty: boolean, layer: { open: boolean; close: () => void }) {
  const router = useRouter();
  const latest = useRef(dirty);
  const over = useRef(layer);
  // True while an accepted exit is under way, so the browser's own warning does not ask again.
  const leaving = useRef(false);

  // After every render: a refresh (each save does one) rewrites the entry's state and would lose the mark.
  const armed = useRef(false);
  useEffect(() => {
    latest.current = dirty;
    over.current = layer;
    if ((dirty || layer.open) && !armed.current) {
      // Going back lands on the first entry; without this the browser would also jump to where the first change was made.
      window.history.scrollRestoration = "manual";
      window.history.pushState(marked(), "");
      armed.current = true;
    } else if (armed.current && !isMarked()) window.history.replaceState(marked(), "");
  });

  useEffect(() => {
    armed.current = isMarked();
    const page = window.location.pathname;
    let asking = false;
    let release: ReturnType<typeof setTimeout>;

    const question = async () => {
      if (!latest.current) return true;
      if (asking) return false;
      asking = true;
      const leave = await ask();
      asking = false;
      if (!leave) return false;
      leaving.current = true;
      // If the exit never happens (a failed logout, nothing to go back to), the warning comes back.
      release = setTimeout(() => (leaving.current = false), 2000);
      return true;
    };

    const onPopState = async () => {
      if (window.location.pathname !== page) return;
      const wasArmed = armed.current;
      armed.current = isMarked();
      if (!wasArmed || armed.current) return;
      if (over.current.open) {
        over.current.close();
        // With changes, the effect above puts the entry back for the next press.
        return;
      }
      if (!latest.current) return window.history.back();
      // Back in place before asking, so another press while the question is open lands here again.
      window.history.pushState(marked(), "");
      armed.current = true;
      if (await question()) window.history.go(-2);
    };

    const onClick = async (event: MouseEvent) => {
      if (!armed.current || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
      if (!link || (link.target && link.target !== "_self")) return;
      const to = new URL(link.href);
      if (to.origin !== window.location.origin || to.pathname === page) return;
      // Next's Link skips a click that is already prevented; the link's own handlers (closing a menu) still run.
      event.preventDefault();
      if (await question()) router.replace(to.pathname + to.search + to.hash);
    };

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (latest.current && !leaving.current) event.preventDefault();
    };

    leaveQuestion = question;
    window.addEventListener("popstate", onPopState);
    window.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      leaveQuestion = null;
      clearTimeout(release);
      // Entries inherit this from the one they are opened from, so it must not go along to the next page.
      window.history.scrollRestoration = "auto";
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [router]);
}
