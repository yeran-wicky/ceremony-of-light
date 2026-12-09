<p align="center">
  <img src="web/images/app-icon.png" alt="Ceremony of Light logo" width="88">
</p>

# Ceremony of Light

Ceremony of Light brings the oil-lamp lighting ceremony to a shared screen. An organizer or guest taps a lamp on an Android phone or tablet, and its flame appears on the paired projector or LED display. The Windows host runs the ceremony over your local network.

[Download the first public preview](https://github.com/yeran-wicky/ceremony-of-light/releases/tag/v1.0.0-preview.1)

## What you can do

- Set up 1–48 lamps and choose from 20 arrangements.
- Connect the Android organizer by scanning the QR code on the Windows host and entering the six-digit organizer code.
- Light or extinguish individual lamps with one tap, or use the controls for all lamps.
- Pair a browser to show the ceremony fullscreen on a projector or LED display.

## Downloads

On the release page, expand **Assets** and choose these files.

| Device | File | Requirements |
| --- | --- | --- |
| Windows host | `Ceremony-of-Light-v1.0.0-preview.1-Windows-x64-Portable.zip` | 64-bit Windows PC. Extract the entire ZIP to a folder. |
| Android organizer | `Ceremony-of-Light-v1.0.0-preview.1-Android.apk` | Android 8.0 or later. Allow camera access to scan the desktop QR code. |
| Display | Open the pairing page in a browser | Use the Windows PC connected to the display, or a browser on another device on the same local network. |

This preview ships as an unsigned Windows executable and a development-signed Android APK. Verify the downloads against `SHA256SUMS.txt` on the release page. Third-party notices are available with the release assets.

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
| The Android installer reports a conflicting package | If you installed an older test APK with a different signature, uninstall that version before installing this preview. You’ll need to pair again. |
| You’re running the ceremony from the PC alone | Use **Open organizer on this computer** and **Open display on this computer** from the Windows launcher, then pair the organizer and display as usual. |

The local preview uses HTTP. Use it on a trusted private network and keep the organizer code with the person running the ceremony.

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

## Credits

Developed by [Yeran Wickramaarachchi](https://github.com/yeran-wicky).
