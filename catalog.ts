// bb extensions to the A2UI v1.0 basic catalog, shared by server validation
// and the app renderer. Same catalogId as the basic catalog, so agents keep
// using the standard id: Badge is added and Button gains a `danger` variant.
import { z } from "zod";
import { basicCatalog, ButtonApi } from "@a2ui/web_core/catalogs/basic/v1";
import { DataBindingSchema, DynamicStringSchema } from "@a2ui/web_core/v1_0";
import { diagramSchema } from "./diagram";

export const DiagramApi = {
  name: "Diagram",
  schema: diagramSchema.omit({ surfaceId: true }),
};

export const BADGE_TONES = ["neutral", "info", "success", "warning", "danger"] as const;
export type BadgeTone = (typeof BADGE_TONES)[number];
export const BUTTON_VARIANTS = ["default", "primary", "borderless", "danger"] as const;

const toneHint = `one of ${BADGE_TONES.map((t) => `"${t}"`).join(", ")}, or a {"@path": "..."} binding to one`;

export const BadgeApi = {
  name: "Badge",
  schema: z
    .object({
      text: DynamicStringSchema.describe("Short status label, e.g. \"running\" or \"blocked\"."),
      tone: z
        .union([z.enum(BADGE_TONES), DataBindingSchema])
        .describe(`Status color: ${toneHint}. Defaults to "neutral".`)
        .optional(),
      weight: z.number().optional(),
    })
    .strict(),
};

export const BbButtonApi = {
  ...ButtonApi,
  schema: ButtonApi.schema.extend({
    variant: z
      .enum(BUTTON_VARIANTS)
      .default("default")
      .describe("'primary' is the main call to action; 'danger' is destructive; 'borderless' looks like a link.")
      .optional(),
  }),
};

export function isBadgeTone(value: unknown): value is BadgeTone {
  return typeof value === "string" && (BADGE_TONES as readonly string[]).includes(value);
}

/** The basic catalog with bb's Button and Badge, for server-side validation. */
export const bbValidationCatalog = basicCatalog.copyWith({
  components: [
    ...Array.from(basicCatalog.components.values()).map((c) => (c.name === "Button" ? BbButtonApi : c)),
    BadgeApi,
    DiagramApi,
  ] as any,
});
