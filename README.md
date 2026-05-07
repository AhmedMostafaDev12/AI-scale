# AI Nutrients + ESP32-CAM + Digital Scale

A full-stack IoT nutrition tracker that pairs an **ESP32-CAM + HX711 load cell** with a **Next.js / Gemini AI** web dashboard. The hardware weighs the food and snaps a picture; the cloud identifies the food, computes per-gram macros, and the web app displays live nutrition facts that scale with the measured weight in real time.

```
 ┌───────────────────┐    JPEG over HTTPS     ┌────────────────────┐    Gemini 2.0     ┌──────────────┐
 │  ESP32-CAM + HX711│ ─────────────────────► │  Next.js API route │ ─────────────────►│  Google AI   │
 │  + I2C 16x2 LCD   │                        │ /analyze-food-esp  │                   │   (Gemini)   │
 └─────────┬─────────┘                        └─────────┬──────────┘                   └──────┬───────┘
           │                                            │                                     │
           │ weight (float, grams)                      │ nutrition JSON + timestamp          │
           ▼                                            ▼                                     │
 ┌───────────────────────────────────────────────────────────────┐                            │
 │            Firebase Realtime Database (RTDB)                  │ ◄──────────────────────────┘
 │  /scale/weight   ◄── from ESP32                               │
 │  /food           ◄── from Next.js after Gemini call           │
 └───────────────────────────────┬───────────────────────────────┘
                                 │ live subscriptions (onValue)
                                 ▼
                       ┌──────────────────────┐
                       │  Next.js Web Client  │
                       │  (Tailwind + Radix)  │
                       └──────────────────────┘
```

---

## Table of contents

