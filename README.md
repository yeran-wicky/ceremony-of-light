# Ceremony of Light

Ceremony of Light is a two-device virtual oil-lamp ceremony. Guests light individual lamps from a tablet while a paired LED screen shows the lamps and animated flames. Set the lamp count from 1–48 and preview any of 20 arrangements from the tablet.

## Use the private hosted site

1. Sign in with the site owner's ChatGPT account on both devices.
2. On the [tablet controls](https://ceremony-of-light.headyfalcon128.chatgpt.site/control), select **Pair display**, then **Generate code**.
3. On the computer connected to the LED screen, open the [pairing page](https://ceremony-of-light.headyfalcon128.chatgpt.site/pair), enter the eight-character code, and select **Connect display**.
4. Press **F** on the display to enter fullscreen. Use the browser's fullscreen control if the browser handles fullscreen itself.
5. To change the lamp count or layout, use **Ceremony setup** on the tablet and select **Apply to display**.

A code expires after five minutes and can be used once. The display can read the ceremony state for up to 12 hours. Pairing a replacement screen drops the previous display. **Pair display** → **Disconnect display** revokes the link immediately. Press **P** on the LED view to go back to pairing.

## Run the downloaded project

Use Node.js 24 or later. The project has zero npm dependencies.

1. Extract the ZIP and open a terminal in the `CeremonyOfLight` folder.
2. Run `npm start` for a same-computer test, or `npm start -- --lan` to use a separate tablet on the same private local network.
3. If using a tablet, open the **Tablet** URL printed in the terminal. For a same-computer test, open the **Local** URL. Enter the organizer password printed by the server.
4. Generate a code under **Pair display**. Open `/pair` on the LED computer using the server URL, enter the code, and connect the display.
5. Return to the tablet controls to configure and run the ceremony.

The organizer password is regenerated at startup. Ceremony settings and lit lamps are stored locally under `.ceremony-data/`. For a different port, run `npm start -- --lan --port 8080`. The local server uses HTTP by default. Use LAN mode on a trusted private network. To use HTTPS, set `CEREMONY_TLS_CERT` and `CEREMONY_TLS_KEY` to certificate and key files trusted by both devices, and open the certificate's matching hostname.

## Project contents

| Path | Purpose |
| --- | --- |
| `web/` | LED display, tablet controls, pairing screens, arrangements, and brass lamp artwork |
| `server/` | Ceremony state and device authorization |
| `drizzle/` | SQLite and Cloudflare D1 schema migrations |
| `scripts/` | Local server and Worker build |
| `.openai/hosting.json` | Private hosted site's deployment manifest |

Run `npm run build` to generate the Worker in `dist/`. The downloadable project starts with a clean local ceremony. Private session keys and the hosted database stay with their respective installations.
