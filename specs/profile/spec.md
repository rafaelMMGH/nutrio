# Spec: Profile

**Lane:** full
**Status:** implemented
**Version:** 1.0 · **Branch:** feature/profile · **Owner:** Rafael Martinez

> Budget: ~150 lines. UI copy is quoted in Spanish (Mexico). Look and interaction reference: `docs/mockups/perfil.html`, proposals A ("Ficha", the page) and C ("Cinta", the Medirme mode). Where the mockup and this spec differ, this spec wins.

## Overview

The app has no place to see or edit who the user is: name and email are overwritten at every login, exercise days per week are stored but have no screen, the weight goal sits in Configuración, and height, birth date and body measurements are not stored at all. This feature adds a "Perfil" page where the user edits all of it with one save, sees a figure drawn from their measurements, and measures themselves one value at a time with a measuring tape.

## Terms

- **Measurements:** Pecho, Cintura, Brazo, Muslo. **Values:** the measurements plus Estatura, Peso actual and Meta de peso.
- **Today, this month:** the browser's local date, read at the moment of saving.
- **Latest:** the value on the most recent date that has one.

| Value | Limits | Step | Start (first step from empty) |
|---|---|---|---|
| Estatura | 120–220 cm | 1 | 165 |
| Peso actual | 30–150 kg | 0.1 | 70.0 |
| Meta de peso | 30–150 kg | 0.1 | Peso actual, else 70.0 |
| Pecho | 60–160 cm | 0.5 | 95 |
| Cintura | 50–160 cm | 0.5 | 85 |
| Brazo | 15–60 cm | 0.5 | 30 |
| Muslo | 30–100 cm | 0.5 | 55 |

## Goals / Non-goals

- Goal: one page and one save for personal data, weight, goal and measurements.
- Goal: measurements keep a dated history from the first save.
- Goal: the profile is the only place to edit the weight goal.
- Non-goal: photo upload, charts or lists of past measurements, undo after saving, password, gender, calorie or diet advice.
- Non-goal: the assistant answering from the new data (REQ-16).

## User stories

### US1 (P1): The Perfil page
As the user, I want to see and edit my personal data, weight, goal and measurements in one place so that they are right and I can take them to my nutritionist.

- **REQ-1:** The page is at `/perfil`, titled "Perfil", and opens from a "Perfil" item, the first in the account menu. Signed-out visitors go to the login. No sidebar item is marked as current.
  - Given I am signed in, when I choose "Perfil" in the account menu, then `/perfil` opens. Given I am signed out, when I open `/perfil`, then the login opens.
- **REQ-2:** "Información general" shows and edits: picture, Nombre, Correo, Fecha de nacimiento with the age beside it ("34 años"), Días de ejercicio por semana (1 to 7) and "Notas para tu próxima consulta" (up to 1,000 characters, with a "0/1000" counter). Birth date and notes are optional and can be emptied.
  - Given a birth date of 14 March 1992 and today 15 December 2026, then the age reads "34 años"; given 13 March 2027, then still "34 años", and on 14 March 2027 "35 años". Given no birth date, then no age shows.
- **REQ-3:** The picture is the name's initial or one of 7 food icons (Aguacate, Fresa, Zanahoria, Mandarina, Brócoli, Huevo, Sandía), chosen in a dialog "Elige tu imagen". With nothing chosen it is the initial. After saving, the top bar shows the same picture and name.
  - Given the initial, when I choose Aguacate and save, then the page and the top bar show the avocado without reloading, and still do after signing out and in.
- **REQ-4:** The page shows the active plan's name, "Desde <date>" and a link to it; with no active plan it reads "Aún no tienes un plan activo." with a link to Planes.
  - Given no active plan, then that text shows and the link opens `/plans`.
- **REQ-5:** "Medidas corporales" shows and edits the seven values, each with a typed field and − / + buttons that move one step, repeat while held and stop at the limit. A value never saved shows empty, and opening or focusing it fills nothing. A comma counts as a decimal point.
  - Given Cintura 92, when I press + once, then it reads 92.5. Given Cintura 160, then + changes nothing. Given an empty Cintura, when I press + or −, then it reads 85. Given I type "92,5", then it reads 92.5.
- **REQ-6:** Saving a changed measurement records it for today; saving again the same day replaces that day's value, and earlier days are never changed. Only changed measurements are recorded. Under each measurement: "Medido el <date>" with one record; the difference from the record before it with two or more ("−1.5 cm desde el 10 nov"); and "antes 92 cm" while it has an unsaved change.
  - Given Cintura 93.5 on 10 November and I save 92 on 15 December, then both records exist and the line reads "−1.5 cm desde el 10 nov". Given I then save 91.5 the same day, then the 15 December record is 91.5, there are still two, and the line reads "−2 cm desde el 10 nov". Given I changed only Cintura, then Pecho gets no record.
- **REQ-7:** Estatura keeps only its latest value and can be emptied. A measurement or weight that has been saved can be replaced but not emptied: an emptied field returns to its saved value when I leave it.
  - Given Cintura 92, when I delete the text and leave the field, then it reads 92 and there is no unsaved change.
