/*
 * app.js - 3D Virtual Art Gallery
 *
 * Ein virtuelles Museum mit Three.js. Man kann sich frei im Raum bewegen,
 * Gemaelde anklicken und Infos dazu sehen. Bildquellen stehen in der README.
 */

import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { GUI } from 'dat.gui';
import { setupXR } from './xr.js?v=2';

// Globale Variablen
let scene, camera, renderer, controls;
let raycaster, mouse;
let gui, guiParams;
const paintings = [];    // alle Gemaelde-Meshes
const spotLights = [];   // Spotlight pro Gemaelde
let floatingSculpture = null;
let galleryXR;

// Bewegung
let moveForward = false;
let moveBackward = false;
let moveLeft = false;
let moveRight = false;
let isSprinting = false;
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
let prevTime = performance.now();
let crosshairEl, hoverLabelEl;
let cinematicMode = false;
let cinematicTarget = new THREE.Vector3();
let cinematicLookAt = new THREE.Vector3();

// Alles initialisieren: Szene, Kamera, Renderer, Steuerung und dann den Raum aufbauen
function init() {
    // Szene mit dunklem Hintergrund und leichtem Nebel
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080808);
    scene.fog = new THREE.FogExp2(0x080808, 0.012);

    // Kamera - Startposition ist in der Mitte, etwas ueber dem Boden
    camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 1000);
    camera.position.set(0, 3.5, 12);

    // Renderer mit Schatten und filmischem Tone Mapping
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(innerWidth, innerHeight);
    renderer.setPixelRatio(devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    document.body.appendChild(renderer.domElement);

    // First-Person Steuerung (wie bei einem Ego-Shooter)
    controls = new PointerLockControls(camera, document.body);
    const blocker = document.getElementById('blocker');
    const instructions = document.getElementById('instructions');
    const resumeButton = document.getElementById('resume-exploring');
    let hasEntered = false;

    document.getElementById('start-desktop').addEventListener('click', () => {
        controls.lock();
    });
    resumeButton.addEventListener('click', () => controls.lock());
    controls.addEventListener('lock', () => {
        hasEntered = true;
        cinematicMode = false;
        resumeButton.hidden = true;
        instructions.style.display = 'none';
        blocker.hidden = true;
    });
    controls.addEventListener('unlock', () => {
        // Nach Esc bleibt der Raum sichtbar, damit man die Bilder verschieben kann.
        resumeButton.hidden = cinematicMode || renderer.xr.isPresenting;
        moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;
        velocity.set(0, 0, 0);
        crosshairEl.classList.remove('hover');
        hoverLabelEl.classList.remove('visible');
    });
    renderer.xr.addEventListener('sessionstart', () => {
        blocker.hidden = true;
        resumeButton.hidden = true;
    });
    renderer.xr.addEventListener('sessionend', () => {
        onWindowResize();
        blocker.hidden = hasEntered;
        resumeButton.hidden = !hasEntered;
    });
    scene.add(controls.getObject());

    // Tastatur-Events fuer WASD-Bewegung
    const onKeyDown = (event) => {
        // Esc beendet auch den Kameraflug, ohne die Maus wieder einzufangen.
        if (event.code === 'Escape' && hasEntered && !renderer.xr.isPresenting) {
            cinematicMode = false;
            document.getElementById('infobox').classList.remove('visible');
            resumeButton.hidden = false;
            return;
        }
        // Wenn gerade ein Kameraflug laeuft, abbrechen bei Tastendruck
        if (cinematicMode) {
            cinematicMode = false;
            controls.lock();
            return;
        }
        if (!controls.isLocked) return;
        switch (event.code) {
            case 'ArrowUp': case 'KeyW': moveForward = true; break;
            case 'ArrowLeft': case 'KeyA': moveLeft = true; break;
            case 'ArrowDown': case 'KeyS': moveBackward = true; break;
            case 'ArrowRight': case 'KeyD': moveRight = true; break;
            case 'ShiftLeft': isSprinting = true; break;
        }
    };
    const onKeyUp = (event) => {
        switch (event.code) {
            case 'ArrowUp': case 'KeyW': moveForward = false; break;
            case 'ArrowLeft': case 'KeyA': moveLeft = false; break;
            case 'ArrowDown': case 'KeyS': moveBackward = false; break;
            case 'ArrowRight': case 'KeyD': moveRight = false; break;
            case 'ShiftLeft': isSprinting = false; break;
        }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    // Raycaster um zu erkennen worauf der Nutzer klickt
    raycaster = new THREE.Raycaster();
    mouse = new THREE.Vector2();

    // Alle Szenen-Elemente aufbauen
    buildRoom();
    buildCeiling();
    buildBaseboards();
    buildCrownMolding();
    buildBench();
    setupLighting();
    loadArtworks();
    buildGlassPedestal();
    buildSecurityStanchions();
    buildExitSign();
    buildPlants();
    buildTrackLighting();
    setupGUI();
    galleryXR = setupXR(renderer, scene, camera, paintings, floatingSculpture, resetDesktopControls);

    // Events
    addEventListener('click', onMouseClick);
    addEventListener('resize', onWindowResize);

    // DOM-Elemente cachen fuer den Hover-Effekt
    crosshairEl = document.getElementById('crosshair');
    hoverLabelEl = document.getElementById('hover-label');
}


// Lädt eine natürliche Holztextur aus einem Bild für einen realistischeren Boden.
function createWoodTexture() {
    const loader = new THREE.TextureLoader();
    loader.crossOrigin = 'anonymous';
    // Lade ein echtes Bild einer Holztextur
    const texture = loader.load('https://threejs.org/examples/textures/hardwood2_diffuse.jpg');
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(6, 6); // 6x6 Kachelung für die Raumgröße

    // Für moderne Three.js Versionen, um die Farben korrekt darzustellen
    texture.colorSpace = THREE.SRGBColorSpace;

    return texture;
}


// Baut den Raum: Boden + 4 Waende (30x30 Einheiten, 12 hoch)
function buildRoom() {
    // Helle Wandfarbe, damit die Bilder gut zur Geltung kommen
    const wallMaterial = new THREE.MeshStandardMaterial({
        color: 0xe8e8e8,
        roughness: 0.9
    });

    // Boden mit der generierten Holztextur
    const floorMaterial = new THREE.MeshStandardMaterial({
        map: createWoodTexture(),
        roughness: 0.35,
        metalness: 0.1
    });

    // Boden (PlaneGeometry auf Y=0 gedreht)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Hintere Wand
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), wallMaterial);
    backWall.position.set(0, 6, -14.9);
    backWall.receiveShadow = true;
    scene.add(backWall);

    // Linke Wand
    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), wallMaterial);
    leftWall.position.set(-14.9, 6, 0);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    // Rechte Wand
    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), wallMaterial);
    rightWall.position.set(14.9, 6, 0);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.receiveShadow = true;
    scene.add(rightWall);

    // Vordere Wand
    const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(30, 12), wallMaterial);
    frontWall.position.set(0, 6, 14.9);
    frontWall.rotation.y = Math.PI;
    frontWall.receiveShadow = true;
    scene.add(frontWall);
}


