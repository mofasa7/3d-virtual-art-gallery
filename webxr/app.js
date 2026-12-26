/*
 * app.js - 3D Virtual Art Gallery
 *
 * Ein virtuelles Museum mit Three.js. Man kann sich frei im Raum bewegen,
 * Gemaelde anklicken und Infos dazu sehen. Die Bilder werden lokal geladen. Die Originale stammen unter anderem vom
 * Art Institute of Chicago.
 */

import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { GUI } from 'dat.gui';
import { constrainMovement, setupXR } from './xr.js?v=4';

// Globale Variablen
let scene, camera, renderer, controls;
let raycaster, mouse;
let gui, guiParams;
const paintings = [];    // alle Gemaelde-Meshes
const paintingFixtures = []; // Leuchte pro Gemaelde
const obstacleMeshes = [];
let obstacles, galleryXR, ledSwitch;
const ARTWORK_COUNT = 8;
let loadedPaintings = 0;
let failedPaintings = 0;

// sRGB-Eingabefarben werden in den linearen Farbraum umgerechnet.
THREE.ColorManagement.enabled = true;
const fixtureMetal = new THREE.MeshStandardMaterial({
    color: 0x626169, roughness: 0.52, metalness: 0.20
});
const fixtureLens = new THREE.MeshBasicMaterial({ color: 0xfff4de, toneMapped: false });
let floatingSculpture = null;

// Bewegung
let moveForward = false;
let moveBackward = false;
let moveLeft = false;
let moveRight = false;
let isSprinting = false;
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
const previousDesktopPosition = new THREE.Vector3();
let prevTime = performance.now();
let crosshairEl, hoverLabelEl;
let cinematicMode = false;
let infoHideTimer;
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
    renderer.toneMappingExposure = 1.0;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.useLegacyLights = false; // Lichtintensitaet nimmt mit 1/r^2 ab.
    document.body.appendChild(renderer.domElement);

    // First-Person Steuerung (wie bei einem Ego-Shooter)
    controls = new PointerLockControls(camera, document.body);
    const blocker = document.getElementById('blocker');
    const resumeButton = document.getElementById('resume-exploring');
    let hasEntered = false;

    document.getElementById('start-desktop').addEventListener('click', () => {
        if (loadedPaintings + failedPaintings === ARTWORK_COUNT) controls.lock();
    });
    resumeButton.addEventListener('click', () => controls.lock());
    controls.addEventListener('lock', () => {
        hasEntered = true;
        resumeButton.hidden = true;
        blocker.hidden = true;
    });
    controls.addEventListener('unlock', () => {
        moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;
        velocity.set(0, 0, 0);
        crosshairEl.classList.remove('hover');
        hoverLabelEl.classList.remove('visible');
        resumeButton.hidden = cinematicMode || renderer.xr.isPresenting;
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
        // Wenn gerade ein Kameraflug laeuft, abbrechen bei Tastendruck
        if (cinematicMode) {
            exitArtworkView();
            return;
        }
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
    ledSwitch = buildBaseboards();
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
    scene.updateMatrixWorld(true);
    obstacles = obstacleMeshes.map(object => new THREE.Box3().setFromObject(object));
    galleryXR = setupXR(renderer, scene, camera, paintings, floatingSculpture, resetDesktopControls, { obstacles, ledSwitch });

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
    const texture = loader.load('./textures/hardwood2_diffuse.jpg');
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(6, 6); // 6x6 Kachelung für die Raumgröße

    // Für moderne Three.js Versionen, um die Farben korrekt darzustellen
    texture.encoding = THREE.sRGBEncoding;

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
        emissiveIntensity: 0.7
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

    const label = document.createElement('canvas');
    label.width = 512;
    label.height = 192;
    const ctx = label.getContext('2d');
    const texture = new THREE.CanvasTexture(label);
    texture.encoding = THREE.sRGBEncoding;
    const switchMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.34),
        new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
    switchMesh.position.set(0, 1.65, 14.73);
    switchMesh.rotation.y = Math.PI;
    scene.add(switchMesh);

    let on = true;
    function updateSwitch() {
        ledMat.emissiveIntensity = on ? 0.7 : 0;
        ctx.fillStyle = '#202624';
        ctx.fillRect(0, 0, label.width, label.height);
        ctx.font = 'bold 42px sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('Baseboard LEDs', 25, 68);
        ctx.font = 'bold 48px sans-serif';
        ctx.fillStyle = on ? '#a5ebc2' : '#d0d5d3';
        ctx.fillText(on ? 'ON' : 'OFF', 25, 145);
        texture.needsUpdate = true;
    }

    switchMesh.userData.toggle = () => {
        on = !on;
        updateSwitch();
    };
    updateSwitch();
    return switchMesh;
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
    obstacleMeshes.push(benchGroup);
}