- **REQ-8:** "Peso actual" shows the latest weight and its date. Saving a changed weight records it as today's weight, the same record the dashboard's Peso card shows and edits, leaving that day's meals, water and exercise untouched. An unchanged weight records nothing.
  - Given the latest weight is 82.0 from 12 December, when I save 81.5 on 15 December, then the dashboard reads 81.5, the 12 December weight is still 82.0 and today's other data is unchanged. Given I save only a new name, then today gets no weight.
- **REQ-9:** The weight goal is edited here with "Objetivo" (Disminuir / Aumentar), "Meta de peso" and "Quitar meta", under the rules and messages of `metric-dials-goal` REQ-2 to REQ-5 and REQ-7 (direction against weight, one history row per month, "heredada de <mes>", removal keeps history). "Quitar meta" is an unsaved change until I save. A goal refused for its direction offers the opposite one in one tap ("Cambiar a Aumentar" / "Cambiar a Disminuir"), except when goal and weight are equal.
  - Given weight 82.0, Disminuir and 84, then "Para disminuir, tu meta debe ser menor que tu peso actual (82.0 kg)." shows; when I choose "Cambiar a Aumentar", then the message is gone and it saves.
- **REQ-10:** The goal is checked only when the goal or its direction changed, and against the weight on screen. Reaching or passing the goal never blocks saving a weight.
  - Given goal 76 (Disminuir) and weight 76.4, when I save weight 76.0 or 75.5, then it saves and the goal stays 76. Given weight 82 and goal 76, when I change the weight to 75 and the goal to 72 together, then both save.
- **REQ-11:** "Meta de peso" is no longer in Configuración. The assistant's "Fijar mi meta" and the Peso card's "Sin meta" and "Fijar nueva meta" open `/perfil` with "Meta de peso" in view.
  - Given no goal, when I choose "Sin meta" on the dashboard, then `/perfil` opens with "Meta de peso" in view. Given Configuración, then it has no goal section and its other sections are unchanged.
- **REQ-12:** One "Guardar" saves every change together or none. The state reads "Todo guardado", "1 cambio sin guardar" or "<n> cambios sin guardar"; with no changes "Guardar" is unavailable and "Descartar" is hidden. Up to 937px wide, both stay on screen while there are unsaved changes. On success the toast reads "Perfil guardado".
  - Given I changed the name and Cintura, then it reads "2 cambios sin guardar"; when I set Cintura back to its saved value, then "1 cambio sin guardar". Given a save in which any one part fails on the server, then none of the changes is stored.
- **REQ-13:** Only changed fields are checked, in the page and on the server. "Guardar" with a refused field saves nothing, shows each message under its field and moves focus to the first one. A value outside its limits or between steps is refused, never adjusted.
  - Messages: "Escribe tu nombre." · "Escribe un correo válido, por ejemplo nombre@correo.com." · "Elige una fecha de nacimiento válida." (future, or 120 years ago or more) · "Debe estar entre <min> y <max> <unit>." · "Usa pasos de 0.5, por ejemplo 92.5." (measurements) · "Usa centímetros enteros, por ejemplo 174." (Estatura) · "Usa un solo decimal, por ejemplo 70.5." (Peso) · "Escribe un número." · the goal messages of REQ-9.
  - Given Cintura 45 and a valid new name, when I save, then neither is stored, "Debe estar entre 50 y 160 cm." shows under Cintura and focus is on it. Given a direct request with Cintura 92.3 or notes of 1,001 characters, then it is rejected and nothing changes. Given a stored weight of 28 that I did not change, then saving the name works.
- **REQ-14:** While a save is in flight a second one cannot start. A failed save (server error, no connection or expired session) stores nothing, keeps every change on screen and shows "No se pudo guardar tu perfil".
  - Given the request fails, then my changes are still there, the counter is unchanged and "Guardar" works again.