// Fussleisten mit LED-Streifen an allen Waenden
function buildBaseboards() {
    const baseboardMat = new THREE.MeshStandardMaterial({
        color: 0x111111,
        roughness: 0.6,
        metalness: 0.15
    });

    // LED-Streifen Material mit warmem Leuchten
    const ledMat = new THREE.MeshStandardMaterial({
        color: 0x222222,
        roughness: 0.3,
        metalness: 0.2,
        emissive: 0xffa850,
        emissiveIntensity: 0.18
    });

    const HEIGHT = 0.25;
    const DEPTH = 0.08;

    // Hilfsfunktion: eine Fussleiste + LED-Streifen erstellen
    const addBaseboard = (pos, sz, lp, ls) => {
        const board = new THREE.Mesh(new THREE.BoxGeometry(...sz), baseboardMat);
        board.position.set(...pos);
        board.castShadow = true;
        board.receiveShadow = true;
        scene.add(board);

        const led = new THREE.Mesh(new THREE.BoxGeometry(...ls), ledMat);
        led.position.set(...lp);
        scene.add(led);
    };

    // Alle 4 Waende
    addBaseboard([0, HEIGHT / 2, -14.85], [30, HEIGHT, DEPTH], [0, HEIGHT + 0.02, -14.82], [29.5, 0.04, 0.03]);
    addBaseboard([-14.85, HEIGHT / 2, 0], [DEPTH, HEIGHT, 30], [-14.82, HEIGHT + 0.02, 0], [0.03, 0.04, 29.5]);
    addBaseboard([14.85, HEIGHT / 2, 0], [DEPTH, HEIGHT, 30], [14.82, HEIGHT + 0.02, 0], [0.03, 0.04, 29.5]);
    addBaseboard([0, HEIGHT / 2, 14.85], [30, HEIGHT, DEPTH], [0, HEIGHT + 0.02, 14.82], [29.5, 0.04, 0.03]);

    // Warmes Licht an jeder Wand fuer den LED-Effekt
    const ledLightPositions = [
        [0, 0.3, -14.6], [-14.6, 0.3, 0], [14.6, 0.3, 0], [0, 0.3, 14.6]
    ];

    ledLightPositions.forEach(([x, y, z]) => {
        const light = new THREE.PointLight(0xffa850, 0.8, 20);
        light.position.set(x, y, z);
        scene.add(light);
    });
}

