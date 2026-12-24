// bb-plugin-a2ui-renderer — A2UI surface renderer frontend.
//
// Surfaces render INLINE in chat via the ::a2ui-inline{surface="id"} directive,
// or in place of the composer when the agent called a2ui_render with
// awaitAction (pendingInteraction "a2ui-await"). The sidebar panel lists and
// manages surfaces (delete).
//
// Uses @a2ui/react with the web_core basic catalog (light-DOM Lit elements
// themed through --a2ui-* CSS variables mapped onto bb's tokens), with Button
// and Icon replaced by React implementations that look like bb controls, plus
// bb's Badge (see catalog.ts).
import { Component, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import {
  definePluginApp,
  experimental_Icon as BbIcon,
  useBbNavigate,
  useRealtime,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import type { ExperimentalMessageMetadataProps } from "@get-bb/plugin-sdk/app";
import type { PluginMessageDirectiveProps, PluginPendingInteractionProps } from "@get-bb/plugin-sdk/app";
import { A2uiSurface, createComponentImplementation, useA2uiSurface } from "@a2ui/react";
import type { ReactCatalogComponent } from "@a2ui/react";
import { Catalog, MessageProcessor } from "@a2ui/web_core";
import type { ActionPayload, SurfaceModel } from "@a2ui/web_core";
import { setMarkdownRenderer } from "@a2ui/web_core/universal";
import { renderMarkdown } from "@a2ui/markdown-it";
import { basicCatalog, IconApi } from "@a2ui/web_core/catalogs/basic/v1";
import { BadgeApi, BbButtonApi, DiagramApi, isBadgeTone } from "./catalog";
import { DiagramView, DIAGRAM_CSS } from "./diagram-view";
import type { Diagram } from "./diagram";
import { clsx } from "clsx";
import loadingMessages from "./loading-messages.json";
import type { rpcContract, Surface } from "./server";

// Wire up A2UI's markdown renderer
setMarkdownRenderer(renderMarkdown);

// ── Theme ──────────────────────────────────────────────────────────────
// The basic catalog reads --a2ui-* variables; map them onto bb's live theme
// tokens so surfaces follow light/dark and custom palettes. A few light-DOM
// class overrides tighten spacing to match bb controls.
const THEME_CSS = `
.bb-a2ui {
  /* Colors → bb tokens */
  --a2ui-color-background: var(--background);
  --a2ui-color-on-background: var(--foreground);
  --a2ui-color-surface: var(--card);
  --a2ui-color-on-surface: var(--card-foreground);
  --a2ui-color-primary: var(--foreground);
  --a2ui-color-primary-hover: color-mix(in oklab, var(--foreground) 90%, transparent);
  --a2ui-color-on-primary: var(--background);
  --a2ui-color-secondary: var(--secondary);
  --a2ui-color-secondary-hover: var(--state-hover, var(--accent));
  --a2ui-color-on-secondary: var(--secondary-foreground);
  --a2ui-color-border: var(--border);
  --a2ui-border: 1px solid var(--border);
  --a2ui-border-radius: var(--radius);
  --a2ui-color-input: transparent;
  --a2ui-color-on-input: var(--foreground);
  --a2ui-text-color-text: var(--foreground);
  --a2ui-text-caption-color: var(--muted-foreground);
  --a2ui-font-family-monospace: var(--font-mono);

  /* Type scale. The basic catalog derives -xs..-2xl at :root, so a local
     --a2ui-font-size alone never reaches them: pin every step to bb's scale
     (text-xs 12, text-sm 13, text-base 15, text-lg 18). */
  --a2ui-font-size: var(--text-sm, 0.8125rem);
  --a2ui-font-size-xs: var(--text-xs, 0.75rem);
  --a2ui-font-size-s: var(--text-sm, 0.8125rem);
  --a2ui-font-size-m: var(--text-sm, 0.8125rem);
  --a2ui-font-size-l: var(--text-sm, 0.8125rem);
  --a2ui-font-size-xl: var(--text-base, 0.9375rem);
  --a2ui-font-size-2xl: var(--text-lg, 1.125rem);
  --a2ui-line-height-body: 1.25rem;
  --a2ui-line-height-headings: 1.25rem;
  --a2ui-label-font-size: var(--text-sm, 0.8125rem);
  --a2ui-label-font-weight: 500;

  /* Spacing: 12px between fields, 6px label→control */
  --a2ui-grid-base: 0.5rem;
  --a2ui-spacing-xs: 0.375rem;
  --a2ui-spacing-s: 0.5rem;
  --a2ui-spacing-m: 0.75rem;
  --a2ui-column-gap: 0.75rem;
  --a2ui-row-gap: 0.5rem;
  --a2ui-list-padding: 0;
  --a2ui-list-gap: 0.5rem;

  --a2ui-card-box-shadow: none;
  --a2ui-card-margin: 0;
  --a2ui-card-padding: 1rem;
  --a2ui-card-border-radius: var(--radius-lg, var(--radius));
  --a2ui-textfield-border: 1px solid var(--input);
  --a2ui-textfield-border-radius: var(--radius-md, calc(var(--radius) - 2px));
  --a2ui-textfield-padding: 0.25rem 0.75rem;
  --a2ui-textfield-color-border-focus: var(--input);
  --a2ui-textfield-color-error: var(--destructive-text, var(--destructive));
  --a2ui-datetimeinput-border: 1px solid var(--input);
  --a2ui-datetimeinput-border-radius: var(--radius-md, calc(var(--radius) - 2px));
  --a2ui-datetimeinput-padding: 0.25rem 0.75rem;
  --a2ui-slider-margin: 0;
  --a2ui-slider-label-font-weight: 500;
  --a2ui-checkbox-margin: 0;
  --a2ui-checkbox-gap: 0.5rem;
  --a2ui-divider-spacing: 0.125rem;
  --a2ui-choicepicker-gap: 0.375rem;
  --a2ui-tabs-border: 1px solid var(--border);
  --a2ui-tabs-header-color: var(--muted-foreground);
  --a2ui-tabs-header-color-active: var(--foreground);
  --a2ui-image-border-radius: var(--radius-md, calc(var(--radius) - 2px));
  --a2ui-icon-size: 1rem;
  --_bb-a2ui-focus: 0 0 0 2px color-mix(in oklab, var(--ring) 20%, transparent);
  color: var(--foreground);
  font-size: var(--a2ui-font-size);
  line-height: 1.25rem;
}
.bb-a2ui .a2ui-card { background: var(--card); }

/* Text: bb markdown (p 13/20, h1 lg/600, h2 base/600, h3 sm/600, h4 sm/500) */
.bb-a2ui .a2ui-text { line-height: 1.25rem; }
.bb-a2ui .a2ui-text p, .bb-a2ui .a2ui-text li { font-size: var(--a2ui-font-size-m); line-height: 1.25rem; }
.bb-a2ui .a2ui-text p + p, .bb-a2ui .a2ui-text p + ul, .bb-a2ui .a2ui-text p + ol { margin-top: 0.5rem; }
.bb-a2ui .a2ui-text ul, .bb-a2ui .a2ui-text ol { padding-inline-start: 1.25rem; }
.bb-a2ui .a2ui-text ul { list-style: disc; }
.bb-a2ui .a2ui-text ol { list-style: decimal; }
.bb-a2ui .a2ui-text li + li { margin-top: 0.25rem; }
.bb-a2ui .a2ui-text h1, .bb-a2ui .a2ui-text h2, .bb-a2ui .a2ui-text h3,
.bb-a2ui .a2ui-text h4, .bb-a2ui .a2ui-text h5, .bb-a2ui .a2ui-text h6 { color: var(--foreground); letter-spacing: normal; }
.bb-a2ui .a2ui-text h1 { font-size: var(--text-lg, 1.125rem); line-height: 1.5rem; font-weight: 600; }
.bb-a2ui .a2ui-text h2 { font-size: var(--text-base, 0.9375rem); line-height: 1.375rem; font-weight: 600; }
/* Card titles: agents use ### per SKILL.md, so h3 gets bb's h2 size for presence. */
.bb-a2ui .a2ui-text h3 { font-size: var(--text-base, 0.9375rem); line-height: 1.375rem; font-weight: 600; }
.bb-a2ui .a2ui-text h4 { font-size: var(--text-sm, 0.8125rem); line-height: 1.25rem; font-weight: 500; }
.bb-a2ui .a2ui-text h5, .bb-a2ui .a2ui-text h6 { font-size: var(--text-xs, 0.75rem); line-height: 1rem; font-weight: 600; text-transform: uppercase; color: var(--muted-foreground); }
.bb-a2ui .a2ui-text strong { font-weight: 600; }
.bb-a2ui .a2ui-text.a2ui-text-caption { font-size: var(--text-xs, 0.75rem); line-height: 1rem; color: var(--muted-foreground); }
/* The catalog wraps captions in <em>; bb captions are muted, not italic. */
.bb-a2ui .a2ui-text.a2ui-text-caption > em { font-style: normal; }
.bb-a2ui .a2ui-text.a2ui-text-caption p { font-size: inherit; line-height: inherit; }
/* A caption right under a heading reads as its subtitle. */
.bb-a2ui a2ui-basic-text:has(h1, h2, h3, h4) + a2ui-basic-text > .a2ui-text-caption,
.bb-a2ui a2ui-basic-row:has(h1, h2, h3, h4) + a2ui-basic-text > .a2ui-text-caption { margin-top: -0.5rem; }
.bb-a2ui .a2ui-text a { color: inherit; text-decoration: underline; text-underline-offset: 2px; text-decoration-color: color-mix(in oklab, currentColor 40%, transparent); }
.bb-a2ui .a2ui-text a:hover { text-decoration-color: currentColor; }
.bb-a2ui .a2ui-text code { font-family: var(--font-mono); font-size: var(--text-xs, 0.75rem); background: color-mix(in oklab, var(--muted) 70%, transparent); border-radius: 4px; padding: 0.125rem 0.375rem; }
.bb-a2ui .a2ui-text pre { font-family: var(--font-mono); font-size: var(--text-xs, 0.75rem); background: color-mix(in oklab, var(--muted) 70%, transparent); border-radius: var(--radius-md, 6px); padding: 0.5rem 0.75rem; overflow-x: auto; }
.bb-a2ui .a2ui-text pre code { background: none; padding: 0; }
.bb-a2ui .a2ui-text blockquote { border-left: 2px solid var(--border); padding-left: 0.75rem; color: var(--muted-foreground); }

/* Labels (TextField, ChoicePicker, Slider, DateTime): text-sm / 500 */
.bb-a2ui a2ui-basic-textfield > label, .bb-a2ui a2ui-choicepicker > label,
.bb-a2ui .a2ui-slider-header, .bb-a2ui .a2ui-date-time-label {
  font-size: var(--text-sm, 0.8125rem); line-height: 1.25rem; font-weight: 500; color: var(--foreground);
}
.bb-a2ui a2ui-basic-textfield, .bb-a2ui .a2ui-date-time-container, .bb-a2ui .a2ui-slider-container { gap: 0.375rem; }
.bb-a2ui a2ui-choicepicker > .a2ui-choice-picker, .bb-a2ui a2ui-choicepicker { gap: 0.375rem; }

/* Inputs: bb Input — h-8, text-sm, rounded-md, border-input, ring-2 ring/20 on focus */
.bb-a2ui .a2ui-textfield, .bb-a2ui .a2ui-date-time-input, .bb-a2ui .a2ui-filter-input {
  font-size: var(--text-sm, 0.8125rem); line-height: 1.25rem; min-height: 2rem;
  background: transparent; color: var(--foreground);
  transition: border-color 150ms, box-shadow 150ms;
}
.bb-a2ui .a2ui-textfield::placeholder, .bb-a2ui .a2ui-filter-input::placeholder { color: var(--muted-foreground); }
.bb-a2ui .a2ui-textfield:focus, .bb-a2ui .a2ui-date-time-input:focus, .bb-a2ui .a2ui-filter-input:focus {
  outline: none; border-color: var(--input); box-shadow: var(--_bb-a2ui-focus);
}
.bb-a2ui .a2ui-textfield.a2ui-invalid { border-color: var(--destructive); }
.bb-a2ui textarea.a2ui-textfield { min-height: 4.5rem; padding-top: 0.375rem; padding-bottom: 0.375rem; resize: vertical; }
.bb-a2ui .a2ui-textfield:read-only { color: var(--muted-foreground); }
.bb-a2ui .a2ui-error-message { color: var(--destructive-text, var(--destructive)); font-size: var(--text-xs, 0.75rem); line-height: 1rem; }

/* Checkbox: bb Checkbox — size-4, rounded-sm, border-input, shadow-xs; checked = foreground fill + check */
.bb-a2ui label.a2ui-checkbox { font-size: var(--text-sm, 0.8125rem); line-height: 1.25rem; font-weight: 400; color: var(--foreground); gap: 0.5rem; align-items: flex-start; }
.bb-a2ui label.a2ui-checkbox input[type="checkbox"], .bb-a2ui .a2ui-option-input[type="checkbox"] {
  appearance: none; -webkit-appearance: none; position: relative; flex-shrink: 0;
  width: 1rem; height: 1rem; margin: 0.125rem 0 0; padding: 0;
  border: 1px solid var(--input); border-radius: 4px; background: transparent;
  box-shadow: var(--shadow-xs, none); cursor: pointer; transition: background-color 150ms, border-color 150ms, box-shadow 150ms;
}
.bb-a2ui label.a2ui-checkbox input[type="checkbox"]:checked, .bb-a2ui .a2ui-option-input[type="checkbox"]:checked {
  background: var(--foreground); border-color: var(--foreground);
}
.bb-a2ui label.a2ui-checkbox input[type="checkbox"]:checked::after, .bb-a2ui .a2ui-option-input[type="checkbox"]:checked::after {
  content: ""; position: absolute; inset: 0; margin: auto; width: 0.875rem; height: 0.875rem; background: var(--background);
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E") center / contain no-repeat;
          mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E") center / contain no-repeat;
}
.bb-a2ui label.a2ui-checkbox input[type="checkbox"]:focus-visible, .bb-a2ui .a2ui-option-input:focus-visible { outline: none; box-shadow: 0 0 0 1px var(--ring); }
.bb-a2ui label.a2ui-checkbox:has(input:disabled) { cursor: not-allowed; opacity: 0.5; }
.bb-a2ui .a2ui-option-input[type="radio"] { accent-color: var(--foreground); width: 1rem; height: 1rem; margin: 0; }
.bb-a2ui .a2ui-option-label { font-size: var(--text-sm, 0.8125rem); line-height: 1.25rem; gap: 0.5rem; }

/* Slider: bb has no native slider; draw it like bb's Switch (bg-input track, foreground thumb). */
.bb-a2ui .a2ui-slider-container { margin: 0; width: auto; }
.bb-a2ui .a2ui-slider-value { font-variant-numeric: tabular-nums; color: var(--muted-foreground); font-weight: 400; }
.bb-a2ui input.a2ui-slider {
  appearance: none; -webkit-appearance: none; width: 100%; height: 1rem; margin: 0; background: transparent; cursor: pointer;
}
.bb-a2ui input.a2ui-slider::-webkit-slider-runnable-track { height: 0.25rem; border-radius: 999px; background: var(--input); }
.bb-a2ui input.a2ui-slider::-moz-range-track { height: 0.25rem; border-radius: 999px; background: var(--input); }
.bb-a2ui input.a2ui-slider::-moz-range-progress { height: 0.25rem; border-radius: 999px; background: var(--foreground); }
.bb-a2ui input.a2ui-slider::-webkit-slider-thumb {
  -webkit-appearance: none; width: 1rem; height: 1rem; margin-top: -0.375rem; border-radius: 999px;
  background: var(--background); border: 1.5px solid var(--foreground); box-shadow: var(--shadow-xs, none);
  transition: box-shadow 150ms;
}
.bb-a2ui input.a2ui-slider::-moz-range-thumb {
  width: 0.8125rem; height: 0.8125rem; border-radius: 999px; background: var(--background); border: 1.5px solid var(--foreground);
}
.bb-a2ui input.a2ui-slider:focus { outline: none; }
.bb-a2ui input.a2ui-slider:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 20%, transparent); }
.bb-a2ui input.a2ui-slider:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 20%, transparent); }

/* Chips: bb pressed-toggle buttons (h-7, rounded-md, text-xs/500; pressed = state-active) */
.bb-a2ui .a2ui-chips-group { gap: 0.375rem; }
.bb-a2ui .a2ui-chip {
  display: inline-flex; align-items: center; height: 1.75rem; padding: 0 0.625rem;
  border: 1px solid var(--border); border-radius: var(--radius-md, calc(var(--radius) - 2px));
  background: transparent; color: var(--muted-foreground);
  font-size: var(--text-xs, 0.75rem); line-height: 1rem; font-weight: 500;
  transition: background-color 150ms, color 150ms, border-color 150ms;
}
.bb-a2ui .a2ui-chip:hover { background: var(--state-hover, var(--accent)); color: var(--foreground); transition-duration: 0ms; }
.bb-a2ui .a2ui-chip.a2ui-chip-selected, .bb-a2ui .a2ui-chip.a2ui-chip-selected:hover {
  background: var(--state-active, var(--accent)); color: var(--foreground); border-color: var(--input);
}
.bb-a2ui .a2ui-chip:focus-visible { outline: none; box-shadow: 0 0 0 1px var(--ring); }

/* Dividers sit in the column gap */
.bb-a2ui .a2ui-divider { border-top-color: var(--border); }

/* Lists: rows sit flush, nested columns (name + caption) stay tight */
.bb-a2ui .a2ui-list { padding-inline-start: 0; }
.bb-a2ui .a2ui-list a2ui-basic-column { --a2ui-column-gap: 0.125rem; gap: 0.125rem; }
.bb-a2ui .a2ui-list a2ui-basic-row { --a2ui-row-gap: 0.625rem; gap: 0.625rem; }

/* Tabs */
.bb-a2ui .a2ui-tab-bar { gap: 0.25rem; }
.bb-a2ui .a2ui-tab-button { font-size: var(--text-sm, 0.8125rem); padding: 0.375rem 0.5rem; }
.bb-a2ui .a2ui-tab-button.a2ui-tab-button-active { border-bottom-color: var(--foreground); }
.bb-a2ui .a2ui-tab-content { padding: 0.75rem 0 0; }

/* Buttons (React): bb Button size sm — h-8, px-3, text-xs/500, rounded-md */
.bb-a2ui .bb-a2ui-btn {
  display: inline-flex; flex-shrink: 0; align-items: center; justify-content: center; gap: 0.375rem;
  height: 2rem; padding: 0 0.75rem; border-radius: var(--radius-md, calc(var(--radius) - 2px));
  font-size: var(--text-xs, 0.75rem); line-height: 1rem; font-weight: 500; white-space: nowrap; cursor: pointer;
  border: 1px solid transparent; background: transparent; color: var(--foreground);
  transition: background-color 150ms, color 150ms, border-color 150ms;
}
.bb-a2ui .bb-a2ui-btn:hover { transition-duration: 0ms; }
.bb-a2ui .bb-a2ui-btn .a2ui-text, .bb-a2ui .bb-a2ui-btn .a2ui-text p { font-size: inherit; line-height: inherit; font-weight: inherit; color: inherit; margin: 0; }
.bb-a2ui .bb-a2ui-btn:focus-visible { outline: none; box-shadow: 0 0 0 1px var(--ring); }
.bb-a2ui .bb-a2ui-btn:disabled { cursor: default; opacity: 0.5; }
.bb-a2ui .bb-a2ui-btn[data-variant="primary"] { background: var(--foreground); color: var(--background); }
.bb-a2ui .bb-a2ui-btn[data-variant="primary"]:hover:not(:disabled) { background: color-mix(in oklab, var(--foreground) 90%, transparent); }
.bb-a2ui .bb-a2ui-btn[data-variant="default"] { border-color: var(--input); }
.bb-a2ui .bb-a2ui-btn[data-variant="default"]:hover:not(:disabled) { background: var(--state-hover, var(--accent)); }
.bb-a2ui .bb-a2ui-btn[data-variant="borderless"] { color: var(--muted-foreground); padding: 0 0.625rem; }
.bb-a2ui .bb-a2ui-btn[data-variant="borderless"]:hover:not(:disabled) { background: var(--state-hover, var(--accent)); color: var(--foreground); }
.bb-a2ui .bb-a2ui-btn[data-variant="danger"] { background: var(--destructive); color: var(--destructive-foreground); }
.bb-a2ui .bb-a2ui-btn[data-variant="danger"]:hover:not(:disabled) { background: color-mix(in oklab, var(--destructive) 90%, transparent); }
.bb-a2ui .bb-a2ui-btn[data-variant="danger"]:focus-visible { box-shadow: 0 0 0 1px var(--destructive); }
/* A row of buttons wraps instead of overflowing its card: with justify-content
   flex-end, overflow spills out to the left. */
.bb-a2ui a2ui-basic-row:has(> a2ui-react-button) { align-items: center; flex-wrap: wrap; row-gap: 0.375rem; }

/* Badge: bb's tag (plugin list "Experimental"): rounded border px-1.5 py-0.5
   text-2xs/500 leading-none, 16px tall. Tones use bb's status tokens: neutral =
   tag neutral, danger = destructive surface, warning = warning pill. */
.bb-a2ui .bb-a2ui-badge {
  display: inline-flex; flex-shrink: 0; align-items: center; align-self: center; width: fit-content; max-width: 100%;
  padding: 0.125rem 0.375rem; border: 1px solid var(--border); border-radius: 4px;
  background: var(--surface-recessed); color: var(--muted-foreground);
  font-size: var(--text-2xs, 0.625rem); line-height: 1; font-weight: 500; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums;
}
.bb-a2ui .bb-a2ui-badge[data-tone="info"] {
  border-color: color-mix(in oklab, var(--timeline-accent) 25%, transparent);
  background: color-mix(in oklab, var(--timeline-accent) 8%, transparent); color: var(--timeline-accent);
}
.bb-a2ui .bb-a2ui-badge[data-tone="success"] {
  border-color: color-mix(in oklab, var(--success) 30%, transparent);
  background: color-mix(in oklab, var(--success) 8%, transparent); color: var(--success-foreground);
}
.bb-a2ui .bb-a2ui-badge[data-tone="warning"] {
  border-color: color-mix(in oklab, var(--warning) 20%, transparent);
  background: color-mix(in oklab, var(--warning) 5%, transparent); color: var(--warning-text);
}
.bb-a2ui .bb-a2ui-badge[data-tone="danger"] {
  border-color: var(--surface-destructive-border); background: var(--surface-destructive); color: var(--destructive-text);
}
/* Shimmer text, ported from shadcn's \`shimmer\` utility (shadcn/tailwind.css). */
@keyframes bb-a2ui-shimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }
.bb-a2ui-shimmer {
  --_spread: calc(3ch + 40px);
  --_base: currentColor;
  --_highlight: oklch(from currentColor l c h / calc(alpha * 0.2));
  background-image: linear-gradient(110deg,
    var(--_base) calc(50% - var(--_spread)),
    color-mix(in oklch, var(--_highlight), var(--_base) 50%) calc(50% - var(--_spread) * 0.5),
    var(--_highlight) 50%,
    color-mix(in oklch, var(--_highlight), var(--_base) 50%) calc(50% + var(--_spread) * 0.5),
    var(--_base) calc(50% + var(--_spread)));
  background-repeat: no-repeat;
  background-size: calc(200% + var(--_spread) * 2) 100%;
  background-position: 0 0;
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  animation: bb-a2ui-shimmer 2s linear infinite;
}
.dark .bb-a2ui-shimmer { --_highlight: oklch(from currentColor max(0.8, calc(l + 0.4)) c h / calc(alpha + 0.4)); }
[dir="rtl"] .bb-a2ui-shimmer { animation-direction: reverse; }
@media (prefers-reduced-motion: reduce) {
  .bb-a2ui-shimmer { animation: none; background-image: none; -webkit-text-fill-color: currentColor; }
}
`;

// Contains a render crash to one surface instead of the whole panel/message, and shows why.
class SurfaceBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    // Custom elements can't be unregistered, so after a plugin hot reload the window keeps the old
    // a2ui-* classes and @a2ui/react throws on re-registration. Only a window reload clears it.
    if (/tag name collision/i.test(error.message)) {
      return (
        <div role="status" className="flex items-center gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span className="flex-1">A2UI was updated while this window was open. Reload the window to show this surface.</span>
          <button
            type="button"
            className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground hover:bg-accent"
            onClick={() => location.reload()}
          >
            Reload window
          </button>
        </div>
      );
    }
    return (
      <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        Couldn't render this surface: {error.message}
      </div>
    );
  }
}

