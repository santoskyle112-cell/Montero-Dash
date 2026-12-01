# Montero Dash

A futuristic, read-only car dashboard for an Android tablet or Android head unit, built for a 2016 Mitsubishi Montero Sport with a vLinker MC+ OBD adapter.

## What it does
- Live speed, RPM, coolant, battery voltage, throttle, and every other standard OBD reading the car reports (it asks the car which ones it supports and only shows those)
- Dark / light / auto themes, accent colours
- Warnings (overheating, low battery, overspeed, new check-engine codes) with voice alerts
- Check-engine code reader with plain-English meanings — **read-only, it can never clear codes or change anything in the car**
- Trip computer and oil-change countdown
- 3D car view of the grey Montero (carbon hood, roof rack, awning) with Chloe the American Bully chasing it
- Split-screen layout for use next to Waze / Google Maps
- Demo mode for trying it without the car

## Install on the tablet
1. On the tablet, open the **Releases** section of this repo and download `MonteroDash.apk` from the **latest** release.
2. Open the downloaded file. If Android asks, allow your browser / Files app to "install unknown apps".
3. Open **Montero Dash**, tap the status chip (top left), choose **Bluetooth adapter**, pick the vLinker, and tap **Save & connect**.

Close Car Scanner first — only one app can use the adapter at a time.

## Building
Every push to `main` builds the APK automatically with GitHub Actions (see `.github/workflows/build.yml`) and publishes it as the `latest` release.

The signing key in `keystore/` is a personal sideload key so new builds install over old ones. Replace it with a private key before publishing to the Play Store.

Fonts: Rajdhani and Inter, SIL Open Font License (see `app/src/main/assets/www/fonts`). 3D: three.js (MIT).
