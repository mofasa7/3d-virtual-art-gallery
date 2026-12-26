import * as THREE from 'three';

const VR = 'immersive-vr';
const AR = 'immersive-ar';
const VR_WALK_SPEED = 2.3;
const VR_RENDER_SCALE = 0.92;

export function setupXR(renderer, museum, camera, paintings, sculpture, resetDesktopControls,
    { obstacles = [], ledSwitch = null } = {}) {
    const xr = renderer.xr;
    const shadowMap = renderer.shadowMap;
    xr.enabled = true;

    const vrButton = document.getElementById('enter-vr');
    const launchVRButton = document.getElementById('launch-vr');
    const launchARButton = document.getElementById('launch-ar');
    const launchStatus = document.getElementById('launch-status');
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
    let arReferenceSpace = null;
    let useFreeSpacePlacement = false;
    let freeSpacePlacementReady = false;
    const placementMatrix = new THREE.Matrix4();
    let holdingController = null;
    let previousARTime = 0;
    let previousVRTime = null;
    let hasSafeViewerPosition = false;
    let turnReady = true;
    let desktopShadowUpdates = null;
    const sculptureHome = sculpture.parent;
    const sculptureCastsShadow = sculpture.castShadow;
    const sculpturePosition = new THREE.Vector3();
    const sculptureRotation = new THREE.Quaternion();

    // Beim Teleport bewegen wir Kamera und Controller zusammen.
    const player = new THREE.Group();
    museum.add(player);

    sculpture.userData.title = 'Golden Sculpture';
    sculpture.userData.description = 'A rotating gold-colored icosahedron. Its shape is made from twenty triangular faces.';
    const markerMaterial = new THREE.MeshBasicMaterial({ color: 0x6adac4, side: THREE.DoubleSide });
    const markerGeometry = new THREE.CircleGeometry(0.42, 24);
    const markers = paintings.map(() => {
        const marker = new THREE.Mesh(markerGeometry, markerMaterial.clone());
        marker.rotation.x = -Math.PI / 2;
        marker.visible = false;
        museum.add(marker);
        return marker;
    });
    const targets = [...paintings, sculpture, ...markers];
    if (ledSwitch) targets.push(ledSwitch);

    const card = createInfoCard();
    museum.add(card.mesh);

    const raycaster = new THREE.Raycaster();
    raycaster.far = 18;
    const direction = new THREE.Vector3();
    const viewerPosition = new THREE.Vector3();
    const viewerRotation = new THREE.Quaternion();
    const forward = new THREE.Vector3();
    const step = new THREE.Vector3();
    const headOffset = new THREE.Vector3();
    const safeViewerPosition = new THREE.Vector3();
    const desiredViewerPosition = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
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
    const arIntensity = renderer.useLegacyLights === false ? 2 * Math.PI : 2;
    arScene.add(new THREE.HemisphereLight(0xffffff, 0x888888, arIntensity));
    const arLight = new THREE.DirectionalLight(0xffffff, arIntensity);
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
        sculpture.castShadow = false;
        shadowMap.needsUpdate = true;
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
        sculpture.castShadow = sculptureCastsShadow;
        shadowMap.needsUpdate = true;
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
        return raycaster.intersectObjects(targets, false).find(hit => hit.object.visible);
    }

    function selectInVR(controller) {
        if (activeMode !== VR || holdingController) return;
        const hit = findTarget(controller);
        if (!hit) {
            card.mesh.visible = false;
            return;
        }

        const target = hit.object;
        if (target === ledSwitch) {
            ledSwitch.userData.toggle();
            card.mesh.visible = false;
            return;
        }
        const viewer = xr.getCamera();
        viewerPosition.setFromMatrixPosition(viewer.matrixWorld);
        if (markers.includes(target)) {
            // Ein echter Schritt in der Brille soll den Landepunkt nicht verschieben.
            player.position.x += target.position.x - viewerPosition.x;
            player.position.z += target.position.z - viewerPosition.z;
            hasSafeViewerPosition = false;
            card.mesh.visible = false;
            return;
        }

        card.write(target.userData.title, target.userData.description);
        viewerRotation.setFromRotationMatrix(viewer.matrixWorld);
        direction.set(0, 0, -1).applyQuaternion(viewerRotation);
        card.mesh.position.copy(viewerPosition).addScaledVector(direction, 1.6);
        card.mesh.position.y -= 0.65;
        card.mesh.lookAt(viewerPosition);
        card.mesh.visible = true;
    }

    function clearHover() {
        for (const [material, color] of hoverColors) {
            (material.emissive || material.color).setHex(color);
        }
        hoverColors.clear();
    }

    function moveInVR(frame, time) {
        const referenceSpace = xr.getReferenceSpace();
        const pose = referenceSpace && frame?.getViewerPose(referenceSpace);
        if (!pose || !Number.isFinite(time)) return;
        const delta = previousVRTime === null ? 0 : Math.min(Math.max((time - previousVRTime) / 1000, 0), 0.05);
        previousVRTime = time;

        const { position, orientation } = pose.transform;
        headOffset.set(position.x, 0, position.z).applyAxisAngle(up, player.rotation.y);
        viewerPosition.copy(player.position).add(headOffset);

        const sources = Array.from(activeSession.inputSources);
        const left = readThumbstick(sources.find(source => source.handedness === 'left'));
        const right = readThumbstick(sources.find(source => source.handedness === 'right'));
        const stick = left ?? right;

        // Keep the head in place when turning the rig.
        if (!right || Math.abs(right.x) < 0.3) turnReady = true;
        if (left && right && turnReady && Math.abs(right.x) > 0.65) {
            const turn = -Math.sign(right.x) * Math.PI / 6;
            player.rotation.y += turn;
            headOffset.applyAxisAngle(up, turn);
            player.position.x = viewerPosition.x - headOffset.x;
            player.position.z = viewerPosition.z - headOffset.z;
            turnReady = false;
        }

        desiredViewerPosition.copy(viewerPosition);
        const magnitude = stick ? Math.hypot(stick.x, stick.y) : 0;
        if (magnitude > 0.2) {
            viewerRotation.set(orientation.x, orientation.y, orientation.z, orientation.w);
            forward.set(0, 0, -1).applyQuaternion(viewerRotation);
            forward.y = 0;
            if (forward.lengthSq() < 0.0001) {
                // Use the headset's right axis when looking straight up or down.
                forward.set(1, 0, 0).applyQuaternion(viewerRotation).cross(up).negate();
                forward.y = 0;
            }
            forward.normalize().applyAxisAngle(up, player.rotation.y);
            const speed = VR_WALK_SPEED * (Math.min(magnitude, 1) - 0.2) / (0.8 * magnitude);
            step.set(-forward.z, 0, forward.x).multiplyScalar(stick.x)
                .addScaledVector(forward, -stick.y).multiplyScalar(speed * delta);
            desiredViewerPosition.add(step);
        }
        if (!hasSafeViewerPosition) safeViewerPosition.copy(viewerPosition);
        hasSafeViewerPosition = true;
        constrainMovement(safeViewerPosition, desiredViewerPosition, obstacles);
        player.position.x += safeViewerPosition.x - viewerPosition.x;
        player.position.z += safeViewerPosition.z - viewerPosition.z;
    }

    function drawVR(frame, time) {
        moveInVR(frame, time);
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
        const viewer = useFreeSpacePlacement && referenceSpace && frame?.getViewerPose(referenceSpace);
        freeSpacePlacementReady = Boolean(viewer);
        if (viewer) {
            const { position, orientation } = viewer.transform;
            viewerRotation.set(orientation.x, orientation.y, orientation.z, orientation.w);
            direction.set(0, 0, -1.5).applyQuaternion(viewerRotation);
            placementMatrix.makeTranslation(position.x + direction.x, position.y + direction.y - 0.23, position.z + direction.z);
        }
        const message = freeSpacePlacementReady
            ? 'Use the trigger or tap to place the sculpture in front of you.'
            : pose ? 'Use the trigger or tap to place the sculpture.' : 'Move your device to find a surface.';
        if (arStatus.textContent !== message) arStatus.textContent = message;
        document.getElementById('ar-adjustments').hidden = !placedSculpture.visible;
        renderer.render(arScene, camera);
    }

    function placeSculpture() {
        if (!reticle.visible && !freeSpacePlacementReady) return;
        // Beim Tippen übernehmen wir die aktuelle Position des Rings.
        placedSculpture.matrix.copy(reticle.visible ? reticle.matrix : placementMatrix);
        placedSculpture.matrixWorldNeedsUpdate = true;
        placedSculpture.visible = true;
    }

    function keepARPlacement(event) {
        if (event.transform) {
            xr.setReferenceSpace(xr.getReferenceSpace().getOffsetReferenceSpace(event.transform));
        }
    }

    function finishSession() {
        releaseSculpture(holdingController);
        if (desktopShadowUpdates !== null) {
            shadowMap.autoUpdate = desktopShadowUpdates;
            shadowMap.needsUpdate = true;
            desktopShadowUpdates = null;
        }
        hitSource?.cancel();
        hitSource = null;
        arReferenceSpace?.removeEventListener('reset', keepARPlacement);
        arReferenceSpace = null;
        useFreeSpacePlacement = freeSpacePlacementReady = false;
        activeSession = null;
        activeMode = null;
        previousVRTime = null;
        hasSafeViewerPosition = false;
        turnReady = true;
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
        updateButtons();
        showSupport();
    }

    async function enter(mode) {
        if (activeSession || opening) return;
        opening = true;
        updateButtons();
        setStatus(mode === VR ? 'Starting immersive VR…' : 'Starting AR…');
        let session;

        try {
            session = mode === VR
                ? await navigator.xr.requestSession(VR)
                : await navigator.xr.requestSession(AR, {
                    optionalFeatures: ['hit-test', 'dom-overlay'],
                    domOverlay: { root: arOverlay }
                });
            activeSession = session;
            activeMode = mode;
            desktopPosition.copy(camera.position);
            desktopRotation.copy(camera.quaternion);
            session.addEventListener('end', finishSession, { once: true });
            resetDesktopControls();
            camera.position.set(0, 0, 0);
            camera.quaternion.identity();

            if (mode === VR) {
                // The local tracking space starts at the headset. Place it at eye height in the gallery.
                player.position.set(0, 1.65, 8);
                player.rotation.y = 0;
                player.add(camera);
                markers.forEach((marker, index) => {
                    // The paintings' local +Z axes face into the gallery.
                    paintings[index].localToWorld(marker.position.set(0, 0, 4.5));
                    marker.position.y = 0.025;
                    marker.position.x = THREE.MathUtils.clamp(marker.position.x, -14.5, 14.5);
                    marker.position.z = THREE.MathUtils.clamp(marker.position.z, -14.5, 14.5);
                    marker.visible = !overlapsObstacle(marker.position.x, marker.position.z, obstacles);
                });
                // The gallery is static in VR. Refresh its shadows on entry and when the sculpture is moved.
                desktopShadowUpdates = shadowMap.autoUpdate;
                shadowMap.autoUpdate = false;
                shadowMap.needsUpdate = true;
            } else {
                arOverlay.hidden = false;
                arStatus.textContent = 'Move your device to find a surface.';
                session.addEventListener('select', placeSculpture);
            }
            xr.setReferenceSpaceType('local');
            xr.setFramebufferScaleFactor(mode === VR ? VR_RENDER_SCALE : 1);
            await xr.setSession(session);

            if (mode === AR && activeSession === session) {
                arReferenceSpace = xr.getReferenceSpace();
                arReferenceSpace.addEventListener('reset', keepARPlacement);
                let source = null;
                try {
                    const viewerSpace = await session.requestReferenceSpace('viewer');
                    source = await session.requestHitTestSource({ space: viewerSpace, entityTypes: ['plane'] });
                } catch {
                    // Passthrough works without hit testing. Offer placement relative to the viewer.
                }
                if (activeSession === session) {
                    hitSource = source;
                    useFreeSpacePlacement = !source;
                } else {
                    source?.cancel();
                }
            }
        } catch (error) {
            console.warn('Could not start XR:', error);
            if (activeSession === session && session) await session.end().catch(finishSession);
            const label = mode === VR ? 'immersive VR' : 'AR';
            const detail = error?.message || error?.name;
            setStatus(detail ? `Could not start ${label}. ${detail}` : `Could not start ${label}.`);
        } finally {
            opening = false;
            updateButtons();
        }
    }

    let vrSupported = false;
    let arSupported = false;
    let opening = false;

    function updateButtons() {
        const busy = opening || Boolean(activeSession);
        launchVRButton.disabled = vrButton.disabled = busy || !vrSupported;
        launchARButton.disabled = arButton.disabled = busy || !arSupported;
    }

    function setStatus(message) {
        status.textContent = launchStatus.textContent = message;
    }

    function showSupport() {
        if (!navigator.xr) {
            setStatus('WebXR is unavailable in this browser. Open the live HTTPS page directly in Meta Quest Browser.');
            return;
        }
        if (!vrSupported && !arSupported) {
            setStatus('This browser reports that immersive VR and AR are unavailable. Open the live page directly in Meta Quest Browser.');
            return;
        }
        const vr = vrSupported ? 'VR: left stick to walk, right stick to turn.' : 'Immersive VR is unavailable in this browser.';
        const ar = arSupported ? 'AR: place the sculpture in your space.' : 'Immersive AR is unavailable in this browser.';
        setStatus(`${vr} ${ar}`);
    }

    async function checkSupport() {
        if (navigator.xr) {
            [vrSupported, arSupported] = await Promise.all([
                navigator.xr.isSessionSupported(VR).catch(() => false),
                navigator.xr.isSessionSupported(AR).catch(() => false)
            ]);
        }
        updateButtons();
        showSupport();
    }

    vrButton.addEventListener('click', () => enter(VR));
    launchVRButton.addEventListener('click', () => enter(VR));
    arButton.addEventListener('click', () => enter(AR));
    launchARButton.addEventListener('click', () => enter(AR));
    exitAR.addEventListener('beforexrselect', event => event.preventDefault());
    exitAR.addEventListener('click', () => activeSession?.end());
    checkSupport();

    return {
        render(frame, time) {
            if (activeMode === AR) drawAR(frame);
            else if (activeMode === VR) drawVR(frame, time);
        }
    };
}