// Beleuchtung: indirektes Fuelllicht und die zentrale Deckenleuchte.
function setupLighting() {
    scene.add(new THREE.AmbientLight(0xffffff, 0.12));
    scene.add(new THREE.HemisphereLight(0xe4eaff, 0xc3aa90, 0.32));

    // Beide Lichtanteile sitzen unmittelbar vor dem leuchtenden Diffusor.
    const centerLight = new THREE.PointLight(0xfff0dc, 80, 30, 2);
    centerLight.position.set(0, 11.59, 0);
    scene.add(centerLight);

    const ceilingLight = new THREE.SpotLight(0xfff2e3, 185, 30, Math.PI / 3, 0.85, 2);
    ceilingLight.position.copy(centerLight.position);
    ceilingLight.castShadow = true;
    ceilingLight.shadow.mapSize.set(2048, 2048);
    scene.add(ceilingLight, ceilingLight.target);
}

// Richtet ein zylindrisches Strahlergehaeuse auf sein beleuchtetes Objekt aus.
// Die Linse sitzt genau dort, wo die Lichtquelle beginnt.
function createSpotHead(aperture, target) {
    const head = new THREE.Group();
    head.position.copy(aperture);
    const axis = target.clone().sub(aperture).normalize();
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.16, 0.38, 24), fixtureMetal);
    body.position.y = -0.22;
    head.add(body);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.177, 0.025, 8, 32), fixtureMetal);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.018;
    head.add(rim);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.155, 32), fixtureLens);
    lens.rotation.x = -Math.PI / 2;
    lens.position.y = -0.005;
    head.add(lens);
    return head;
}

// Wandmontage, Ausleger, Strahler und Lichtquelle bleiben beim Verschieben verbunden.
function createPaintingFixture(frame, width, height) {
    const fixture = new THREE.Group();
    fixture.name = `Picture light: ${frame.userData.title}`;
    fixture.position.copy(frame.position);
    fixture.rotation.y = frame.rotation.y;

    const aperture = new THREE.Vector3(0, height / 2 + 0.76, 1.65);
    const target = new THREE.Vector3(0, -0.25, 0.08);
    const axis = target.clone().sub(aperture).normalize();
    const pivot = aperture.clone().addScaledVector(axis, -0.42);

    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.48, 0.12), fixtureMetal);
    mount.position.set(0, pivot.y, 0.03);
    fixture.add(mount);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, pivot.z), fixtureMetal);
    arm.position.set(0, pivot.y, pivot.z / 2);
    fixture.add(arm);

    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.10, 12, 12), fixtureMetal);
    joint.position.copy(pivot);
    fixture.add(joint);
    fixture.add(createSpotHead(aperture, target));

    const angle = Math.atan((width * 0.68) / aperture.distanceTo(target)) + 0.12;
    const spot = new THREE.SpotLight(0xfff4e3, 34, 12, angle, 0.78, 2);
    spot.position.copy(aperture);
    spot.target.position.copy(target);
    fixture.add(spot.target, spot);
    scene.add(fixture);
    paintingFixtures.push(fixture);
}

function updateArtworkStatus() {
    const button = document.getElementById('start-desktop');
    const hint = document.getElementById('artwork-status');
    const finished = loadedPaintings + failedPaintings;
    button.disabled = finished < ARTWORK_COUNT;
    hint.hidden = finished === ARTWORK_COUNT && !failedPaintings;
    hint.textContent = finished < ARTWORK_COUNT ? 'Loading paintings…'
        : `${loadedPaintings}/${ARTWORK_COUNT} paintings loaded. Reload to retry missing artwork.`;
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
    innerMat.position.z = 0.077;
    frame.add(innerMat);

    // Das eigentliche Bild (als Child vom Rahmen, damit alles zusammen bleibt)
    const material = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    const texture = new THREE.TextureLoader().load(url, () => {
        loadedPaintings++;
        updateArtworkStatus();
    }, undefined, (error) => {
        console.error(`Could not load painting: ${title}`, error);
        failedPaintings++;
        material.map = null;
        material.color.setHex(0x9a8b7b);
        material.needsUpdate = true;
        updateArtworkStatus();
    });
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    material.map = texture;
    const canvas = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    canvas.name = 'Artwork texture';
    canvas.position.z = 0.082;
    canvas.castShadow = true;
    canvas.receiveShadow = true;
    frame.add(canvas);

    // Metadaten speichern fuer Klick-Interaktion
    frame.userData = { id, title, description: desc, baseY: y };

    scene.add(frame);
    paintings.push(frame);
    createPaintingFixture(frame, w, h);


}


