# 3D Virtual Art Gallery

A browser-based museum built with Three.js, combining first-person exploration, interactive paintings and cinematic camera transitions.

**[Open the WebXR gallery](https://mofasa7.github.io/3d-virtual-art-gallery/webxr/)** · On Meta Quest, use Meta Quest Browser and choose **Enter VR** or **Enter AR**. See the [WebXR guide](webxr/README.md) for headset and local setup details.

## Features

- Eight paintings with titles, artist information and descriptions.
- WASD navigation, mouse look, sprinting and room-boundary collision handling.
- Click-to-focus camera movement and contextual artwork information.
- Spotlights, shadows, textured surfaces and an animated display sculpture.
- A dat.gui panel for adjusting painting positions.
- Bundled artwork, textures and JavaScript dependencies.

## My contribution

**Co-creator & Developer — two-person project**

I co-created and developed this gallery from scratch with one teammate. Together, we built the 3D museum environment, first-person navigation, lighting and interactive artwork presentation. After the live painting API began returning **403 Forbidden**, we replaced remote image loading with locally bundled paintings to restore reliable loading.

## Run locally

From the project directory, start a static HTTP server. For example, with Python installed, run

```sh
python -m http.server 8000 --bind localhost
```

Open `http://localhost:8000` for the desktop gallery in a browser with WebGL enabled. Click **Click to enter** after the paintings load. Use the hosted link above for headset mode.

| Control | Action |
| --- | --- |
| WASD / arrow keys | Move |
| Mouse | Look around |
| Left Shift | Sprint |
| Click a painting | Show information and focus the camera |
| Click / press a key in artwork view | Return to navigation |
| Esc | Release the mouse |

## Technology

JavaScript ES modules, Three.js r150, PointerLockControls, WebGL, dat.gui 0.7.9, HTML and CSS. No build step or API key is required.

## Demo and credits

[Recorded walkthrough](./MUSEUM%20VIDEO.mp4)

Artwork sources and image reuse notes are recorded in [ARTWORK-SOURCES.md](./ARTWORK-SOURCES.md). Bundled libraries retain their license files in `vendor/`. Artwork and third-party assets retain their respective rights.
