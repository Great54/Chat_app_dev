import type {Feed as ArenaFeed} from './ArenaChat';
import { SpectatorCamera } from './spectatorCamera';
import { useEffect, useRef, useState } from 'react';
import * as T from 'three';
import { CHARMS, companionPortrait, type CharmId } from '../utils/mysteryShop';
import { arenaRig } from './arenaRig';

import { houses } from './nightGuide';
export { houses };

interface Point { x: number; z: number; floor?: number; elevation?: number }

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

export interface ArenaSnapshot extends ArenaFeed {
  weather?:'clear'|'rain'|'storm'|'fog';
  id: string;
  phase: 'lobby' | 'round' | 'chase' | 'finished';
  round: number;
  challenge: string;
  target: number;
  remaining: number | null;
  elapsed: number;
  doors: boolean[];
  monster: Point & {target?:string; strike?:number};
  players: ArenaPlayer[];
}

function createStage(scene: T.Scene, quality: 'standard' | 'low' | 'high') {
  // Reuse seamless, seeded albedo maps across the instanced architecture.
  function surface(wood:boolean) {
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=512;
    const ctx=canvas.getContext('2d')!;
    let seed=31;
    const noise=()=> (seed=seed*16807%2147483647)/2147483647;
    ctx.fillStyle=wood?'#85756a':'#877e78';
    ctx.fillRect(0,0,512,512);
    const height=wood?42.6666667:64, width=wood?256:128;
    for(let row=0;row<(wood?12:8);row++){
      for(let x=-width*(row%2)/2;x<512;x+=width){
        const v=190+Math.floor(noise()*62);
        ctx.fillStyle='rgb('+v+','+v+','+v+')';
        ctx.fillRect(x+1,row*height+1,width-2,height-2);
        ctx.fillStyle='#ffffff52';
        ctx.fillRect(x+2,row*height+2,width-4,2);
      }
    }
    for(let i=0;i<18000;i++){
      ctx.fillStyle=noise()>.5?'#41221818':'#ffffff33';
      ctx.fillRect(noise()*512,noise()*512,wood?noise()*32:3,1+noise());
    }
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    map.wrapS=map.wrapT=T.RepeatWrapping;
    map.repeat.set(2,2);
    return map;
  }
  const wood=surface(true),stone=surface(false);
  // A repeating grass albedo with large, soft patches and fine blade detail.
  const lawn=document.createElement('canvas');
  lawn.width=lawn.height=512;
  const turf=lawn.getContext('2d')!;
  turf.fillStyle='#516647';
  turf.fillRect(0,0,512,512);
  let seed=42;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  for(let i=0;i<150;i++){
    const x=rand()*512,z=rand()*512,r=12+rand()*75;
    const patch=turf.createRadialGradient(x,z,0,x,z,r);
    patch.addColorStop(0,i%2?'#182e24aa':'#93904777');
    patch.addColorStop(1,'transparent');
    turf.fillStyle=patch;
    turf.fillRect(x-r,z-r,r*2,r*2);
  }
  for(let i=0;i<48000;i++){
    turf.fillStyle=i%3?'#c4cb8355':'#0a2419aa';
    turf.fillRect(rand()*512,rand()*512,.6+rand(),1+rand()*4);
  }
  const sod=new T.CanvasTexture(lawn);
  sod.colorSpace=T.SRGBColorSpace;
  sod.wrapS=sod.wrapT=T.RepeatWrapping;
  sod.repeat.set(6,6);
  sod.anisotropy=quality==='low'?1:4;
  const materials = new Map<string, T.MeshStandardMaterial>();
  function box(group: T.Group, w: number, h: number, d: number, color: string, x: number, y: number, z: number) {
    let material = materials.get(color);
    if (!material) {
      const map=houses.some(h=>h.color===color)||['#4c4a57','#53525c','#8e8491','#342a46'].includes(color)?stone:
        ['#766051','#51404a','#5b4355','#784b38','#68483c','#9d7667'].includes(color)?wood:null;
      material = new T.MeshStandardMaterial({ color, map, roughness: .84 });
      materials.set(color, material);
    }
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = quality !== 'low' && h > .35;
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
  const ground=box(town,44,.5,44,'#ffffff',0,-.29,0);
  ground.material=new T.MeshStandardMaterial({map:sod,roughness:1,bumpMap:quality==='low'?null:sod,bumpScale:.06});
  box(plaza, 16, .5, 16, '#403d61', 0, -.28, 0);
  box(plaza, 12, .1, 12, '#564a6a', 0, 0, 0);
  const street=box(town, 42, .07, 4.6, '#4c4a57', 0, 0, 0);
  const path=box(town, 4.6, .07, 42, '#53525c', 0, 0, 0);
  for(const road of [street,path]){
    const paving=stone.clone();
    paving.repeat.set(road===street?10:1,road===street?1:10);
    paving.anisotropy=4;
    road.material=new T.MeshStandardMaterial({color:'#777985',map:paving,bumpMap:quality==='low'?null:paving,bumpScale:.055});
  }
  path.position.y=-.004;
  for (const z of [-2.75, 2.75]) box(town, 41, .16, .88, '#8e8491', 0, .04, z);
  for (const x of [-2.75, 2.75]) box(town, .88, .16, 41, '#8e8491', x, .04, 0);

  const stripe = new T.InstancedMesh(new T.BoxGeometry(.9, .015, .11), new T.MeshStandardMaterial({ color: '#b1a480' }), 18);
  const matrix = new T.Matrix4();
  for (let i = 0; i < stripe.count; i++) stripe.setMatrixAt(i, matrix.makeTranslation(-20 + (i % 9) * 5, .045, i < 9 ? .65 : -.65));
  town.add(stripe);
  const grass = new T.InstancedMesh(new T.ConeGeometry(.18, .55, 3), new T.MeshStandardMaterial({ color: '#76905c' }), quality !== 'low' ? 180 : 80);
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
    const upper = box(group, 5.35,.14,7.6,'#5b4355',1.13,2.55,0);
    box(group,2.3,.14,2.7,'#5b4355',-2.68,2.55,-2.47);
    upper.visible = true;
    for (const side of [-1,1]) {
      box(group,.34,2.7,8,color,side*4,3.77,0);
      box(group,8,2.7,.34,color,0,3.82,side*4);
      const slope=box(group,8.95,.25,5.15,'#342a46',0,5.98,side*2.16);
      slope.rotation.x=side*.43;
      for (const level of [1.32,3.91]) {
        const pane=box(group,1.4,1.13,.1,'#ffcb82',side*2.62,level,4.19);
        pane.material.emissive.set('#b06527');
        for (const offset of [-.73,0,.73]) box(group,.08,1.31,.13,'#412e36',side*2.62+offset,level,4.27);
        for (const offset of [-.6,0,.6]) box(group,1.62,.09,.15,'#412e36',side*2.62,level+offset,4.27);
      }
      box(group,.2,5.2,.22,'#382b39',side*3.9,2.62,4.18);
    }
    // Fill the gable below the roof ridge and dress the upper room.
    for(const side of [-1,1]){
      for(let i=0;i<9;i++) box(group,.34,.24,8-i*.86,color,side*4,5.16+i*.2,0);
      box(group,1.51,1.14,.1,'#ffcb82',side*2.62,3.91,3.76);
      for(const offset of [-.73,0,.73]) box(group,.08,1.31,.13,'#412e36',side*2.62+offset,3.91,3.68);
      box(group,.28,1.53,.19,'#834858',side*3.38,3.88,3.6);
    }
    box(group,2.1,.04,2.8,'#834858',1.32,2.65,.37);
    box(group,.74,.27,.72,'#c9c3b7',1.72,3.44,-2.62);
    box(group,8.45,.24,.37,'#422c38',0,2.51,4.15);
    box(group,.84,2,.84,'#684146',2.65,6,-1);
    box(group,2.6,.76,.96,'#38385e',1,3,-2.65);
    box(group,2.6,.55,.22,'#585475',1,3.48,-3.12);
    const lamp=quality==='high' || (quality==='standard' && id===0) ? new T.PointLight('#ffbd79',17,8):null;
    if(lamp){
      lamp.position.set(0,2,1);
      group.add(lamp);
    }
    box(group, .34, 2.45, 8, color, -4, 1.23, 0);
    box(group, .34, 2.45, 8, color, 4, 1.23, 0);
    box(group, 8, 2.68, .34, color, 0, 1.34, -4);
    for (const side of [-1, 1]) {
      box(group, 2.7, 2.12, .34, color, side * 2.65, 1.06, 4);
      box(group, .8, .62, .05, '#e6af63', side * 2.6, 1.28, -3.8);
      box(group, 1.25, .85, .15, '#35415a', side * 2.5, 2.92, -3.96);
    }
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
    const wardrobe=box(group, .95, 1.38, .48, '#68483c', 2.88, .73, .6);
    box(group, 2.1, .08, 1.3, '#834858', 1.3, .15, -1);
    for(let step=0;step<12;step++){
      const height=(step+1)*.216;
      box(group,1.35,height,.31,'#9d7667',-2.3,height/2,2.45-step*.3);
    }
    const oak='#412e36', brass='#ffca70';
    // Sloping handrail, turned posts, inset panels and a pair of shutters.
    for(let i=0;i<6;i++) box(group,.074,.82,.074,oak,-1.59,.64+i*.43,2.45-i*.6);
    box(group,.115,.115,3.97,oak,-1.59,2.12,.95).rotation.x=.62;
    for(const side of [-1,1]){
      for(const y of [.52,1.55]) box(hinge,1.02,.79,.175,oak,1.3+side*.58,y,0);
      for(const y of [.53,1.56]) box(hinge,.89,.67,.18,'#956344',1.3+side*.58,y,0);
      if(side===1) for(const y of [.22,2.27,4.98]) box(group,8.36,.12,.17,oak,0,y,4.26);
      for(const x of [1.52,3.7]) box(group,.16,5.04,.15,oak,x*side,2.54,4.23);
      box(group,1.92,.15,.43,oak,side*2.62,.67,4.31);
      box(group,1.54,1.15,.09,'#ffcb82',side*2.6,1.38,3.79);
      for(const dx of [-.78,0,.78]) box(group,.063,1.31,.11,oak,side*2.6+dx,1.38,3.72);
      for(const dx of [-.86,.86]) box(group,.3,1.68,.21,id===0?'#235557':'#95354e',side*2.6+dx,1.28,3.61);
      box(group,.055,1.25,.09,oak,2.88+side*.23,.72,.86);
      box(group,.075,.075,.09,brass,2.88+side*.1,.8,.89);
    }
    // Fern Lodge's framed alpine triptych and reading nook.
    if(id===0){
      for(let i=-1;i<=1;i++){
        box(group,.83,1.26,.09,oak,i*.91,1.47,-3.76);
        box(group,.74,1.16,.1,'#284963',i*.91,1.47,-3.75);
        box(group,.42,.42,.035,'#65978f',i*.91,1.25,-3.68).rotation.z=.785;
        box(group,.18,.18,.042,brass,i*.91+.15,1.78,-3.68);
      }
      for(let i=0;i<7;i++) box(group,.11,.24+i%3*.07,.26,['#574932','#834858','#235557'][i%3],2.04+i*.13,.96,-2.83);
      for(let i=0;i<10;i++) box(group,.14,.03,1.21,brass,.39+i*.204,.196,-1);
      for(const y of [.24,1.88]) box(group,7.55,.075,.1,oak,0,y,-3.73);
      box(group,.07,.55,.07,oak,3.18,1.05,-2.57);
      box(group,.39,.32,.36,'#ffcb82',3.18,1.36,-2.57);
    }
    return { floor, upper, door, hinge, wardrobe, lamp };
  });
  const glow=document.createElement('canvas');
  glow.width=glow.height=128;
  const paint=glow.getContext('2d')!;
  const pool=paint.createRadialGradient(64,64,0,64,64,64);
  pool.addColorStop(0,'#ffdb95cc');
  pool.addColorStop(.35,'#ffb45465');
  pool.addColorStop(1,'#ff944000');
  paint.fillStyle=pool;
  paint.fillRect(0,0,128,128);
  const halo=new T.CanvasTexture(glow);
  halo.colorSpace=T.SRGBColorSpace;
  const spill=new T.MeshBasicMaterial({map:halo,transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:.62});
  const bulb=new T.SpriteMaterial({map:halo,transparent:true,depthWrite:false,blending:T.AdditiveBlending});
  const lamps: T.Mesh<T.BoxGeometry, T.MeshStandardMaterial>[] = [];
  for (const x of [-16, -6, 6, 16]) for (const z of [-3.2, 3.2]) {
    box(town, .12, 2.8, .12, '#333047', x, 1.4, z);
    const light = box(town, .45, .19, .31, '#fde3a1', x, 2.85, z);
    light.material = light.material.clone();
    light.material.emissive.set('#ffb85b');
    lamps.push(light);
    const sheen=new T.Mesh(new T.PlaneGeometry(6.8,6.8),spill);
    sheen.rotation.x=-Math.PI/2;
    sheen.position.set(x,.135,z);
    const flare=new T.Sprite(bulb);
    flare.position.copy(light.position);
    flare.scale.setScalar(1.9);
    town.add(sheen,flare);
    box(town,.58,.1,.48,'#292c37',x,3,z);
    box(town, 1.4, .43, .42, '#715745', x + 1.45, .26, z);
  }
  const portals=new T.Group();
  town.add(portals);
  for (const x of [-18, 18]) {
    const hoop=new T.Mesh(new T.TorusGeometry(1.18,.035,6,40),new T.MeshBasicMaterial({color:'#67e8f9',transparent:true}));
    hoop.rotation.x=Math.PI/2;hoop.position.set(x,.23,0);portals.add(hoop);
    box(town, 2.6, .14, 2.6, '#45405c', x, .03, 0);
    for (let i = -2; i <= 2; i++) box(town, .1, .12, 2.1, '#9a91b4', x + i * .37, .13, 0);
  }
  for (const x of [-20, 20]) for (const z of [-17, -12, 6, 16, 20]) {
    box(town, .35, 2.3, .35, '#463b3b', x, 1, z);
    const tree = new T.Mesh(new T.ConeGeometry(1.35, 3, quality !== 'low' ? 8 : 5), new T.MeshStandardMaterial({ color: '#324f43' }));
    tree.position.set(x, 2.4, z);
    town.add(tree);
  }
  for (let i = -18; i <= 18; i += 2) {
    box(town, .18, .85, .18, '#736154', i, .43, -20.8);
    box(town, 1.94, .13, .1, '#736154', i, .52, -20.8);
  }
  const sparks = new T.BufferGeometry();
  const stars = new Float32Array(360*3);
  for (let i=0;i<360;i++) {
    stars[i*3]=Math.sin(i*2.39)*49;
    stars[i*3+1]=4+(i*3.14)%34;
    stars[i*3+2]=Math.cos(i*2.39)*49;
  }
  sparks.setAttribute('position',new T.BufferAttribute(stars,3));
  town.add(new T.Points(sparks,new T.PointsMaterial({color:'#e1efff',size:.095,fog:false})));
  for (const x of [-12,-6,0,6,12]) {
    box(tunnel,.12,2.9,.15,'#825246',x,-1.5,1.64);
    box(tunnel,.12,2.9,.15,'#825246',x,-1.5,-1.64);
    box(tunnel,.2,.22,3.5,'#785045',x,-.2,0);
    const tube = box(tunnel,1,.1,.13,'#ffe099',x,-.36,0);
    tube.material.emissive.set('#ec9943');
  }
  const marker = new T.Mesh(new T.CylinderGeometry(3.4, 3.4, .025, 36), new T.MeshBasicMaterial({ color: '#ceb0ff', transparent: true, opacity: .27 }));
  marker.position.y = .18;
  town.add(marker);
  const key = new T.Mesh(new T.TorusGeometry(.33, .09, 8, 18), new T.MeshBasicMaterial({ color: '#ffc55b' }));
  key.position.set(0, .65, 0);
  town.add(key);

  const watcher = arenaRig('watcher');
  const monster = watcher.object;
  scene.add(monster);
  const moon = new T.Mesh(new T.SphereGeometry(3,32,20),new T.MeshBasicMaterial({color:'#fff5d8',fog:false}));
  moon.position.set(-23,17,-53);
  scene.add(moon);
  const sky=new T.Mesh(new T.SphereGeometry(85,32,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 dir;
      void main(){dir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 dir;
      void main(){
        vec3 n=normalize(dir);
        float rim=exp(-max(n.y,0.)*5.);
        float halo=pow(max(0.,dot(n,normalize(vec3(-23.,17.,-53.)))),62.);
        gl_FragColor=vec4(mix(vec3(.003,.009,.038),vec3(.143,.19,.29),rim)+vec3(.54,.58,.68)*halo,1.);
        #include <colorspace_fragment>
      }`
  }));
  sky.renderOrder=-5;
  town.add(sky);
  const pine = new T.InstancedMesh(new T.ConeGeometry(2,6,9),new T.MeshStandardMaterial({color:'#244346'}),120);
  for(let i=0;i<120;i++){
    const radius=24+(i%7);
    pine.setMatrixAt(i,matrix.makeTranslation(Math.sin(i*2.4)*radius,2+i%4,Math.cos(i*2.4)*radius));
  }
  town.add(pine);
  // Vary the crown layers and silhouettes along the forest boundary.
  const boughs=new T.InstancedMesh(new T.ConeGeometry(1,1,10),new T.MeshStandardMaterial({color:'#ffffff'}),360);
  for(let i=0;i<120;i++){
    const angle=i*2.4,radius=24+i%7,height=4+rand()*6;
    for(let tier=0;tier<3;tier++){
      const width=(2.3-tier*.45)*(.75+rand()*.45);
      matrix.makeScale(width,height*.55,width);
      matrix.setPosition(Math.sin(angle)*radius,height*(.38+.2*tier),Math.cos(angle)*radius);
      boughs.setMatrixAt(i*3+tier,matrix);
      boughs.setColorAt(i*3+tier,new T.Color().setHSL(.43+rand()*.09,.32,.06+tier*.018+rand()*.04));
    }
  }
  town.add(boughs);
  for(const side of [-1,1]){
    box(town,.16,3,.16,'#834333',side*2+5,1.5,-17);
    for(const offset of [-.32,.32]) box(town,.035,2.3,.035,'#aaa0a0',5+side*.92+offset,1.85,-17);
    box(town,.94,.12,.54,'#ad7541',5+side*.92,.68,-17);
  }
  box(town,4.3,.17,.17,'#ae6545',5,3,-17);
  for(const home of houses){
    for(const side of [-1,1]){
      for(let i=0;i<5;i++){
        const shrub=new T.Mesh(new T.IcosahedronGeometry(.61,0),new T.MeshStandardMaterial({color:i%2?'#39725b':'#295947'}));
        shrub.position.set(home.x+side*4.65,.31,home.z+i-2);
        town.add(shrub);
      }
    }
  }
  const crowns=new T.InstancedMesh(new T.IcosahedronGeometry(1,1),new T.MeshStandardMaterial({color:'#317063'}),120);
  for(let i=0;i<120;i++){
    const angle=Math.floor(i/4)*2.4;
    matrix.makeScale(1.8+i%3,1.8,2.6);
    matrix.setPosition(Math.sin(angle)*24+Math.sin(i)*1.5,2+i%4,Math.cos(angle)*24+Math.cos(i)*1.5);
    crowns.setMatrixAt(i,matrix);
  }
  town.add(crowns);
  const walls:T.Mesh[]=[];
  town.traverse(node=>{
    if(node instanceof T.Mesh && node.geometry instanceof T.BoxGeometry && !(node instanceof T.InstancedMesh) && (node.geometry.parameters.height>.38 || node.geometry.parameters.depth>2)) walls.push(node);
  });
  // Keep wall meshes for camera raycasts and batch static architecture by material.
  for (const parent of [town, ...homes.map(home => home.floor.parent!)]) {
    const batches = new Map<T.Material,T.Mesh<T.BoxGeometry>[]>();
    for (const child of parent.children) {
      if (!(child instanceof T.Mesh) || !(child.geometry instanceof T.BoxGeometry)
        || child instanceof T.InstancedMesh || lamps.includes(child)
        || homes.some(home => child === home.floor || child === home.upper)) continue;
      const batch = batches.get(child.material) ?? [];
      batch.push(child);
      batches.set(child.material,batch);
    }
    for (const [material, batch] of batches) {
      if (batch.length<3) continue;
      const instances = new T.InstancedMesh(new T.BoxGeometry(),material,batch.length);
      instances.receiveShadow=true;
      instances.castShadow=quality!=='low' && batch.some(mesh=>mesh.castShadow);
      batch.forEach((part,index)=>{
        const {width,height,depth}=part.geometry.parameters;
        part.updateMatrix();
        instances.setMatrixAt(index,part.matrix.clone().scale(new T.Vector3(width,height,depth)));
        part.visible=false;
        if (!walls.includes(part)) {
          parent.remove(part);
          part.geometry.dispose();
        }
      });
      parent.add(instances);
    }
  }
  const border=new T.Mesh(new T.TorusGeometry(3.45,.045,6,64),new T.MeshBasicMaterial({color:'#80ffe8',transparent:true}));
  border.rotation.x=Math.PI/2;marker.add(border);
  const clouds = new T.Group();
  if(quality!=='low'){
    for(let i=0;i<12;i++){
      const cloud=new T.Sprite(new T.SpriteMaterial({map:halo,color:'#8eacff',opacity:.16,transparent:true,depthWrite:false,fog:false}));
      cloud.position.set((i%6-3)*12,10+i%5,-34+i%3);cloud.scale.set(29,6,1);clouds.add(cloud);
    }
    if(quality==='high')for(const lamp of lamps){
      const cone=new T.Mesh(new T.ConeGeometry(1.8,3.8,16,1,true),new T.MeshBasicMaterial({color:'#ffc789',transparent:true,opacity:.055,depthWrite:false,blending:T.AdditiveBlending}));
      cone.position.copy(lamp.position);cone.position.y-=1.9;town.add(cone);
    }
  }
  town.add(clouds);
  return { portals,street,path,grass,crowns,border,clouds,town, plaza, tunnel, homes, lamps, marker, key, monster, watcher, walls };
}

export default function ShelterArenaScene({ trail, snapshot, subject, fx={shake:true,flashes:true,particles:true}, spectating=false, preview, motion, podium=false, angle, quality, pitch=.32, zoom=7.2, onRotate, onZoom }: {
  fx?:{shake:boolean;flashes:boolean;particles:boolean};
  trail?: Point[];
  snapshot?: ArenaSnapshot;
  subject?: string;
  spectating?: boolean;
  preview?: CharmId | 'watcher';
  motion?: 'Idle'|'Run'|'Victory';
  podium?: boolean;
  angle: number;
  zoom?: number;
  pitch?: number;
  onRotate?: (delta:number, vertical:number)=>void;
  onZoom?: (delta:number)=>void;
  quality: 'standard' | 'low' | 'high';
}) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef({ trail, snapshot, subject, angle, zoom, pitch, spectating, fx, motion });
  latest.current = { trail, snapshot, subject, angle, zoom, pitch, spectating, fx, motion };
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ alpha:podium, antialias: quality !== 'low', powerPreference: 'high-performance' });
    } catch {
      setUnavailable(true);
      return;
    }
    setUnavailable(false);
    renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'high' ? 2 : quality === 'low' ? .85 : 1.25));
    renderer.shadowMap.enabled = quality !== 'low' && !preview;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.setClearColor('#15172c');
    element.replaceChildren(renderer.domElement);
    const scene = new T.Scene();
    const fog = new T.FogExp2('#15172c', .019);
    if (!preview) scene.fog = fog;
    const camera = new T.PerspectiveCamera(preview ? 36 : 61, 1, .1, 130);
    const light = new T.DirectionalLight('#aec2ff', 1.75);
    light.position.set(-18, 34, 13);
    light.castShadow = renderer.shadowMap.enabled;
    light.shadow.mapSize.set(quality === "high" ? 2048 : 1024, quality === "high" ? 2048 : 1024);
    light.shadow.camera.left = light.shadow.camera.bottom = -24;
    light.shadow.camera.right = light.shadow.camera.top = 24;
    light.shadow.normalBias = .035;
    const ambient = new T.HemisphereLight('#aab8ff', '#806047', 1.8);
    scene.add(light, ambient);
    const rim = new T.DirectionalLight('#ffcf98',1.1);
    rim.position.set(6,8,-9);
    scene.add(rim);
    if(preview){const fill=new T.DirectionalLight(0xffeedb,1.6);fill.position.set(2,3,5);scene.add(fill)}
    const stage = preview ? null : createStage(scene, quality);
    const arrow=new T.Shape();
    arrow.moveTo(0,.46);
    for(const [x,y] of [[.5,0],[.5,-.23],[0,.12],[-.5,-.23],[-.5,0],[0,.46]]) arrow.lineTo(x,y);
    const arrows=new T.InstancedMesh(new T.ShapeGeometry(arrow).rotateX(-Math.PI/2),
      new T.MeshBasicMaterial({color:'#ffdf77',side:T.DoubleSide,transparent:true,opacity:.94,depthWrite:false}),12);
    arrows.frustumCulled=false;
    arrows.count=0;
    scene.add(arrows);
    const pose=new T.Matrix4();
    // Two fixed-size draw buffers, independent of the number of runners.
    function pool(n:number,size:number,color:string) {
      const geometry=new T.BufferGeometry();
      const data=new T.BufferAttribute(new Float32Array(n*3),3).setUsage(T.DynamicDrawUsage);
      geometry.setAttribute('position',data);
      const points=new T.Points(geometry,new T.PointsMaterial({color,size,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
      points.frustumCulled=false;scene.add(points);
      geometry.setDrawRange(0,0);
      return {data,points,geometry};
    }
    const air=pool(quality==='high'?700:240,.055,'#ffe696'),sparks=pool(96,.082,'#ffdfad');
    const magic=pool(80,.07,'#9dfaff');
    const crowd=Array.from({length:40},()=>new T.Box3());
    const candidates:T.Box3[]=[];
    const avatars = new Map<string, ReturnType<typeof arenaRig>>();
    const ray = new T.Raycaster();
    const direction = new T.Vector3();
    const pivot = new T.Vector3();
    const removals = (group: T.Object3D) => group.traverse(object => {
      if (object instanceof T.Sprite) {
        object.material.map?.dispose();
        object.material.dispose();
      }
      if (object instanceof T.SkinnedMesh) object.skeleton.dispose();
      if (object instanceof T.Mesh || object instanceof T.Points) {
        object.material.map?.dispose();
        object.geometry.dispose();
        object.material.dispose();
      }
      if (object instanceof T.InstancedMesh) object.dispose();
    });

    const display = preview ? arenaRig(preview) : null;
    if (display) scene.add(display.object);
    const celebration=new T.Group();
    if(podium){
      renderer.setClearColor('#0d122e',0);
      scene.add(celebration);
      for(const [radius,y,height,color] of [
        [1.68,-.32,.19,0x5c3b93],[1.56,-.195,.075,0xffb637],
        [1.48,-.115,.13,0x38255a],[1.46,-.039,.038,0xffe6a5]
      ]){
        const disc=new T.Mesh(new T.CylinderGeometry(radius,radius+.04,height,64),
          new T.MeshStandardMaterial({color,metalness:.42,roughness:.32}));
        disc.position.y=y;
        scene.add(disc);
      }
      for(const radius of [1.47,1.54]){
        const ring=new T.Mesh(new T.TorusGeometry(radius,.012,8,96),new T.MeshBasicMaterial({color:'#ffcf75'}));
        ring.position.set(0,1.19,-.88);
        scene.add(ring);
      }
      const sparkles=new T.InstancedMesh(new T.OctahedronGeometry(.035),new T.MeshBasicMaterial({color:'#ffdb86'}),115);
      for(let i=0;i<sparkles.count;i++){
        const r=1.65+(i%13)/9;
        sparkles.setMatrixAt(i,new T.Matrix4().makeScale(.65,1.9,.65).setPosition(Math.sin(i*2.4)*r,(i*.73)%3.7,Math.cos(i*2.4)*r));
      }
      celebration.add(sparkles);
      const key=new T.PointLight('#ffe0a3',18,8);
      key.position.set(-2,3,2);
      scene.add(key);
    }
    const focus = new T.Vector3();
    const gaze = new T.Vector3();
    let renderedFrames = 0;
    let rotation = 0, elevation=.32, boom=7.2;
    const screen = new T.Vector3();
    const boxes: number[][]=[];
    const origin=new T.Vector3();
    const tunnelWalls=stage?.tunnel.children.filter(n=>n instanceof T.Mesh) ?? [];
    const spectatorCamera=new SpectatorCamera();
    let previousSubject:string|undefined;
    scene.updateMatrixWorld(true);
    const bounds=(part:T.Object3D)=>new T.Box3().setFromObject(part).expandByScalar(.18);
    const roomBounds=stage?.walls.map(bounds)??[];
    const tunnelBounds=tunnelWalls.map(bounds);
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
      const caught=state?.monster.strike && state.monster.target===subjectId;
      if(caught){
        const side=Math.atan2(state.monster.x-focus.x,state.monster.z-focus.z)+Math.PI/2;
        rotation+=Math.atan2(Math.sin(side-rotation),Math.cos(side-rotation))*interpolation;
      } else if(display) rotation+=(facing-rotation)*interpolation;
      else rotation+=Math.atan2(Math.sin(facing-rotation),Math.cos(facing-rotation))*interpolation;
      elevation+=(latest.current.pitch-elevation)*interpolation;
      if (display) {
        display.object.rotation.y = podium ? Math.sin(seconds*.45)*.72 : rotation;
        celebration.rotation.y=seconds*.14;
        if(podium && quality!=='low' && latest.current.fx.particles){
          for(let i=0;i<80;i++)sparks.data.setXYZ(i,Math.sin(i*1.8)*2.2,3.7-(seconds*.86+i*.71)%4,Math.cos(i*1.57)*1.3);
          sparks.data.needsUpdate=true;sparks.geometry.setDrawRange(0,80);
        }
        const mode=latest.current.motion;
        display.move(seconds,dt,mode==='Run'?4:0,0,true,0,false,podium||mode==='Victory');
        camera.position.set(0, 2.15, podium ? 5.45 : mode ? latest.current.zoom/Math.min(1,camera.aspect) : 5.6);
        camera.lookAt(0, .95, 0);
      }
      if (stage) {
        const {particles,flashes,shake}=latest.current.fx;
        const rich=quality!=='low' && particles;
        let emitted=0,glints=0;
        const players = state?.players ?? [];
        const lobby = state?.phase === 'lobby';
        stage.plaza.visible = lobby;
        const underground = players.find(player => player.id === subjectId)?.floor === -1;
        stage.tunnel.visible = underground;
        stage.town.visible = !lobby && !underground;
        const present = new Set(players.map(player => player.id));
        for (const [id, avatar] of avatars) {
          if (present.has(id)) continue;
          scene.remove(avatar.object);
          removals(avatar.object);
          avatars.delete(id);
        }
        for (const player of players) {

          let avatar = avatars.get(player.id);

          if (!avatar) {
            avatar = arenaRig(player.companion, player.name);
            avatar.object.rotation.y = Math.PI;
            avatar.object.position.set(player.x, 0, player.z);
            scene.add(avatar.object);
            avatars.set(player.id, avatar);
          }
          const object = avatar.object;
          const speed = Math.hypot(player.x - object.position.x, player.z - object.position.z) * interpolation / Math.max(dt,.001);
          object.position.x += (player.x - object.position.x) * interpolation;
          object.position.z += (player.z - object.position.z) * interpolation;
          if(Math.hypot(player.x-object.position.x,player.z-object.position.z)>9)object.position.set(player.x,player.elevation??0,player.z);
          const jump = player.jump > 0 ? Math.sin(Math.PI * Math.min(1, player.jump / .65)) * .85 : 0;
          const height = (player.elevation ?? (player.floor === -1 ? -3 : player.floor ? 2.65 : .1)) + jump;
          object.visible = (player.floor === -1) === underground;
          object.position.y += (height - object.position.y) * interpolation;
          const meta=object.userData;
          if(!player.alive)meta.out??=seconds;
          const fade=player.alive?1:Math.max(0,1-(seconds-meta.out)/.72);
          // Fit the articulated body inside its footprint. Wing tips remain cosmetic.
          const scale=player.companion==='horse'||player.companion==='dragon'?.77:.81;
          object.scale.x=object.scale.z=fade*scale;
          object.rotation.x=T.MathUtils.damp(object.rotation.x,Math.min(.15,speed*.019),9,dt);
          if(rich && player.alive && object.visible && object.position.distanceToSquared(focus)<100
            && /dragon|moth|mage|phoenix|fairy|spirit/.test(player.companion)){
            for(const sign of [-1,1])magic.data.setXYZ(glints++,object.position.x+sign*.52*Math.cos(seconds*2),
              height+.85+.17*Math.sin(seconds*3),object.position.z+sign*.52*Math.sin(seconds*2));
          }
          const landed=meta.airborne && !jump;
          meta.airborne=!!jump;
          if(rich && object.visible && object.position.distanceToSquared(focus)<144 && (landed || speed>3 || !player.alive && fade>0)){
            const n=landed?10:!player.alive?16:speed>6?5:2;
            for(let j=0;j<n && emitted<96;j++){
              const a=seconds*3+j*2.4,r=(j+1)/n;
              sparks.data.setXYZ(emitted++,object.position.x+.36*Math.cos(a)-Math.sin(object.rotation.y)*r*.65,
                height+(player.alive?r*.29:r*2.2),object.position.z+.36*Math.sin(a)-Math.cos(object.rotation.y)*r*.65);
            }
          }
          object.scale.y +=  ((player.hidden ? .48 : player.crouch ? .7 : 1)*scale - object.scale.y) * interpolation;
          if(!player.alive)object.scale.y=Math.min(object.scale.y,fade);
          if (speed > .3) {
            const delta = Math.atan2(player.x-object.position.x,player.z-object.position.z)-object.rotation.y;
            object.rotation.y += Math.atan2(Math.sin(delta),Math.cos(delta))*interpolation;
          }
          if (player.id === subjectId || object.position.distanceToSquared(focus)<225 || renderedFrames%3===0)
            avatar.move(seconds,dt,speed,jump,player.alive,
              player.id===subjectId?Math.sin(rotation+Math.PI-object.rotation.y):0,
              (player.elevation??0)>.12 && (player.elevation??0)<2.64);
        }

        magic.geometry.setDrawRange(0,glints);
        magic.data.needsUpdate=true;
        sparks.geometry.setDrawRange(0,emitted);
        sparks.data.needsUpdate=true;
        const view = subjectId ? avatars.get(subjectId)?.object.position : undefined;
        gaze.set(view?.x ?? 0, view?.y ?? 0, view?.z ?? 0);
        const watching=latest.current.spectating && !!subjectId;
        for(const home of stage.homes){
          // Reveal the watched player when their hiding pose is inside the cabinet.
          home.wardrobe.visible=!watching || !roomBounds[stage.walls.indexOf(home.wardrobe)]?.containsPoint(
            origin.copy(gaze).setY(gaze.y+.55));
        }
        const switched=watching && previousSubject!==subjectId;
        previousSubject=subjectId;
        if(watching) focus.copy(gaze); // The actor is already interpolated. Never fly through walls between players.
        else focus.lerp(gaze, interpolation);
        const chase = state?.phase === 'chase';
        const darkness = 1 - (state?.round ?? 0) * .075;
        ambient.intensity = lobby ? 2.5 : 1.55 * darkness;
        fog.density = .022 + (state?.round ?? 0) * .003;
        const house=houses.findIndex(h=>Math.abs(h.x-focus.x)<4 && Math.abs(h.z-focus.z)<4);
        const indoor=house>=0;
        const rain=state?.weather==='rain'||state?.weather==='storm';
        const storm=state?.weather==='storm';
        const pulse=Math.sin(seconds*1.9);
        const threat=chase && state?Math.max(0,1-Math.hypot(state.monster.x-focus.x,state.monster.z-focus.z)/9):0;
        fog.density+=(state?.weather==='fog'?.017:rain?.006:0)+(rich?.002*Math.sin(seconds*.38):0);
        light.intensity=1.85+(flashes && storm && (state?.elapsed??0)%17===8?.85:0);
        stage.street.material.roughness=stage.path.material.roughness=rain?.16:.85;
        stage.clouds.position.x=rich?Math.sin(seconds*.08)*9:0;
        stage.grass.position.x=rich?.07*pulse:0;
        stage.crowns.position.x=rich?.16*Math.sin(seconds*.95):0;
        stage.portals.position.y=rich?.08*pulse:0;
        stage.border.material.opacity=rich?.74+.23*pulse:1;
        const inside=indoor||underground;
        const count=!rich||lobby?0:inside?42:rain?air.data.count:65;
        air.geometry.setDrawRange(0,count);
        air.points.material.color.set(inside?'#ffe6bf':rain?'#b2dbff':'#ffde62');
        air.points.material.opacity=inside?.36:rain?.51:.8;
        air.points.material.size=inside?.023:rain?.045:.075;
        for(let j=0;j<count;j++){
          const x=focus.x+(j*.618034%1-.5)*(inside?6:23)+Math.sin(seconds*.43+j)*.44;
          const z=focus.z+(j*.38197+j*.117%1)%1*(inside?6:23)-(inside?3:11.5);
          const y=inside?focus.y+1+Math.sin(seconds*.4+j):rain?10-(seconds*8+j*.823)%10:1.1+.8*Math.sin(seconds+j);
          air.data.setXYZ(j,x,y,z);
        }
        air.data.needsUpdate=true;
        let countArrows=0,from:Pick<Point,"x"|"z">=focus;
        let step=1.15;
        for(const to of latest.current.trail ?? []){
          const dx=to.x-from.x,dz=to.z-from.z,len=Math.hypot(dx,dz);
          while(step<len && countArrows<12){
            const x=from.x+dx*step/len,z=from.z+dz*step/len;
            const ramp=houses.find(h=>Math.abs(x-h.x+2.3)<.72 && z-h.z>=-1.4 && z-h.z<=2.75);
            const y=ramp ? .36+2.55*T.MathUtils.clamp((ramp.z+2.6-z)/3.5,0,1) : .23;
            pose.makeRotationY(Math.atan2(-dx,-dz));
            pose.setPosition(x,underground?-2.8:Math.max(y,focus.y>2.5?2.8:.23),z);
            arrows.setMatrixAt(countArrows++,pose);
            step+=1.65;
          }
          step-=len;
          from=to;
        }
        arrows.count=countArrows;
        arrows.instanceMatrix.needsUpdate=true;
        const climbing=indoor && focus.y>.15 && focus.y<2.6;
        camera.fov=T.MathUtils.damp(camera.fov,climbing?80:indoor?69:61,7,dt);
        camera.updateProjectionMatrix();
        const range=Math.min(watching?Math.max(2.3,latest.current.zoom):latest.current.zoom,underground?2.3:indoor?3.35:12);
        pivot.copy(focus);
        pivot.y+=underground?1.05:1.28;
        if(indoor && focus.y<1.1 && !climbing) pivot.y=Math.min(2.18,pivot.y);
        direction.set(Math.sin(rotation)*Math.cos(elevation),Math.sin(elevation),Math.cos(rotation)*Math.cos(elevation));
        let limit=direction.y<0?(pivot.y-(underground?-2.8:.26))/-direction.y:Infinity;
        if(watching && !lobby){
          const actor=avatars.get(subjectId)!.object;
          pivot.y=focus.y+Math.max(.62,actor.scale.y*1.03);
          if(indoor && focus.y<1.1) pivot.y=Math.min(pivot.y,2.1);
          const room=underground?'tunnel':String(house);
          // Only the hinged doors move. Reuse the bounds of all static furniture.
          for(const home of stage.homes){
            home.hinge.updateWorldMatrix(true,true);
            const i=stage.walls.indexOf(home.door);
            if(i>=0) roomBounds[i].setFromObject(home.door).expandByScalar(.18);
          }
          const desired=range;
          candidates.length=0;
          candidates.push(...(underground?tunnelBounds:roomBounds));
          let used=0;
          for(const [id,other] of avatars){
            const at=other.object.position;
            if(id===subjectId || !other.object.visible || at.distanceToSquared(focus)>36 || used===40)continue;
            const box=crowd[used++];
            box.min.set(at.x-.43,at.y,at.z-.43);box.max.set(at.x+.43,at.y+1.85,at.z+.43);
            candidates.push(box);
          }
          limit=spectatorCamera.place(pivot,direction,candidates,
            subjectId,room,rotation,indoor||underground?T.MathUtils.clamp(elevation,-.12,.29):elevation,desired,time);
          if(limit<1.85){
            // In a dense crowd retain architectural collision and choose a wider shot.
            limit=spectatorCamera.place(pivot,direction,underground?tunnelBounds:roomBounds,
              subjectId,room,rotation,indoor?.09:elevation,desired,time+200);
          }
          if(switched || boom<1.65) boom=limit;
          if(direction.y<0) limit=Math.min(limit,(pivot.y-(underground?-2.8:.26))/-direction.y);
        } else if(!lobby){
          const obstacles=underground?tunnelWalls:stage.walls;
          for(const offset of [0,-.17,.17]){
            origin.copy(pivot);
            origin.x+=Math.cos(rotation)*offset;
            origin.z-=Math.sin(rotation)*offset;
            ray.set(origin,direction);
            ray.far=Math.max(range,boom)+.24;
            const hit=ray.intersectObjects(obstacles,false)[0];
            if(hit) limit=Math.min(limit,hit.distance-.24);
          }
        }
        boom=Math.max(.04,Math.min(limit,boom+(range-boom)*(1-Math.exp(-5*dt))));
        const distance=boom;
        if(watching){
          camera.fov=Math.max(camera.fov,Math.min(109,2*Math.atan(1.42/Math.max(.1,distance))*180/Math.PI));
          camera.updateProjectionMatrix();
        }
        camera.position.copy(pivot).addScaledVector(direction,distance);
        if(shake && threat)camera.position.y+=Math.sin(seconds*38)*.035*threat;
        camera.lookAt(origin.copy(pivot).addScaledVector(direction,-1));
        camera.updateMatrixWorld();
        boxes.length=0;
        for (const [id,actor] of avatars) {
          const label=actor.object.children[1];
          const d=actor.object.position.distanceTo(camera.position);
          if(watching && id!==subjectId){
            // A nearby avatar can fill the entire view when bots share a hiding spot.
            screen.copy(actor.object.position);
            screen.y+=actor.object.scale.y;
            if(ray.ray.set(camera.position,origin.copy(direction).negate()).distanceToPoint(screen)<.92
              && screen.distanceTo(camera.position)<distance+.55) actor.object.visible=false;
          }
          if(label){
            label.visible=false;
            if(id!==subjectId && actor.object.visible && d>2 && d<22){
              label.getWorldPosition(screen).project(camera);
              const x=screen.x*element.clientWidth/2,y=screen.y*element.clientHeight/2;
              const w=Math.min(106,element.clientHeight*1.14/d);
              if(Math.abs(screen.z)<1 && !boxes.some(([a,b,c])=>Math.abs(x-a)<(w+c)/2 && Math.abs(y-b)<21)){
                label.visible=true;
                label.scale.setScalar(Math.min(1.32,106*d/(element.clientHeight*.86)));
                label.scale.y*=.1875;
                boxes.push([x,y,w]);
              }
            }
          }
          if(id!==subjectId && d<1.34) actor.object.visible=false;
        }
        if (subjectId && avatars.has(subjectId)) avatars.get(subjectId)!.object.visible = watching || distance>1.42;
        stage.monster.visible = Boolean(state && !lobby && (state.monster.floor === -1) === underground);
        if (state) {
          const creature = stage.monster;
          const height = state.monster.elevation ?? (state.monster.floor===-1?-3:state.monster.floor?2.65:0);
          if(!chase) creature.position.set(state.monster.x,height,state.monster.z);
          creature.position.x += (state.monster.x - creature.position.x) * interpolation;
          creature.position.z += (state.monster.z - creature.position.z) * interpolation;
          creature.position.y += (height - creature.position.y) * interpolation;
          const dx = state.monster.x - creature.position.x, dz = state.monster.z - creature.position.z;
          if (Math.hypot(dx, dz) > .06) creature.rotation.y = Math.atan2(dx, dz);
          const victim=players.find(p=>p.id===state.monster.target);
          const strike=state.monster.strike??0;
          if(strike && victim) creature.rotation.y=Math.atan2(victim.x-creature.position.x,victim.z-creature.position.z);
          creature.rotation.x=strike ? -.25+Math.pow(strike/.65,3)*1.12 : 0;
          if(chase) stage.watcher.move(seconds,dt,Math.hypot(dx,dz)*10);
          else stage.watcher.move(0,.05,0);
          stage.homes.forEach((home, index) => {
            const selected = state.target === index;
            const highlight = state.challenge === 'shelter' || (selected && ['blue-door', 'upstairs', 'key', 'symbol', 'escape'].includes(state.challenge));
            home.hinge.rotation.y += ((state.doors[index] ? Math.PI * .49 : 0) - home.hinge.rotation.y) * interpolation;
            home.door.material.color.set(selected && state.challenge === 'blue-door' ? '#347ced' : '#784b38');
            home.floor.material.emissive.set(highlight ? state.challenge === 'symbol' ? '#e9b64e' : '#7662dc' : '#000000');
            home.floor.material.emissiveIntensity = chase ? .1 : .44+(rich?.1*pulse:0);
            if(home.lamp)home.lamp.intensity=flashes && chase && Math.sin(seconds*9+index)>.94?12:17;
            home.upper.visible = true;
          });
          stage.marker.visible = state.challenge === 'plaza' || state.challenge === 'cross';
          stage.marker.position.z = state.challenge === 'cross' ? 7.5 : 0;
          // Match the server's 3.6 m plaza radius while preserving the crossing marker.
          const radiusScale = 3.6 / 3.4;
          if (state.challenge === 'cross') stage.marker.scale.set(5, 1, 1);
          else stage.marker.scale.set(radiusScale, 1, radiusScale);
          stage.key.visible = state.challenge === 'key' && !players.find(player => player.id === subjectId)?.key;
          stage.key.rotation.y = seconds;
        }
        stage.lamps.forEach((lamp, index) => {
          lamp.material.emissive.set(chase ? '#ff251b' : '#ffb85b');
          lamp.material.emissiveIntensity = flashes && Math.sin(seconds * 9 + index * 2) > .97-threat*.15 ? .48 : 2;
        });
      }
      renderedFrames++;
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      removals(scene);

      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [preview, quality,podium]);

  const drag = useRef({x:0,y:0});
  return <div ref={host}
    onWheel={event=>onZoom?.(event.deltaY*.006)}
    onPointerDown={event=>{drag.current={x:event.clientX,y:event.clientY}; event.currentTarget.setPointerCapture(event.pointerId);}}
    onPointerMove={event=>{
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      onRotate?.((drag.current.x-event.clientX)*.007,(event.clientY-drag.current.y)*.005);
      drag.current={x:event.clientX,y:event.clientY};
    }} aria-label={preview ? '3D companion preview' : '3D multiplayer arena'}
    className={`relative w-full overflow-hidden rounded-2xl bg-[#15172c] ${preview ? podium ? 'night-stage' : motion ? 'h-full touch-none' : 'h-44' : 'arena-world touch-none'}`}>
    {unavailable && (preview && preview!=='watcher' ? <img src={companionPortrait(preview)} alt={CHARMS[preview].name} className="mx-auto h-full object-contain" />
      : <p role="alert" className="p-5 text-sm">This device could not start the 3D renderer. Try Low graphics or a WebGL-capable device.</p>)}
  </div>;
}