// Zierleisten oben an der Decke
function buildCrownMolding() {
    const moldingMat = new THREE.MeshStandardMaterial({
        color: 0x111111,
        roughness: 0.8,
        metalness: 0.1
    });

    const HEIGHT = 0.3;
    const DEPTH = 0.15;
    const CEILING_Y = 12;

    const addMolding = (pos, sz) => {
        const board = new THREE.Mesh(new THREE.BoxGeometry(...sz), moldingMat);
        board.position.set(...pos);
        board.castShadow = true;
        board.receiveShadow = true;
        scene.add(board);
    };

    // An allen 4 Waenden oben
    addMolding([0, CEILING_Y - HEIGHT / 2, -14.85], [30, HEIGHT, DEPTH]);  // back
    addMolding([-14.85, CEILING_Y - HEIGHT / 2, 0], [DEPTH, HEIGHT, 30]);  // left
    addMolding([14.85, CEILING_Y - HEIGHT / 2, 0], [DEPTH, HEIGHT, 30]);  // right
    addMolding([0, CEILING_Y - HEIGHT / 2, 14.85], [30, HEIGHT, DEPTH]);  // front
}


// Holzbank in der Raummitte
function buildBench() {
    const benchGroup = new THREE.Group();

    const seatMat = new THREE.MeshStandardMaterial({ color: 0x2a1a0e, roughness: 0.5, metalness: 0.05 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4, metalness: 0.3 });

    // Sitzflaeche
    const seat = new THREE.Mesh(new THREE.BoxGeometry(3, 0.12, 0.9), seatMat);
    seat.position.y = 0.55;
    seat.castShadow = true;
    seat.receiveShadow = true;
    benchGroup.add(seat);

    // Vier Beine
    const legGeo = new THREE.BoxGeometry(0.08, 0.49, 0.08);
    [[-1.35, 0.245, -0.35], [1.35, 0.245, -0.35], [-1.35, 0.245, 0.35], [1.35, 0.245, 0.35]].forEach(pos => {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(...pos);
        leg.castShadow = true;
        leg.receiveShadow = true;
        benchGroup.add(leg);
    });

    // Querstrebe
    const brace = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.06, 0.06), legMat);
    brace.position.set(0, 0.25, 0);
    brace.castShadow = true;
    benchGroup.add(brace);

    benchGroup.position.set(0, 0, 2);
    scene.add(benchGroup);
}


// Beleuchtung - mehrere Lichtquellen uebereinander fuer realistischen Look
function setupLighting() {
    // Ganz schwaches Umgebungslicht
    scene.add(new THREE.AmbientLight(0xffffff, 0.06));

    // Hemisphere-Licht (oben kuehler, unten waermer)
    scene.add(new THREE.HemisphereLight(0xc8d8ff, 0x1a1008, 0.12));

    // Punktlicht in der Mitte
    const centerLight = new THREE.PointLight(0xffeedd, 2.5, 15);
    centerLight.position.set(1.25, 5, 2);
    scene.add(centerLight);

    // Oberlicht von der Decke
    const skylight = new THREE.SpotLight(0xd0e0ff, 0.5);
    skylight.position.set(0, 11.5, 0);
    skylight.angle = Math.PI / 3;
    skylight.penumbra = 1.0;
    skylight.decay = 1.2;
    skylight.distance = 25;
    skylight.castShadow = true;
    skylight.shadow.mapSize.set(2048, 2048);
    scene.add(skylight);
    scene.add(skylight.target);
}


