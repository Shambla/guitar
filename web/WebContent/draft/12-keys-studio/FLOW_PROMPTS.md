# Google Flow + Nano Banana 3 Prompt Pack

Use these prompts inside **Google Flow** (`https://labs.google/fx/tools/flow`) with **Nano Banana 3** to generate 4K multi-plane layers and native transparent RGBA cutouts for the **12 Keys Interactive Guitar Studio**.

Drop the exported PNGs into `assets/flow/` using the exact filenames below — the web app detects them automatically and lets you fine-tune alignment inside **Flow Assets & Calibration**.

---

## 1. Neon Studio 4K Backdrop (`assets/flow/neon-stage-bg.png`)
- **Format:** 16:9 opaque PNG (4K / 2K)
- **Layer Role:** `z-scene` (background stage with subtle 2.5D parallax)

> **Prompt:**
> Ultra-clean 4K dark midnight synthwave recording studio backdrop, deep obsidian indigo atmosphere with subtle horizontal electric-blue and magenta-violet neon light beams along the lower third, soft out-of-focus studio bokeh in the far corners, wide calm dark empty center negative space with smooth gradient falloff for high-contrast UI readability, cinematic studio lighting, no text, no letters, no numbers, no guitar, no logos.

---

## 2. Transparent Neon Electric Guitar Neck (`assets/flow/neon-neck-layer.png`)
- **Format:** 16:9 or wide landscape **Transparent PNG** (use Flow's native transparent background or click-to-edit layer extraction)
- **Layer Role:** `z-mid` (locked directly behind the interactive clickable fretboard overlay)

> **Prompt:**
> Straight-on orthographic flat-lay close-up of a sleek modern electric guitar headstock on the far left flowing horizontally into a dark satin ebony 12-fret guitar neck extending straight to the right edge, crisp electric cyan-blue and subtle magenta neon rim-lighting tracing the outer contour of the headstock and neck binding, minimalist dark fretboard wood with faint metallic fret wire sheen, isolated cleanly on a pure transparent background, zero perspective distortion, perfectly horizontal, no text, no note letters, no numbers, no dots, no hands.

---

## 3. Near-Lens Studio Foreground Frame (`assets/flow/neon-foreground-frame.png`)
- **Format:** 16:9 **Transparent PNG**
- **Layer Role:** `z-near` (outer-edge 2.5D pointer-parallax framing layer)

> **Prompt:**
> Shallow depth-of-field foreground framing elements along the extreme bottom-left and top-right corners only: soft glowing braided guitar cable curve and warm out-of-focus studio tube-amp corner edge with subtle blue and amber light bokeh, 85% completely empty pure transparent center so nothing blocks the middle of the frame, isolated cleanly on transparent background, no text, no logos.

---

## 4. Transparent Warm Wood Guitar Neck (`assets/flow/wood-neck-layer.png`)
- **Format:** 16:9 or wide landscape **Transparent PNG**
- **Layer Role:** Print-Friendly / Wood mode fretboard layer

> **Prompt:**
> Straight-on orthographic flat-lay close-up of a handcrafted acoustic-electric guitar maple headstock on the far left flowing horizontally into a warm satin rosewood 12-fret fingerboard extending straight to the right edge, soft natural luthier daylight studio lighting, subtle natural wood grain and clean silver fret sheen, isolated cleanly on a pure transparent background, perfectly horizontal with zero perspective tilt, no text, no note letters, no numbers, no hands.

---

## How to Export & Wire In
1. In **Google Flow**, generate each asset with **Nano Banana 3**.
2. For layers 2, 3, and 4, use Flow's **transparent background** / **Extract Layer** option and export as **Transparent PNG**.
3. Save them into `C:\Users\Kappa\.gemini\antigravity\scratch\12-keys-guitar-studio\assets\flow\` with the exact filenames above (or drag-and-drop them directly into the app's **Flow Assets** dialog for instant live preview & fret alignment!).
