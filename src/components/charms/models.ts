import * as T from 'three';
import type { CharmId } from '../../utils/mysteryShop';

type Motion = (seconds: number) => void;
type Point = [number, number, number];

const INK = '#222449';
const GOLD = '#ffc664';

function mesh(parent: T.Group, geometry: T.BufferGeometry, color: string, position: Point) {
  const object = new T.Mesh(geometry, new T.MeshStandardMaterial({
    color, roughness: 0.52, metalness: 0.08,
  }));
  object.position.set(...position);
  parent.add(object);
  return object;
}

function oval(parent: T.Group, color: string, position: Point, radii: Point) {
  const part = mesh(parent, new T.SphereGeometry(1, 20, 14), color, position);
  part.scale.set(...radii);
  return part;
}

function taper(parent: T.Group, color: string, from: Point, to: Point, base: number, tip = 0) {
  const start = new T.Vector3(...from);
  const end = new T.Vector3(...to);
  const center = start.clone().lerp(end, 0.5);
  const part = mesh(parent, new T.CylinderGeometry(tip, base, start.distanceTo(end), 14), color, center.toArray());
  part.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), end.sub(start).normalize());
  return part;
}

function joint(parent: T.Group, position: Point) {
  const part = new T.Group();
  part.position.set(...position);
  parent.add(part);
  return part;
}

function ribbon(parent: T.Group, color: string, points: Point[], radius: number) {
  const curve = new T.CatmullRomCurve3(points.map((point) => new T.Vector3(...point)));
  mesh(parent, new T.TubeGeometry(curve, 28, radius, 9, false), color, [0, 0, 0]);
}