// Erstellt ein Gemaelde: Holzrahmen + Passepartout + Bild-Textur + Spotlight
function createPainting(id, title, desc, w, h, x, y, z, rotY, url) {
    // Rahmen
    const frame = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.3, h + 0.3, 0.15),
        new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 0.4, metalness: 0.05 })
    );
    frame.position.set(x, y, z);
    frame.rotation.y = rotY;
    frame.castShadow = true;
    frame.receiveShadow = true;

    // Passepartout (heller Rand zwischen Rahmen und Bild)
    const innerMat = new THREE.Mesh(
        new THREE.PlaneGeometry(w + 0.12, h + 0.12),
        new THREE.MeshStandardMaterial({ color: 0xf5f0e6, roughness: 0.95 })
    );
    innerMat.position.z = 0.06;
    frame.add(innerMat);

    // Das eigentliche Bild (als Child vom Rahmen, damit alles zusammen bleibt)
    const loader = new THREE.TextureLoader();
    loader.crossOrigin = 'anonymous';
    const artworkMaterial = new THREE.MeshStandardMaterial({ roughness: 0.25 });
    loader.load(url, texture => {
        artworkMaterial.map = texture;
        artworkMaterial.needsUpdate = true;
    }, undefined, () => {
        // Wenn das Bild nicht lädt, zeigen wir den Titel im Rahmen.
        const label = document.createElement('canvas');
        label.width = 768;
        label.height = 512;
        const ctx = label.getContext('2d');
        ctx.fillStyle = '#28312e';
        ctx.fillRect(0, 0, label.width, label.height);
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.font = 'bold 44px sans-serif';
        ctx.fillText(title, 384, 230, 680);
        ctx.font = '28px sans-serif';
        ctx.fillText('Image unavailable', 384, 285);
        artworkMaterial.map = new THREE.CanvasTexture(label);
        artworkMaterial.needsUpdate = true;
    });
    const canvas = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        artworkMaterial
    );
    canvas.position.z = 0.08;
    canvas.castShadow = true;
    canvas.receiveShadow = true;
    frame.add(canvas);

    // Metadaten speichern fuer Klick-Interaktion
    frame.userData = { id, title, description: desc, baseY: y };

    // Warmes Spotlight auf das Bild
    const spot = new THREE.SpotLight(0xfff0dd, 5.5);
    spot.angle = Math.PI / 7;
    spot.penumbra = 0.85;
    spot.decay = 1.8;
    spot.distance = 18;
    spot.castShadow = false; // Schatten hier aus, sonst crasht WebGL bei 8 Lichtern
    spot.position.copy(computeSpotlightPosition(frame));
    spot.target = frame;

    scene.add(spot);
    scene.add(frame);
    paintings.push(frame);
    spotLights.push(spot);
}


// Alle 8 Gemaelde laden und an den Waenden platzieren
function loadArtworks() {

    // Hintere Wand
    createPainting('art_1', 'Mona Lisa',
        'Leonardo da Vinci, c. 1503–1519  •  High Renaissance\n\nPerhaps the most famous painting in the world, celebrated for her enigmatic smile and Leonardo\'s pioneering sfumato technique. Housed in the Louvre, Paris.',
        2.0, 3.0, 0, 4, -14.8, 0,
        'https://gist.githubusercontent.com/mbostock/9511ae067889eefa5537eedcbbf87dab/raw/944b6e5fe8dd535d6381b93d88bf4a854dac53d4/mona-lisa.jpg'
    );

    createPainting('art_2', 'American Gothic',
        'Grant Wood, 1930  •  Regionalism\n\nThis iconic double portrait of a stern farmer and his daughter before a Carpenter Gothic house became an instant symbol of rural American identity. Art Institute of Chicago.',
        2.0, 2.8, 4.5, 4, -14.8, 0,
        './artworks/american-gothic.jpg'
    );

    // Linke Wand
    createPainting('art_3', 'The Bedroom',
        'Vincent van Gogh, 1889  •  Post-Impressionism\n\nVan Gogh painted three versions of his bedroom in the Yellow House at Arles. With its bold, flat areas of color and tilting perspective, the painting conveys both simple comfort and emotional intensity. Art Institute of Chicago.',
        3.2, 2.5, -14.8, 4, -5, Math.PI / 2,
        './artworks/the-bedroom.jpg'
    );

    createPainting('art_4', 'A Sunday on La Grande Jatte',
        'Georges Seurat, 1884–1886  •  Neo-Impressionism / Pointillism\n\nSeurat\'s masterpiece depicts Parisians relaxing on a Seine island. Composed entirely of tiny dots of pure color (pointillism), it revolutionized how artists thought about color and perception. Art Institute of Chicago.',
        3.5, 2.2, -14.8, 4, 5, Math.PI / 2,
        './artworks/la-grande-jatte.jpg'
    );

    // Rechte Wand
    createPainting('art_5', 'Self-Portrait',
        'Vincent van Gogh, 1887\n\nVan Gogh painted this self-portrait in Paris. Short strokes of blue, green, and orange make the surface lively, especially around his face and beard. Art Institute of Chicago.',
        2.4, 3.0, 14.8, 4, -5, -Math.PI / 2,
        './artworks/self-portrait.jpg'
    );

    createPainting('art_6', 'Paris Street; Rainy Day',
        'Gustave Caillebotte, 1877  •  Impressionism\n\nThis grand-scale canvas captures a wet Parisian intersection with photographic precision. Its cool palette, crisp geometry, and sense of urban anonymity make it one of the most striking cityscapes of the 19th century. Art Institute of Chicago.',
        3.2, 2.5, 14.8, 4, 5, -Math.PI / 2,
        './artworks/paris-street.jpg'
    );

    // Vordere Wand
    createPainting('art_7', 'Water Lilies',
        'Claude Monet, 1906  •  Impressionism\n\nPart of Monet\'s legendary series of approximately 250 oil paintings depicting his flower garden at Giverny. These shimmering, almost abstract canvases anticipated Abstract Expressionism by decades. Art Institute of Chicago.',
        3.2, 2.4, -4.5, 4, 14.8, Math.PI,
        './artworks/water-lilies.jpg'
    );

    createPainting('art_8', 'The Song of the Lark',
        'Jules Breton, 1884\n\nA young field worker holding a sickle pauses at dawn. The title suggests she is listening to a lark as the sun rises behind her. Art Institute of Chicago.',
        2.0, 3.0, 4.5, 4, 14.8, Math.PI,
        './artworks/song-of-the-lark.jpg'
    );
}


