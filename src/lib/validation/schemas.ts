import { z } from "zod";
import { MAX_MESSAGE } from "@/lib/assistant";
import { AVATARS, isRealDate, NAME_MAX, NOTES_MAX } from "@/lib/profile";
import { GOAL_MAX, GOAL_MIN, isTenths } from "@/lib/weight-goal";

export const loginSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1)
});

export const planPatchSchema = z.object({
  name: z.string().min(1).optional(),
  objective: z.string().optional(),
  processing_status: z.enum(["needs_review", "confirmed"]).optional()
});

export const recipePatchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).optional()
});

export const cartItemSchema = z.discriminatedUnion("source_type", [
  z.object({
    source_type: z.literal("recipe"),
    source_id: z.string().min(1),
    quantity_multiplier: z.coerce.number().positive().optional(),
    period_days: z.coerce.number().min(1).optional(),
    training_days: z.coerce.number().min(0).optional(),
    include_add_ons: z.boolean().optional(),
    include_supplements: z.boolean().optional(),
    selected_alternatives: z.record(z.unknown()).optional()
  }),
  z.object({
    source_type: z.literal("manual"),
    name: z.string().min(1),
    quantity: z.coerce.number().positive(),
    unit: z.string().default(""),
    category: z.string().optional()
  }),
  z.object({
    source_type: z.literal("shopping_list"),
    source_id: z.string().min(1),
    quantity_multiplier: z.coerce.number().positive().optional(),
    period_days: z.coerce.number().min(0).optional()
  })
]);

export const generateListSchema = z.object({
  name: z.string().min(1).optional(),
  period_days: z.coerce.number().min(0).optional()
});

export const listItemStatusSchema = z.object({
  status: z.enum(["Pendiente", "Comprado", "No encontrado", "Omitido", "Sustituido manualmente"]),
  substitution_data: z.unknown().optional()
});

export const exportSchema = z.object({
  format: z.enum(["markdown", "json", "text"]).default("markdown")
});

export const saveTemplateSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional()
});

export const loadTemplateSchema = z.object({
  mode: z.enum(["replace", "append"]).default("replace")
});

export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha invalida");

export const dailyLogSchema = z.object({
  meals_done: z.array(z.string().min(1)).max(20).optional(),
  water_glasses: z.coerce.number().int().min(0).max(20).optional(),
  // New weights: 30-150 kg in tenths, rejected rather than rounded (metric-dials-peso REQ-14).
  weight_kg: z
    .number()
    .min(GOAL_MIN, "Peso invalido")
    .max(GOAL_MAX, "Peso invalido")
    .refine(isTenths, "Peso invalido")
    .nullable()
    .optional(),
  exercised: z.boolean().optional()
});

// The Deshacer restore stores what the record held before, so it keeps the old 20-400 bound and any decimals (REQ-14).
export const weightRestoreSchema = z.object({
  today: isoDateSchema,
  weight_kg: z.number().min(20, "Peso invalido").max(400, "Peso invalido").nullable()
});

// A weight goal is saved together with its direction and the month it applies to; `null` removes it (metric-dials-goal REQ-13).
export const goalsSchema = z
  .object({
    weight_goal_kg: z
      .number()
      .min(GOAL_MIN, "Meta invalida")
      .max(GOAL_MAX, "Meta invalida")
      .refine(isTenths, "Meta invalida")
      .nullable()
      .optional(),
    direction: z.enum(["gain", "lose"]).optional(),
    year: z.number().int().min(1000).max(9999).optional(),
    month: z.number().int().min(1).max(12).optional(),
    activity_goal_days: z.number().int().min(1).max(7).optional()
  })
  .superRefine((body, ctx) => {
    if (typeof body.weight_goal_kg !== "number") return;
    for (const key of ["direction", "year", "month"] as const) {
      if (body[key] === undefined) ctx.addIssue({ code: "custom", path: [key], message: "Requerido con una meta" });
    }
  });

export const mealTypePatchSchema = z.object({
  time_window: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, "Hora invalida")
});

export const chatSchema = z.object({
  // Trimmed first, so the limit counts the trimmed text's UTF-16 length like the composer does (REQ-10).
  message: z.string().trim().min(1).max(MAX_MESSAGE)
  // zod strips the `scope` and `recipe_id` that old clients still send (REQ-4).
});

// PUT /api/profile (specs/profile): only what changed. Shapes and which fields can be emptied; the limits, steps and messages
// are validateProfile's, shared with the form.
export const profileSchema = z.object({
  // The browser's day: it dates the weight and the measurements, and its month is the goal's.
  today: isoDateSchema.refine(isRealDate, "Fecha invalida"),
  changes: z
    .object({
      name: z.string().trim().max(NAME_MAX),
      email: z.string().trim().max(254),
      avatar: z.enum(Object.keys(AVATARS) as [keyof typeof AVATARS, ...(keyof typeof AVATARS)[]]).nullable(),
      activity_goal_days: z.number().int().min(1).max(7),
      birth_date: z.string().nullable(),
      notes: z.string().max(NOTES_MAX).nullable(),
      height_cm: z.number().nullable(),
      weight_kg: z.number(),
      goal: z.object({ kg: z.number(), direction: z.enum(["gain", "lose"]) }).strict().nullable(),
      chest_cm: z.number(),
      waist_cm: z.number(),
      arm_cm: z.number(),
      thigh_cm: z.number()
    })
    .partial()
    .strict()
    .refine((changes) => Object.keys(changes).length > 0, "Sin cambios")
});
