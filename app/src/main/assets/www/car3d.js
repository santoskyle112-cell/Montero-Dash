/* 3D car view: grey Montero Sport (carbon hood, roof rack, awning) and Chloe the American Bully.
   Drawn with three.js. Driven by Car3D.update(sim) with live data. */
(function () {
  'use strict';
  var state = { sim: null, raf: 0, intro: 0, started: false, paused: false };

  function start(canvas) {

    const THREE = window.THREE;
    if (!THREE) return null;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    } catch (e) {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 2, 0.1, 200);

    // Studio-style reflections for the metallic paint
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.BoxGeometry(30, 14, 30), new THREE.MeshBasicMaterial({ color: 0x3a4148, side: THREE.BackSide })));
    const envPanel = (w, h, x, y, z, c) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    envPanel(16, 3, 0.01, 6.5, 0, 0xffffff);
    envPanel(7, 4, 13, 2.5, 6, 0xe4edf4);
    envPanel(7, 4, -13, 3, -6, 0xd2e2ee);
    envPanel(12, 2.2, 0, 1.2, -14, 0x8fdcff);
    envPanel(12, 2.2, 0, 1.2, 14, 0xffffff);
    scene.environment = pmrem.fromScene(env, 0.04).texture;

    const hemi = new THREE.HemisphereLight(0xe6f3ff, 0x0a0f14, 0.55);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(4, 8, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x3be0ff, 1.3);
    rim.position.set(-6, 3, -5);
    scene.add(rim);

    // ---- Car: modelled from the owner's photos (2016 Montero Sport GLS, grey) — no badges ----
    const car = new THREE.Group();
    car.scale.setScalar(0.96);
    scene.add(car);

    // Carbon-fibre weave texture for the wrapped hood
    const cc = document.createElement('canvas');
    cc.width = 128;
    cc.height = 128;
    const cx = cc.getContext('2d');
    cx.fillStyle = '#16181b';
    cx.fillRect(0, 0, 128, 128);
    for (let yy = 0; yy < 128; yy += 8) {
      for (let xx = 0; xx < 128; xx += 8) {
        const odd = ((xx + yy) / 8) % 2 === 0;
        const g = cx.createLinearGradient(xx, yy, odd ? xx + 8 : xx, odd ? yy : yy + 8);
        g.addColorStop(0, '#2a2e33');
        g.addColorStop(0.5, '#3a3f45');
        g.addColorStop(1, '#1b1e22');
        cx.fillStyle = g;
        cx.fillRect(xx + 0.5, yy + 0.5, 7, 7);
      }
    }
    const carbonTex = new THREE.CanvasTexture(cc);
    carbonTex.wrapS = THREE.RepeatWrapping;
    carbonTex.wrapT = THREE.RepeatWrapping;
    carbonTex.repeat.set(10, 12);
    carbonTex.encoding = THREE.sRGBEncoding;

    const paint = new THREE.MeshPhysicalMaterial({ color: 0x70767d, metalness: 0.6, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06 });
    const carbon = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: carbonTex, metalness: 0.4, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x080d12, metalness: 0.3, roughness: 0.04, clearcoat: 1 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.75, metalness: 0.1 });
    const gloss = new THREE.MeshPhysicalMaterial({ color: 0x0d0f12, roughness: 0.18, metalness: 0.2, clearcoat: 1 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xe6ecf0, metalness: 1, roughness: 0.1 });
    const silver = new THREE.MeshStandardMaterial({ color: 0xb4bcc3, metalness: 0.55, roughness: 0.4 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0c0e11, roughness: 0.92 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x7c838a, metalness: 0.85, roughness: 0.3 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf8ff, emissiveIntensity: 1.6 });
    const drlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.2 });
    const fogMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6d8, emissiveIntensity: 0.9 });
    const amberMat = new THREE.MeshStandardMaterial({ color: 0x8a5a10, emissive: 0xffa31a, emissiveIntensity: 0.6 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x4a0b08, emissive: 0xff2a1f, emissiveIntensity: 0.35 });
    const lensMat = new THREE.MeshStandardMaterial({ color: 0xd8dde2, metalness: 0.3, roughness: 0.2 });

    const ext = (shape, depth, bevel, mat) => {
      const g = new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelSegments: 5, curveSegments: 28 });
      g.translate(0, 0, -depth / 2);
      const m = new THREE.Mesh(g, mat);
      car.add(m);
      return m;
    };
    const box = (w, h, d, mat, x, y, z, rx, ry, rz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.rotation.set(rx || 0, ry || 0, rz || 0);
      car.add(m);
      return m;
    };
    const cyl = (r, len, mat, x, y, z, axis) => {
      const g = new THREE.CylinderGeometry(r, r, len, 24);
      if (axis === 'x') g.rotateZ(Math.PI / 2);
      if (axis === 'z') g.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, y, z);
      car.add(m);
      return m;
    };

    // Lower body side profile with wheel arches (front = +x, right side = +z)
    const body = new THREE.Shape();
    body.moveTo(-2.33, 0.34);
    body.lineTo(-1.88, 0.34);
    body.absarc(-1.4, 0.34, 0.48, Math.PI, 0, true);
    body.lineTo(0.92, 0.34);
    body.absarc(1.4, 0.34, 0.48, Math.PI, 0, true);
    body.lineTo(2.28, 0.34);
    body.lineTo(2.4, 0.5);
    body.lineTo(2.43, 0.86);
    body.lineTo(2.3, 1.03);
    body.lineTo(0.95, 1.14);
    body.lineTo(-1.45, 1.17);
    body.lineTo(-1.82, 1.3);
    body.lineTo(-2.3, 1.27);
    body.lineTo(-2.42, 1.0);
    body.lineTo(-2.41, 0.56);
    body.lineTo(-2.33, 0.34);
    ext(body, 1.68, 0.12, paint);

    // Glasshouse with blacked-out pillars and the rising rear quarter window
    const cab = new THREE.Shape();
    cab.moveTo(1.0, 1.07);
    cab.lineTo(0.98, 1.14);
    cab.lineTo(-0.1, 1.71);
    cab.lineTo(-1.6, 1.735);
    cab.lineTo(-2.08, 1.63);
    cab.lineTo(-2.28, 1.27);
    cab.lineTo(-2.2, 1.07);
    cab.lineTo(1.0, 1.07);
    ext(cab, 1.34, 0.08, glass);

    const roof = new THREE.Shape();
    roof.moveTo(-0.06, 1.7);
    roof.lineTo(-0.12, 1.745);
    roof.lineTo(-1.6, 1.775);
    roof.lineTo(-2.08, 1.665);
    roof.lineTo(-2.03, 1.63);
    roof.lineTo(-1.6, 1.73);
    roof.lineTo(-0.06, 1.7);
    ext(roof, 1.3, 0.06, paint);

    // Carbon-wrapped hood (from your photos)
    box(1.34, 0.02, 1.56, carbon, 1.62, 1.165, 0, 0, 0, -0.084);

    // Roof: silver rails, black flat rack, awning roll on the driver (left) side, rear spoiler
    [-1, 1].forEach((sd) => {
      box(1.6, 0.05, 0.06, silver, -0.85, 1.84, sd * 0.6, 0, 0, 0.02);
      [-0.2, -1.5].forEach((x) => box(0.06, 0.1, 0.06, trim, x, 1.9, sd * 0.6));
      box(1.95, 0.045, 0.045, trim, -0.85, 1.96, sd * 0.64);
    });
    for (let i = 0; i < 8; i++) {
      box(0.04, 0.035, 1.28, trim, -1.8 + i * 0.27, 1.96, 0);
    }
    box(0.045, 0.045, 1.28, trim, 0.12, 1.96, 0);
    box(0.045, 0.045, 1.28, trim, -1.82, 1.96, 0);
    cyl(0.08, 2.0, gloss, -0.8, 2.04, -0.66, 'x');
    cyl(0.082, 0.04, trim, 0.2, 2.04, -0.66, 'x');
    cyl(0.082, 0.04, trim, -1.8, 2.04, -0.66, 'x');
    box(0.28, 0.035, 1.42, gloss, -2.17, 1.685, 0, 0, 0, -0.22);
    box(0.04, 0.03, 0.5, tailMat, -2.27, 1.63, 0);

    [-1, 1].forEach((sd) => {
      // window visors with chrome edge, chrome beltline
      box(1.62, 0.05, 0.05, gloss, -0.85, 1.67, sd * 0.765, 0, 0, 0.015);
      box(1.62, 0.012, 0.012, chrome, -0.85, 1.64, sd * 0.79, 0, 0, 0.015);
      box(3.05, 0.025, 0.02, chrome, -0.55, 1.13, sd * 0.765);
      // chrome mirrors and door handles
      box(0.22, 0.15, 0.2, chrome, 0.8, 1.2, sd * 0.87);
      box(0.08, 0.06, 0.06, trim, 0.86, 1.15, sd * 0.79);
      box(0.13, 0.03, 0.02, chrome, 0.3, 1.02, sd * 0.975);
      box(0.13, 0.03, 0.02, chrome, -0.78, 1.04, sd * 0.975);
      // amber side marker on the front fender
      box(0.07, 0.03, 0.02, amberMat, 1.7, 0.98, sd * 0.968);
      // side steps (silver boards on black brackets) and lower cladding
      box(1.86, 0.04, 0.17, silver, 0, 0.33, sd * 1.02);
      box(1.86, 0.06, 0.05, trim, 0, 0.29, sd * 0.95);
      box(1.84, 0.12, 0.03, trim, 0, 0.44, sd * 0.975);

      // FRONT — chrome "shield" bars from headlight down to the fog lamp
      box(0.05, 0.5, 0.075, chrome, 2.5, 0.68, sd * 0.68, sd * 0.12, 0, 0);
      box(0.05, 0.06, 0.24, chrome, 2.47, 0.44, sd * 0.6);
      box(0.08, 0.1, 0.44, headMat, 2.41, 0.95, sd * 0.6, -sd * 0.12, 0, 0);
      box(0.05, 0.02, 0.4, drlMat, 2.46, 0.89, sd * 0.58, -sd * 0.12, 0, 0);
      cyl(0.05, 0.03, fogMat, 2.47, 0.41, sd * 0.72, 'x');

      // REAR — tall vertical tail lamps with white reverse section
      box(0.05, 0.66, 0.13, tailMat, -2.52, 0.9, sd * 0.82);
      box(0.052, 0.12, 0.08, lensMat, -2.522, 1.0, sd * 0.84);
      box(0.22, 0.5, 0.04, tailMat, -2.39, 0.97, sd * 0.975);
      box(0.04, 0.03, 0.2, tailMat, -2.51, 0.58, sd * 0.56);
    });
    box(0.06, 0.36, 1.06, gloss, 2.5, 0.72, 0);         // black hex grille
    box(0.055, 0.07, 1.2, gloss, 2.48, 0.95, 0);        // upper grille bar
    box(0.06, 0.1, 1.3, silver, 2.43, 0.33, 0);         // silver front skid
    box(0.07, 0.1, 1.72, trim, 2.45, 0.44, 0);          // lower front bumper
    box(0.03, 0.05, 1.3, chrome, -2.515, 1.0, 0);       // chrome tailgate garnish
    box(0.06, 0.05, 1.5, gloss, -2.5, 0.62, 0);         // rear bumper black strip
    for (let i = 0; i < 5; i++) box(0.03, 0.015, 0.1, chrome, -2.53, 0.62, -0.34 + i * 0.17);
    box(0.06, 0.08, 1.2, silver, -2.47, 0.36, 0);       // silver rear skid
    cyl(0.045, 0.2, trim, -2.45, 0.27, 0.55, 'x');       // exhaust tip (right side)

    // Wheels: tyre, gunmetal 6 twin-spoke alloys
    const wheels = [];
    const tireG = new THREE.CylinderGeometry(0.385, 0.385, 0.27, 48);
    tireG.rotateX(Math.PI / 2);
    const dishG = new THREE.CylinderGeometry(0.255, 0.255, 0.02, 40);
    dishG.rotateX(Math.PI / 2);
    const capG = new THREE.CylinderGeometry(0.055, 0.055, 0.04, 20);
    capG.rotateX(Math.PI / 2);
    const spokeG = new THREE.BoxGeometry(0.032, 0.2, 0.035);
    spokeG.translate(0, 0.155, 0);
    const lipG = new THREE.TorusGeometry(0.255, 0.018, 10, 48);
    [[1.4, 1], [1.4, -1], [-1.4, 1], [-1.4, -1]].forEach((pos) => {
      const sd = pos[1];
      const w = new THREE.Group();
      w.position.set(pos[0], 0.385, sd * 0.83);
      w.add(new THREE.Mesh(tireG, tireMat));
      const dish = new THREE.Mesh(dishG, trim);
      dish.position.z = sd * 0.06;
      w.add(dish);
      for (let i = 0; i < 6; i++) {
        [-0.13, 0.13].forEach((off) => {
          const sp = new THREE.Mesh(spokeG, rimMat);
          sp.rotation.z = i * Math.PI / 3 + off;
          sp.position.z = sd * 0.11;
          w.add(sp);
        });
      }
      const cap = new THREE.Mesh(capG, rimMat);
      cap.position.z = sd * 0.12;
      w.add(cap);
      const lip = new THREE.Mesh(lipG, rimMat);
      lip.position.z = sd * 0.125;
      w.add(lip);
      car.add(w);
      wheels.push(w);
    });

    const sc0 = () => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const x = c.getContext('2d');
      const g = x.createRadialGradient(64, 64, 8, 64, 64, 64);
      g.addColorStop(0, 'rgba(0,0,0,0.6)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, 128, 128);
      return c;
    };
    // ---- Chloe: blue & white American Bully with orange collar ----
    const furB = new THREE.MeshStandardMaterial({ color: 0x5f6772, roughness: 0.78 });
    const furW = new THREE.MeshStandardMaterial({ color: 0xf2ede9, roughness: 0.82 });
    const pinkM = new THREE.MeshStandardMaterial({ color: 0xe98aa0, roughness: 0.45 });
    const earInM = new THREE.MeshStandardMaterial({ color: 0xe9b3b8, roughness: 0.7 });
    const noseM = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.3 });
    const eyeM = new THREE.MeshStandardMaterial({ color: 0x140d08, roughness: 0.15, metalness: 0.1 });
    const collarM = new THREE.MeshStandardMaterial({ color: 0xe2761b, roughness: 0.55 });
    const sphG = new THREE.SphereGeometry(1, 24, 18);
    const sph = (r, mat, parent, x, y, z, sx, sy, sz) => {
      const m = new THREE.Mesh(sphG, mat);
      m.position.set(x, y, z);
      m.scale.set(r * (sx || 1), r * (sy || 1), r * (sz || 1));
      parent.add(m);
      return m;
    };
    const dog = new THREE.Group();
    dog.scale.setScalar(1.45);
    scene.add(dog);
    const dBody = new THREE.Group();
    dBody.position.y = 0.36;
    dog.add(dBody);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.3, 6, 16), furB);
    torso.rotation.z = Math.PI / 2;
    torso.scale.set(1.05, 1, 1.22);
    dBody.add(torso);
    [-1, 1].forEach((sd) => {
      sph(0.15, furB, dBody, -0.2, -0.01, sd * 0.075);   // muscular haunches
      sph(0.15, furB, dBody, 0.16, 0.02, sd * 0.065);    // broad shoulders
    });
    sph(0.135, furW, dBody, 0.25, -0.05, 0, 0.75, 1.1, 1.05);   // white chest bib
    sph(0.13, furB, dBody, 0.3, 0.12, 0, 1, 1, 1.1);           // neck
    sph(0.1, furW, dBody, 0.37, 0.07, 0.02);                    // white throat
    const collarG = new THREE.Group();
    collarG.position.set(0.32, 0.13, 0);
    collarG.rotation.z = 0.6;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.024, 10, 32), collarM);
    collar.rotation.y = Math.PI / 2;
    collarG.add(collar);
    dBody.add(collarG);

    const head = new THREE.Group();
    head.position.set(0.46, 0.22, 0);
    dBody.add(head);
    sph(0.155, furW, head, 0, 0, 0, 1.0, 0.9, 1.12);             // big blocky white head
    sph(0.105, furB, head, -0.015, 0.06, -0.085, 1, 0.9, 0.8);    // grey patch over the left eye and ear
    sph(0.09, furW, head, 0.12, -0.05, 0, 1, 0.8, 1.25);          // muzzle
    [-1, 1].forEach((sd) => {
      sph(0.055, furW, head, 0.12, -0.085, sd * 0.06);            // jowls
      sph(0.02, eyeM, head, 0.125, 0.04, sd * 0.075);             // eyes
    });
    sph(0.036, noseM, head, 0.21, -0.02, 0, 0.7, 0.75, 1.25);     // nose
    const ears = [];
    [-1, 1].forEach((sd) => {
      const pivot = new THREE.Group();
      pivot.position.set(-0.03, 0.11, sd * 0.11);
      head.add(pivot);
      const ear = sph(0.065, sd < 0 ? furB : furW, pivot, 0.01, 0.03, sd * 0.03, 0.55, 0.85, 0.22);
      ear.rotation.x = sd * 0.9;
      sph(0.045, earInM, pivot, 0.02, 0.025, sd * 0.02, 0.45, 0.7, 0.12).rotation.x = sd * 0.9;
      pivot.userData.sd = sd;
      ears.push(pivot);
    });
    const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.07, 4, 10), pinkM);
    tongue.position.set(0.135, -0.12, 0.025);
    tongue.scale.set(0.55, 1, 1.35);
    tongue.rotation.z = 0.35;
    head.add(tongue);

    const legs = [];
    const legG = new THREE.CapsuleGeometry(0.055, 0.17, 4, 12);
    [[0.2, 1, 0], [0.2, -1, 0.35], [-0.21, 1, Math.PI], [-0.21, -1, Math.PI + 0.35]].forEach((L) => {
      const pivot = new THREE.Group();
      pivot.position.set(L[0], -0.05, L[1] * 0.105);
      const upper = new THREE.Mesh(legG, furB);
      upper.position.y = -0.13;
      pivot.add(upper);
      sph(0.06, furW, pivot, 0.025, -0.285, 0, 1.25, 0.6, 1);     // white toes
      pivot.userData.phase = L[2];
      pivot.userData.rear = L[0] < 0;
      dBody.add(pivot);
      legs.push(pivot);
    });
    const tail = new THREE.Group();
    tail.position.set(-0.33, 0.06, 0);
    const tailM = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.12, 4, 8), furB);
    tailM.position.y = 0.08;
    tail.add(tailM);
    tail.rotation.z = 0.9;
    dBody.add(tail);

    const dogShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc0()), transparent: true, depthWrite: false }));
    dogShadow.rotation.x = -Math.PI / 2;
    dogShadow.position.y = 0.011;
    scene.add(dogShadow);
    // Name tag that appears when Chloe sits
    const tc = document.createElement('canvas');
    tc.width = 256;
    tc.height = 96;
    const tx = tc.getContext('2d');
    tx.fillStyle = 'rgba(9,15,22,0.88)';
    tx.strokeStyle = '#E2761B';
    tx.lineWidth = 6;
    tx.beginPath();
    if (tx.roundRect) tx.roundRect(6, 10, 244, 76, 38); else tx.rect(6, 10, 244, 76);
    tx.fill();
    tx.stroke();
    tx.fillStyle = '#FFFFFF';
    tx.font = '600 44px Rajdhani, Inter, sans-serif';
    tx.textAlign = 'center';
    tx.textBaseline = 'middle';
    tx.fillText('CHLOE', 128, 50);
    const tagMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(tc), transparent: true, depthTest: false, opacity: 0 });
    const nameTag = new THREE.Sprite(tagMat);
    nameTag.scale.set(0.95, 0.36, 1);
    nameTag.renderOrder = 10;
    scene.add(nameTag);
    const dogSt = { mode: 'run', t: 0, x: -3.55, z: 0.45, prev: 0, armed: false, ph: 0, pitch: 0, roll: 0, yaw: 0, sit: 0, lift: 0 };
    

    // Soft contact shadow
    const sc = document.createElement('canvas');
    sc.width = 128;
    sc.height = 128;
    const ctx = sc.getContext('2d');
    const gr = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.7)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 128, 128);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.0), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    scene.add(shadow);

    // Road, moving lane dashes and a glowing grid
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x0c1824, roughness: 0.85, metalness: 0.1 });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(160, 9.4), roadMat);
    road.rotation.x = -Math.PI / 2;
    scene.add(road);
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xcfe6f5 });
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x3be0ff });
    const dashG = new THREE.BoxGeometry(2.4, 0.01, 0.12);
    const dashes = [];
    for (let i = 0; i < 26; i++) {
      [-2.0, 2.0].forEach((z) => {
        const d = new THREE.Mesh(dashG, dashMat);
        d.position.set(-52 + i * 4, 0.006, z);
        scene.add(d);
        dashes.push(d);
      });
    }
    [-4.5, 4.5].forEach((z) => {
      const e = new THREE.Mesh(new THREE.BoxGeometry(160, 0.01, 0.1), edgeMat);
      e.position.set(0, 0.006, z);
      scene.add(e);
    });
    let grid = null;
    const makeGrid = (color, opacity) => {
      if (grid) scene.remove(grid);
      grid = new THREE.GridHelper(160, 80, color, color);
      grid.material.transparent = true;
      grid.material.opacity = opacity;
      grid.position.y = 0.003;
      scene.add(grid);
    };
    scene.fog = new THREE.Fog(0x04070b, 13, 40);

    
    state.intro = performance.now();
    const st = { roll: 0, pitch: 0, wheel: 0, road: 0, mode: '', accent: '', body: '' };
    let last = performance.now();

    const loop = (now) => {
      state.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const sim = state.sim || { speed: 0, brake: 0, gas: 0, roll: 0, pitch: 0, gLat: 0, mode: 'dark', accent: '#3BE0FF', body: '#70767D', bg: '#04070B' };

      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      if (!cw || !ch) return; // car view hidden: skip drawing to save battery
      if (cw && ch && (cw !== st.w || ch !== st.h)) {
        st.w = cw;
        st.h = ch;
        renderer.setSize(cw, ch, false);
        camera.aspect = cw / ch;
        camera.updateProjectionMatrix();
      }

      if (sim.mode !== st.mode || sim.accent !== st.accent) {
        st.mode = sim.mode;
        st.accent = sim.accent;
        const light = sim.mode === 'light';
        scene.fog.color.set(sim.bg);
        roadMat.color.set(light ? '#D3DDE6' : '#0C1824');
        dashMat.color.set(light ? '#FFFFFF' : '#CFE6F5');
        edgeMat.color.set(sim.accent);
        rim.color.set(sim.accent);
        hemi.intensity = light ? 0.9 : 0.55;
        key.intensity = light ? 1.8 : 1.5;
        makeGrid(sim.accent, light ? 0.18 : 0.12);
      }
      if (sim.body !== st.body) {
        st.body = sim.body;
        paint.color.set(sim.body);
      }

      const v = sim.speed / 3.6;
      st.wheel -= (v / 0.385) * dt;
      wheels.forEach((w) => { w.rotation.z = st.wheel; });
      st.road = (st.road + v * dt * 0.6) % 4;
      for (let i = 0; i < dashes.length; i++) {
        dashes[i].position.x = -52 + Math.floor(i / 2) * 4 - st.road;
      }
      if (grid) grid.position.x = -(st.road % 2);

      const tRoll = (sim.roll * Math.PI / 180) * 0.6 + sim.gLat * 0.06;
      const tPitch = sim.brake * 0.035 - sim.gas * 0.00015;
      const ease = Math.min(1, dt * 4);
      st.roll += (tRoll - st.roll) * ease;
      st.pitch += (tPitch - st.pitch) * ease;
      car.rotation.x = st.roll;
      car.rotation.z = -st.pitch;
      car.position.y = Math.sin(now / 170) * 0.005 * Math.min(1, v / 5);
      tailMat.emissiveIntensity = 0.35 + sim.brake * 3.2;

      // ---- Dog behaviour: chase, tumble when you slow to 10–15 km/h, catch up, sit when stopped ----
      const spd = sim.speed;
      const vVis = (spd / 3.6) * 0.6;
      const followX = -3.6;
      const followZ = 0.45;
      const sitX = -1.7;
      const sitZ = 1.85;
      if (spd > 20) dogSt.armed = true;
      if ((dogSt.mode === 'run' || dogSt.mode === 'catch') && dogSt.armed && dogSt.prev > 15 && spd <= 15 && spd >= 4) {
        dogSt.mode = 'fall';
        dogSt.t = 0;
        dogSt.armed = false;
      }
      dogSt.prev = spd;
      dogSt.t += dt;
      let freq = 0;
      let amp = 0;
      let dPitch = 0;
      let dYaw = 0;
      let dSit = 0;
      let dRoll = null;
      let dLift = 0;
      if (dogSt.mode === 'run') {
        freq = 9 + Math.min(spd, 90) * 0.06;
        amp = 0.75;
        dogSt.x += (followX - dogSt.x) * Math.min(1, dt * 2);
        dogSt.z += (followZ - dogSt.z) * Math.min(1, dt * 2);
        if (spd < 2.5) { dogSt.mode = 'toSit'; dogSt.t = 0; }
      } else if (dogSt.mode === 'fall') {
        const T = dogSt.t;
        if (T < 1.35) dogSt.x -= Math.max(vVis, 2.4) * dt * (1 - T / 1.6);
        if (T < 0.22) {
          dPitch = -1.2 * (T / 0.22);
        } else if (T < 1.15) {
          const k2 = (T - 0.22) / 0.93;
          dPitch = -1.2 * (1 - k2);
          dRoll = k2 * Math.PI * 2;
          dLift = Math.sin(k2 * Math.PI) * 0.12;
        } else {
          dRoll = Math.PI * 2;
          dPitch = 0;
          dLift = -0.12;
        }
        if (T > 1.5) { dogSt.mode = 'getup'; dogSt.t = 0; dogSt.roll = 0; }
      } else if (dogSt.mode === 'getup') {
        dRoll = Math.sin(dogSt.t * 38) * 0.3 * Math.max(0, 1 - dogSt.t / 0.7);
        dogSt.x -= vVis * dt * 0.5;
        if (dogSt.t > 0.7) { dogSt.mode = spd < 2.5 ? 'toSit' : 'catch'; dogSt.t = 0; }
      } else if (dogSt.mode === 'catch') {
        freq = 13;
        amp = 0.95;
        dPitch = -0.08;
        dogSt.x += 3.4 * dt;
        dogSt.z += (followZ - dogSt.z) * Math.min(1, dt * 2);
        if (dogSt.x >= followX - 0.05) dogSt.mode = 'run';
        if (spd < 2.5) { dogSt.mode = 'toSit'; dogSt.t = 0; }
      } else if (dogSt.mode === 'toSit') {
        const ddx = sitX - dogSt.x;
        const ddz = sitZ - dogSt.z;
        const dist = Math.sqrt(ddx * ddx + ddz * ddz);
        freq = 7;
        amp = 0.45;
        if (dist > 0.05) {
          const stp = Math.min(dist, 1.8 * dt);
          dogSt.x += (ddx / dist) * stp;
          dogSt.z += (ddz / dist) * stp;
          dYaw = Math.atan2(-ddz, ddx);
        }
        if (dist < 0.08) { dogSt.mode = 'sit'; dogSt.t = 0; }
        if (spd > 5) dogSt.mode = 'catch';
      } else if (dogSt.mode === 'sit') {
        dSit = 1;
        dYaw = -2.4;
        if (spd > 5) { dogSt.mode = 'catch'; dogSt.t = 0; }
      }
      if (dogSt.x < -5.9) dogSt.x = -5.9;
      dogSt.ph += freq * dt;
      const ezD = Math.min(1, dt * 6);
      dogSt.pitch += (dPitch - dogSt.pitch) * (dogSt.mode === 'fall' ? 1 : ezD);
      dogSt.yaw += (dYaw - dogSt.yaw) * Math.min(1, dt * 4);
      dogSt.sit += (dSit - dogSt.sit) * Math.min(1, dt * 5);
      dogSt.lift += (dLift - dogSt.lift) * ezD;
      if (dRoll !== null) dogSt.roll = dRoll; else dogSt.roll += (0 - dogSt.roll) * ezD;
      const gal = Math.sin(dogSt.ph);
      dog.position.set(dogSt.x, 0, dogSt.z);
      dog.rotation.y = dogSt.yaw;
      dBody.position.y = 0.36 + Math.abs(gal) * 0.05 * amp + dogSt.lift - dogSt.sit * 0.06;
      dBody.rotation.set(dogSt.roll, 0, dogSt.pitch + gal * 0.1 * amp + dogSt.sit * 0.55);
      legs.forEach((lg) => {
        const swing = Math.sin(dogSt.ph + lg.userData.phase) * amp;
        lg.rotation.z = lg.userData.rear ? swing - dogSt.sit * 1.25 : swing - dogSt.sit * 0.45;
      });
      ears.forEach((ep) => { ep.rotation.x = ep.userData.sd * Math.sin(dogSt.ph * 2) * 0.35 * amp; });
      tail.rotation.x = Math.sin(now * (dogSt.mode === 'sit' ? 0.025 : 0.012)) * (dogSt.mode === 'sit' ? 0.7 : 0.25);
      tongue.visible = dogSt.mode !== 'fall';
      head.rotation.z = -dogSt.sit * 0.35;
      dogShadow.position.set(dogSt.x, 0.011, dogSt.z);
      nameTag.position.set(dogSt.x, 1.45 + Math.sin(now / 400) * 0.03, dogSt.z);
      tagMat.opacity = Math.max(0, Math.min(1, (dogSt.sit - 0.4) / 0.5));
      nameTag.visible = tagMat.opacity > 0.01;

      const k = Math.min(1, (now - state.intro) / 5200);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      const endA = Math.PI - 0.55;
      const a = endA - (1 - e) * Math.PI * 2 + (k >= 1 ? sim.gLat * 0.25 : 0);
      const R = 9.6 - (1 - e) * 1.2;
      const hgt = 2.6 - (1 - e) * 1.2;
      camera.position.set(Math.cos(a) * R, hgt, Math.sin(a) * R);
      camera.lookAt(0.15, 0.95, 0);
      renderer.render(scene, camera);
    };
    state.raf = requestAnimationFrame(loop);
      return true;
  }

  window.Car3D = {
    init: function (canvas) {
      if (state.started) return true;
      try {
        state.started = !!start(canvas);
      } catch (e) {
        console.error('3D view failed', e);
        state.started = false;
      }
      return state.started;
    },
    update: function (sim) { state.sim = sim; },
    replay: function () { state.intro = performance.now(); },
    started: function () { return state.started; }
  };
})();