let themeInjected = false;
function ensureTheme() {
  if (themeInjected || typeof document === "undefined") return;
  themeInjected = true;
  const style = document.createElement("style");
  style.dataset.plugin = "a2ui-renderer";
  style.textContent = THEME_CSS + DIAGRAM_CSS;
  document.head.appendChild(style);
}

// ── Action status store (per surface+component) ────────────────────────
type ActionStatus = "idle" | "pending" | "sent" | "error";
const actionStatus = new Map<string, ActionStatus>();
const statusListeners = new Set<() => void>();
function setActionStatus(key: string, status: ActionStatus) {
  if (status === "idle") actionStatus.delete(key);
  else actionStatus.set(key, status);
  for (const l of statusListeners) l();
}
function useActionStatus(key: string): ActionStatus {
  return useSyncExternalStore(
    (cb) => {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },
    () => actionStatus.get(key) ?? "idle",
  );
}
/** Any action of this surface in flight: blocks double submits across buttons. */
function surfaceBusy(surfaceId: string) {
  for (const [k, v] of actionStatus) if (v === "pending" && k.startsWith(`${surfaceId}::`)) return true;
  return false;
}

// ── Icon → bb (lucide) glyphs ──────────────────────────────────────────
const ICONS: Record<string, string> = {
  accountCircle: "CircleUser", add: "Plus", arrowBack: "ArrowLeft", arrowForward: "ArrowRight",
  attachFile: "Paperclip", calendarToday: "Calendar", call: "Phone", camera: "Camera", check: "Check",
  close: "X", delete: "Trash2", download: "Download", edit: "Pencil", event: "CalendarDays",
  error: "CircleAlert", fastForward: "FastForward", favorite: "Heart", favoriteOff: "HeartOff",
  folder: "Folder", help: "CircleHelp", home: "House", info: "Info", locationOn: "MapPin", lock: "Lock",
  lockOpen: "LockOpen", mail: "Mail", menu: "Menu", moreVert: "EllipsisVertical", moreHoriz: "Ellipsis",
  notificationsOff: "BellOff", notifications: "Bell", pause: "Pause", payment: "CreditCard", person: "User",
  phone: "Smartphone", photo: "Image", play: "Play", print: "Printer", refresh: "RefreshCw", rewind: "Rewind",
  search: "Search", send: "Send", settings: "Settings", share: "Share2", shoppingCart: "ShoppingCart",
  skipNext: "SkipForward", skipPrevious: "SkipBack", star: "Star", starHalf: "StarHalf", starOff: "StarOff",
  stop: "Square", upload: "Upload", visibility: "Eye", visibilityOff: "EyeOff", volumeDown: "Volume1",
  volumeMute: "VolumeX", volumeOff: "VolumeOff", volumeUp: "Volume2", warning: "TriangleAlert",
};

