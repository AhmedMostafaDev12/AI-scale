# File Index

A one-line description of every file in the repository, grouped by folder. For full project documentation see [README.md](README.md).

---

## Project root

| File | Purpose |
|---|---|
| [README.md](README.md) | Full project documentation — architecture, setup, hardware deep dive. |
| [FILES.md](FILES.md) | This file — short description of every file in the repo. |
| [package.json](package.json) | NPM manifest: Next.js 15, React 19, Firebase, `@google/genai`, Radix UI, Tailwind. |
| [pnpm-lock.yaml](pnpm-lock.yaml) | Locked dependency versions for `pnpm install`. |
| [tsconfig.json](tsconfig.json) | TypeScript compiler options for the Next.js app (paths, strictness, JSX). |
| [next.config.mjs](next.config.mjs) | Next.js config — ignores ESLint/TS errors during build, disables image optimization. |
| [tailwind.config.ts](tailwind.config.ts) | Tailwind theme + content paths + animation plugin config. |
| [postcss.config.mjs](postcss.config.mjs) | PostCSS plugin chain (Tailwind + autoprefixer). |
| [components.json](components.json) | shadcn/ui CLI config — alias paths, base color, icon library. |
| [.env.sample](.env.sample) | Template for web-side env vars (Firebase keys, Google API key, Telegram bot). |
| [.gitignore](.gitignore) | Files excluded from git. |
| [public/bg.png](public/bg.png) | Dashboard background image (referenced in `app/page.tsx`). |

---

## `app/` — Next.js App Router

| File | Purpose |
|---|---|
| [app/layout.tsx](app/layout.tsx) | Root HTML layout, font loading, global metadata. |
| [app/page.tsx](app/page.tsx) | Home page — two-column dashboard with `<NutritionFacts>` + `<ScaleVisualization>` + `<FoodImageUpload>`. |
| [app/globals.css](app/globals.css) | Global Tailwind directives + base styles. |
| [app/api/analyze-food/route.ts](app/api/analyze-food/route.ts) | `POST` endpoint for the **browser uploader** (multipart). Calls Gemini, writes to RTDB `/food`, mirrors to Telegram. |
| [app/api/analyze-food-esp/route.ts](app/api/analyze-food-esp/route.ts) | `POST` endpoint for the **ESP32-CAM** (raw `image/jpeg` body). Same pipeline as above but accepts binary input. |

---

## `components/` — React UI

| File | Purpose |
|---|---|
| [components/food-image-upload.tsx](components/food-image-upload.tsx) | Drag-and-drop image picker with preview; POSTs to `/api/analyze-food`. |
| [components/nutrition-facts.tsx](components/nutrition-facts.tsx) | Renders Gemini's per-gram values multiplied by the live scale weight; greys out when stale. |
| [components/scale-visualization.tsx](components/scale-visualization.tsx) | Top-level scale panel: subscribes to `/scale/weight` and animates on change; wraps `<WeightGauge>`. |
| [components/weight-gauge.tsx](components/weight-gauge.tsx) | Canvas-based radial gauge (`canvas-gauges` lib) that displays the current weight 0–500 g. |

### `components/ui/` — shadcn/ui primitives (Radix wrappers)

These are unmodified shadcn/ui components added via the CLI. Each wraps a Radix primitive with Tailwind styling.

| File | Wraps |
|---|---|
| [components/ui/button.tsx](components/ui/button.tsx) | Standard button with variant + size CVA. |
| [components/ui/card.tsx](components/ui/card.tsx) | Card / CardHeader / CardContent / CardTitle layout primitives. |
| [components/ui/dialog.tsx](components/ui/dialog.tsx) | Modal dialog (Radix `@radix-ui/react-dialog`). |
| [components/ui/hover-card.tsx](components/ui/hover-card.tsx) | Hover-triggered popover (Radix). |
| [components/ui/input.tsx](components/ui/input.tsx) | Text input with Tailwind base styles. |
| [components/ui/input-otp.tsx](components/ui/input-otp.tsx) | One-time-password input slots (`input-otp` lib). |
| [components/ui/progress.tsx](components/ui/progress.tsx) | Progress bar (Radix); used inside `nutrition-facts.tsx` for macros. |
| [components/ui/use-mobile.tsx](components/ui/use-mobile.tsx) | Hook returning `true` below the mobile breakpoint (duplicated under `hooks/`). |