1. [Features](#features)
2. [Repository layout](#repository-layout)
3. [System architecture](#system-architecture)
4. [Web app (Next.js)](#web-app-nextjs)
5. [ESP32-CAM hardware](#esp32-cam-hardware)
6. [Deep dive: `ESPCAM_Hardware/src/main.cpp`](#deep-dive-espcam_hardwaresrcmaincpp)
7. [Firebase Realtime Database schema](#firebase-realtime-database-schema)
8. [Setup & installation](#setup--installation)
9. [Calibration & troubleshooting](#calibration--troubleshooting)

---

## Features

- **AI food recognition** with Google **Gemini 2.0 Flash Lite** — returns nutrition facts as a strict JSON schema (per-gram).
- **Live weight sync** — HX711 load cell readings published to Firebase RTDB and rendered in the browser without polling.
- **Two ingestion paths**:
  - `POST /api/analyze-food-esp` — raw `image/jpeg` body sent by the ESP32.
  - `POST /api/analyze-food` — multipart upload from the browser (drag-and-drop UI).
- **Telegram mirror** — every recognized photo + Gemini response is forwarded to a Telegram chat for logging.
- **On-device feedback** — 16×2 I²C LCD shows WiFi state, scale init, current weight, and upload status.
- **Stale-data guard** — the UI only treats food data as valid for 30 minutes after the last upload.

---

## Repository layout

```
nutrients-Ai_xD-main/
├─ app/
│  ├─ page.tsx                       # Main dashboard (scale + nutrition panels)
│  ├─ layout.tsx
│  ├─ globals.css
│  └─ api/
│     ├─ analyze-food/route.ts       # Browser upload endpoint (multipart)
│     └─ analyze-food-esp/route.ts   # ESP32 upload endpoint (raw JPEG)
├─ components/
│  ├─ food-image-upload.tsx          # Drag-and-drop uploader
│  ├─ nutrition-facts.tsx            # Per-gram facts × current weight
│  ├─ scale-visualization.tsx        # Animated scale UI
│  ├─ weight-gauge.tsx
│  └─ ui/…                           # Radix + shadcn/ui primitives
├─ hooks/
│  ├─ use-food-data.ts               # RTDB subscription + 30-min freshness check
│  ├─ use-scale-weight.ts            # RTDB subscription on /scale/weight
│  └─ use-toast.ts
├─ lib/
│  ├─ firebase.ts                    # Firebase client init
│  └─ utils.ts
├─ ESPCAM_Hardware/
│  ├─ platformio.ini                 # PlatformIO build config
│  ├─ src/main.cpp                   # Firmware (camera + scale + LCD + Firebase)
│  └─ .env.sample                    # Hardware-side credentials template
├─ public/bg.png
├─ .env.sample                       # Web-side credentials template
├─ next.config.mjs
├─ tailwind.config.ts
└─ package.json
```

---

## System architecture

The two halves of the system communicate **only through Firebase RTDB** plus a one-way HTTPS POST from the ESP32 to the Next.js API. There is no direct socket between hardware and browser, which keeps the firmware simple and lets any number of dashboards subscribe to the same scale.

| Path / Channel | Direction | Purpose |
|---|---|---|
| `WiFi → /api/analyze-food-esp` | ESP32 → Next.js | Sends a fresh JPEG when weight changes by > 20 g |
| `Database.set("/scale/weight")` | ESP32 → Firebase | Publishes current weight in grams |
| `set(ref(database, "food"), …)` | Next.js → Firebase | Writes Gemini result + timestamp |
| `onValue("/scale/weight")` | Firebase → Browser | Live weight subscription ([use-scale-weight.ts](hooks/use-scale-weight.ts)) |
| `onValue("food/")` | Firebase → Browser | Live nutrition subscription ([use-food-data.ts](hooks/use-food-data.ts)) |
| `sendPhoto` | Next.js → Telegram | Optional mirror of every recognized item |

---

## Web app (Next.js)

- **Framework**: Next.js 15 (App Router) + React 19, TypeScript.
- **Styling**: Tailwind CSS + Radix UI primitives + Framer Motion.
- **AI client**: `@google/genai` calling `gemini-2.0-flash-lite`.
- **State**: Firebase RTDB live subscriptions — no Redux, no SWR.

The home screen ([app/page.tsx](app/page.tsx)) is a two-column layout:

- **Left** — [`<NutritionFacts />`](components/nutrition-facts.tsx) renders per-gram values multiplied by the live weight. If the last food upload is older than 30 minutes (`isDataValid` in [hooks/use-food-data.ts](hooks/use-food-data.ts#L41-L47)), the panel grays out.
- **Right** — [`<ScaleVisualization />`](components/scale-visualization.tsx) shows the live weight from the HX711.

Both API routes follow the same Gemini → JSON-extract → Firebase → Telegram pipeline; they differ only in how they consume the request body:

- `analyze-food-esp/route.ts` — expects `Content-Type: image/jpeg` (the raw bytes from `HTTPClient.POST(fb->buf, fb->len)`); rejects anything else with **415**.
- `analyze-food/route.ts` — expects `multipart/form-data` with a `image` field (the browser uploader).

Both extract the first JSON object from the model output with a regex and persist it under `/food` along with `timestamp: Date.now()`.

---

## ESP32-CAM hardware

### Bill of materials

| Component | Notes |
|---|---|
| **ESP32-CAM (AI-Thinker)** | OV2640 camera, PSRAM-enabled module strongly recommended (the firmware sets `-DBOARD_HAS_PSRAM` and uses `-mfix-esp32-psram-cache-issue`). |
| **FTDI / USB-to-serial** | For flashing. The ESP32-CAM has no on-board USB. |
| **HX711 ADC** | 24-bit ADC for the load cell. |
| **Load cell** | 1 kg / 5 kg strain gauge depending on the foods you weigh. |
| **16×2 I²C LCD** | PCF8574 backpack at default address `0x27`. |
| **5 V power** | The ESP32-CAM browns out on USB-only power during WiFi + camera bursts; use a stable 5 V / ≥1 A supply. |

### Pinout used in the firmware

| Function | GPIO | Source |
|---|---|---|
| HX711 `DT` (data) | **GPIO 2** | `LOADCELL_DOUT_PIN` |
| HX711 `SCK` (clock) | **GPIO 14** | `LOADCELL_SCK_PIN` |
| LCD `SDA` | **GPIO 13** | `LCD_SDA` |
| LCD `SCL` | **GPIO 15** | `LCD_SCL` |
| Camera Y2–Y9, XCLK, PCLK, VSYNC, HREF, SIOD, SIOC, PWDN, RESET | Standard AI-Thinker map | `*_GPIO_NUM` defines |

> **Note on shared pins** — GPIO 2, 13, 14, and 15 also belong to the SD-card interface on the AI-Thinker board. The SD card is **not** used here, so they are repurposed for HX711 + I²C. Do not enable the SD-MMC peripheral at the same time.

### Wiring

The full hardware wiring used in this build. Power for **all** components (ESP32-CAM, HX711, LCD) is supplied from the FTDI's `5V` / `GND` rails, and grounds are commoned so the data lines have a shared reference.

```
                          ┌──────────────────────────────────────────┐
                          │              FTDI / FT1232               │
                          │  5V   GND    TX    RX                    │
                          └───┬────┬─────┬─────┬────────────────────┘
                              │    │     │     │
            ┌─────────────────┘    │     │     │
            │  ┌───────────────────┘     │     │
            │  │                         │     │
            │  │                  ┌──────┴─────┴───────┐
            │  │                  │ ESP32-CAM (left)   │
            │  │                  │                    │
            │  ├──── GND ────────►│ GND                │
            │  │           ┌─────►│ U0R   (RX, GPIO 3) │◄── TX
            │  │           │ ┌───►│ U0T   (TX, GPIO 1) │◄── RX
            │  │           │ │    │                    │
            ├──┼─── 5V ───►│ │    │ 5V                 │
            │  │           │ │    │                    │
            │  │           │ │    │ IO2  ◄────── HX711 DT  (data)
            │  │           │ │    │ IO14 ◄────── HX711 SCK (clock)
            │  │           │ │    │ IO13 ◄─────► LCD   SDA
            │  │           │ │    │ IO15 ─────►  LCD   SCL
            │  │           │ │    │                    │
            │  │           │ │    │ IO0  ── (jumper to GND only when flashing)
            │  │           │ │    └────────────────────┘
            │  │           │ │
            │  │           │ │    ┌────────────┐         ┌─────────────────┐
            ├──┼───────────┼─┼───►│ HX711 VCC  │         │ LCD VCC         │◄── 5V
            │  │           │ │    │ HX711 GND  │◄── GND  │ LCD GND         │◄── GND
            │  └───────────┼─┼───►│            │         │                 │
            └──────────────┘ │    └────────────┘         └─────────────────┘
                             │
                             │  Load cell wires (4 strain-gauge leads):
                             │    Red   → HX711 E+
                             │    Black → HX711 E-
                             │    White → HX711 A-
                             │    Green → HX711 A+
                             │    (color codes vary; check your load cell datasheet)
```

#### Pin-by-pin connection table

**Power & serial (all routed through the FTDI):**

| FTDI pin | Goes to | Purpose |
|---|---|---|
| `5V` | ESP32-CAM `5V`, HX711 `VCC`, LCD `VCC` | Common supply rail |
| `GND` | ESP32-CAM `GND`, HX711 `GND`, LCD `GND` | Common ground (**must** be shared or data lines float) |
| `TX` | ESP32-CAM `U0R` (GPIO 3) | Programming + serial monitor input |
| `RX` | ESP32-CAM `U0T` (GPIO 1) | Programming + serial monitor output |

> **TX/RX is crossed**: FTDI `TX` → ESP32 `U0R`, FTDI `RX` → ESP32 `U0T`. Wiring TX→TX is the most common bring-up mistake — the upload will fail and the serial monitor will stay blank.

**HX711 load cell ADC → ESP32-CAM:**

| HX711 pin | ESP32-CAM pin |
|---|---|
| `VCC` | `5V` (via FTDI rail) |
| `GND` | `GND` (via FTDI rail) |
| `DT`  (data) | **`IO2`** |
| `SCK` (clock) | **`IO14`** |

**16×2 I²C LCD → ESP32-CAM:**

| LCD pin | ESP32-CAM pin |
|---|---|
| `VCC` | `5V` (via FTDI rail) |
| `GND` | `GND` (via FTDI rail) |
| `SDA` | **`IO13`** |
| `SCL` | **`IO15`** |

I²C address `0x27` is hard-coded in [main.cpp:40](ESPCAM_Hardware/src/main.cpp#L40); change it to `0x3F` if your backpack uses that address.

**Flashing-only jumper (remove for normal operation):**

| Pin | Connect to | When |
|---|---|---|
| `IO0` | `GND` | Only while flashing — bridge to GND, press `RESET`, upload, then remove and press `RESET` again. |

#### Power-supply caveats with this topology

Because everything draws from the FTDI's USB-fed `5V` rail, total current is capped at the ~500 mA the USB host port provides. The ESP32-CAM alone can spike to 250–500 mA during WiFi transmit + camera capture, so:

- Use a **USB 3.0 port** if possible (higher current limit).
- Add a **470 µF–1000 µF electrolytic capacitor** across `5V`/`GND` right at the ESP32-CAM pins to absorb WiFi current spikes — without this, the most common failure is the camera initializing fine but the photo upload returning `httpResponseCode = -1` or the board rebooting mid-capture.
- Confirm the FTDI's `VCC` jumper is on **5 V**, not 3.3 V (the LCD backlight will not drive properly at 3.3 V).
- For a deployed setup, prefer a dedicated 5 V / 1 A supply for the ESP32-CAM and use the FTDI **only for serial** (keeping the GND tied across both).

### Build configuration ([ESPCAM_Hardware/platformio.ini](ESPCAM_Hardware/platformio.ini))

```ini
[env:esp32cam]
platform = espressif32
board    = esp32cam
framework = arduino
monitor_speed = 115200
upload_speed  = 921600
board_build.partitions = huge_app.csv     ; needed; default partitions are too small
build_flags =
  -DBOARD_HAS_PSRAM
  -mfix-esp32-psram-cache-issue
lib_deps =
  esp32-camera
  WebServer
  HTTPClient
  mobizt/FirebaseClient@^1.4.10
  LiquidCrystal_I2C
  bogde/HX711@^0.7.5
```

`huge_app.csv` is required because the combined Firebase + Camera + WiFiClientSecure footprint will not fit into the default app partition.

---

## Deep dive: [ESPCAM_Hardware/src/main.cpp](ESPCAM_Hardware/src/main.cpp)

The firmware is a single-file Arduino sketch organized as **setup → loop → helpers**. Below is what each section does, why it is written that way, and the gotchas it works around.

### 1. Includes & globals ([main.cpp:1-89](ESPCAM_Hardware/src/main.cpp#L1-L89))

```cpp
#include <Arduino.h>
#include <WiFi.h>
#include <FirebaseClient.h>
#include <WiFiClientSecure.h>
#include "esp_camera.h"
#include <HTTPClient.h>
#include "esp_heap_caps.h"
#include <HX711.h>
#include <LiquidCrystal_I2C.h>
#include <Wire.h>
```

Three subsystems are pulled in: **camera + HTTP** (image capture and upload), **FirebaseClient** (auth + RTDB writes via `WiFiClientSecure`), and **HX711 + LCD + Wire** (sensors and display).

Credentials are split across two channels:
- WiFi SSID/password are compiled in as `#define`s.
- Firebase URL/API key/user/password are read via `getenv()` so they can be injected at build time from `ESPCAM_Hardware/.env.sample` rather than committed.

The Firebase stack is set up with a `DefaultNetwork`, a `WiFiClientSecure`, an `AsyncClient` wrapping that client, and an `AsyncResult` that the library writes into without callbacks (kept simple to avoid heap fragmentation):

```cpp
DefaultNetwork network;
UserAuth user_auth(API_KEY, USER_EMAIL, USER_PASSWORD);
FirebaseApp app;
WiFiClientSecure ssl_client;
AsyncClient aClient(ssl_client, getNetwork(network));
RealtimeDatabase Database;
AsyncResult aResult_no_callback;
```

The most important runtime constants are:

| Constant | Value | Purpose |
|---|---|---|
| `WEIGHT_THRESHOLD` | `20.0 g` | Minimum weight delta that triggers a Firebase write **and** a fresh photo. |
| `DEBOUNCE_TIME` | `1000 ms` | Per-update minimum gap; prevents flapping on noisy readings. |
| `FIREBASE_UPDATE_INTERVAL` | `5000 ms` | How often the Firebase event loop is serviced. |
| `CALIBRATION_FACTOR` | `-215.0` | **Must be calibrated for your specific load cell** (see [Calibration](#calibration--troubleshooting)). |

### 2. `setup()` ([main.cpp:91-189](ESPCAM_Hardware/src/main.cpp#L91-L189))

Boot proceeds in clearly delimited stages, each with an LCD message so a user without a serial monitor can see where it stopped:

1. **Memory snapshot** — `printMemoryInfo()` logs free heap / min-free-heap / PSRAM. Called repeatedly throughout the program because Firebase + camera leaks would otherwise be invisible.
2. **I²C + LCD init** — `Wire.begin(LCD_SDA, LCD_SCL)` on **GPIO 13 / 15**. The LCD object then prints `Connecting WiFi`.
3. **WiFi connect** — blocking loop until `WL_CONNECTED`. IP shown on LCD.
4. **Camera init** — calls `initCamera()` (described below). Failure does not abort; the firmware continues so weight reporting still works.
5. **Load cell init** — `initLoadCell()` sets the calibration factor and **tares** after a 2-second wait so the user can clear the platform.
6. **SSL relaxation** — `ssl_client.setInsecure()` skips certificate verification. This is a pragmatic choice for low-RAM devices; for production deployments, prefer pinning the Firebase root CA.
7. **Firebase init + auth** — `initializeApp(...)` plus the blocking `authHandler()`.
8. **Initial RTDB write** — `Database.set<float>(aClient, "/scale/weight", 0.0)` to seed the path so the web dashboard does not see `null`.

### 3. `loop()` ([main.cpp:191-247](ESPCAM_Hardware/src/main.cpp#L191-L247))

The loop is intentionally lightweight and event-driven on the load cell:

```cpp
void loop() {
  // (a) keep auth fresh & service Firebase async tasks every 5 s
  if (millis() - lastFirebaseUpdateTime >= FIREBASE_UPDATE_INTERVAL) {
    authHandler();
    Database.loop();
    lastFirebaseUpdateTime = millis();
  }

  // (b) read scale & redraw LCD on every iteration
  float newWeight = getWeight();
  updateLCD(newWeight);

  // (c) react only on significant, debounced change
  if (abs(newWeight - lastRecordedWeight) > WEIGHT_THRESHOLD &&
      millis() - lastWeightUpdateTime > DEBOUNCE_TIME) {

    currentWeight = newWeight;
    lastRecordedWeight = newWeight;
    lastWeightUpdateTime = millis();

    Database.set<float>(aClient, "/scale/weight", currentWeight);
    captureAndUploadPhoto();   // takes a fresh JPEG, POSTs to Vercel
  }
  delay(100);
}
```

Three things to note:

- **One photo per real change** — the threshold + debounce combination prevents a torrent of Gemini calls when the user is still placing the food.
- **Async-but-blocking RTDB writes** — `Database.set<float>(...)` returns a status; the firmware checks it and prints errors via `printError()`. The `Database.loop()` call inside the 5 s timer drains the async result queue.
- **No watchdog feeding** — the `delay(100)` plus `delay(10)` inside `authHandler()` keep the IDLE task alive so the task watchdog does not bite during long blocking operations.

### 4. Camera init ([main.cpp:312-347](ESPCAM_Hardware/src/main.cpp#L312-L347))

```cpp
config.frame_size   = FRAMESIZE_VGA;   // 640x480 — downgraded from SVGA
config.jpeg_quality = 15;              // higher number = more compression
config.fb_count     = 1;
```

The configuration is deliberately conservative to keep the working set inside the ESP32-CAM's heap:

- **VGA (640×480)** is enough for Gemini to identify food and is one step down from the AI-Thinker default of SVGA.
- **`jpeg_quality = 15`** is in the "noticeably compressed but small" range. The HTTP POST body is then a few tens of KB instead of hundreds.
- **`fb_count = 1`** — only one frame buffer; combined with `flushOldFrames()` this guarantees the JPEG sent to the server is freshly exposed.

### 5. `flushOldFrames()` + `captureAndUploadPhoto()` ([main.cpp:350-416](ESPCAM_Hardware/src/main.cpp#L350-L416))

The OV2640 keeps stale frames in its internal FIFO. Without flushing, the first JPEG after a long idle is the one captured **before** the user added the food. The firmware flushes three times before grabbing the real image:

```cpp
void flushOldFrames() {
  for (int i = 0; i < 3; ++i) {
    camera_fb_t* fb = esp_camera_fb_get();
    if (fb) esp_camera_fb_return(fb);
    delay(100);
  }
}
```

Then the upload is a textbook `HTTPClient` POST with the raw bytes and an explicit `Content-Type: image/jpeg`, which is exactly what the server checks for in [`/api/analyze-food-esp/route.ts`](app/api/analyze-food-esp/route.ts):

```cpp
HTTPClient http;
http.begin(UPLOAD_ENDPOINT);
http.addHeader("Content-Type", "image/jpeg");
int httpResponseCode = http.POST(fb->buf, fb->len);
// ...
http.end();
esp_camera_fb_return(fb);   // CRITICAL — without this the next capture starves
```

The `esp_camera_fb_return()` call **must** run on every code path; the buffer pool is tiny and missing returns will hang the camera within a few iterations.

`printMemoryInfo()` is called before/during/after the upload — useful when chasing leaks in the FirebaseClient + WiFiClientSecure stack, which historically have been heap-hungry.

### 6. Load cell helpers ([main.cpp:257-298](ESPCAM_Hardware/src/main.cpp#L257-L298))

```cpp
void initLoadCell() {
  scale.begin(LOADCELL_DOUT_PIN, LOADCELL_SCK_PIN);
  delay(1000);
  scale.set_scale(CALIBRATION_FACTOR);
  delay(2000);
  scale.tare();
}

float getWeight() {
  if (scale.is_ready()) {
    float weight = scale.get_units(5);   // average 5 reads for stability
    if (weight < 0) weight = 0.0;        // clamp small negative drift
    return weight;
  }
  return -1.0;
}
```

`get_units(5)` averages five raw 24-bit reads, which trades ~0.5 s of latency for a much smoother number on the LCD and in Firebase. Negative readings (caused by drift below the tare zero) are clamped to 0 so the UI never shows nonsense.

### 7. Firebase auth + result printing ([main.cpp:419-448](ESPCAM_Hardware/src/main.cpp#L419-L448))

`authHandler()` is intentionally blocking with a 60-second timeout. When `app.ready()` returns false past the timeout, it gives up rather than spinning forever — the rest of the firmware (LCD, scale, photo upload) keeps working even if RTDB writes fail.

`printResult()` and `printError()` are passed the same `AsyncResult` object the library writes into and produce structured `Event/Debug/Error` lines on the serial port. These are the primary debugging signal during bring-up.

### 8. Things to know before modifying

- **PSRAM is assumed.** The frame buffer lives in PSRAM. If you flash this onto a non-PSRAM ESP32-CAM clone, drop `frame_size` to `FRAMESIZE_QVGA` and lower `jpeg_quality` (higher number) or it will crash on `esp_camera_init`.
- **GPIO 2 / 14** also fight with the on-board flash LED and SD card. If you re-enable the LED, remap the HX711 pins.
- **`getenv()` works only because PlatformIO injects them**; if you build with the Arduino IDE you will need to either hard-code the secrets or use `build_flags = -DAPI_KEY=\"…\"` and read the macro instead.
- **The HTTPS upload uses default-trusted client (no pinning).** Acceptable for hobby use; revisit for production.

---

## Firebase Realtime Database schema

```jsonc
{
  "scale": {
    "weight": 142.7              // float, grams — written by ESP32
  },
  "food": {
    "food": "Red Apple",
    "nutritional_facts_per_gram": {
      "calories": 0.475,
      "carbohydrates": { "total": 0.125, "sugars": 0.095, "dietary_fiber": 0.02 },
      "protein": 0.0025,
      "fat": 0.0015,
      "vitamin_c": "0.07% RDI",
      "potassium_mg": 0.975,
      "water_content": "85%"
    },
    "timestamp": 1757000000000   // ms since epoch — used by the 30-min freshness check
  }
}
```

The exact schema is enforced by the prompt sent to Gemini in both API routes. The web client multiplies every numeric field by the live `scale.weight` before display.

---

## Setup & installation

### 1. Web app

```bash
cp .env.sample .env.local
# Fill NEXT_PUBLIC_FIREBASE_*, GOOGLE_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
pnpm install
pnpm dev
```

Required env vars (see [.env.sample](.env.sample)):

- `NEXT_PUBLIC_FIREBASE_*` — standard Firebase web SDK config + `DATABASE_URL`.
- `GOOGLE_API_KEY` — Google AI Studio key with Gemini access.
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` — for the photo mirror; remove the Telegram block in the API routes if you don't want this.

Deploy: the firmware POSTs to `https://nutrients-ai-xd.vercel.app/api/analyze-food-esp` ([main.cpp:22](ESPCAM_Hardware/src/main.cpp#L22)) — change the `UPLOAD_ENDPOINT` define if you host elsewhere.

### 2. Firmware

```bash
cd ESPCAM_Hardware
cp .env.sample .env             # fill DATABASE_URL, API_KEY, USER_EMAIL, USER_PASSWORD
# open in VS Code with the PlatformIO extension
# select env:esp32cam, then Build → Upload
```

Make sure the `WIFI_SSID` / `WIFI_PASSWORD` macros in [main.cpp:13-14](ESPCAM_Hardware/src/main.cpp#L13-L14) are set for your network before flashing.

Flashing notes for the AI-Thinker board:

1. Connect FTDI: TX↔U0R, RX↔U0T, 5V↔5V, GND↔GND.
2. Bridge **GPIO 0 → GND** to enter bootloader, press RESET.
3. After upload, remove the GPIO 0 jumper and press RESET again to run.

---

## Calibration & troubleshooting

### Calibrating the load cell

`CALIBRATION_FACTOR = -215.0` is **not** universal. To find yours:

1. Set `CALIBRATION_FACTOR` to `1.0` and re-flash.
2. Open the serial monitor at 115200 baud, tare with no weight.
3. Place a known mass (e.g. 500 g).
4. Read the raw value; **calibration_factor = raw_reading / known_grams**.
5. Update the define and re-flash.

### Common issues

| Symptom | Likely cause |
|---|---|
| Camera init `0x20001` | Brown-out under WiFi load — use a real 5 V/1 A supply, not USB pass-through. |
| `HX711 not found` printed every loop | Swap DT/SCK; check wiring; HX711 needs 4.7–5 V on VCC. |
| LCD prints garbage | Wrong I²C address — try `0x3F`, run an I²C scanner sketch. |
| RTDB writes silently fail | Check the four `getenv()` vars are actually being injected; the firmware will run but `app.ready()` stays false. |
| Photo always shows the old food | `flushOldFrames()` not running, or you re-introduced `fb_count = 2` — keep it at 1. |
| Vercel returns 415 | The ESP32 must send `Content-Type: image/jpeg` exactly; check `addHeader` line. |

---

## License

No license file is currently included — treat as "all rights reserved" until the author adds one.