const BbA2uiIcon = createComponentImplementation(IconApi, ({ props }) => {
  const name = props.name as unknown;
  const label = (props as any).accessibility?.label as string | undefined;
  const style = { width: "var(--a2ui-icon-size)", height: "var(--a2ui-icon-size)" };
  if (name && typeof name === "object" && "svgPath" in (name as any)) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" style={style} className="inline-block shrink-0 align-middle"
        role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <path d={String((name as any).svgPath ?? "")} />
      </svg>
    );
  }
  const key = typeof name === "string" ? name : "";
  return (
    <BbIcon name={ICONS[key] ?? key} fallback="Circle" style={style}
      className="inline-block shrink-0 align-middle" aria-label={label} aria-hidden={label ? undefined : true} />
  );
});

// ── Loading: spinner with a rotating line from loading-messages.json ───
const LOADING_MESSAGES: string[] = (loadingMessages as unknown[]).filter((m): m is string => typeof m === "string" && m.length > 0);
function LoadingIndicator() {
  const [i, setI] = useState(() => Math.floor(Math.random() * Math.max(1, LOADING_MESSAGES.length)));
  useEffect(() => {
    if (LOADING_MESSAGES.length < 2) return;
    const t = setInterval(() => setI((n) => (n + 1) % LOADING_MESSAGES.length), 2200);
    return () => clearInterval(t);
  }, []);
  return (
    <div role="status" className="flex flex-col items-center gap-2 py-4 text-xs text-muted-foreground">
      <span className="inline-block size-4 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
      <span aria-live="polite" className="bb-a2ui-shimmer">{LOADING_MESSAGES[i] ?? "Loading…"}</span>
    </div>
  );
}

