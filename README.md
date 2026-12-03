# Jeril Joy Joseph · Portfolio V2

A portfolio you drive. Steer a little AI rover around a floating island in the clouds: Kerala at golden hour, with backwaters, coconut palms, paddy fields and a waterfall spilling off the edge. Each landmark holds a section of the profile:

| Landmark | Section |
| --- | --- |
| Name spelled in gold and white blocks on a laterite plaza (drive through them) | Hero |
| Pavilion with a tiled Kerala roof | About |
| Skyline avenue, one building per company | Work |
| Rocket launchpad (it launches when you arrive) | Projects |
| Server farm with blinking racks | Skills |
| Garden of floating badges | Certifications |
| Trophy podium | Honors |
| Campus with a clock tower | Education and student leadership |
| Workshop with a giant circuit board | Internships |
| Amphitheater with flags | Community |
| Radio mast and an India Post letter box | Contact |

More to find:

- **A playground.** East of the plaza, a jump ramp with a clear runway to the shore (hold Shift for big air) and a cone slalom. West of it, a bowling lane: shove the giant ball and the pins scatter, get counted (strike!) and re-rack themselves.
- **Feel.** The rover has springy suspension, leans into corners, noses down in the air and lands with a thump, a camera shake and a ring of dust. Skids, hard braking and landings leave tyre marks that fade.
- **Sound** made in code with the Web Audio API: an engine that revs with speed, tyre squeal, gravel rumble, clattering pins, the horn, backwater waves, and crickets at night. Toggle with the button or the M key.
- **Autopilot tour** drives the whole island on its own and parks at every stop. Steer at any time to take over.
- **Night mode** turns on lit windows, pools of lamplight, headlights and fireflies. It switches on automatically between 7 pm and 6 am in the visitor's time zone. Toggle with the button or the N key.
- Data packets travel the roads like network traffic, helper robots hop away when you honk (H), a houseboat drifts on the pond, and birds fly overhead. Lamps, windows and the rover's light bar glow (bloom) after dark.
- **Classic view** is a plain, printable résumé of the same content. It is also what search engines, screen readers and visitors without WebGL see.

All content comes from Jeril's LinkedIn profile and lives in one file, `src/content.js`.

## How it is built

No framework, no dependencies, no build step. The 3D engine is plain JavaScript on WebGL2:

- flat-shaded geometry generated in code (no model files to download): chamfered boxes, lathed pins and cones
- physically based lighting with ACES tone mapping, soft shadow maps, glossy glass and paint, reflective rippling water, and wind in the leaves
- a post-processing pass on desktop: 4× multisampling and bloom from glowing surfaces and sun glints; see-through dust, smoke and tyre marks
- arcade vehicle physics with jumps and suspension, tipping props that knock each other over, knock-over blocks, a road graph with an autopilot
- real-time physics on slow phones too (long frames get more physics steps), and a quality step-down (lower resolution, then no bloom) on slow computers

```
index.html              page shell, intro, HUD, classic résumé (generated)
styles.css              UI theme
src/content.js          all profile content (edit this)
src/main.js             game loop, camera, day and night
src/engine/             math, geometry builders, renderer and shaders
src/world/              island builder, rover, name blocks, playground props, tyre marks, ambient life, palette
src/ui/                 input, autopilot, HUD, sound, HTML templates
scripts/render-classic.mjs   writes the classic résumé into index.html
```

## Run locally

Any static file server works (ES modules need http, not file://):

```bash
npm start            # python3 -m http.server 8080
# open http://localhost:8080
```

Handy URL flags: `?night` or `?day` force a time of day; `?bloom` or `?nobloom` force the glow pass on or off; `?debug` exposes `window.__island` in the console.

## Edit the content

1. Edit `src/content.js`. Each experience entry has a `district` (`work`, `community`, `campus` or `internships`) that decides where it appears on the island. `work` entries become buildings on the skyline.
2. Run `npm run render` to refresh the classic résumé inside `index.html`.

## Deploy

It is a static site, so any static host works.

**GitHub Pages:** repository Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`.

**Google Cloud Run** (where jeriljoyjoseph.com is hosted today):

```bash
gcloud run deploy portfolio --source . --region asia-south1 --allow-unauthenticated
```

The included `Dockerfile` serves the files with nginx on port 8080.

**Netlify or Vercel:** import the repo; no build command; publish directory is the root.