function dragon(root: T.Group): Motion {
  root.position.x = -0.45;
  const jade = '#29a974';
  const dark = '#15665a';
  const belly = '#e2c26c';
  const body = joint(root, [0, -0.1, 0]);
  const chest = oval(body, jade, [-0.18, 0, 0], [0.93, 0.52, 0.46]);
  for (const side of [-1, 1]) {
    for (let index = 0; index < 8; index += 1) {
      const x = -0.72 + index * 0.13;
      const y = 0.17 + Math.sin(index * 1.6) * 0.1;
      const z = 0.46 * Math.sqrt(Math.max(0, 1 - ((x + 0.18) / 0.93) ** 2 - (y / 0.52) ** 2));
      oval(body, index % 2 === 0 ? '#2dbe85' : '#23976c', [x, y, side * z], [0.087, 0.054, 0.029]);
    }
  }
  oval(body, belly, [0.02, -0.26, 0], [0.69, 0.28, 0.43]);
  taper(body, jade, [0.36, 0.05, 0], [0.89, 0.72, 0], 0.35, 0.24);

  const tail = joint(body, [-0.78, -0.03, 0]);
  ribbon(tail, dark, [[0, 0, 0], [-0.45, -0.05, 0.06], [-0.86, 0.03, 0.23], [-1.02, 0.28, 0.43]], 0.13);
  taper(tail, jade, [-1.01, 0.26, 0.42], [-1.16, 0.52, 0.65], 0.15);
  for (let index = 0; index < 5; index += 1) {
    const x = 0.3 - index * 0.24;
    taper(body, belly, [x, 0.39, 0], [x - 0.14, 0.68 - index * 0.025, 0], 0.12);
  }

  const wings = [-1, 1].map((side) => {
    const wing = joint(body, [-0.32, 0.25, side * 0.24]);
    const outline = new T.Shape();
    outline.moveTo(0, 0);
    outline.lineTo(1.27, 0.96);
    outline.lineTo(1.02, 0.12);
    outline.quadraticCurveTo(0.83, 0.34, 0.64, -0.18);
    outline.quadraticCurveTo(0.43, 0.03, 0.21, -0.24);
    outline.lineTo(0, 0);
    const membrane = mesh(wing, new T.ExtrudeGeometry(outline, {
      depth: 0.045, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.025, bevelSegments: 1,
    }), '#6f83d5', [0, 0, 0]);
    membrane.rotation.y = -side * 1.48;
    for (const [length, lift] of [[1.27, 0.96], [1.02, 0.12], [0.64, -0.18]]) {
      taper(wing, dark, [0, 0, 0], [Math.cos(1.48) * length, lift, side * Math.sin(1.48) * length], 0.045, 0.022);
    }
    return wing;
  });

  const head = joint(body, [0.9, 0.69, 0]);
  oval(head, jade, [0.04, 0.01, 0], [0.43, 0.33, 0.35]);
  oval(head, dark, [0.33, -0.065, 0], [0.31, 0.18, 0.29]);
  const jaw = joint(head, [0.07, -0.16, 0]);
  oval(jaw, jade, [0.24, -0.04, 0], [0.29, 0.095, 0.25]);
  for (const side of [-1, 1]) {
    oval(head, GOLD, [0.11, 0.12, side * 0.3], [0.105, 0.092, 0.05]);
    oval(head, INK, [0.15, 0.12, side * 0.337], [0.027, 0.063, 0.022]);
    oval(head, INK, [0.51, -0.015, side * 0.19], [0.043, 0.033, 0.032]);
    taper(head, '#f7e5b5', [-0.16, 0.23, side * 0.2], [-0.4, 0.62, side * 0.31], 0.105);
    taper(head, '#fff0da', [0.44, -0.14, side * 0.18], [0.42, -0.25, side * 0.18], 0.044);
    for (const x of [-0.63, 0.41]) {
      taper(body, jade, [x, -0.19, side * 0.28], [x + 0.09, -0.57, side * 0.43], 0.16, 0.09);
      oval(body, dark, [x + 0.14, -0.56, side * 0.43], [0.19, 0.09, 0.13]);
    }
  }

  const breath = joint(head, [0.53, -0.15, 0]);
  const flame = joint(breath, [0, 0, 0]);
  const firelight = new T.PointLight('#ff993e', 0, 2.5, 2);
  firelight.position.set(0.35, 0, 0.12);
  head.add(firelight);
  const outerFlame = taper(flame, '#ff6928', [0, 0, 0], [1.08, 0.16, 0], 0.11);
  outerFlame.material.emissive.set('#f94b19');
  outerFlame.material.emissiveIntensity = 0.75;
  const innerFlame = taper(flame, '#fff3a2', [0.015, 0, 0.016], [0.72, 0.08, 0.05], 0.075);
  innerFlame.material.emissive.set('#ffbf30');
  innerFlame.material.emissiveIntensity = 1.15;
  const sparks = Array.from({ length: 20 }, (_, index) => {
    const spark = oval(breath, index % 3 === 0 ? '#ffe37a' : '#ff5632', [0, 0, 0], [1, 1, 1]);
    spark.material.emissive.set(index % 3 === 0 ? '#ffb934' : '#fd471e');
    spark.material.emissiveIntensity = 0.85;
    return spark;
  });

  return (seconds) => {
    const phase = seconds % 4.8;
    const inhale = Math.sin(Math.min(phase / 0.85, 1) * Math.PI / 2) * Math.max(0, 1 - (phase - 0.85) / 1.5);
    const firePhase = phase - 0.85;
    const burst = firePhase > 0 && firePhase < 1.85
      ? Math.min(firePhase * 5, (1.85 - firePhase) * 4, 1) : 0;
    const flap = Math.sin(seconds * 4);
    body.position.y = -0.04 + Math.sin(seconds * 2.4) * 0.11 + burst * 0.09;
    body.rotation.z = Math.sin(seconds * 2.4) * 0.055 - burst * 0.1;
    chest.scale.y = 0.52 + Math.min(inhale, 1) * 0.06;
    wings[0].rotation.x = 0.22 + flap * (0.43 + burst * 0.25);
    wings[1].rotation.x = -0.22 - flap * (0.43 + burst * 0.25);
    tail.rotation.y = Math.sin(seconds * 3.1) * 0.28;
    head.rotation.z = Math.sin(seconds * 2.4) * 0.09 + inhale * 0.15 - burst * 0.14;
    head.position.x = 0.9 + burst * 0.11;
    breath.visible = burst > 0;
    flame.scale.x = (0.8 + 0.18 * Math.sin(seconds * 19)) * burst;
    flame.scale.y = 0.75 + 0.27 * Math.cos(seconds * 16);
    firelight.intensity = burst * (4.5 + Math.sin(seconds * 26) * 1.5);
    jaw.rotation.z = -0.035 - burst * 0.31;
    sparks.forEach((spark, index) => {
      const travel = (phase * 1.8 + index / sparks.length) % 1;
      const wobble = index * 2.399 + seconds * 2;
      const spread = 0.075 + travel * 0.23;
      const size = burst * 0.074 * (0.38 + 0.62 * Math.sin(travel * Math.PI));
      spark.position.set(travel * 1.45, Math.cos(wobble) * spread + travel * 0.18, Math.sin(wobble) * spread);
      spark.scale.set(size * (1.8 + travel), size, size);
    });
  };
}