// ── Button → bb button with pending/sent feedback ──────────────────────
let lastClickedPath = "/";
const BbA2uiButton = createComponentImplementation(BbButtonApi, ({ props, buildChild, context }) => {
  const surface = useA2uiSurface();
  // List rows share one component id, so the row's data path tells them apart.
  const key = `${surface?.id ?? ""}::${context.componentModel.id}::${context.dataContext.path}`;
  const status = useActionStatus(key);
  const variant = props.variant ?? "default";
  const disabled = props.isValid === false || status === "pending";
  return (
    <button
      type="button"
      aria-busy={status === "pending" || undefined}
      disabled={disabled}
      onClick={() => {
        if (disabled || (surface && surfaceBusy(surface.id))) return;
        lastClickedPath = context.dataContext.path; // read synchronously by handleAction
        props.action?.();
      }}
      style={{ ["--_a2ui-text-color" as string]: "currentColor", ["--_a2ui-text-margin" as string]: "0" }}
      data-variant={variant}
      className="bb-a2ui-btn"
    >
      {props.child ? buildChild(props.child) : null}
      {status === "pending" ? (
        <span aria-label="Sending" className="inline-block size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : status === "sent" ? (
        <BbIcon name="Check" aria-label="Sent" className="size-3.5" />
      ) : status === "error" ? (
        <BbIcon name="CircleAlert" aria-label="Failed" className="size-3.5 text-destructive" />
      ) : null}
    </button>
  );
});