// Berechnet wo das Spotlight fuer ein Bild hin muss (4 ueber + 3 vor dem Bild)
function computeSpotlightPosition(frame) {
    const offset = new THREE.Vector3(0, 4, 3);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), frame.rotation.y);
    return new THREE.Vector3(
        frame.position.x + offset.x,
        frame.position.y + offset.y,
        frame.position.z + offset.z
    );
}


// Vitrine mit Glaskuppel und einer goldenen Skulptur drin (dreht sich in animate())
function buildGlassPedestal() {
    const group = new THREE.Group();

    const baseMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.3, metalness: 0.4 });

    // Sockel
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.0, 0.8), baseMat);
    base.position.y = 0.5;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    // Deckplatte
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.9), baseMat);
    plate.position.y = 1.025;
    group.add(plate);

    // Glasbox (MeshPhysicalMaterial fuer realistische Transparenz)
    const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff, transparent: true, opacity: 0.12,
        roughness: 0.05, metalness: 0.0, side: THREE.DoubleSide
    });
    const glassBox = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.9, 0.75), glassMat);
    glassBox.position.y = 1.5;
    group.add(glassBox);

    // Kanten der Glasbox sichtbar machen
    const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(0.75, 0.9, 0.75)),
        new THREE.LineBasicMaterial({ color: 0x88ccff, transparent: true, opacity: 0.3 })
    );
    edges.position.y = 1.5;
    group.add(edges);

    // Goldene Skulptur (wird in animate() gedreht)
    const sculpture = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.22, 0),
        new THREE.MeshStandardMaterial({ color: 0xffd700, roughness: 0.2, metalness: 0.8 })
    );
    sculpture.position.y = 1.5;
    sculpture.castShadow = true;
    group.add(sculpture);
    floatingSculpture = sculpture;

    // Spot auf die Vitrine
    const pSpot = new THREE.SpotLight(0xfff8e0, 3);
    pSpot.position.set(0, 4, 0);
    pSpot.angle = Math.PI / 10;
    pSpot.penumbra = 0.9;
    pSpot.decay = 1.5;
    pSpot.distance = 8;
    pSpot.target = sculpture;
    group.add(pSpot);

    group.position.set(2.5, 0, 2);
    scene.add(group);
}


// Absperrpfosten mit Samtseil vor der Mona Lisa
function buildSecurityStanchions() {
    const postMat = new THREE.MeshStandardMaterial({ color: 0xc8a84e, roughness: 0.3, metalness: 0.7 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x8b1a1a, roughness: 0.7, metalness: 0.05 });

    // Einen Pfosten bauen (Fuss + Stange + Kugel oben)
    const makePost = (x, z) => {
        const g = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.0, 16), postMat);
        pole.position.y = 0.5; pole.castShadow = true;
        g.add(pole);
        const bd = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.06, 16), postMat);
        bd.position.y = 0.03; bd.castShadow = true;
        g.add(bd);
        const tb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 16), postMat);
        tb.position.y = 1.02; tb.castShadow = true;
        g.add(tb);
        g.position.set(x, 0, z);
        scene.add(g);
    };

    makePost(-1.7, -13.2);
    makePost(1.7, -13.2);

    // Roter Teppich unter der Mona Lisa
    const carpetMat = new THREE.MeshStandardMaterial({ color: 0x6b0000, roughness: 0.9, metalness: 0.0 });
    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.0), carpetMat);
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.set(0, 0.01, -14.0); // Leicht ueber dem Boden, sonst flackert es
    carpet.receiveShadow = true;
    scene.add(carpet);

    // Samtseil als durchhaengende Kurve zwischen den Pfosten
    const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.7, 0.92, -13.2),
        new THREE.Vector3(-0.85, 0.72, -13.2),
        new THREE.Vector3(0, 0.65, -13.2),
        new THREE.Vector3(0.85, 0.72, -13.2),
        new THREE.Vector3(1.7, 0.92, -13.2),
    ]);
    const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.02, 8, false), ropeMat);
    rope.castShadow = true;
    scene.add(rope);
}


