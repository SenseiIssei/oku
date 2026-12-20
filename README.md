# Oku

**Put furniture and appliances into your room at their real size, using AR on your phone.**

Open <https://senseiissei.github.io/oku/> on your phone, pick a product and tap **View in your room**. The object is placed on your floor (or on a wall), stays where you put it while you walk around it, and cannot be pinched to a wrong size.

*Oku (置く) is Japanese for "to put down, to place".*

## What it does

- **Catalog** of everyday furniture and appliances with real dimensions (sofa, bed 140 × 200, 65" TV, fridge, bookcase ...).
- **Your own dimensions:** type in width, depth and height from any shop page and get a box or cylinder of exactly that size in your room. The quickest way to answer "does it fit?".
- **Your own 3D model:** load any `.glb` file, enter one real measurement (for example a height of 80 cm), and Oku scales the model to exactly that size before it goes into AR.
- **Recognize (Roboflow):** take a photo of a piece of furniture. A Roboflow workflow finds sofas, chairs, tables, beds, TVs, fridges, plants and more, and Oku opens the matching catalog product at real size.
- **Measure live (Android):** point the camera at a piece of furniture and tap *Measure*. Oku uses the phone's calibrated camera (the projection matrix built from its intrinsics), the ARCore floor and, where available, the ARCore depth map to turn the detected box into width, depth and height in centimeters, then puts a box of that size into your room.
- **iPhone app** (`ios/`): the same measuring with ARKit and the LiDAR depth sensor, which Safari does not expose to web pages.
- Floor and wall placement, size labels in the 3D preview, works offline after the first visit, installable to the home screen.

## Recognition and measuring

```
camera frame (640 px JPEG)
  -> https://senseiissei.dev/oku/api/detect   (nginx adds the Roboflow key, rate limited)
  -> Roboflow workflow "oku-furniture": pretrained RF-DETR (COCO), 17 furniture and appliance classes
  -> boxes in pixels -> catalog match via the "coco" field in catalog.json
```

The Roboflow key never ships in the apps. For measuring, each pixel of the box becomes a ray through the calibrated camera. With a depth map, the points inside the box are lifted into the room, the floor and the wall behind are dropped, and the smallest rectangle around the rest gives the footprint, the highest point the height. Without depth, the bottom corners are intersected with the floor plane. `node tools/test-measure.mjs` checks this against synthetic scenes with known sizes: with depth, width and height come out within 4 %. When the back side of an object was not visible, the depth is marked as estimated.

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
node tools/test-measure.mjs   # check the measuring geometry
```

AR needs HTTPS and a real phone, so test AR on the GitHub Pages URL. To add a product, add an entry with its parts in `tools/build-models.mjs` and run the script.

When you change files, bump `VERSION` in `sw.js` so installed apps pick up the update.

## Roadmap

- Train a dedicated Roboflow model on furniture photos (more classes than COCO, e.g. shelves, wardrobes, washing machines) and swap it into the workflow.
- Share links for custom sizes, more catalog items, real textures.

## Deutsch

Oku stellt Möbel und Geräte per AR in echter Größe in deinen Raum. Link auf dem Handy öffnen, Produkt wählen, **In deinem Raum ansehen** tippen. Eigene Maße aus jedem Shop eintippen oder ein eigenes `.glb`-Modell laden, das auf eine echte Maßangabe skaliert wird. Per Foto erkennt Oku Möbel (Roboflow) und zeigt das passende Produkt, auf Android misst Oku live mit der kalibrierten Kamera und der Tiefe, auf dem iPhone die Oku-App mit LiDAR. Installieren: iPhone über Safari → Teilen → Zum Home-Bildschirm, Android über Chrome → App installieren.

## License

MIT. `vendor/model-viewer.min.js` is © Google LLC under the Apache License 2.0 (`vendor/model-viewer.LICENSE`).
