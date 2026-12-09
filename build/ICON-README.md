# Mirastella – macOS app icon

## Contents

| File | Use |
|---|---|
| `AppIcon.appiconset/` | Xcode asset catalog. Drag into `Assets.xcassets` (replace the existing AppIcon). All 10 macOS slots filled: 16, 32, 128, 256, 512 pt at 1x and 2x. |
| `AppIcon.icns` | Ready-made icon file for apps built without Xcode asset catalogs (Electron, Tauri, Qt, PyInstaller etc.). Set it as `CFBundleIconFile` / the bundler's `icon` option. |
| `png/` | Flat PNGs at 16–1024 px for websites, store listings, docs and the Miro Marketplace. |
| `icon-master.svg` | Editable vector master on Apple's 1024 px grid (824 px body, 185 px corner radius, shadow included). |
| `icon-small.svg` | Simplified vector used for 16 px and 32 px (no lines, halo or shadow so it stays crisp). |

## Colours

- Tile: #FFDC5C → #FFC61F (vertical gradient)
- Sticky notes: #FFFFFF with #D9A300 edge
- Constellation lines: #8A6400 at 50 %
- Star: #16133D

## Notes

- The PNGs are already shaped (rounded body, transparent margin, soft shadow), as macOS expects — don't let a tool round or pad them again.
- macOS 26 (Tahoe) can also use layered icons made in Apple's Icon Composer; the flat icon set here works on all versions. The SVG master's layers (tile, lines, notes, star) can be separated for Icon Composer if you want the Liquid Glass look.