// Gruen leuchtendes EXIT-Schild ueber der vorderen Wand
function buildExitSign() {
    // Text auf Canvas zeichnen und als leuchtende Textur verwenden
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#051a05';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#39ff14';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 236, 108);
    ctx.fillStyle = '#39ff14';
    ctx.font = 'bold 70px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#39ff14';
    ctx.shadowBlur = 15;
    ctx.fillText('EXIT', 128, 64);

    const texture = new THREE.CanvasTexture(canvas);
    const signMat = new THREE.MeshStandardMaterial({
        map: texture,
        emissive: 0x39ff14,
        emissiveMap: texture,
        emissiveIntensity: 1.5
    });

    const sign = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.1), signMat);
    sign.position.set(0, 10.5, 14.85);
    sign.rotation.y = Math.PI;
    scene.add(sign);

    // Gruenes Licht unter dem Schild
    const exitLight = new THREE.PointLight(0x39ff14, 1.5, 5);
    exitLight.position.set(0, 9.8, 14.5);
    scene.add(exitLight);
}


// Topfpflanzen in den 4 Ecken des Raums
function buildPlants() {
    const potGeo = new THREE.CylinderGeometry(0.4, 0.3, 0.8, 16);
    const potMat = new THREE.MeshStandardMaterial({ color: 0x3d3d3d, roughness: 0.7 });
    const soilGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.05, 16);
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x2b1d0c, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2e5c1e, roughness: 0.8 });

    // In jede Ecke eine Pflanze setzen
    [[-13.5, 13.5], [13.5, 13.5], [-13.5, -13.5], [13.5, -13.5]].forEach(([x, z]) => {
        const g = new THREE.Group();

        const pot = new THREE.Mesh(potGeo, potMat);
        pot.position.y = 0.4; pot.castShadow = true; pot.receiveShadow = true;
        g.add(pot);

        const soil = new THREE.Mesh(soilGeo, soilMat);
        soil.position.y = 0.78;
        g.add(soil);

        // 3 Kugeln uebereinander fuer das Blattwerk
        [[1.1, 0.45], [1.5, 0.35], [1.85, 0.25]].forEach(([h, r]) => {
            const leaf = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 16), leafMat);
            leaf.position.y = h; leaf.castShadow = true;
            g.add(leaf);
        });

        g.position.set(x, 0, z);
        scene.add(g);
    });
}


// Deckenleuchten: zwei Schienen mit je 5 Spots
function buildTrackLighting() {
    const trackGeo = new THREE.BoxGeometry(22, 0.08, 0.08);
    const trackMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.8, roughness: 0.2 });
    const fixtureGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.25, 8);
    const fixtureMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.7, roughness: 0.3 });

    [-7, 7].forEach(z => {
        // Schiene
        const rail = new THREE.Mesh(trackGeo, trackMat);
        rail.position.set(0, 11.8, z);
        rail.castShadow = true;
        scene.add(rail);

        // 5 Leuchten pro Schiene
        [-10, -5, 0, 5, 10].forEach(x => {
            const fixture = new THREE.Mesh(fixtureGeo, fixtureMat);
            fixture.position.set(x, 11.65, z);
            fixture.rotation.x = Math.PI / 12;
            fixture.castShadow = true;
            scene.add(fixture);

            const spot = new THREE.SpotLight(0xfff5e6, 1.8);
            spot.position.set(x, 11.5, z);
            spot.target.position.set(x, 0, z);
            spot.angle = Math.PI / 4;
            spot.penumbra = 0.8;
            spot.distance = 15;
            spot.decay = 1.5;
            spot.castShadow = false; // Schatten aus wegen WebGL Textur-Limit
            scene.add(spot);
            scene.add(spot.target);
        });
    });
}


