# CanVibe: AI Artwork Prompts

Prompts for generating hero, banner and social artwork for CanVibe in **Midjourney** (v6+) or **Adobe Firefly** (Image 3+).

**Brand guardrails (use with every prompt)**

- Use only the original CanVibe identity: the rounded can mark with a "V" energy wave, and the colors volt green `#c6ff3d`, aqua `#00e5ff`, berry pink `#ff4f8b` and ink `#0b0b14`.
- Never ask for real brand names, logos, claw marks or recognizable can designs. Add `no logos, no brand names, no text` (Midjourney: `--no logo, text, watermark, brand`).
- Cans are a **tall 0.5 L aluminum can** (about 66 mm × 168 mm) with brushed-metal rims and a pull-tab.
- Export at 2× the final size and compress to WebP/AVIF before committing.

## Generated so far

| # | Image | Status | Files |
|---|---|---|---|
| 1 | Home hero background | Generated in **Adobe Firefly** with the Firefly prompt below (1376 × 768 PNG) | `assets/hero-firefly-768.webp`, `assets/hero-firefly-1376.webp` |
| 2 | Flavor Finder banner | Generated in **Adobe Firefly** with the Firefly prompt below (1968 × 544 PNG) | `assets/shelf-firefly-720.webp`, `assets/shelf-firefly-1440.webp` |
| 3 | About and Flavor Science banner | Not generated: the free Firefly credits ran out. The site keeps the SVG drawn in code | — |
| 4 | Suggest a Flavor illustration | Not generated, same reason. The site keeps the SVG drawn in code | — |
| 5 | Open Graph card | Built from image #1: the photo with the headline and logo added in code, so no AI lettering | `assets/og-image.png` |

Processing: the PNG files were compressed to WebP (quality 72–80, two widths each) and served with `srcset`. The hero photo is mirrored in CSS so its can sits behind the headline instead of next to the live 3D can, and a gradient scrim keeps the text over it at 4.9:1 contrast or better. Keep the original PNG files: they carry Adobe Content Credentials, which the WebP conversion drops.

---

## 1. Home hero background (1920 × 1080)

**Midjourney**
```
cinematic studio product shot, a single tall 500ml aluminum energy drink can floating at a 12 degree tilt above a glossy black acrylic floor, cold condensation droplets on the metal, soft volt green and aqua rim lights, faint pink haze in the background, generous negative space on the left for headline text, ultra-sharp, octane render, 85mm lens, shallow depth of field --ar 16:9 --style raw --v 6 --no logo, text, watermark, brand
```

**Adobe Firefly**
```
Photorealistic studio product photo of one tall unbranded aluminum energy drink can floating slightly tilted over a reflective black floor. Cold water droplets on the can. Neon lime green and cyan rim lighting, soft pink haze. Empty dark space on the left side for text. No logos or text.
Settings: Content type Photo · Aspect 16:9 · Lighting "Studio light" · Effects "Hyper realistic"
```

## 2. Flavor Finder banner (1440 × 400)

**Midjourney**
```
wide panoramic digital shelf of fifteen tall unbranded aluminum cans in vivid gradients (mango orange, watermelon pink, violet, lime, coffee brown, icy white), arranged on a floating glass shelf with neon underglow, futuristic convenience store aesthetic, dark background, crisp reflections --ar 18:5 --style raw --v 6 --no logo, text, letters, brand
```

**Adobe Firefly**
```
Panoramic floating glass shelf holding a row of colorful unbranded aluminum drink cans with gradient finishes, neon underglow, dark futuristic store, crisp reflections, no text or logos.
Settings: Content type Art · Aspect Widescreen · Style "Neon" + "Product photo"
```

## 3. About and Flavor Science banner (1440 × 360)

**Midjourney**
```
macro photography of fruit flavor science: sliced mango, lime wheel, blackberries and a vanilla pod suspended in sparkling water with rising bubbles, split lighting in lime green and aqua, dark background, high-speed splash photography, clean scientific mood --ar 4:1 --v 6 --no text, logo
```

**Adobe Firefly**
```
High-speed splash photo of mango slices, lime wheel, blackberries and a vanilla pod falling into sparkling water with bubbles, lime and cyan lighting, dark background, scientific and clean.
Settings: Content type Photo · Aspect 4:1 (crop from 16:9) · Effects "Bokeh"
```

## 4. Suggest a Flavor illustration (960 × 520)

**Midjourney**
```
playful 3D clay illustration of three chubby aluminum cans brainstorming a new flavor, thought bubble filled with floating fruits (cherry, kiwi, peach, coffee bean), pastel volt green, aqua and pink palette, soft studio lighting, rounded shapes, isometric, friendly mascot style --ar 24:13 --stylize 250 --v 6 --no text, logo, brand
```

**Adobe Firefly**
```
Cute 3D clay-style illustration of three rounded drink cans with a thought bubble of floating fruits, pastel lime green, cyan and pink colors, soft lighting, friendly and playful, no text.
Settings: Content type Art · Style "3D" + "Clay"
```

## 5. Open Graph / social card (1200 × 630)

Save as `assets/og-image.png` (referenced by `og:image` and `twitter:image`).

**Midjourney**
```
bold social media card background, one tall glossy aluminum can tilted to the right on the right third of the frame, aqua backlight glow, condensation droplets, dark ink-navy background with subtle lime and pink light streaks, left two thirds empty for headline overlay --ar 40:21 --style raw --v 6 --no text, logo, brand
```

**Adobe Firefly**
```
Dark navy background with lime and pink light streaks. One shiny unbranded aluminum can tilted on the right with cyan backlight and water droplets. Left side left empty for text. No logos or text.
Settings: Content type Photo · Aspect 16:9 (crop to 1200×630)
```

Add the headline "FIND YOUR FLAVOR VIBE" in Anton and the CanVibe mark afterwards in Figma or Photoshop, so the AI never generates lettering.

## 6. Label texture moodboard (optional)

Use these as references for new label palettes. They feed the procedural label generator in `js/can3d.js`, which builds labels from the `colors` block in `data.json`.

```
flat vector packaging pattern, flowing wave ribbons and chevron V shapes, {PRIMARY} base with {SECONDARY} and {ACCENT} highlights, energetic, seamless horizontal repeat, print-ready --tile --ar 3:2 --v 6 --no text, logo
```

Replace `{PRIMARY}`, `{SECONDARY}` and `{ACCENT}` with a drink's hex colors, for example `#1e9bd7`, `#ffb703` and `#fb5607` for *Mango Mayhem*.

---

### Usage and licensing notes

- Check the current terms of your Midjourney plan or Adobe Firefly license before commercial use. Firefly output is trained on licensed content and is generally safer for commercial projects.
- Keep the prompt and seed for each final image in this file so assets can be regenerated.
- Run every image through a reverse-image search before publishing to make sure it doesn't resemble an existing trademarked can design.
