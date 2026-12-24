# 3D Virtual Art Gallery

A browser-based museum built with Three.js, combining first-person exploration, interactive paintings and cinematic camera transitions.

## Features

- Eight paintings with titles, artist information and descriptions.
- WASD navigation, mouse look, sprinting and room-boundary collision handling.
- Click-to-focus camera movement and contextual artwork information.
- Spotlights, shadows, textured surfaces and an animated display sculpture.
- A dat.gui panel for adjusting painting positions.
- Bundled artwork, textures and JavaScript dependencies.

## My contribution

I worked on the interactive gallery experience, including the 3D environment, artwork presentation, navigation and viewing interactions. When live painting requests through the original API began returning **403 Forbidden**, we replaced the remote image loading with locally bundled paintings, restoring reliable loading without depending on that service.

## Run locally

From the project directory, start a static HTTP server. For example, with Python installed, run

```sh
python -m http.server 8000 --bind localhost
```

Open `http://localhost:8000` in a desktop browser with WebGL enabled. Click **Click to enter** after the paintings load.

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
