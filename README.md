# Blink Face

A camera game: your face goes blank, its features fall one by one, and you blink to stick each one
where it belongs. Pieces are live cut-outs of your own face and stay glued to it as you move.

**[Play it here](https://cotufaloschiflones.github.io/blink-face/)**, on a computer or a phone.

## Run it

```bash
npm install
npm run dev
```

On a phone, browsers only allow the camera over HTTPS. `npm run dev:phone` serves the game to your
local network with a self-signed certificate: open the `https://` address it prints and accept the
browser's warning.

`npm run build` writes a static site to `dist/`, ready for any HTTPS host.

Every push to `main` runs the tests and publishes the game to GitHub Pages
(`.github/workflows/deploy.yml`).

## How to play

- **Play**: six pieces per level, three lives. Dropping a piece or placing it far off costs a life;
  90% likeness or more wins one back. Good placements in a row multiply the points. Each level adds
  a twist (swinging, loose, spinning, rising or vanishing pieces) and from level 8 they combine.
- **Free play**: no score, just silly faces.
- Blinks do not count while a piece is still translucent, so that is the time to rest your eyes.
- Tapping the screen or pressing space works like a blink.

## How it works

| Path | What it does |
| --- | --- |
| `src/face/` | Camera, MediaPipe landmarks, blink detection and the coordinates glued to the face |
| `src/render/` | WebGL drawing: wipes the features to bare skin and draws the live cut-outs |
| `src/game/` | Rules with no browser dependencies: levels, falling pieces, scoring |
| `src/ui/` | Texts (Spanish and English), sound, photo, overlay and start screen |

Tuning lives in constants: `BLINK` in `src/face/blink.ts` for detection sensitivity, `SHAPES` in
`src/face/pieces.ts` for the size of each cut-out, and `src/game/levels.ts` for difficulty.

To stay smooth on phones, each camera frame is analysed once, in a worker (`src/face/worker.ts`), while
the pieces keep falling at the screen's own pace. Phones that need more than a camera frame for each
analysis get a second worker. The picture on screen is always the last analysed frame, so patches never
slip against the face. Browsers without WebGL in workers do the same work in the main thread.

## Privacy

Camera frames are processed on the device. The only external request is the face model, downloaded
from Google's servers, and the page's content security policy blocks anything else, also inside the
worker of the published build. MediaPipe is
pinned to 0.10.35 because later releases (seen in 1.5.0) include usage logging.

## Tests

```bash
npm test
```