function horse(root: T.Group): Motion {
  const coat = '#efe6dc';
  const mane = '#6465a3';
  oval(root, coat, [-0.34, 0, 0], [0.9, 0.47, 0.38]);
  taper(root, coat, [0.24, 0.05, 0], [0.65, 0.94, 0], 0.34, 0.2);
  ribbon(root, mane, [[0.53, 0.96, 0], [0.27, 0.64, 0], [0.18, 0.36, 0]], 0.16);
  const head = joint(root, [0.64, 0.82, 0]);
  const face = oval(head, coat, [0.14, -0.01, 0], [0.47, 0.25, 0.25]);
  face.rotation.z = -0.55;
  oval(head, '#c9a8a1', [0.42, -0.23, 0], [0.19, 0.15, 0.21]);
  for (const side of [-1, 1]) {
    oval(head, INK, [0.12, 0.065, side * 0.22], [0.055, 0.062, 0.028]);
    taper(head, coat, [-0.12, 0.16, side * 0.14], [-0.16, 0.52, side * 0.17], 0.09, 0.024);
  }
  const tail = joint(root, [-1.04, 0.18, 0]);
  ribbon(tail, mane, [[0, 0, 0], [-0.3, -0.17, 0], [-0.49, -0.59, 0.12]], 0.115);
  const legs = [-0.89, 0.28].flatMap((x) => [-0.25, 0.25].map((z) => {
    const leg = joint(root, [x, -0.24, z]);
    taper(leg, coat, [0, 0, 0], [0, -0.77, 0], 0.13, 0.075);
    oval(leg, '#5c5363', [0.04, -0.78, 0], [0.14, 0.09, 0.11]);
    return leg;
  }));
  return (seconds) => {
    root.position.y = Math.sin(seconds * 6.5) * 0.09;
    root.position.x = Math.sin(seconds * 1.3) * 0.13;
    root.rotation.z = Math.sin(seconds * 6.5) * 0.04;
    head.rotation.z = Math.sin(seconds * 6.5 + 0.6) * 0.13;
    tail.rotation.y = Math.sin(seconds * 4) * 0.42;
    legs.forEach((leg, index) => { leg.rotation.z = Math.sin(seconds * 6.5 + index * Math.PI / 2) * 0.4; });
  };
}