// Alle 8 Gemaelde laden und an den Waenden platzieren
function loadArtworks() {

    // Hintere Wand
    createPainting('art_1', 'Mona Lisa',
        'Leonardo da Vinci, c. 1503–1519  •  High Renaissance\n\nPerhaps the most famous painting in the world, celebrated for her enigmatic smile and Leonardo\'s pioneering sfumato technique. Housed in the Louvre, Paris.',
        2.0, 3.0, 0, 4, -14.8, 0,
        './paintings/mona-lisa.jpg'
    );

    createPainting('art_2', 'American Gothic',
        'Grant Wood, 1930  •  Regionalism\n\nThis iconic double portrait of a stern farmer and his daughter before a Carpenter Gothic house became an instant symbol of rural American identity. Art Institute of Chicago.',
        2.0, 2.42, 8.8, 4, -14.8, 0,
        './paintings/american-gothic.jpg'
    );

    // Linke Wand
    createPainting('art_3', 'The Bedroom',
        'Vincent van Gogh, 1889  •  Post-Impressionism\n\nVan Gogh painted three versions of his bedroom in the Yellow House at Arles. With its bold, flat areas of color and tilting perspective, the painting conveys both simple comfort and emotional intensity. Art Institute of Chicago.',
        3.2, 2.5, -14.8, 4, -5.025, Math.PI / 2,
        './paintings/the-bedroom.jpg'
    );

    createPainting('art_4', 'A Sunday on La Grande Jatte',
        'Georges Seurat, 1884–1886  •  Neo-Impressionism / Pointillism\n\nSeurat\'s masterpiece depicts Parisians relaxing on a Seine island. Composed entirely of tiny dots of pure color (pointillism), it revolutionized how artists thought about color and perception. Art Institute of Chicago.',
        3.3, 2.2, -14.8, 4, 5.025, Math.PI / 2,
        './paintings/la-grande-jatte.jpg'
    );

    // Rechte Wand
    createPainting('art_5', 'The Old Guitarist',
        'Pablo Picasso, 1903–1904  •  Blue Period\n\nThis haunting painting portrays a gaunt, blind old man hunched over his guitar in shades of blue. It reflects the poverty and suffering Picasso observed in Barcelona. Art Institute of Chicago.',
        2.01, 3.0, 14.8, 4, -4.7, -Math.PI / 2,
        './paintings/the-old-guitarist.jpg'
    );

    createPainting('art_6', 'Paris Street; Rainy Day',
        'Gustave Caillebotte, 1877  •  Impressionism\n\nThis grand-scale canvas captures a wet Parisian intersection with photographic precision. Its cool palette, crisp geometry, and sense of urban anonymity make it one of the most striking cityscapes of the 19th century. Art Institute of Chicago.',
        3.2, 2.43, 14.8, 4, 4.7, -Math.PI / 2,
        './paintings/paris-street.jpg'
    );

    // Vordere Wand
    createPainting('art_7', 'Water Lilies',
        'Claude Monet, 1906  •  Impressionism\n\nPart of Monet\'s legendary series of approximately 250 oil paintings depicting his flower garden at Giverny. These shimmering, almost abstract canvases anticipated Abstract Expressionism by decades. Art Institute of Chicago.',
        2.5, 2.4, -4.52, 4, 14.8, Math.PI,
        './paintings/water-lilies.jpg'
    );

    createPainting('art_8', 'Time Transfixed',
        'René Magritte, 1938  •  Surrealism\n\nA locomotive emerges from a domestic fireplace in this quintessentially Surrealist image. Magritte disrupts everyday reality with calm precision, forcing the viewer to question the boundary between the ordinary and the impossible. Art Institute of Chicago.',
        1.97, 3.0, 4.52, 4, 14.8, Math.PI,
        './paintings/time-transfixed.jpg'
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

    // Ein zusaetzlicher Schienenstrahler zielt schraeg auf die Vitrine.
    const pivot = new THREE.Vector3(0, 11.74, 5);
    const axis = sculpture.position.clone().sub(pivot).normalize();
    const aperture = pivot.clone().addScaledVector(axis, 0.42);
    group.add(createSpotHead(aperture, sculpture.position));
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.23), fixtureMetal);
    mount.position.set(0, 11.76, 5);
    group.add(mount);
    const pSpot = new THREE.SpotLight(0xfff8e0, 110, 18, Math.PI / 17, 0.75, 2);
    pSpot.position.copy(aperture);
    const exhibitCenter = new THREE.Object3D();
    exhibitCenter.position.copy(sculpture.position);
    pSpot.target = exhibitCenter;
    group.add(pSpot, exhibitCenter);

    group.position.set(2.5, 0, 2);
    scene.add(group);
    obstacleMeshes.push(plate);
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
    texture.encoding = THREE.sRGBEncoding;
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
        obstacleMeshes.push(g);
    });
}


