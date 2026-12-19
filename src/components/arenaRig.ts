import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHARMS, type CharmId } from '../utils/mysteryShop';

// Each solid segment is rigidly weighted to its joint. One draw call per body.
export function arenaRig(id: string, name = '') {
  const object = new T.Group();
  const monster = id === 'watcher';
  const dragon = /dragon|drake|wyvern/.test(id);
  const beast = dragon || /horse|fox|lynx|bison|otter|raccoon|vole|cub|wolf|tortoise|tiger|lion|hound|ram|badger|pangolin|prowler|hare|seal|horn/.test(id);
  const wings = dragon || /moth|crane|jay|finch|wren|puffin|phoenix|manta|kestrel/.test(id);
  const robot = /mechanic|iron|sentinel|copper|dynamo|isobar|chrome|golem/.test(id);
  const gold = '#ffc660', ink = '#191b34', skin = '#f3b48a';
  const palette: Record<string,string> = { santa:'#c92d42', princess:'#bd439b', horse:'#a26143', dragon:'#149986', watcher:'#302540' };
  const coat = palette[id] ?? CHARMS[id as CharmId]?.color ?? '#71bbde';
  const accent = new T.Color().setHSL([...id].reduce((total,char)=>total*31+char.charCodeAt(0),0)%359/359,.65,.58).getStyle();
  const trim = new T.Color(coat).multiplyScalar(.36).getStyle();
  const bones: T.Bone[] = [];
  const parts: T.BufferGeometry[] = [];
  function joint(parent: T.Bone | null, x:number,y:number,z:number) {
    const bone = new T.Bone();
    bone.position.set(x,y,z);
    parent?.add(bone);
    bones.push(bone);
    return bone;
  }
  function solid(bone:T.Bone, color:string, x:number,y:number,z:number,w:number,h:number,d:number, shape='round') {
    const center = bone.getWorldPosition(new T.Vector3());
    const geometry = shape === 'point' ? new T.ConeGeometry(.5,1,6)
      : shape === 'box' ? new T.BoxGeometry() : new T.SphereGeometry(.5,10,7);
    geometry.scale(w,h,d).translate(center.x+x,center.y+y,center.z+z);
    const count = geometry.attributes.position.count;
    const paint = new T.Color(color);
    const colors = new Float32Array(count*3), indices = new Uint16Array(count*4), weights = new Float32Array(count*4);
    for (let i=0;i<count;i++) {
      paint.toArray(colors,i*3);
      indices[i*4] = bones.indexOf(bone);
      weights[i*4] = 1;
    }
    geometry.setAttribute('color',new T.BufferAttribute(colors,3));
    geometry.setAttribute('skinIndex',new T.BufferAttribute(indices,4));
    geometry.setAttribute('skinWeight',new T.BufferAttribute(weights,4));
    parts.push(geometry);
  }
  const hips = joint(null,0,.72,0);
  const chest = joint(hips,0,beast ? .12 : .29,0);
  const head = joint(chest,0,beast ? .27 : .58,beast ? .64 : 0);
  solid(chest,coat,0,0,0,.68,beast ? .68 : .82,beast ? 1.43 : .46);
  solid(chest,trim,0,.23,0,.72,.18,beast ? 1.05 : .5);
  solid(chest,gold,0,.18,.24,.13,.14,.06);
  solid(head,beast || monster || robot ? coat : skin,0,0,0,.64,.64,.6);
  solid(head,monster ? ink : trim,0,.15,-.06,.71,.46,.64);
  if (beast) solid(head,trim,0,-.1,.27,.43,.28,.43);
  if (!beast && !monster) {
    solid(chest,accent,0,.19,-.06,.78,.12,.54);
    solid(chest,accent,-.18,-.05,-.24,.17,.46,.12);
    solid(chest,ink,0,-.2,0,.65,.112,.43);
    solid(chest,gold,0,-.2,.215,.12,.11,.045,'box');
    solid(head,trim,0,.025,-.23,.66,.55,.29);
    solid(head,trim,-.26,.045,.05,.12,.24,.23);
    solid(head,trim,.26,.045,.05,.12,.24,.23);
    solid(head,'#963f45',0,-.126,.275,.102,.026,.018);
    for(const side of [-1,1]) {
      solid(head,'#fffaff',side*.13+.012,.025,.309,.021,.024,.014);
      solid(head,gold,side*.314,-.06,.02,.062,.11,.062);
    }
  }
  if (id==='horse') {
    for (let i=0;i<6;i++) solid(chest,ink,0,.36,-.15+i*.12,.18,.21+i*.048,.18);
    solid(head,'#ffefd3',0,.04,.29,.09,.37,.06);
  }
  if (dragon) {
    for(let i=0;i<7;i++) solid(chest,gold,0,.4,i*.145-.55,.16,.26,.16,'point');
    for(const side of [-1,1]) solid(head,ink,side*.1,-.04,.47,.04,.052,.052);
  }
  if (id==='santa') {
    solid(head,'white',0,-.18,.21,.63,.48,.32);
    solid(head,coat,0,.44,0,.74,.57,.7,'point');
    solid(head,'white',0,.73,0,.17,.17,.17);
  }
  if (id==='princess') {
    solid(head,trim,0,-.16,-.24,.76,.9,.35);
    solid(head,gold,0,.29,0,.72,.12,.69);
    solid(head,'#69ffef',0,.34,.338,.1,.15,.05);
    solid(hips,coat,0,.12,0,1.1,.98,.86,'point');
    for (const x of [-.19,0,.19]) solid(head,gold,x,.39,.09,.18,.27,.18,'point');
  }
  const limbs: {upper:T.Bone; lower:T.Bone; arm:boolean; side:number; front:boolean}[] = [];
  for (const side of [-1,1]) {
    solid(head,monster ? '#ff5639' : robot ? '#43ffff' : ink,side*.13,0,.284,.092,.125,.055);
    if (beast || monster) solid(head,dragon ? gold : trim,side*.22,.36,0,.18,.36,.2,'point');
    for (const front of [false,true]) {
      const arm = front && !beast;
      const upper = joint(arm ? chest : hips,side*(arm ? .39 : beast ? .22 : .16),arm ? .2 : 0,beast ? (front ? .43 : -.43) : 0);
      const lower = joint(upper,0,-.32,0);
      const length = monster && arm ? .68 : .32;
      solid(upper,arm || beast ? coat : ink,0,-.145,0,.225,.41,.24,robot ? 'box':'round');
      solid(lower,trim,0,-length*.43,0,.204,length+.07,.22);
      solid(lower,arm && !monster ? skin : ink,0,-length,.046,.235,.16,.32);
      solid(lower,gold,0,-.18,0,.213,.065,.23);
      limbs.push({upper,lower,arm,side,front});
    }
  }
  const tail = joint(hips,0,.12,-.55);
  if (beast) {
    solid(tail,trim,0,.05,-.38,.23,.24,.98);
    solid(tail,gold,0,.07,-.84,.16,.17,.32);
  }
  const fins = [-1,1].map(side=>{
    const wing = joint(chest,side*.24,.18,-.16);
    if (wings) {
      solid(wing,trim,side*.49,.18,0,1.16,.45,.16);
      for(let i=0;i<4;i++) solid(wing,coat,side*(.25+i*.2),.08+i*.05,-.17,.32,.25,.86-i*.12);
    }
    return wing;
  });
  const mesh = new T.SkinnedMesh(mergeGeometries(parts),new T.MeshStandardMaterial({vertexColors:true,roughness:.63}));
  parts.forEach(part=>part.dispose());
  mesh.add(hips);
  mesh.bind(new T.Skeleton(bones));
  mesh.castShadow=true;
  mesh.frustumCulled=false;
  object.add(mesh);
  if (monster || robot) {
    for (const side of [-1,1]) {
      const eye = new T.Mesh(new T.SphereGeometry(.052,8,6),new T.MeshBasicMaterial({color:monster ? '#ff4525':'#52ffff'}));
      eye.position.set(side*.13,0,.3);
      head.add(eye);
    }
  }
  if (monster) mesh.scale.set(1.25,1.37,1.25);
  if (name) {
    const canvas = document.createElement('canvas');
    canvas.width=256; canvas.height=48;
    const ctx=canvas.getContext('2d')!;
    ctx.font='bold 26px sans-serif'; ctx.textAlign='center'; ctx.lineWidth=6;
    ctx.strokeText(name,128,33,246); ctx.fillStyle='white'; ctx.fillText(name,128,33,246);
    const label = new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(canvas)}));
    label.position.y=beast ? 1.94 : 2.48; label.scale.set(1.32,.248,1);
    object.add(label);
  }
  let stride=0, blend=0, air=0, collapse=0;
  function move(time:number,dt:number,speed=0,jump=0,alive=true) {
    const ease=1-Math.exp(-14*dt);
    blend+=(Math.min(1,speed/3)-blend)*ease;
    air+=(jump-air)*ease;
    collapse+=((alive?0:1)-collapse)*ease;
    stride+=Math.min(speed,9)*dt*2.85;
    const wave=Math.sin(stride)*blend;
    hips.position.y=.72+.014*Math.sin(3*time)+.045*Math.abs(wave)-.48*collapse;
    hips.rotation.x=collapse*1.45;
    chest.rotation.y=wave*.13;
    chest.rotation.x=.14*blend+.18*air;
    head.rotation.y=.19*Math.sin(time*1.7)*(1-blend);
    head.rotation.x=.06*Math.sin(time*3)-air*.25;
    tail.rotation.y=.42*Math.sin(time*4+stride*.4);
    fins.forEach((wing,i)=>wing.rotation.z=(i?1:-1)*(.3+Math.sin(time*(air?13:5))*(.22+.47*air)));
    for(const {upper,lower,arm,side,front} of limbs) {
      const swing=wave*side*(front?-1:1);
      upper.rotation.x=(robot ? Math.round(swing*5)/5 : swing)*.79+(arm ? -.28 : -.45)*air;
      upper.rotation.z=arm ? side*(.12+.95*air) : 0;
      lower.rotation.x=arm ? -.24-.48*blend : .79*Math.max(0,-swing)+.72*air;
    }
  }
  return {object,move};
}