// ── Badge → bb tag; unknown (e.g. mis-bound) tones fall back to neutral ──
const BbA2uiBadge = createComponentImplementation(BadgeApi, ({ props }) => {
  const tone = isBadgeTone(props.tone) ? props.tone : "neutral";
  const text = props.text == null ? "" : String(props.text);
  return (
    <span data-tone={tone} className="bb-a2ui-badge" title={text}>
      {text}
    </span>
  );
});

const BbA2uiDiagram = createComponentImplementation(DiagramApi, ({ props }) => {
  const surface = useA2uiSurface();
  return <DiagramView diagram={{ ...props, surfaceId: surface?.id ?? "diagram" } as Diagram} />;
});

const bbCatalog = new Catalog<ReactCatalogComponent>(
  basicCatalog.id,
  "1.0",
  [
    ...Array.from(basicCatalog.components.values()).map((c) =>
      c.name === "Icon" ? BbA2uiIcon : c.name === "Button" ? BbA2uiButton : c,
    ),
    BbA2uiBadge,
    BbA2uiDiagram,
  ] as ReactCatalogComponent[],
  Array.from(basicCatalog.functions.values()) as any,
  { themeSchema: basicCatalog.themeSchema },
);

// ── Surface renderer (shared) ──────────────────────────────────────────
export type A2uiActionEvent = {
  action: string;
  sourceComponentId: string;
  context: Record<string, unknown>;
  dataModel: unknown;
};