// Deckenleuchten: sichtbare Schienenstrahler mit passgenauen Lichtaustritten.
function buildTrackLighting() {
    const trackGeo = new THREE.BoxGeometry(22, 0.10, 0.13);
    [-7, 7].forEach(z => {
        const rail = new THREE.Mesh(trackGeo, fixtureMetal);
        rail.position.set(0, 11.88, z);
        scene.add(rail);

        [-10, -5, 0, 5, 10].forEach(x => {
            const mount = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.23), fixtureMetal);
            mount.position.set(x, 11.76, z);
            scene.add(mount);

            const aperture = new THREE.Vector3(x, 11.28, z);
            const target = new THREE.Vector3(x, 0, z);
            scene.add(createSpotHead(aperture, target));
            const spot = new THREE.SpotLight(0xfff3e5, 45, 19, Math.PI / 4, 0.80, 2);
            spot.position.copy(aperture);
            spot.target.position.copy(target);
            scene.add(spot, spot.target);
        });
    });
}

// Decke mit einer eingefassten, leuchtenden LED-Flaeche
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

    // Vier opale Diffusorfelder in einem realen Leuchtenrahmen.
    const panelMaterial = new THREE.MeshBasicMaterial({ color: 0xfff3df, toneMapped: false });
    const gap = 0.07;
    const panelSize = (S - gap) / 2;
    [-1, 1].forEach(x => {
        [-1, 1].forEach(z => {
            const panel = new THREE.Mesh(new THREE.BoxGeometry(panelSize, 0.045, panelSize), panelMaterial);
            panel.name = 'Ceiling luminaire diffuser';
            panel.position.set(x * (panelSize + gap) / 2, 11.64, z * (panelSize + gap) / 2);
            scene.add(panel);
        });
    });
    const crossX = new THREE.Mesh(new THREE.BoxGeometry(S, 0.08, gap), frameMat);
    const crossZ = new THREE.Mesh(new THREE.BoxGeometry(gap, 0.08, S), frameMat);
    crossX.position.y = crossZ.position.y = 11.63;
    scene.add(crossX, crossZ);


}



// dat.gui Panel zum Verschieben der Bilder per Schieberegler
function setupGUI() {
    gui = new GUI();
    gui.width = 310;

    guiParams = { targetID: 'art_1', posX: 0, posY: 4, posZ: -14.8 };

    const titleToID = {
        'Mona Lisa': 'art_1',
        'American Gothic': 'art_2',
        'The Bedroom': 'art_3',
        'A Sunday on La Grande Jatte': 'art_4',
        'The Old Guitarist': 'art_5',
        'Paris Street; Rainy Day': 'art_6',
        'Water Lilies': 'art_7',
        'Time Transfixed': 'art_8',
    };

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
    if (i !== -1) paintingFixtures[i].position.copy(t.position);
}


// Beim Verlassen des Bildmodus bleiben die Informationen kurz sichtbar.
function exitArtworkView() {
    cinematicMode = false;
    clearTimeout(infoHideTimer);
    infoHideTimer = setTimeout(() => {
        document.getElementById('infobox').classList.remove('visible');
    }, 2500);
    controls.lock();
}

// Klick-Erkennung: Bild angeklickt -> Infos anzeigen + Kamera fliegt hin
function onMouseClick(event) {
    if (renderer.xr.isPresenting || event.target.closest('#instructions, #xr-controls, #ar-overlay, #resume-exploring, .dg')) return;
    // Falls gerade ein Kameraflug laeuft, beenden
    if (cinematicMode) {
        exitArtworkView();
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
    const switchHit = raycaster.intersectObject(ledSwitch, false)[0];
    if (switchHit && (!hits.length || switchHit.distance < hits[0].distance)) {
        ledSwitch.userData.toggle();
        return;
    }
    const box = document.getElementById('infobox');

    if (hits.length > 0) {
        let root = hits[0].object;
        while (root.parent && root.parent !== scene) root = root.parent;
        document.getElementById('info-title').textContent = root.userData.title;
        document.getElementById('info-desc').textContent = root.userData.description;
        clearTimeout(infoHideTimer);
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
        clearTimeout(infoHideTimer);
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


function resetDesktopControls() {
    cinematicMode = false;
    clearTimeout(infoHideTimer);
    moveForward = moveBackward = moveLeft = moveRight = isSprinting = false;
    velocity.set(0, 0, 0);
    if (controls.isLocked) controls.unlock();
    document.getElementById('infobox').classList.remove('visible');
}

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
        const delta = Math.min((now - prevTime) / 1000, 0.05);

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

        const pos = controls.getObject().position;
        previousDesktopPosition.copy(pos);
        controls.moveRight(-velocity.x * delta);
        controls.moveForward(-velocity.z * delta);
        constrainMovement(previousDesktopPosition, pos, obstacles);
        pos.copy(previousDesktopPosition);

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
