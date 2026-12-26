import * as THREE from 'three';

const VR = 'immersive-vr';
const AR = 'immersive-ar';

export function setupXR(renderer, museum, camera, paintings, sculpture, resetDesktopControls) {
    const xr = renderer.xr;
    xr.enabled = true;

    const vrButton = document.getElementById('enter-vr');
    const arButton = document.getElementById('enter-ar');
    const status = document.getElementById('xr-status');
    const arOverlay = document.getElementById('ar-overlay');
    const arStatus = document.getElementById('ar-status');
    const exitAR = document.getElementById('exit-ar');
    const desktopPosition = new THREE.Vector3();
    const desktopRotation = new THREE.Quaternion();
    let activeSession = null;
    let activeMode = null;
    let hitSource = null;
    let holdingController = null;
    let previousARTime = 0;
    const sculptureHome = sculpture.parent;
    const sculpturePosition = new THREE.Vector3();
    const sculptureRotation = new THREE.Quaternion();

    // Beim Teleport bewegen wir Kamera und Controller zusammen.
    const player = new THREE.Group();
    museum.add(player);

    sculpture.userData.title = 'Golden Sculpture';
    sculpture.userData.description = 'A rotating gold-colored icosahedron. Its shape is made from twenty triangular faces.';
    const markerMaterial = new THREE.MeshBasicMaterial({ color: 0x6adac4, side: THREE.DoubleSide });
    const markers = [[0, 8], [-9, 7], [9, 7], [-8, -6], [8, -6], [0, -10], [4.5, 0]]
        .map(([x, z]) => {
            const marker = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), markerMaterial.clone());
            marker.rotation.x = -Math.PI / 2;
            marker.position.set(x, 0.025, z);
            marker.visible = false;
            museum.add(marker);
            return marker;
        });
    const targets = [...paintings, sculpture, ...markers];

    const card = createInfoCard();
    museum.add(card.mesh);

    const raycaster = new THREE.Raycaster();
    raycaster.far = 18;
    const direction = new THREE.Vector3();
    const viewerPosition = new THREE.Vector3();
    const viewerRotation = new THREE.Quaternion();
    const hoverColors = new Map();
    const controllers = [0, 1].map(index => {
        const controller = xr.getController(index);
        const beam = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
            new THREE.LineBasicMaterial({ color: 0xc3e7df })
        );
        controller.add(beam);
        player.add(controller);
        controller.addEventListener('select', () => selectInVR(controller));
        controller.addEventListener('squeezestart', () => grabSculpture(controller));
        controller.addEventListener('squeezeend', () => releaseSculpture(controller));
        controller.addEventListener('disconnected', () => releaseSculpture(controller));
        return { controller, beam };
    });

    // In AR zeichnen wir nur die Skulptur und den Ring über dem Kamerabild.
    const arScene = new THREE.Scene();
    arScene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2));
    const arLight = new THREE.DirectionalLight(0xffffff, 2);
    arLight.position.set(1, 3, 2);
    arScene.add(arLight);

    const reticle = new THREE.Mesh(
        new THREE.RingGeometry(0.09, 0.11, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x6adac4, side: THREE.DoubleSide })
    );
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    arScene.add(reticle);

    const placedSculpture = new THREE.Group();
    placedSculpture.matrixAutoUpdate = false;
    placedSculpture.visible = false;
    const arSculpture = new THREE.Mesh(sculpture.geometry, sculpture.material);
    arSculpture.position.y = 0.23;
    placedSculpture.add(arSculpture);
    arScene.add(placedSculpture);

    // Mit der Griff-Taste holen wir die Skulptur zum Controller.
    function grabSculpture(controller) {
        if (activeMode !== VR || holdingController || findTarget(controller)?.object !== sculpture) return;
        sculpturePosition.copy(sculpture.position);
        sculptureRotation.copy(sculpture.quaternion);
        holdingController = controller;
        sculpture.userData.held = true;
        controller.add(sculpture);
        sculpture.position.set(0, 0, -0.5);
        sculpture.quaternion.identity();
        card.mesh.visible = false;
    }

    function releaseSculpture(controller) {
        if (!holdingController || holdingController !== controller) return;
        // Beim Loslassen kommt sie zurück in die Vitrine.
        sculptureHome.add(sculpture);
        sculpture.position.copy(sculpturePosition);
        sculpture.quaternion.copy(sculptureRotation);
        sculpture.userData.held = false;
        holdingController = null;
    }

    function changeSculpture(rotation, size) {
        if (activeMode !== AR || !placedSculpture.visible) return;
        arSculpture.rotation.y += rotation;
        const scale = THREE.MathUtils.clamp(arSculpture.scale.x + size, 0.4, 2);
        arSculpture.scale.setScalar(scale);
        // Auch die Höhe wächst mit, damit die Skulptur auf der Fläche bleibt.
        arSculpture.position.y = 0.23 * scale;
    }

    const arButtons = document.querySelectorAll('#ar-adjustments button');
    for (const button of arButtons) {
        button.addEventListener('beforexrselect', event => event.preventDefault());
        button.addEventListener('click', () => {
            if (button.id === 'reset-sculpture') {
                arSculpture.rotation.y = 0;
                changeSculpture(0, 1 - arSculpture.scale.x);
            } else {
                changeSculpture(Number(button.dataset.rotation || 0), Number(button.dataset.size || 0));
            }
        });
    }

    function findTarget(controller) {
        controller.updateWorldMatrix(true, false);
        raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
        raycaster.ray.direction.set(0, 0, -1).transformDirection(controller.matrixWorld);
        return raycaster.intersectObjects(targets, false)[0];
    }

    function selectInVR(controller) {
        if (activeMode !== VR || holdingController) return;
        const hit = findTarget(controller);
        if (!hit) {
            card.mesh.visible = false;
            return;
        }

        const target = hit.object;
        const viewer = xr.getCamera();
        viewerPosition.setFromMatrixPosition(viewer.matrixWorld);
        if (markers.includes(target)) {
            // Ein echter Schritt in der Brille soll den Landepunkt nicht verschieben.
            player.position.x += target.position.x - viewerPosition.x;
            player.position.z += target.position.z - viewerPosition.z;
            card.mesh.visible = false;
            return;
        }

        viewerRotation.setFromRotationMatrix(viewer.matrixWorld);
        direction.set(0, 0, -1).applyQuaternion(viewerRotation);
        if (Math.abs(direction.y) > 0.85) {
            controller.getWorldDirection(direction).negate();
        }
        direction.y = 0;
        if (direction.lengthSq() < 0.01) direction.set(0, 0, -1);
        direction.normalize();

        card.write(target.userData.title, target.userData.description);
        card.mesh.position.copy(viewerPosition).addScaledVector(direction, 1.65);
        card.mesh.lookAt(viewerPosition);
        card.mesh.visible = true;
    }

    function clearHover() {
        for (const [material, color] of hoverColors) {
            (material.emissive || material.color).setHex(color);
        }
        hoverColors.clear();
    }

    function drawVR() {
        clearHover();
        for (const { controller, beam } of controllers) {
            if (!controller.visible) continue;
            const hit = findTarget(controller);
            beam.scale.z = hit?.distance ?? 5;
            if (!hit) continue;

            const material = hit.object.material;
            const color = material.emissive || material.color;
            if (!hoverColors.has(material)) hoverColors.set(material, color.getHex());
            color.setHex(material.emissive ? 0x267868 : 0xffffff);
        }
        renderer.render(museum, camera);
    }

    function drawAR(frame) {
        const now = performance.now();
        const delta = Math.min((now - previousARTime) / 1000, 0.05);
        previousARTime = now;
        // In der Brille drehen und skalieren wir mit dem rechten Stick.
        const axes = activeSession.inputSources
            .find(source => source.handedness === 'right')?.gamepad?.axes;
        if (axes) {
            const offset = axes.length >= 4 ? 2 : 0;
            changeSculpture(Math.abs(axes[offset]) > 0.2 ? axes[offset] * delta : 0,
                Math.abs(axes[offset + 1]) > 0.2 ? -axes[offset + 1] * delta : 0);
        }
        const results = frame && hitSource ? frame.getHitTestResults(hitSource) : [];
        const referenceSpace = xr.getReferenceSpace();
        // Der Ring soll auf dem Boden oder Tisch liegen, nicht an der Wand.
        const pose = results
            .map(hit => hit.getPose(referenceSpace))
            .find(hitPose => hitPose && hitPose.transform.matrix[5] > 0.75);
        reticle.visible = Boolean(pose);
        if (pose) {
            reticle.matrix.fromArray(pose.transform.matrix);
            reticle.matrixWorldNeedsUpdate = true;
        }
        const message = pose ? 'Tap to place the sculpture.' : 'Move your device to find a surface.';
        if (arStatus.textContent !== message) arStatus.textContent = message;
        document.getElementById('ar-adjustments').hidden = !placedSculpture.visible;
        renderer.render(arScene, camera);
    }

    function placeSculpture() {
        if (!reticle.visible) return;
        // Beim Tippen übernehmen wir die aktuelle Position des Rings.
        placedSculpture.matrix.copy(reticle.matrix);
        placedSculpture.matrixWorldNeedsUpdate = true;
        placedSculpture.visible = true;
    }

    function finishSession() {
        releaseSculpture(holdingController);
        hitSource?.cancel();
        hitSource = null;
        activeSession = null;
        activeMode = null;
        clearHover();
        // Zurück an die Stelle, an der der Desktop-Modus verlassen wurde.
        museum.add(camera);
        camera.position.copy(desktopPosition);
        camera.quaternion.copy(desktopRotation);
        for (const marker of markers) marker.visible = false;
        card.mesh.visible = reticle.visible = placedSculpture.visible = false;
        arOverlay.hidden = true;
        arSculpture.rotation.y = 0;
        arSculpture.scale.setScalar(1);
        arSculpture.position.y = 0.23;
        document.getElementById('ar-adjustments').hidden = true;
        vrButton.disabled = !vrSupported;
        arButton.disabled = !arSupported;
        showSupport();
    }

    async function enter(mode) {
        if (activeSession || opening) return;
        opening = true;
        vrButton.disabled = arButton.disabled = true;
        status.textContent = 'Starting XR…';
        let session;

        try {
            const options = mode === VR
                ? { requiredFeatures: ['local-floor'] }
                : { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay'], domOverlay: { root: arOverlay } };
            session = await navigator.xr.requestSession(mode, options);
            activeSession = session;
            activeMode = mode;
            desktopPosition.copy(camera.position);
            desktopRotation.copy(camera.quaternion);
            session.addEventListener('end', finishSession, { once: true });
            resetDesktopControls();
            camera.position.set(0, 0, 0);
            camera.quaternion.identity();

            if (mode === VR) {
                player.position.set(0, 0, 8);
                player.add(camera);
                for (const marker of markers) marker.visible = true;
            } else {
                arOverlay.hidden = false;
                arStatus.textContent = 'Move your device to find a surface.';
                session.addEventListener('select', placeSculpture);
            }
            xr.setReferenceSpaceType(mode === VR ? 'local-floor' : 'local');
            await xr.setSession(session);

            if (mode === AR) {
                const viewerSpace = await session.requestReferenceSpace('viewer');
                const source = await session.requestHitTestSource({ space: viewerSpace, entityTypes: ['plane'] });
                if (activeSession === session) hitSource = source;
                else source.cancel();
            }
        } catch (error) {
            console.warn('Could not start XR:', error);
            if (activeSession === session && session) await session.end().catch(finishSession);
            vrButton.disabled = !vrSupported;
            arButton.disabled = !arSupported;
            status.textContent = 'Could not start this XR mode. Try again on a compatible device.';
        } finally {
            opening = false;
        }
    }

    let vrSupported = false;
    let arSupported = false;
    let opening = false;

    function showSupport() {
        const instructions = [];
        if (vrSupported) instructions.push('VR: trigger to select or teleport. Point at the sculpture and hold the grip button to pick it up.');
        if (arSupported) instructions.push('AR: place the sculpture on a surface. Use the buttons or the right thumbstick to rotate and resize it.');
        status.textContent = instructions.join(' ') ||
            'VR and AR are unavailable on this device. You can still explore with the mouse and keyboard.';
    }

    async function checkSupport() {
        if (navigator.xr) {
            [vrSupported, arSupported] = await Promise.all([
                navigator.xr.isSessionSupported(VR).catch(() => false),
                navigator.xr.isSessionSupported(AR).catch(() => false)
            ]);
        }
        vrButton.disabled = !vrSupported;
        arButton.disabled = !arSupported;
        showSupport();
    }

    vrButton.addEventListener('click', () => enter(VR));
    arButton.addEventListener('click', () => enter(AR));
    exitAR.addEventListener('beforexrselect', event => event.preventDefault());
    exitAR.addEventListener('click', () => activeSession?.end());
    checkSupport();

    return {
        render(frame) {
            if (activeMode === AR) drawAR(frame);
            else drawVR();
        }
    };
}

function createInfoCard() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.35, 0.675),
        new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
    );
    mesh.visible = false;

    function write(title, description) {
        ctx.fillStyle = '#172423';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#6adac4';
        ctx.fillRect(0, 0, 12, canvas.height);
        ctx.font = 'bold 48px sans-serif';
        ctx.fillText(title, 55, 87, 915);
        ctx.fillStyle = 'white';
        ctx.font = '35px sans-serif';

        // Wir brechen den Text nach der gemessenen Breite der Tafel um.
        let y = 156;
        for (const paragraph of description.split('\n\n')) {
            let line = '';
            for (const word of paragraph.split(' ')) {
                const next = line ? line + ' ' + word : word;
                if (ctx.measureText(next).width > 915) {
                    ctx.fillText(line, 55, y);
                    y += 43;
                    line = word;
                } else {
                    line = next;
                }
            }
            ctx.fillText(line, 55, y);
            y += 60;
        }
        texture.needsUpdate = true;
    }
    return { mesh, write };
}
