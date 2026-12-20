# Oku

**Put furniture and appliances into your room at their real size, using AR on your phone.**

Open <https://senseiissei.github.io/oku/> on your phone, pick a product and tap **View in your room**. The object is placed on your floor (or on a wall), stays where you put it while you walk around it, and cannot be pinched to a wrong size.

*Oku (置く) is Japanese for "to put down, to place".*

## What it does

- **Catalog** of everyday furniture and appliances with real dimensions (sofa, bed 140 × 200, 65" TV, fridge, bookcase ...).
- **Your own dimensions:** type in width, depth and height from any shop page and get a box or cylinder of exactly that size in your room. The quickest way to answer "does it fit?".
- **Your own 3D model:** load any `.glb` file, enter one real measurement (for example a height of 80 cm), and Oku scales the model to exactly that size before it goes into AR.
- Floor and wall placement, size labels in the 3D preview, works offline after the first visit, installable to the home screen.

## Install

No app store needed.

| Phone | How |
|---|---|
| iPhone / iPad | Open the link in Safari, tap **Share → Add to Home Screen**. AR uses Apple's AR Quick Look. |
| Android | Open the link in Chrome, tap **Install app** (or menu → *Add to Home screen*). AR uses WebXR, with Google Scene Viewer as fallback. Needs a phone with ARCore. |

## How real size is guaranteed

glTF models are defined in meters. Oku never lets the AR viewer scale them:

- iOS: the generated USDZ is opened with `allowsContentScaling=0`.
- Android: WebXR and Scene Viewer run with fixed scale (`resizable=false`).
- Catalog models are generated from their dimensions in centimeters (`tools/build-models.mjs`), so the file and the label can never disagree.
- Uploaded models are measured once, then the scale factor is baked into the GLB itself (`bakeScale` in `glb.js`), so every viewer sees the corrected size.

## Lean by design

- Plain HTML, CSS and JavaScript. No framework, no build step for the app.
- The catalog page loads about 15 KB. The 3D engine ([`<model-viewer>`](https://modelviewer.dev), ~290 KB gzipped, vendored) is only loaded when you open a product, and the viewer is torn down again when you close it.
- Catalog models are 1.5 to 11 KB each, thumbnails are small SVGs.

## Develop

```sh
node tools/build-models.mjs   # regenerate models/, thumbs/ and catalog.json
node tools/make-icons.mjs     # regenerate icons/
python -m http.server 8765    # then open http://localhost:8765
```

AR needs HTTPS and a real phone, so test AR on the GitHub Pages URL. To add a product, add an entry with its parts in `tools/build-models.mjs` and run the script.

When you change files, bump `VERSION` in `sw.js` so installed apps pick up the update.

## Roadmap

- **Measure from a photo (Roboflow):** take a photo of a piece of furniture next to a sheet of A4 paper or a bank card. A Roboflow object detection model finds both, the known size of the reference gives the scale, and Oku fills in the dimensions and shows the box in AR.
- **Recognize a product (Roboflow):** point the camera at a product or a shop photo, a classification model picks the category and opens the closest catalog item.
- Share links for custom sizes, more catalog items, real textures.

## Deutsch

Oku stellt Möbel und Geräte per AR in echter Größe in deinen Raum. Link auf dem Handy öffnen, Produkt wählen, **In deinem Raum ansehen** tippen. Eigene Maße aus jedem Shop eintippen oder ein eigenes `.glb`-Modell laden, das auf eine echte Maßangabe skaliert wird. Installieren: iPhone über Safari → Teilen → Zum Home-Bildschirm, Android über Chrome → App installieren.

## License

MIT. `vendor/model-viewer.min.js` is © Google LLC under the Apache License 2.0 (`vendor/model-viewer.LICENSE`).