// Decke mit Oberlicht (Milchglas in der Mitte)
function buildCeiling() {
    const ceilingMat = new THREE.MeshStandardMaterial({
        color: 0xf0f0f0,
        roughness: 0.95
    });

    // Deckenflaeche
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 12;
    ceiling.receiveShadow = true;
    scene.add(ceiling);

    // Metallrahmen fuers Oberlicht
    const frameMat = new THREE.MeshStandardMaterial({
        color: 0x222222, roughness: 0.5, metalness: 0.3
    });
    const S = 5, T = 0.3, D = 0.4;

    const geoLong = new THREE.BoxGeometry(S + T * 2, D, T);
    const geoShort = new THREE.BoxGeometry(T, D, S);

    [[0, 11.85, -(S / 2 + T / 2), geoLong],
    [0, 11.85, (S / 2 + T / 2), geoLong],
    [-(S / 2 + T / 2), 11.85, 0, geoShort],
    [(S / 2 + T / 2), 11.85, 0, geoShort]
    ].forEach(([x, y, z, geo]) => {
        const piece = new THREE.Mesh(geo, frameMat);
        piece.position.set(x, y, z);
        scene.add(piece);
    });

    // Milchglas-Scheibe
    const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xd8e8ff,
        transparent: true,
        opacity: 0.25,
        roughness: 0.15,
        side: THREE.DoubleSide
    });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(S, S), glassMat);
    glass.rotation.x = Math.PI / 2;
    glass.position.y = 11.95;
    scene.add(glass);

    // Licht das durch das Oberlicht scheint
    const skylightGlow = new THREE.PointLight(0xd0e8ff, 1.5, 20);
    skylightGlow.position.set(0, 11.5, 0);
    scene.add(skylightGlow);
}



// dat.gui Panel zum Verschieben der Bilder per Schieberegler
function setupGUI() {
    gui = new GUI();
    gui.width = 310;

    guiParams = { targetID: 'art_1', posX: 0, posY: 4, posZ: -14.8 };

    const titleToID = Object.fromEntries(paintings.map(({ userData }) => [userData.title, userData.id]));

    const folder = gui.addFolder('Object Placement (Setup)');
    folder.add(guiParams, 'targetID', titleToID).name('Select Painting').onChange(syncGUIToSelectedPainting);
    folder.add(guiParams, 'posX', -14.8, 14.8, 0.1).name('Position X').onChange(updatePaintingPosition);
    folder.add(guiParams, 'posY', 1, 9, 0.1).name('Position Y').onChange(updatePaintingPosition);
    folder.add(guiParams, 'posZ', -14.8, 14.8, 0.1).name('Position Z').onChange(updatePaintingPosition);
    folder.open();
}

// Slider-Werte aktualisieren wenn man ein anderes Bild auswaehlt
function syncGUIToSelectedPainting() {
    const t = paintings.find(p => p.userData.id === guiParams.targetID);
    if (!t) return;
    guiParams.posX = t.position.x;
    guiParams.posY = t.position.y;
    guiParams.posZ = t.position.z;
    gui.updateDisplay();
}

// Bild + Spotlight verschieben wenn man die Slider bewegt
function updatePaintingPosition() {
    const t = paintings.find(p => p.userData.id === guiParams.targetID);
    if (!t) return;
    t.position.set(guiParams.posX, guiParams.posY, guiParams.posZ);
    t.userData.baseY = guiParams.posY;
    const i = paintings.indexOf(t);
    if (i !== -1 && spotLights[i]) {
        spotLights[i].position.copy(computeSpotlightPosition(t));
        spotLights[i].target.updateMatrixWorld();
    }
}


// Klick-Erkennung: Bild angeklickt -> Infos anzeigen + Kamera fliegt hin
function onMouseClick(event) {
    // Klicks auf Regler und Schaltflächen gehören nicht zur Bildauswahl.
    if (renderer.xr.isPresenting || event.target.closest('#xr-controls, #ar-overlay, #resume-exploring, #instructions, .dg')) return;
    // Falls gerade ein Kameraflug laeuft, beenden
    if (cinematicMode) {
        cinematicMode = false;
        document.getElementById('infobox').classList.remove('visible');
        controls.lock();
        return;
    }
    if (controls.isLocked) {
        mouse.x = 0; // Fadenkreuz ist genau in der Mitte
        mouse.y = 0;
    } else {
        mouse.x = (event.clientX / innerWidth) * 2 - 1;
        mouse.y = -(event.clientY / innerHeight) * 2 + 1;
    }
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(paintings, true);
    const box = document.getElementById('infobox');

    if (hits.length > 0) {
        let root = hits[0].object;
        while (root.parent && root.parent !== scene) root = root.parent;
        document.getElementById('info-title').textContent = root.userData.title;
        document.getElementById('info-desc').textContent = root.userData.description;
        box.classList.add('visible');

        // Kamera fliegt vor das Bild (cinematic mode)
        if (controls.isLocked) {
            const normal = new THREE.Vector3(0, 0, 1);
            normal.applyAxisAngle(new THREE.Vector3(0, 1, 0), root.rotation.y);
            cinematicTarget.copy(root.position).add(normal.multiplyScalar(3.5));
            cinematicTarget.y = root.position.y;
            cinematicLookAt.copy(root.position);
            cinematicMode = true;
            controls.unlock();
        }
    } else {
        box.classList.remove('visible');
    }
}


