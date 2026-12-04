# Datum

Datum measures a small physical part with a phone and exports a model at true scale for a Creality Ender 3 V2 (220 × 220 × 250 mm bed, 0.4 mm nozzle). It is a static site: the camera, the photos, the calibration, and the mesh never leave the phone.

## What it does

1. **Print a scale sheet** at 100%. Four 30 mm markers and a 50 mm bar. Measure that bar with a real ruler and type the length you got. A printer that outputs 49.6 mm is corrected from then on.
2. **Shoot the part** on the sheet. One top-down photo is enough to measure. Low, mid, and high rings are there for an external reconstruction app.
3. **Measure in millimeters and inches.** Tap two points. The app straightens the photo from the markers and reports the distance with an estimated uncertainty.
4. **Build a simple printable solid** by tracing a flat outline and setting a height, including a hole. Or **import** an STL, OBJ, or GLB from RealityScan, Polycam, KIRI, or Meshroom and scale it from a known distance.
5. **Check the bed** and export STL (millimeters, Z up, for Cura), OBJ, or GLB.

Parts stay in IndexedDB on the device.

## Reconstruction approach

Dense photogrammetry does not run reliably in a phone browser, and WebXR depth is not available in iPhone Safari. Datum does not pretend to. The path that actually closes is:

- **Plane measurement.** Marker corners give a homography into millimeters. A top-down distance on the paper is the accurate one.
- **2.5D parts.** A traced outline plus a height becomes a watertight STL. That covers plates, spacers, gaskets, and simple brackets.
- **External mesh, scaled here.** Capture the orbit, download the photo set, reconstruct it in a free app, then import the mesh and lock the scale with a known edge (a marker is 30 mm, a bank card is 85.60 mm).

## Expected accuracy

On a sheet whose 50 mm bar has been checked, a careful tap near the middle of the frame, on a feature that sits on the paper, is typically within about **±0.5–1 mm**. The readout shows a wider estimate when the print was not checked, when the tap was made zoomed out, or when the calibration method is only a single known length (that path does not remove perspective).

Raised features shift outward. A 30 mm tall part, shot from 300 mm up, reads about 10% wide at the top until you enter the camera height and the feature height.

Phone lenses stretch the corners of the frame. Keep the part near the center.

## Run it locally

```bash
npm install
npm test
npm run dev
```

The dev server is http://127.0.0.1:3847/datum/ . The `/datum/` prefix matches the GitHub Pages project site. The camera needs HTTPS (or localhost).

```bash
npm run build
npm run preview
```

## Deploy

### GitHub Pages

The live site is [https://mindflaresi.github.io/datum/](https://mindflaresi.github.io/datum/) from the `mindflaresi/datum` repository. Vite’s `base` is `/datum/`, so scripts, styles, the favicon, and the web manifest are requested under that subpath.

`.github/workflows/pages.yml` runs the tests, builds, checks that `dist` contains `/datum/` asset URLs, and deploys the `dist` folder with GitHub Actions. In the repository settings, set Pages → Build and deployment → Source to **GitHub Actions**. The workflow uploads `dist` as the site root. GitHub mounts that root at `/datum/` for this project repository, so do not nest another `datum/` folder inside `dist`.

### Vercel

Import the repository. Framework preset **Vite**. Build command `npm run build`, output directory `dist`. No environment variables.

## Phone steps

1. Open the site in Safari or Chrome. Add it to the home screen if you want; the camera still needs a normal browser tab on older iOS versions.
2. Jobs → New part, or open the sample bracket to try the tools with no camera.
3. Sheet → Print sheet. Scale 100%, fit-to-page off. Measure the 50 mm bar and save the number.
4. Put the part inside the corner ticks. Shoot → Start camera, or Full-resolution photo (better on iPhone, where the live preview is often only 720p or 1080p).
5. Measure → Find markers. Pinch in, then tap two points. Drag the dots to tighten the uncertainty.
6. For a flat replacement, Trace → set the height → Build STL. For a scanned mesh, Model → Import mesh, pick millimeters / meters / inches from the size that matches the real object, then Set scale from a known distance.
7. Orient for bed if it does not sit inside 220 × 220 × 250 mm. Export STL. In Cura the units are millimeters and Z is up.

A bank card is 85.60 × 53.98 mm. A US quarter is 24.26 mm across. Those presets are on the known-length control.

## Tests

`npm test` covers homography, marker detection on a synthetic keystone photo (a 60 mm edge comes back within 0.8 mm), uncertainty, parallax, watertight extrusion volume, STL and OBJ round-trips, and bed orientation for the Ender 3 V2.

## Screens

Jobs, the printable sheet, guided capture, a straightened measurement, and the bed view:

![Jobs](docs/screenshots/jobs.png)
![Scale sheet](docs/screenshots/sheet.png)
![Capture](docs/screenshots/capture.png)
![Measure](docs/screenshots/measure.png)
![Model](docs/screenshots/model.png)

## Stack

Vite, React, TypeScript, Tailwind. three.js for the bed view. No account, no server, no analytics.
