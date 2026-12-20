# Oku for iPhone

The native app does what Safari cannot: it reads the iPhone's camera calibration and, on Pro models, the LiDAR depth map through ARKit, so it can measure furniture in centimeters.

- **Catalog:** the same products as the web app, built natively from `../catalog-parts.json` at real size. Move and turn them, never scale.
- **Your own size:** a box or cylinder of any size, on the floor or on a wall.
- **Measure & recognize:** one camera frame goes to the Roboflow workflow `oku-furniture` through `https://senseiissei.dev/oku/api/detect` (the proxy adds the key, nothing secret ships in the app). The chosen box becomes width, depth and height: with LiDAR the depth samples inside the box are lifted into the room with the camera intrinsics and pose; without LiDAR the box corners are intersected with the detected floor plane and the depth is estimated. The result can go straight into AR as a box where the object stands, or open the matching catalog product.

One `ARView` is shared by every screen and its session pauses whenever no AR screen is open.

## Build without a Mac

GitHub's macOS runners do everything (`.github/workflows/ios.yml`):

- every push that touches `ios/`, `catalog.json` or `catalog-parts.json` compiles the app unsigned (lane `check`);
- **Actions → iOS → Run workflow → lane `testflight`** archives, signs with cloud-managed signing and uploads to TestFlight.

The Xcode project is generated from `project.yml` by XcodeGen on the runner, so it never lives in git.

## One-time setup (by hand)

1. In App Store Connect, create a new app **Oku** with bundle id **`com.sensei.oku`** (Apps → + → New App). The upload fails until this record exists.
2. In GitHub, add the repository secrets **`ASC_KEY_ID`**, **`ASC_ISSUER_ID`** and **`ASC_KEY_P8`** to `SenseiIssei/oku` (Settings → Secrets and variables → Actions). They are the same App Store Connect API key values `devpanel-ios` uses.
3. Run the `testflight` lane, then add yourself as a tester in TestFlight.

## Icon

`node ios/tools/make-appicon.mjs` redraws `App/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png` (1024 × 1024, RGB, no alpha).
