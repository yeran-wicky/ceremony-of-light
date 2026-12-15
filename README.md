<p align="center">
  <img src="web/images/app-icon.png" alt="Ceremony of Light logo" width="88">
</p>

# Ceremony of Light

Ceremony of Light brings the oil-lamp lighting ceremony to a shared screen. An organizer or guest taps a lamp on an Android phone or tablet, and its flame appears on the paired projector or LED display. The Windows host runs the ceremony over your local network.

[Download Ceremony of Light v1.0.0](https://github.com/yeran-wicky/ceremony-of-light/releases/tag/v1.0.0)
<br>
[Download User Guide PDF](https://drive.google.com/uc?export=download&id=1wBDZQTB3V3kF8aPRB7AZ_zxAwo1WR-rS)

## What you can do

- Set up 1–48 lamps and choose from 20 arrangements.
- Connect the Android organizer by scanning the QR code on the Windows host and entering the six-digit organizer code.
- Light or extinguish individual lamps with one tap, or use the controls for all lamps.
- Pair a browser to show the ceremony fullscreen on a projector or LED display.

## Downloads

On the release page, expand **Assets** and choose these files.

| Device | File | Requirements |
| --- | --- | --- |
| Windows host | `Ceremony-of-Light-v1.0.0-Windows-x64-Portable.zip` | Windows 10 or 11 on an x64 PC. Extract the entire ZIP to a folder. |
| Android organizer | `Ceremony-of-Light-v1.0.0-Android.apk` | Android 8.0 or later. Allow camera access to scan the desktop QR code. |
| Display | Open the pairing page in a browser | Use the Windows PC connected to the display, or a browser on another device on the same local network. |

Verify the downloads against `SHA256SUMS.txt` on the release page. Third-party notices are included with the downloads.

## Run a ceremony

1. **Start on Windows.** Extract the ZIP, open the extracted folder, and run **Ceremony of Light.exe**. Keep the app running. The launcher shows the connection QR code and the six-digit organizer code.
2. **Connect Android.** Put the Android device and the host on the same trusted Wi-Fi or hotspot. Install the APK from this repository’s release page. If Android prompts for installation permission, grant it to the specific app you opened the APK from. Open Ceremony of Light, tap **Scan desktop QR**, and enter the organizer code shown on Windows. If Windows lists several connections, select the one your Android device can reach under **Phone network**.
3. **Pair the display.** In the organizer controls, open **Pair display** → **Generate code**. If the projector or LED display is connected to the Windows host, select **Open display on this computer** on the launcher. For a separate display device on the same network, open the address shown under the Windows QR code in its browser and change `/organizer` at the end to `/pair`. Enter the eight-character display code and select **Connect display**. Press **F** or use the browser’s fullscreen control.
4. **Run the event.** Open **Ceremony setup** to choose the number and arrangement of lamps, then select **Apply to display**. Tap a lamp to light it. Tap it again to extinguish it. The display updates as guests take their turns.

The organizer code signs in the person running the event. The display code pairs one screen and expires after five minutes.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| The phone cannot reach the desktop | Confirm that the Windows app is running and both devices can reach each other on the same network. Select the correct **Phone network** on Windows, then tap **Retry** or scan its current QR code. |
| The phone and PC are on guest Wi-Fi but still cannot connect | Guest networks can block connections between devices. Try your own trusted hotspot. |
| The display code expired | Generate a fresh code from the organizer’s **Pair display** dialog. |
| The Android installer reports a conflicting package | If you installed a development build of Ceremony of Light, uninstall it before installing v1.0.0. Uninstalling clears the saved connection, so scan the Windows QR code again. |
| You’re running the ceremony from the PC alone | Use **Open organizer on this computer** and **Open display on this computer** from the Windows launcher, then pair the organizer and display as usual. |

Ceremony of Light uses HTTP on your local network. Use a trusted private Wi-Fi network or your own hotspot and share the organizer code only with the person running the event.

## Run the shared web app from source

The repository contains the shared web interface, local Node.js host, and database migrations. The Windows launcher and Android wrapper are supplied as prebuilt release assets. Their full packaging projects aren’t included here.

Use Node.js 24 or newer. From the repository root, run:

```sh
npm start
```

Open the **Local** URL printed in the terminal and enter the six-digit organizer code. For a separate browser device on your trusted LAN, use `npm start -- --lan --auto-port` and open the corresponding **Tablet** URL. Run `npm run build` to generate the web bundle in `dist/`.

| Directory | Contents |
| --- | --- |
| `web/` | Organizer controls, display layouts, and artwork |
| `server/` | Ceremony state and device pairing |
| `drizzle/` | Database migrations |
| `scripts/` | Local host and web build |
| `linux/` | Native GTK 3 Linux launcher and `.deb` / portable packager |

## Run on Linux

On Linux, you can run the native GTK 3 desktop launcher (with QR code, phone network selector, and organizer code) using Python 3 (`python3-gi`, `gir1.2-gtk-3.0`) and Node.js 22+:

```sh
npm run linux
```

To build a portable `.tar.gz` and Debian/Ubuntu `.deb` package in `dist-linux/`:

```sh
npm run build:linux
```

## Credits

Developed by [Yeran Wickramaarachchi](https://github.com/yeran-wicky).