type Feedback = { tone: "muted" | "error"; text: string } | null;

function errorText(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause);
}

/**
 * Loads a stored surface by ID and renders it. A fresh MessageProcessor is
 * built for every stored revision (updatedAt), then the user's saved data
 * model is applied on top; later user edits are saved back (debounced).
 * Actions go to `onAction` when given (awaitAction mode), else to the
 * server, which sends them into the originating thread.
 */
function SurfaceRenderer(props: Parameters<typeof SurfaceRendererInner>[0]) {
  return (
    <SurfaceBoundary>
      <SurfaceRendererInner {...props} />
    </SurfaceBoundary>
  );
}

function SurfaceRendererInner({
  surfaceId,
  threadId,
  onAction,
  footer,
}: {
  surfaceId: string;
  threadId?: string;
  onAction?: (event: A2uiActionEvent) => Promise<void>;
  footer?: (feedback: Feedback) => ReactNode;
}) {
  ensureTheme();
  const rpc = useRpc<typeof rpcContract>();
  const [record, setRecord] = useState<Surface | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [surfaces, setSurfaces] = useState<SurfaceModel<ReactCatalogComponent>[]>([]);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const navigate = useBbNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const threadIdRef = useRef(threadId);
  threadIdRef.current = threadId;

  const load = useCallback(() => {
    return rpc.call("get_surface", { id: surfaceId }).then(
      (result) => {
        if (!result.surface) setLoadError(`Surface "${surfaceId}" not found.`);
        else {
          setLoadError(null);
          setRecord((prev) => (prev && prev.updatedAt === result.surface!.updatedAt ? prev : result.surface));
        }
        setLoading(false);
      },
      (cause) => {
        setLoadError(errorText(cause));
        setLoading(false);
      },
    );
  }, [rpc, surfaceId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useRealtime("a2ui-surface-updated", (payload) => {
    if ((payload as { id?: string } | null)?.id === surfaceId) void load();
  });

  // Build a processor per stored revision.
  useEffect(() => {
    if (!record) return;
    const handleAction = async (action: ActionPayload) => {
      // "Open" on a file in a review card: open bb's preview, don't message anyone.
      if (action.name === "open_file") {
        const { path, hostId } = (action.context ?? {}) as { path?: string; hostId?: string };
        if (path && hostId) navigateRef.current.experimental_openFilePreview({ target: { kind: "host", hostId, path }, location: null });
        return;
      }
      const key = `${action.surfaceId}::${action.sourceComponentId}::${lastClickedPath}`;
      if (surfaceBusy(action.surfaceId)) return;
      setActionStatus(key, "pending");
      setFeedback({ tone: "muted", text: `Sending “${action.name}”…` });
      const model = processor.getSurface(action.surfaceId)?.dataModel.get("/");
      const dataModel = model === undefined ? undefined : JSON.parse(JSON.stringify(model));
      const event: A2uiActionEvent = {
        action: action.name,
        sourceComponentId: action.sourceComponentId,
        context: (action.context ?? {}) as Record<string, unknown>,
        dataModel,
      };
      try {
        if (onActionRef.current) await onActionRef.current(event);
        else {
          const result = await rpc.call("submit_action", {
            surfaceId: record.id,
            name: event.action,
            sourceComponentId: event.sourceComponentId,
            context: event.context,
            dataModel: event.dataModel,
            threadId: threadIdRef.current,
          });
          if (!result.delivered) throw new Error(result.error ?? "Not delivered.");
        }
        setActionStatus(key, "sent");
        setFeedback({ tone: "muted", text: `Sent “${action.name}” to the agent` });
        setTimeout(() => setActionStatus(key, "idle"), 2500);
      } catch (cause) {
        setActionStatus(key, "error");
        setFeedback({ tone: "error", text: `Couldn't send “${action.name}”: ${errorText(cause)}` });
        setTimeout(() => setActionStatus(key, "idle"), 4000);
      }
    };
    const processor = new MessageProcessor<ReactCatalogComponent>([bbCatalog], handleAction);
    const subs: Array<{ unsubscribe(): void }> = [];
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    let flushSave: (() => void) | undefined;
    try {
      processor.processMessages(record.messages as any);
      const main = processor.getSurface(record.id);
      if (main && record.dataModel !== undefined && record.dataModel !== null) {
        main.dataModel.set("/", record.dataModel);
      }
      if (main) {
        subs.push(
          main.dataModel.subscribe("/", () => {
            clearTimeout(saveTimer);
            flushSave = () => {
              flushSave = undefined;
              const value = JSON.parse(JSON.stringify(main.dataModel.get("/") ?? null));
              void rpc.call("save_data_model", { id: record.id, updatedAt: record.updatedAt, dataModel: value }).catch(() => {});
            };
            saveTimer = setTimeout(() => flushSave?.(), 400);
          }),
        );
      }
      setRenderError(null);
    } catch (cause) {
      setRenderError(errorText(cause));
    }
    setSurfaces(Array.from(processor.model.surfacesMap.values()));
    return () => {
      clearTimeout(saveTimer);
      flushSave?.(); // don't lose edits typed just before unmount
      for (const s of subs) s.unsubscribe();
      processor.dispose();
    };
  }, [record, rpc]);

  let body: ReactNode;
  if (loading && !record) {
    body = <LoadingIndicator />;
  } else if (loadError || renderError) {
    body = (
      <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        {loadError ?? `Couldn't render this surface: ${renderError}`}
      </div>
    );
  } else if (surfaces.length === 0) {
    body = (
      <div className="rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
        Surface has no components.
      </div>
    );
  } else {
    body = surfaces.map((s) => <A2uiSurface key={`${record?.updatedAt}:${s.id}`} surface={s} />);
  }

  return (
    <div className="bb-a2ui flex flex-col gap-3">
      {body}
      {footer ? footer(feedback) : null}
    </div>
  );
}

// ── Inline message directive ───────────────────────────────────────────
/**
 * Renders a stored A2UI surface inline in the chat transcript.
 * Matched from assistant-message directive ::a2ui-inline{surface="surface-id"}
 */
function A2uiInlineDirective({ attributes, source, message }: PluginMessageDirectiveProps) {
  const surfaceId = attributes.surface;
  if (!surfaceId) {
    return (
      <div className="my-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        A2UI directive missing <code>surface</code> attribute. Source: {source}
      </div>
    );
  }

  return (
    <div className="group/a2ui my-3">
      <SurfaceRenderer
        surfaceId={surfaceId}
        threadId={message?.threadId}
        footer={(feedback) => (
          <div className="-mt-1.5 flex h-4 items-center gap-1.5 px-1 text-[11px] leading-4 text-muted-foreground">
            {feedback ? (
              <span className={clsx("truncate", feedback.tone === "error" && "text-destructive")}>{feedback.text}</span>
            ) : null}
            <span className="ml-auto font-mono opacity-0 transition-opacity group-hover/a2ui:opacity-60">
              a2ui · {surfaceId}
            </span>
          </div>
        )}
      />
    </div>
  );
}

// ── Await mode: surface replaces the composer until the user acts ──────
function A2uiAwaitInteraction({ interaction, submit, cancel }: PluginPendingInteractionProps) {
  const payload = (interaction.payload ?? {}) as { surfaceId?: string };
  const surfaceId = typeof payload.surfaceId === "string" ? payload.surfaceId : "";
  const [dismissing, setDismissing] = useState(false);
  if (!surfaceId) {
    return <div className="p-3 text-sm text-destructive">Invalid A2UI interaction payload.</div>;
  }
  return (
    <div className="max-h-[60vh] overflow-y-auto p-1">
      <SurfaceRenderer
        surfaceId={surfaceId}
        threadId={interaction.threadId}
        onAction={(event) => submit(JSON.parse(JSON.stringify(event)))}
        footer={(feedback) => (
          <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
            <span className={clsx("truncate", feedback?.tone === "error" && "text-destructive")}>
              {feedback?.text ?? "The agent is waiting for your response."}
            </span>
            <button
              type="button"
              disabled={dismissing}
              className="ml-auto h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
              onClick={() => {
                setDismissing(true);
                void cancel().finally(() => setDismissing(false));
              }}
            >
              Dismiss
            </button>
          </div>
        )}
      />
    </div>
  );
}

// ── Surface list view (sidebar panel) ─────────────────────────────────
// Layout follows bb's own resource panels (Automations, Skills): muted lead
// paragraph, gap-5 sections, rounded-lg bordered list, dashed empty state.
// Clicking a row expands its preview directly beneath it (accordion).
function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground"
    >
      {children}
    </div>
  );
}