// Fenstergroesse aendert sich -> Kamera und Renderer anpassen
function onWindowResize() {
    if (renderer.xr.isPresenting) return;
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
}


// Vor dem Wechsel in XR lassen wir die Maus frei und stoppen die Bewegung.
function resetDesktopControls() {
    cinematicMode = false;
    moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;
    velocity.set(0, 0, 0);
    if (controls.isLocked) controls.unlock();
    document.getElementById('infobox').classList.remove('visible');
}

// Dieselbe Schleife zeichnet das Museum am PC und in der Brille.
function animate(time, frame) {
    // Skulptur drehen und leicht schweben lassen
    if (floatingSculpture && !floatingSculpture.userData.held) {
        const t = performance.now() * 0.001;
        floatingSculpture.rotation.y = t * 0.6;
        floatingSculpture.rotation.x = Math.sin(t * 0.4) * 0.3;
        floatingSculpture.position.y = 1.5 + Math.sin(t * 0.8) * 0.05;
    }

    if (renderer.xr.isPresenting) {
        galleryXR.render(frame, time);
        prevTime = performance.now();
        return;
    }

    // Kameraflug zum Bild (smooth interpolation)
    if (cinematicMode) {
        camera.position.lerp(cinematicTarget, 0.05);
        camera.lookAt(cinematicLookAt);
    }

    // Bewegung berechnen
    const now = performance.now();
    if (controls.isLocked === true) {
        const delta = (now - prevTime) / 1000;

        // Reibung damit man nicht ewig gleitet
        velocity.x -= velocity.x * 10.0 * delta;
        velocity.z -= velocity.z * 10.0 * delta;

        direction.z = Number(moveForward) - Number(moveBackward);
        direction.x = Number(moveRight) - Number(moveLeft);
        direction.normalize();

        // Beschleunigung (mit Shift doppelt so schnell)
        const speed = isSprinting ? 80.0 : 40.0;
        if (moveForward || moveBackward) velocity.z -= direction.z * speed * delta;
        if (moveLeft || moveRight) velocity.x -= direction.x * speed * delta;

        controls.moveRight(-velocity.x * delta);
        controls.moveForward(-velocity.z * delta);


        // Kollisionserkennung
        const pos = controls.getObject().position;

        // Nicht durch Waende laufen
        pos.x = Math.max(-14.5, Math.min(14.5, pos.x));
        pos.z = Math.max(-14.5, Math.min(14.5, pos.z));

        // Nicht durch Bank und Vitrine laufen
        if (pos.x > -2 && pos.x < 4 && pos.z > 0.5 && pos.z < 3.5) {
            // Spieler rausschieben je nach Bewegungsrichtung
            if (Math.abs(velocity.x) > Math.abs(velocity.z)) {
                pos.x = velocity.x > 0 ? -2 : 4;
            } else {
                pos.z = velocity.z > 0 ? 0.5 : 3.5;
            }
        }

        // Nicht hinter die Absperrung bei der Mona Lisa
        if (pos.x > -2.2 && pos.x < 2.2 && pos.z < -12.5) {
            pos.z = -12.5;
        }
    }
    prevTime = now;

    // Hover-Erkennung: Fadenkreuz aendert sich wenn man auf ein Bild schaut
    if (controls.isLocked) {
        raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
        const hits = raycaster.intersectObjects(paintings, true);
        if (hits.length > 0) {
            let root = hits[0].object;
            while (root.parent && root.parent !== scene) root = root.parent;
            crosshairEl.classList.add('hover');
            hoverLabelEl.textContent = root.userData.title || '';
            hoverLabelEl.classList.add('visible');
        } else {
            crosshairEl.classList.remove('hover');
            hoverLabelEl.classList.remove('visible');
        }
    }

    renderer.render(scene, camera);
}


// Los geht's
init();
renderer.setAnimationLoop(animate);