function person(root: T.Group, kind: 'santa' | 'princess' | 'naruto'): Motion {
  const santa = kind === 'santa';
  const princess = kind === 'princess';
  const suit = santa ? '#e94849' : princess ? '#c16ce2' : '#f48b36';
  const skin = '#efb389';
  const white = '#fff3e0';
  const body = joint(root, [0, -0.16, 0]);
  oval(body, suit, [0, 0, 0], [0.5, 0.58, 0.33]);
  const skirt = princess ? taper(body, '#af57d6', [0, -0.99, 0], [0, -0.05, 0], 0.78, 0.23) : null;
  if (princess) {
    for (let index = 0; index < 8; index += 1) {
      const angle = index * Math.PI / 4;
      taper(body, '#df9af2', [Math.cos(angle) * 0.7, -0.93, Math.sin(angle) * 0.7],
        [Math.cos(angle) * 0.3, -0.19, Math.sin(angle) * 0.3], 0.12, 0.045);
    }
    oval(body, GOLD, [0, 0.15, 0.31], [0.14, 0.16, 0.06]);
  } else {
    for (const side of [-1, 1]) {
      taper(body, santa ? suit : INK, [side * 0.23, -0.34, 0], [side * 0.25, -0.85, 0], 0.17, 0.13);
      oval(body, INK, [side * 0.25, -0.91, 0.09], [0.2, 0.13, 0.25]);
    }
    const sash = mesh(body, new T.CylinderGeometry(0.5, 0.5, 0.13, 24), INK, [0, -0.13, 0]);
    sash.scale.z = 0.72;
    if (santa) mesh(body, new T.BoxGeometry(0.2, 0.16, 0.08), GOLD, [0, -0.13, 0.38]);
  }

  const arms = [-1, 1].map((side) => {
    const arm = joint(body, [side * 0.41, 0.22, 0]);
    taper(arm, suit, [0, 0, 0], [side * 0.34, -0.29, 0.08], 0.16, 0.095);
    if (santa) oval(arm, white, [side * 0.34, -0.29, 0.08], [0.11, 0.115, 0.11]);
    oval(arm, santa ? '#55669d' : skin, [side * 0.43, -0.36, 0.09], [0.12, 0.12, 0.11]);
    return arm;
  });

  const head = joint(root, [0, 0.75, 0]);
  if (princess) oval(head, '#65406c', [0, -0.05, -0.13], [0.46, 0.64, 0.34]);
  oval(head, skin, [0, 0, 0], [0.42, 0.43, 0.36]);
  for (const side of [-1, 1]) {
    oval(head, INK, [side * 0.145, 0.055, 0.318], [0.048, 0.068, 0.032]);
    oval(head, '#fffafa', [side * 0.139, 0.073, 0.344], [0.015, 0.018, 0.012]);
    oval(head, '#ee8e91', [side * 0.24, -0.095, 0.281], [0.062, 0.035, 0.028]);
  }
  oval(head, '#a6455d', [0, -0.128, 0.343], [0.078, 0.037, 0.025]);
  if (santa) {
    oval(head, white, [0, -0.24, 0.13], [0.39, 0.37, 0.29]);
    oval(head, white, [-0.115, -0.07, 0.32], [0.14, 0.06, 0.075]);
    oval(head, white, [0.115, -0.07, 0.32], [0.14, 0.06, 0.075]);
    oval(head, skin, [0, -0.02, 0.38], [0.085, 0.063, 0.066]);
    oval(head, white, [0, 0.28, 0], [0.44, 0.11, 0.37]);
    taper(head, suit, [0, 0.33, 0], [0.42, 0.76, -0.03], 0.39);
    oval(head, white, [0.43, 0.76, -0.03], [0.14, 0.14, 0.14]);
  } else if (princess) {
    oval(head, '#65406c', [-0.09, 0.24, 0.17], [0.34, 0.17, 0.23]).rotation.z = -0.23;
    taper(head, GOLD, [0, 0.29, 0], [0, 0.49, 0], 0.3, 0.36);
    for (const x of [-0.24, 0, 0.24]) {
      taper(head, GOLD, [x, 0.43, 0.2], [x, 0.61 - Math.abs(x) * 0.35, 0.19], 0.097);
    }
    oval(head, '#ef6ea6', [0, 0.43, 0.32], [0.072, 0.087, 0.04]);
  } else {
    oval(head, GOLD, [0, 0.27, -0.06], [0.42, 0.25, 0.34]);
    for (let index = 0; index < 8; index += 1) {
      const angle = index * Math.PI / 4;
      taper(head, '#ffd865', [Math.cos(angle) * 0.25, 0.29, Math.sin(angle) * 0.24],
        [Math.cos(angle) * 0.56, 0.58 + index % 2 * 0.11, Math.sin(angle) * 0.48], 0.14);
    }
    const band = mesh(head, new T.CylinderGeometry(0.425, 0.425, 0.12, 24), INK, [0, 0.205, 0]);
    band.scale.z = 0.85;
    mesh(head, new T.BoxGeometry(0.29, 0.105, 0.07), '#c5d0e3', [0, 0.205, 0.353]);
    ribbon(root, '#5377cf', [[0.17, 0.94, -0.3], [0.46, 0.83, -0.45], [0.66, 0.62, -0.49]], 0.048);
    for (const side of [-1, 1]) for (let line = 0; line < 3; line += 1) {
      taper(head, '#995c57', [side * 0.22, -0.048 - line * 0.046, 0.31],
        [side * 0.32, -0.065 - line * 0.046, 0.277], 0.013, 0.013);
    }
  }

  return (seconds) => {
    root.position.y = Math.sin(seconds * (santa ? 2.4 : 3)) * 0.09;
    head.rotation.z = Math.sin(seconds * 2) * 0.1;
    arms[1].rotation.z = santa ? 1.65 + Math.sin(seconds * 5.8) * 0.36 : 0.24 + Math.sin(seconds * 3.2) * 0.37;
    arms[0].rotation.z = princess ? -0.5 + Math.sin(seconds * 2.1) * 0.34 : -0.17;
    if (skirt) {
      const curtsey = Math.max(0, Math.cos(seconds * 1.35)) ** 3;
      root.position.y -= curtsey * 0.16;
      head.rotation.x = curtsey * 0.14;
      body.rotation.z = Math.sin(seconds * 2.8) * 0.11;
    }
    if (kind === 'naruto') {
      const step = Math.sin(seconds * 2.1);
      body.rotation.y = step * 0.24;
      body.rotation.x = Math.max(0, step) * 0.24;
      arms[1].rotation.x = -0.54 - step * 0.32;
      arms[0].rotation.x = -0.54 + step * 0.32;
    }
  };
}

export function buildCharm(id: Extract<CharmId, 'dragon' | 'santa' | 'horse' | 'princess' | 'naruto'>, root: T.Group): Motion {
  switch (id) {
    case 'dragon': return dragon(root);
    case 'horse': return horse(root);
    case 'santa':
    case 'princess':
    case 'naruto': return person(root, id);
  }
}