---

## `hooks/` — Custom React hooks

| File | Purpose |
|---|---|
| [hooks/use-food-data.ts](hooks/use-food-data.ts) | Subscribes to RTDB `/food`; flags `isDataValid = false` when older than 30 min. |
| [hooks/use-scale-weight.ts](hooks/use-scale-weight.ts) | Subscribes to RTDB `/scale/weight` for live weight updates. |
| [hooks/use-mobile.tsx](hooks/use-mobile.tsx) | Returns `true` if viewport is below `md` breakpoint. |
| [hooks/use-toast.ts](hooks/use-toast.ts) | Global toast state machine (port of `react-hot-toast` reducer). |

---

## `lib/` — Shared utilities

| File | Purpose |
|---|---|
| [lib/firebase.ts](lib/firebase.ts) | Initializes the Firebase web SDK and re-exports `database`, `ref`, `onValue`, `set`. |
| [lib/utils.ts](lib/utils.ts) | The `cn()` helper — `clsx` + `tailwind-merge` for conditional class names. |

---

## `styles/`

| File | Purpose |
|---|---|
| [styles/globals.css](styles/globals.css) | Older copy of global styles (the active one is `app/globals.css`). |

---

## `ESPCAM_Hardware/` — ESP32-CAM firmware

| File | Purpose |
|---|---|
| [ESPCAM_Hardware/platformio.ini](ESPCAM_Hardware/platformio.ini) | PlatformIO build config — `esp32cam` board, `huge_app.csv` partitions, PSRAM flags, library deps (`FirebaseClient`, `LiquidCrystal_I2C`, `HX711`, `esp32-camera`). |
| [ESPCAM_Hardware/.env.sample](ESPCAM_Hardware/.env.sample) | Template for firmware secrets — `DATABASE_URL`, `API_KEY`, `USER_EMAIL`, `USER_PASSWORD`. |
| [ESPCAM_Hardware/.gitignore](ESPCAM_Hardware/.gitignore) | Excludes PlatformIO build artifacts (`.pio/`, `.vscode/c_cpp_properties.json`, etc.). |
| [ESPCAM_Hardware/.vscode/extensions.json](ESPCAM_Hardware/.vscode/extensions.json) | Recommends the `platformio.platformio-ide` extension when the folder is opened in VS Code. |
| [ESPCAM_Hardware/src/main.cpp](ESPCAM_Hardware/src/main.cpp) | **The firmware.** WiFi + camera + HX711 + I²C LCD + Firebase RTDB. On weight change > 20 g it writes to `/scale/weight` and POSTs a JPEG to `/api/analyze-food-esp`. |
| [ESPCAM_Hardware/include/README](ESPCAM_Hardware/include/README) | PlatformIO placeholder — explains the `include/` folder convention (project-wide headers). |
| [ESPCAM_Hardware/lib/README](ESPCAM_Hardware/lib/README) | PlatformIO placeholder — explains the `lib/` folder convention (private project libraries). |
| [ESPCAM_Hardware/test/README](ESPCAM_Hardware/test/README) | PlatformIO placeholder — explains the `test/` folder convention (unit tests). |
| [ESPCAM_Hardware/temp](ESPCAM_Hardware/temp) | Stray scratch file — not referenced by the build. |

---

## What lives where (quick mental model)

- **Hardware → Cloud**: [main.cpp](ESPCAM_Hardware/src/main.cpp) sends to [api/analyze-food-esp](app/api/analyze-food-esp/route.ts).
- **Browser → Cloud**: [food-image-upload.tsx](components/food-image-upload.tsx) sends to [api/analyze-food](app/api/analyze-food/route.ts).
- **Cloud → Hardware** (none — the ESP32 is write-only).
- **Cloud → Browser**: [use-food-data.ts](hooks/use-food-data.ts) and [use-scale-weight.ts](hooks/use-scale-weight.ts) subscribe to RTDB.
- **Glue**: everything in `components/ui/` is shadcn/ui boilerplate; the real app is the four files above plus `nutrition-facts.tsx`, `scale-visualization.tsx`, `weight-gauge.tsx`.
