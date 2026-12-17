import { useEffect, useRef, useState } from 'react';
import * as T from 'three';
import { CHARMS, companionPortrait, type CharmId } from '../utils/mysteryShop';
import { buildCharm } from './charms/models';

export const houses = [
  { name: 'Fern Lodge', x: -11, z: -10, color: '#8b8a69' },
  { name: 'Ember House', x: 11, z: -10, color: '#aa785d' },
  { name: 'Moon Cabin', x: -11, z: 10, color: '#7986a4' },
  { name: 'Old Mill', x: 11, z: 10, color: '#807387' },
];

interface Point { x: number; z: number; floor?: number }

export interface ArenaPlayer extends Point {
  id: string;
  name: string;
  companion: string;
  ready: boolean;
  connected: boolean;
  alive: boolean;
  stamina: number;
  jump: number;
  crouch: boolean;
  hidden: boolean;
  key: boolean;
  safe: boolean;
  spotted: boolean;
  completed: number;
  failed: string | null;
  survived: number | null;
}

export interface ArenaSnapshot {
  id: string;
  phase: 'lobby' | 'round' | 'chase' | 'finished';
  round: number;
  challenge: string;
  target: number;
  remaining: number | null;
  elapsed: number;
  doors: boolean[];
  monster: Point;
  players: ArenaPlayer[];
}

const modelIds = ['dragon', 'santa', 'horse', 'princess', 'naruto'] as const;
type ModelId = typeof modelIds[number];
const knownCompanion = (id: string): CharmId =>
  Object.prototype.hasOwnProperty.call(CHARMS, id) ? id as CharmId : 'dragon';