function relativeTime(iso: string) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d}d ago` : new Date(t).toLocaleDateString();
}

type SurfaceSummary = { id: string; name: string; createdAt: string; updatedAt: string; source?: string };

function SurfaceList() {
  const rpc = useRpc<typeof rpcContract>();
  const [summaryList, setSummaryList] = useState<SurfaceSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const refetch = useCallback(() => {
    rpc.call("list_surfaces").then(
      (r) => {
        setSummaryList(r.surfaces);
        setError(null);
      },
      (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
    );
  }, [rpc]);

  useEffect(() => { refetch(); }, [refetch]);
  useRealtime("a2ui-surface-updated", refetch);

  const handleDelete = async (id: string) => {
    await rpc.call("delete_surface", { id });
    if (selected === id) setSelected(null);
    refetch();
  };

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pb-6 pt-4 md:px-5">
        <p className="text-sm leading-5 text-muted-foreground">
          Interactive surfaces agents rendered with <code className="rounded bg-muted/70 px-1.5 py-0.5 font-mono text-xs">a2ui_render</code>.
          Click one to preview it; buttons in a preview don't message any agent.
        </p>

        {error ? (
          <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {summaryList === null ? (
          error ? null : (
            <LoadingIndicator />
          )
        ) : summaryList.length === 0 ? (
          <EmptyState>No surfaces yet. Agents create them with the a2ui_render tool.</EmptyState>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {summaryList.map((s) => {
              const open = selected === s.id;
              const toggle = () => setSelected(open ? null : s.id);
              return (
                <li key={s.id} className="group/row">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={open}
                    aria-controls={`a2ui-preview-${s.id}`}
                    className={clsx(
                      "flex h-10 cursor-pointer select-none items-center gap-2 pl-3 pr-1.5 outline-none transition-colors duration-150 hover:bg-state-hover hover:duration-0 focus-visible:bg-state-hover",
                      open && "bg-state-hover",
                    )}
                    onClick={toggle}
                    onKeyDown={(e) => {
                      if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
                        e.preventDefault();
                        toggle();
                      }
                    }}
                  >
                    <BbIcon
                      name="ChevronRight"
                      aria-hidden
                      className={clsx("size-3.5 shrink-0 text-muted-foreground transition-transform duration-150", open && "rotate-90")}
                    />
                    <span className="min-w-0 truncate text-sm font-medium text-foreground">{s.name}</span>
                    <span className="hidden min-w-0 shrink truncate font-mono text-xs text-muted-foreground sm:inline">{s.id}</span>
                    <span className="flex-1" />
                    {s.source ? (
                      <span className="shrink-0 rounded bg-muted/70 px-1.5 py-0.5 text-[11px] leading-4 text-muted-foreground">
                        {s.source}
                      </span>
                    ) : null}
                    <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                      {relativeTime(s.updatedAt)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Delete ${s.name}`}
                      title="Delete surface"
                      className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-0 transition-colors duration-150 hover:bg-state-hover hover:text-foreground hover:duration-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring group-hover/row:opacity-100"
                      onClick={(e) => { e.stopPropagation(); void handleDelete(s.id); }}
                    >
                      <BbIcon name="Trash2" className="size-3.5" />
                    </button>
                  </div>
                  {open ? (
                    <div id={`a2ui-preview-${s.id}`} className="border-t border-border bg-surface-raised p-3">
                      <SurfaceRenderer key={s.id} surfaceId={s.id} onAction={async () => {}} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

// ── "Review" in an agent message's action row ──────────────────────────
function ReviewButton({ message }: ExperimentalMessageMetadataProps) {
  const rpc = useRpc<typeof rpcContract>();
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [error, setError] = useState("");
  if (message.role !== "assistant" || !message.turnId) return null;
  const turnId = message.turnId;
  return (
    <button
      type="button"
      title={state === "error" ? `Couldn't open a review card: ${error}` : "Review this with a card: see the files, then approve, request changes or reply"}
      disabled={state === "busy"}
      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
      onClick={() => {
        setState("busy");
        rpc.call("open_review", { threadId: message.threadId, turnId }).then(
          (r) => {
            setError(r.error ?? "");
            setState(r.ok ? "idle" : "error");
          },
          (e) => {
            setError(e instanceof Error ? e.message : String(e));
            setState("error");
          },
        );
      }}
    >
      <BbIcon name={state === "error" ? "AlertCircle" : "ListTodo"} className="size-3.5" />
      Review
    </button>
  );
}

// ── Plugin registration ────────────────────────────────────────────────
export default definePluginApp((app) => {
  // Message directive: ::a2ui-inline{surface="id"} renders inline in chat
  app.slots.messageDirective({
    id: "a2ui-inline",
    component: A2uiInlineDirective,
  });

  // awaitAction mode: the surface replaces the composer until the user acts
  app.slots.pendingInteraction({
    id: "a2ui-await",
    component: A2uiAwaitInteraction,
  });

  app.slots.experimental_messageMetadata({ id: "a2ui-review", placement: "actionRow", component: ReviewButton });

  // Sidebar panel for surface management (list, delete)
  app.slots.navPanel({
    id: "a2ui-surfaces",
    title: "A2UI Surfaces",
    // Not a host icon name, so bb falls back to the plugin's branding SVG (icons/a2ui.svg).
    icon: "a2ui-branding",
    path: "a2ui-surfaces",
    component: SurfaceList,
  });
});