- **REQ-15:** "Descartar" returns every field to its saved value with the toast "Cambios descartados" and a "Deshacer" for 8 seconds. Leaving with unsaved changes (an app link, the browser's back, "Cerrar sesión") asks "Tienes cambios sin guardar" with "Seguir editando" and "Salir sin guardar"; closing or reloading the tab shows the browser's own warning.
  - Given unsaved notes, when I choose "Descartar" and then "Deshacer", then the notes are back as unsaved. Given unsaved changes, when I choose Planes, then the question shows; "Seguir editando" keeps me on the page with my changes, "Salir sin guardar" opens Planes. Given none, then nothing is asked.
- **REQ-16:** Birth date, height, measurements and notes belong to the signed-in user and reach only the Perfil page: no other page, API response, assistant answer or log carries them. The assistant's answers do not change. The Privacidad page lists the profile data, weight and goal among what is stored, says the assistant does not use birth date, height, measurements or notes, and has a new "Actualizado el" date.
  - Given saved measurements, when I ask the assistant "¿Cuánto mide mi cintura?", then the answer has no measurement. Given users A and B, when A saves, then B's data is unchanged.
- **REQ-17:** Signing in stores the typed name and email only when it creates the account. Later sign-ins keep the profile's.
  - Given the name saved as "Rafa", when I sign out and sign in with "Rafael" in the form, then the app shows "Rafa". Given an empty database, when I sign in as "Ana", then the profile reads "Ana".

### US2 (P2): The figure, the dials and the ruler
As the user, I want to see my measurements on a figure and set them by dragging so that the page feels direct and I notice mistakes.

- **REQ-18:** "Medidas corporales" shows a neutral figure drawn from Estatura and the four measurements; it changes as I edit, before saving. Weight does not change it. A measurement never saved uses its start value for the drawing and is labelled "Sin medida".
  - Given Cintura 92, when I change it to 110, then the figure's waist is wider within 1 second. Given no measurements, then the figure shows and each label reads "Sin medida".
- **REQ-19:** Dragging sideways turns the figure. Focusing or pointing at a measurement's field highlights its ring; tapping a ring selects that measurement. The figure has a text alternative that lists the measurements.
  - Given I focus Muslo, then the thigh rings are highlighted and its label shows. Given a screen reader, then it reads "Figura con tus medidas: pecho 104 cm, …".
- **REQ-20:** Peso actual and Meta de peso each have a dial, and Estatura a ruler, besides the field and buttons of REQ-5, always showing the same value. Dragging moves by the value's step and stops at its limits; each weight dial marks the other's value. Nothing is stored until "Guardar".
  - Given Peso 82.0, when I turn its dial to 81.4, then the field reads 81.4, the goal dial's mark moves there, "1 cambio sin guardar" shows and the dashboard still reads 82.0.

### US3 (P3): Medirme, one value at a time
As the user, I want to enter my measurements one by one with a tape so that I can do it on my phone with one hand while I measure.

- **REQ-21:** "Medirme" opens the mode on the first measurement never saved, or on Cintura when all have been; choosing a value's name in the page opens it on that value. "Listo", Escape and the browser's back return to the page at the same place, with focus on what opened it, and keep the unsaved changes. "Guardar" and "Descartar" work the same in both.
  - Given I open Medirme from Muslo, set 57.5 and choose "Listo", then the page shows Muslo 57.5 as unsaved and focus is on Muslo.
- **REQ-22:** The mode shows one value large and editable, with how to measure it (for Cintura: "Entre la última costilla y la cadera, al soltar el aire."), its last-record line (REQ-6) and the figure zoomed to that area. Previous, next and the list of seven values change it; the list shows each current value.
  - Given Cintura, when I choose next, then Brazo shows with its own help, value and area. Given the last value, then next goes to the first.
- **REQ-23:** A measuring tape sets the value: dragging moves it with inertia and it always settles on a step within the limits; the last saved value stays marked on it. With an empty value the tape rests at the start value, and the value stays empty until I move it.
  - Given Cintura 92, when I drag the tape and let go, then it settles on a multiple of 0.5 between 50 and 160 and the large number matches. Given an empty Brazo that I only look at, then nothing is unsaved.

## Edge cases and errors

- Two tabs: the last save wins field by field; a save sends only what changed, so it never restores an old value of another field (REQ-12).
- A page left open past midnight records on the day of the save (Terms, REQ-6, REQ-8).
- Loading and page errors use the app's existing screens. An extreme name (1 letter, 80 letters) is cut with "…" in the top bar and never causes sideways scrolling (REQ-3).
- Weight edited on the dashboard's dial and then "Deshacer" there still works after a save in the profile (REQ-8).
- An inherited goal already passed stays valid until edited (REQ-9, REQ-10).

## Non-functional requirements

- Accessibility: everything works by keyboard with visible focus; dials, ruler and tape are sliders with name, limits and spoken value (arrows one step, Page Up/Down ten); results are announced politely; touch targets are at least 44px up to 937px wide; text contrast is at least 4.5:1 in light and dark.
- Layout: no sideways scrolling from 360 to 1440px; breakpoints 937/938 only.
- Motion: with reduced motion the figure, dials and tape move without animation or inertia.
- Performance: while dragging, the figure and tape keep 50 frames per second or more on the development machine.
- Privacy: logs carry the operation and the error, never a value.

## Assumptions

- US1 uses a static "Medidas corporales" card; the figure, dials and ruler arrive with US2.
- The login form keeps asking for name and email; after the first sign-in its name is ignored (REQ-17).
- When US1 ships, these specs are amended to match REQ-9 and REQ-11: `metric-dials-goal` (REQ-1, 2, 5, 8 to 11), `metric-dials-peso` (REQ-24) and `assistant-data-scope` (REQ-19).

## Open questions

- None.

## Progress

- [x] US1 (P1): the Perfil page (REQ-1 to REQ-17)
- [x] US2 (P2): figure, dials and ruler (REQ-18 to REQ-20)
- [x] US3 (P3): Medirme (REQ-21 to REQ-23)

## Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-15 | Initial spec from the mockups and grilling |
