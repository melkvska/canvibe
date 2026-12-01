# CanVibe: flavor-first energy drink finder

CanVibe is a single page web app for finding an energy drink by how it tastes. You can filter 15 original flavor profiles, spin a live 3D aluminum can, take a 3-step "Vibe Match" quiz, and open a search for similar drinks on Ukrainian retailers.

It is an independent, educational fan project. All drink names, labels and logos are original and fictional. It is not affiliated with any beverage brand.

- **Live site:** https://canvibe-seven.vercel.app
- **Repository:** `https://github.com/<your-account>/canvibe` *(add after pushing)*

## Features

| Area | What it does |
|---|---|
| SPA routing | Hash router with 4 views: `#home`, `#catalog` (with deep links like `#catalog/mango-mayhem`), `#about`, `#contact`. Title and meta description update per view. |
| 3D can | Three.js scene with studio reflections (PMREM + RoomEnvironment), tilted pose, idle spin, sine levitation, OrbitControls drag with damping, auto-rotate that resumes 2 s after release, condensation droplets, procedural Canvas labels and a color-matched backlight. |
| Filtering | Flavor profile, sugar, carbonation and caffeine filters, live search (debounced), 6 sort orders, result counter announced to screen readers. |
| Vibe Match quiz | Accessible modal (focus trap, Esc to close, focus restore). It scores every drink and filters the catalog to the best 4. |
| Where to buy | Rozetka, Silpo and Maudau search links plus an estimated UAH price range from `data.json`. |
| Form | Name, email, Ukrainian phone with a `+380 (XX) XXX-XX-XX` mask, category and message. Every field is checked with RegEx in real time. |
| Theme | Dark/light mode with Tailwind `dark:` classes. The choice is saved in `localStorage`, and the system setting is used on the first visit. |
| SEO and sharing | Meta description, canonical, Open Graph, Twitter Card, JSON-LD, `robots.txt`, `sitemap.xml`, `404.html`. |

## Tech stack

- HTML5 (semantic, W3C-valid)
- Tailwind CSS 3, compiled to `css/tailwind.css` from `tailwind.config.js` + `src/input.css`
- Vanilla JavaScript (ES modules), with no frameworks
- Three.js 0.160 (jsDelivr CDN, via an import map), Swiper 11 and Lucide icons (CDN)
- GitHub Actions + Vercel for CI/CD

## Project structure

```
canvibe/
├── index.html              # All 4 views, SEO/OG tags, inline SVG logo and badges
├── 404.html                # Not-found page for Vercel
├── data.json               # 15 drink profiles + retailer URL templates (mock data)
├── js/
│   ├── app.js              # Router, store, fetch, filters, quiz, theme, form validation
│   └── can3d.js            # Three.js stage, can geometry, labels, droplets, controls
├── src/input.css           # Tailwind entry + a few custom styles
├── css/tailwind.css        # Compiled, minified CSS (commit it after each build)
├── tailwind.config.js      # Design system: colors, fonts, dark mode
├── assets/
│   ├── hero-firefly-*.webp # Home hero background (Adobe Firefly), 768 / 1376 px
│   ├── shelf-firefly-*.webp# Flavor Finder banner (Adobe Firefly), 720 / 1440 px
│   └── og-image.png        # 1200×630 social preview built from the hero image
├── robots.txt, sitemap.xml # Search engine files
├── vercel.json             # Security and cache headers
├── PROMPTS.md              # AI image prompts (Midjourney / Adobe Firefly)
└── .github/workflows/deploy.yml  # CI: validate → deploy to Vercel
```

## Run locally

`fetch('data.json')` does not work from `file://`, so use any local web server:

- **VS Code:** right-click `index.html` → *Open with Live Server*.
- **Terminal:** `npx serve .` or `python3 -m http.server 5173`, then open `http://localhost:5173`.

### Rebuild the CSS after changing classes

```bash
npm install          # once, installs Tailwind CLI
npm run build:css    # one-off build
npm run watch:css    # rebuild on every save while developing
```

## Deploy (GitHub Actions → Vercel)

1. Push the project to a GitHub repository (branch `main`). This project lives at https://github.com/melkvska/canvibe.
2. In Vercel, import the repository (Framework preset: Other). Vercel's Git integration then deploys every push to `main` and makes a preview for every pull request. This is how the live site is deployed.
3. GitHub Actions runs the checks (HTML, CSS, JSON, JS) on every push and pull request. Its deploy job runs only if you add `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` under **Settings → Secrets and variables → Actions**; otherwise it skips with a warning. Use one deploy method, not both.
4. A failing check shows up as a red ✗ on the commit in GitHub.
5. The live site is https://canvibe-seven.vercel.app. If the domain changes, update it in `index.html`, `robots.txt` and `sitemap.xml`.

### Analytics

Analytics are off by default and never load on `localhost`. In `index.html`, set `window.CANVIBE_ANALYTICS = { vercel: true }` after you enable Web Analytics in the Vercel dashboard. For Google Analytics 4, set `gaId` to your `G-…` Measurement ID.

## Error handling and fallbacks

| Situation | What the user sees |
|---|---|
| `data.json` fails or times out (10 s) | An error card with a **Try again** button. Reloads automatically when the connection returns. |
| Three.js CDN unreachable | A static SVG can and a short note. Everything else keeps working. |
| No hardware graphics acceleration | A static SVG poster instead of a CPU-heavy software-rendered 3D scene. |
| Swiper CDN unreachable | The carousel becomes a native swipeable scroll row. |
| Lucide CDN unreachable | Icons are hidden. Every control still has a text label or `aria-label`. |
| Offline / back online | A toast message. |

## Accessibility

- Skip link, one `h1` per view, logical heading order, `lang`, labels for every form field, `aria-live` messages for validation and result counts
- Visible `:focus-visible` outline, full keyboard use (quiz modal traps focus and restores it on close)
- Brand colors are adjusted in JavaScript (`readableOn()`) so badge text reaches at least 4.8:1 contrast in both themes
- 24×24 px touch targets for the carousel dots, `prefers-reduced-motion` respected

## Privacy and security

- There is no backend and there are no secret keys in the client code. The Vercel token lives only in GitHub Secrets.
- The contact form validates but **does not send or store name, email or phone**. Only the anonymous flavor idea (category, name, time) is kept in `localStorage` for the demo.
- Data from `data.json` is escaped before it is inserted into HTML, and the form has a honeypot field against simple bots.
- External links use `rel="noopener noreferrer"`. `vercel.json` adds `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and `Permissions-Policy` headers.
- A real submission backend would also need server-side validation, rate limiting and a privacy policy.

## License and credits

Code: MIT. Third-party libraries: [Three.js](https://threejs.org) (MIT), [Swiper](https://swiperjs.com) (MIT), [Lucide](https://lucide.dev) (ISC), [Tailwind CSS](https://tailwindcss.com) (MIT). Fonts: Anton and Inter (SIL Open Font License, Google Fonts).

Images: the Home hero background, the Flavor Finder banner and the social preview were generated with Adobe Firefly from prompts #1 and #2 in [PROMPTS.md](PROMPTS.md). The other banners are SVG drawn in code.