function createStage(scene: T.Scene, quality: 'standard' | 'low') {
  const materials = new Map<string, T.MeshStandardMaterial>();
  function box(group: T.Group, w: number, h: number, d: number, color: string, x: number, y: number, z: number) {
    let material = materials.get(color);
    if (!material) {
      material = new T.MeshStandardMaterial({ color, roughness: .84 });
      materials.set(color, material);
    }
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = quality === 'standard' && h > .35;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  const town = new T.Group();
  const plaza = new T.Group();
  const tunnel = new T.Group();
  tunnel.visible = false;
  scene.add(town, plaza, tunnel);
  box(tunnel, 39, .3, 3.5, '#3d384f', 0, -3.12, 0);
  for (const z of [-1.85, 1.85]) box(tunnel, 39, 1.4, .24, '#6b5760', 0, -2.3, z);
  for (let x = -18; x < 19; x += 4) {
    box(tunnel, .26, .65, .26, '#ad8274', x, -2.6, -1.5);
    box(tunnel, .26, .65, .26, '#ad8274', x, -2.6, 1.5);
  }
  box(town, 44, .5, 44, '#435c44', 0, -.29, 0);
  box(plaza, 16, .5, 16, '#403d61', 0, -.28, 0);
  box(plaza, 12, .1, 12, '#564a6a', 0, 0, 0);
  box(town, 42, .07, 4.6, '#4c4a57', 0, 0, 0);
  box(town, 4.6, .07, 42, '#53525c', 0, 0, 0);
  for (const z of [-2.75, 2.75]) box(town, 41, .16, .88, '#8e8491', 0, .04, z);
  for (const x of [-2.75, 2.75]) box(town, .88, .16, 41, '#8e8491', x, .04, 0);

  const stripe = new T.InstancedMesh(new T.BoxGeometry(.9, .015, .11), new T.MeshStandardMaterial({ color: '#b1a480' }), 18);
  const matrix = new T.Matrix4();
  for (let i = 0; i < stripe.count; i++) stripe.setMatrixAt(i, matrix.makeTranslation(-20 + (i % 9) * 5, .045, i < 9 ? .65 : -.65));
  town.add(stripe);
  const grass = new T.InstancedMesh(new T.ConeGeometry(.18, .55, 3), new T.MeshStandardMaterial({ color: '#76905c' }), quality === 'standard' ? 180 : 80);
  for (let i = 0; i < grass.count; i++) {
    const x = 5 + (i * 1.37) % 15, z = 5 + (i * 2.53) % 15;
    grass.setMatrixAt(i, matrix.makeTranslation(i % 2 ? x : -x, .17, i % 4 < 2 ? z : -z));
  }
  town.add(grass);

  const homes = houses.map(({ x, z, color }, id) => {
    const group = new T.Group();
    town.add(group);
    group.position.set(x, 0, z);
    const floor = box(group, 8, .22, 8, id === 3 ? '#51404a' : '#766051', 0, 0, 0);
    floor.material = floor.material.clone();
    const upper = box(group, 7.6, .14, 5.4, '#5b4355', 0, 2.55, -1.05);
    upper.visible = false;
    box(group, .34, 2.45, 8, color, -4, 1.23, 0);
    box(group, .34, 2.45, 8, color, 4, 1.23, 0);
    box(group, 8, 2.68, .34, color, 0, 1.34, -4);
    for (const side of [-1, 1]) {
      box(group, 2.7, 2.12, .34, color, side * 2.65, 1.06, 4);
      box(group, .8, .62, .05, '#e6af63', side * 2.6, 1.28, -3.8);
      box(group, 1.25, .85, .15, '#35415a', side * 2.5, 2.92, -3.96);
    }
    const roof = box(group, 8.7, .28, 2.45, id === 3 ? '#312739' : '#483344', 0, 3.12, -3.15);
    roof.rotation.x = .18;
    box(group, 6.7, .14, 1, '#63484a', 0, 2.48, 3.79);
    for (let i = 0; i < 7; i++) box(group, .65, .66, .15, '#4a3339', -3 + i, 2.87, 4.14);
    box(group, 3.1, .1, 1.3, '#7a7175', 0, .04, 4.6);
    box(group, 2.7, .2, .63, '#a09189', 0, .07, 4.17);
    const hinge = new T.Group();
    hinge.position.set(-1.3, .05, 4);
    group.add(hinge);
    const door = box(hinge, 2.6, 2.15, .14, '#784b38', 1.3, 1.08, 0);
    door.material = door.material.clone();
    box(hinge, .14, .12, .2, '#dfaf67', 2.22, 1.0, .08);
    box(group, 1.25, .52, 1.05, '#627887', -2.9, .31, -2.7);
    box(group, 1.08, .16, .36, '#c9c3b7', -2.9, .64, -3);
    box(group, 1.75, .67, .95, '#574932', 2.6, .37, -2.7);
    box(group, 1.65, .08, .93, '#9c9697', 2.6, .74, -2.7);
    box(group, .95, 1.38, .48, '#68483c', 2.88, .73, .6);
    box(group, 2.1, .08, 1.3, '#834858', 1.3, .15, -1);
    for (let step = 0; step < 5; step++) {
      box(group, 1.08, .14 + step * .32, .31, '#9d7667', -2.3, .05 + step * .15, 1.27 - step * .31);
    }
    return { floor, upper, door, hinge };
  });
  const lamps: T.Mesh<T.BoxGeometry, T.MeshStandardMaterial>[] = [];
  for (const x of [-16, -6, 6, 16]) for (const z of [-3.2, 3.2]) {
    box(town, .12, 2.8, .12, '#333047', x, 1.4, z);
    const light = box(town, .45, .19, .31, '#fde3a1', x, 2.85, z);
    light.material = light.material.clone();
    light.material.emissive.set('#ffb85b');
    lamps.push(light);
    box(town, 1.4, .43, .42, '#715745', x + 1.45, .26, z);
  }
  for (const x of [-18, 18]) {
    box(town, 2.6, .14, 2.6, '#45405c', x, .03, 0);
    for (let i = -2; i <= 2; i++) box(town, .1, .12, 2.1, '#9a91b4', x + i * .37, .13, 0);
  }
  for (const x of [-20, 20]) for (const z of [-17, -12, 6, 16, 20]) {
    box(town, .35, 2.3, .35, '#463b3b', x, 1, z);
    const tree = new T.Mesh(new T.ConeGeometry(1.35, 3, quality === 'standard' ? 8 : 5), new T.MeshStandardMaterial({ color: '#324f43' }));
    tree.position.set(x, 2.4, z);
    town.add(tree);
  }
  for (let i = -18; i <= 18; i += 2) {
    box(town, .18, .85, .18, '#736154', i, .43, -20.8);
    box(town, 1.94, .13, .1, '#736154', i, .52, -20.8);
  }
  const marker = new T.Mesh(new T.CylinderGeometry(3.4, 3.4, .025, 36), new T.MeshBasicMaterial({ color: '#ceb0ff', transparent: true, opacity: .27 }));
  marker.position.y = .18;
  town.add(marker);
  const key = new T.Mesh(new T.TorusGeometry(.33, .09, 8, 18), new T.MeshBasicMaterial({ color: '#ffc55b' }));
  key.position.set(0, .65, 0);
  town.add(key);

  const monster = new T.Group();
  const torso = new T.Group();
  monster.add(torso);
  box(torso, .85, 2.32, .47, '#211936', 0, 2.18, 0);
  box(torso, .53, .63, .47, '#100e20', 0, 3.53, 0);
  const limbs = [-1, 1].flatMap(side => [
    box(torso, .18, 1.95, .21, '#251b39', side * .67, 2.1, 0),
    box(torso, .22, 1.58, .26, '#20192f', side * .25, .77, 0),
  ]);
  for (const side of [-1, 1]) {
    const eye = box(torso, .13, .045, .05, '#ffba58', side * .11, 3.57, .25);
    eye.material.emissive.set('#ffa140');
    eye.material.emissiveIntensity = 2;
  }
  scene.add(monster);
  return { town, plaza, tunnel, homes, lamps, marker, key, monster, torso, limbs };
}

export default function ShelterArenaScene({ snapshot, subject, preview, angle, quality }: {
  snapshot?: ArenaSnapshot;
  subject?: string;
  preview?: CharmId;
  angle: number;
  quality: 'standard' | 'low';
}) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef({ snapshot, subject, angle });
  latest.current = { snapshot, subject, angle };
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ antialias: quality === 'standard', powerPreference: 'high-performance' });
    } catch {
      setUnavailable(true);
      return;
    }
    setUnavailable(false);
    renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'standard' ? 1.5 : 1));
    renderer.shadowMap.enabled = quality === 'standard' && !preview;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.setClearColor('#15172c');
    element.replaceChildren(renderer.domElement);
    const scene = new T.Scene();
    const fog = new T.FogExp2('#15172c', .019);
    if (!preview) scene.fog = fog;
    const camera = new T.PerspectiveCamera(preview ? 36 : 50, 1, .1, 130);
    const light = new T.DirectionalLight('#aec2ff', 1.75);
    light.position.set(-18, 34, 13);
    light.castShadow = renderer.shadowMap.enabled;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.camera.left = light.shadow.camera.bottom = -24;
    light.shadow.camera.right = light.shadow.camera.top = 24;
    light.shadow.normalBias = .035;
    const ambient = new T.HemisphereLight('#aab8ff', '#806047', 1.8);
    scene.add(light, ambient);
    const stage = preview ? null : createStage(scene, quality);
    const loader = new T.TextureLoader();
    const textures = new Map<CharmId, T.Texture>();
    const avatars = new Map<string, { object: T.Group; move?: (seconds: number) => void }>();
    const removals = (group: T.Object3D) => group.traverse(object => {
      if (object instanceof T.Mesh) {
        object.geometry.dispose();
        object.material.dispose();
      }
      if (object instanceof T.InstancedMesh) object.dispose();
    });

    function createAvatar(raw: string, model: boolean) {
      const id = knownCompanion(raw);
      const object = new T.Group();
      if (model && (modelIds as readonly string[]).includes(id)) {
        const figure = new T.Group();
        object.add(figure);
        const move = buildCharm(id as ModelId, figure);
        figure.scale.setScalar(.82);
        return { object, move };
      }
      let texture = textures.get(id);
      if (!texture) {
        texture = loader.load(companionPortrait(id));
        texture.colorSpace = T.SRGBColorSpace;
        textures.set(id, texture);
      }
      const portrait = new T.Mesh(new T.PlaneGeometry(2.15, 2.15),
        new T.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: .22, side: T.DoubleSide }));
      portrait.position.y = 1.05;
      object.add(portrait);
      return { object };
    }

    const display = preview ? createAvatar(preview, true) : null;
    if (display) scene.add(display.object);
    const focus = new T.Vector3();
    const gaze = new T.Vector3();
    let rotation = 0;
    const resize = () => {
      const width = Math.max(1, element.clientWidth), height = Math.max(1, element.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    let frame = 0;
    let last = 0;
    const animate = (time: number) => {
      const seconds = time / 1000;
      const dt = Math.min(.05, (time - last) / 1000);
      const interpolation = 1 - Math.exp(-11 * dt);
      last = time;
      const { snapshot: state, subject: subjectId, angle: facing } = latest.current;
      rotation += (facing - rotation) * interpolation;
      if (display) {
        display.object.rotation.y = rotation;
        display.move?.(seconds);
        camera.position.set(0, 2.15, 5.6);
        camera.lookAt(0, .95, 0);
      }
      if (stage) {
        const players = state?.players ?? [];
        const lobby = state?.phase === 'lobby';
        stage.plaza.visible = lobby;
        const underground = players.find(player => player.id === subjectId)?.floor === -1;
        stage.tunnel.visible = underground;
        stage.town.visible = !lobby && !underground;
        const present = new Set(players.filter(player => player.alive).map(player => player.id));
        for (const [id, avatar] of avatars) {
          if (present.has(id)) continue;
          scene.remove(avatar.object);
          removals(avatar.object);
          avatars.delete(id);
        }
        for (const player of players) {
          if (!player.alive) continue;
          let avatar = avatars.get(player.id);
          const useModel = player.id === subjectId && quality === 'standard';
          if (!avatar) {
            avatar = createAvatar(player.companion, useModel);
            avatar.object.position.set(player.x, 0, player.z);
            scene.add(avatar.object);
            avatars.set(player.id, avatar);
          }
          const object = avatar.object;
          const moving = Math.hypot(player.x - object.position.x, player.z - object.position.z) > .12;
          object.position.x += (player.x - object.position.x) * interpolation;
          object.position.z += (player.z - object.position.z) * interpolation;
          const jump = player.jump > 0 ? Math.sin(Math.PI * Math.min(1, player.jump / .65)) * .85 : 0;
          const height = (player.floor === -1 ? -3 : player.floor ? 2.65 : 0) + jump + (moving ? Math.abs(Math.sin(seconds * 16)) * .11 : 0);
          object.visible = (player.floor === -1) === underground;
          object.position.y += (height - object.position.y) * interpolation;
          object.scale.y += ((player.hidden ? .48 : player.crouch ? .7 : 1) - object.scale.y) * interpolation;
          object.rotation.y = avatar.move && moving ? Math.atan2(player.x - object.position.x, player.z - object.position.z) : rotation;
          avatar.move?.(moving ? seconds * 1.6 : seconds);
        }

        const view = subjectId ? avatars.get(subjectId)?.object.position : undefined;
        gaze.set(view?.x ?? 0, view?.y ?? 0, view?.z ?? 0);
        focus.lerp(gaze, interpolation);
        const chase = state?.phase === 'chase';
        const darkness = 1 - (state?.round ?? 0) * .075;
        ambient.intensity = lobby ? 2.5 : 1.55 * darkness;
        fog.density = .022 + (state?.round ?? 0) * .003;
        const range = lobby ? 19 : 11;
        const shake = chase && state && Math.hypot(focus.x - state.monster.x, focus.z - state.monster.z) < 4 ? Math.sin(time / 35) * .045 : 0;
        camera.position.set(focus.x + Math.sin(rotation) * range + shake, focus.y + (lobby ? 15 : 9), focus.z + Math.cos(rotation) * range);
        camera.lookAt(focus.x, focus.y + 1, focus.z);
        stage.monster.visible = Boolean(state && !lobby && (state.monster.floor === -1) === underground);
        if (state) {
          const creature = stage.monster;
          creature.position.x += (state.monster.x - creature.position.x) * interpolation;
          creature.position.z += (state.monster.z - creature.position.z) * interpolation;
          creature.position.y += ((state.monster.floor === -1 ? -3 : state.monster.floor ? 2.65 : 0) - creature.position.y) * interpolation;
          const dx = state.monster.x - creature.position.x, dz = state.monster.z - creature.position.z;
          if (Math.hypot(dx, dz) > .06) creature.rotation.y = Math.atan2(dx, dz);
          stage.torso.rotation.z = Math.sin(seconds * 5) * .12;
          stage.limbs.forEach((limb, index) => { limb.rotation.x = Math.sin(seconds * (chase ? 12 : 6) + index * Math.PI * .5) * .42; });
          stage.homes.forEach((home, index) => {
            const selected = state.target === index;
            const highlight = state.challenge === 'shelter' || (selected && ['blue-door', 'upstairs', 'key', 'symbol', 'escape'].includes(state.challenge));
            home.hinge.rotation.y += ((state.doors[index] ? Math.PI * .49 : 0) - home.hinge.rotation.y) * interpolation;
            home.door.material.color.set(selected && state.challenge === 'blue-door' ? '#347ced' : '#784b38');
            home.floor.material.emissive.set(highlight ? state.challenge === 'symbol' ? '#e9b64e' : '#7662dc' : '#000000');
            home.floor.material.emissiveIntensity = chase ? .1 : .44;
            home.upper.visible = players.some(player => player.id === subjectId && player.floor === index + 1);
          });
          stage.marker.visible = state.challenge === 'plaza' || state.challenge === 'cross';
          stage.marker.position.z = state.challenge === 'cross' ? 7.5 : 0;
          stage.marker.scale.set(state.challenge === 'cross' ? 5 : 1, 1, 1);
          stage.key.visible = state.challenge === 'key' && !players.find(player => player.id === subjectId)?.key;
          stage.key.rotation.y = seconds;
        }
        stage.lamps.forEach((lamp, index) => {
          lamp.material.emissive.set(chase ? '#ff251b' : '#ffb85b');
          lamp.material.emissiveIntensity = Math.sin(seconds * 13 + index * 2) > .91 ? .48 : 2;
        });
      }
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      removals(scene);
      for (const texture of textures.values()) texture.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [preview, quality]);

  return <div ref={host} aria-label={preview ? '3D companion preview' : '3D multiplayer arena'}
    className={`relative w-full overflow-hidden rounded-2xl bg-[#15172c] ${preview ? 'h-44' : 'h-[min(50dvh,35rem)]'}`}>
    {unavailable && (preview ? <img src={companionPortrait(preview)} alt={CHARMS[preview].name} className="mx-auto h-full object-contain" />
      : <p role="alert" className="p-5 text-sm">This device could not start the 3D renderer. Try Low graphics or a WebGL-capable device.</p>)}
  </div>;
}