function readThumbstick(source) {
    const axes = source?.gamepad?.axes;
    if (!axes || axes.length < 2) return null;
    const offset = axes.length >= 4 ? 2 : 0;
    return { x: axes[offset], y: axes[offset + 1] };
}

export function constrainMovement(position, desired, obstacles) {
    const x = THREE.MathUtils.clamp(desired.x, -14.5, 14.5);
    const z = THREE.MathUtils.clamp(desired.z, -14.5, 14.5);
    const distance = Math.max(Math.abs(x - position.x), Math.abs(z - position.z));
    const steps = Math.max(1, Math.ceil(distance / 0.12));
    const dx = (x - position.x) / steps;
    const dz = (z - position.z) / steps;

    // Resolve each axis separately so diagonal movement can slide along an obstacle.
    for (let i = 0; i < steps; i++) {
        const nextX = position.x + dx;
        if (!overlapsObstacle(nextX, position.z, obstacles)) position.x = nextX;
        const nextZ = position.z + dz;
        if (!overlapsObstacle(position.x, nextZ, obstacles)) position.z = nextZ;
    }
}

function overlapsObstacle(x, z, obstacles) {
    const clearance = 0.3;
    return obstacles.some(({ min, max }) => x > min.x - clearance && x < max.x + clearance
        && z > min.z - clearance && z < max.z + clearance);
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
