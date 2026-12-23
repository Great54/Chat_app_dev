import { portraitRig, studies } from './portraitRig';
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHARMS, type CharmId } from '../utils/mysteryShop';

// Each solid segment is rigidly weighted to its joint. One draw call per body.
export function arenaRig(id: string, name = '') {
  if(studies.includes(id)){
    const rig=portraitRig(id);
    addName(rig.object,name,false);
    return rig;
  }
  const object = new T.Group();
  const monster = id === 'watcher';
  const moth=id==='mochi-moth';
  const dragon = /dragon|drake|wyvern/.test(id);
  const beast = dragon || /horse|fox|lynx|bison|otter|raccoon|vole|cub|wolf|tortoise|tiger|lion|hound|ram|badger|pangolin|prowler|hare|seal|horn/.test(id);
  const bird=/crane|jay|finch|wren|puffin|kestrel|peony-pilot|plum-dancer|juniper-juggler|puddle-bard|riptide-rook/.test(id);
  const wings = bird || dragon || /moth|crane|jay|finch|wren|puffin|phoenix|manta|kestrel/.test(id);
  const robot = /mechanic|iron|sentinel|copper|dynamo|isobar|chrome|golem/.test(id);
  const gold = '#ffc660', ink = '#191b34', skin = '#f3b48a';
  const palette: Record<string,string> = {
    'bramble-scout':'#366263',
    'lantern-leap':'#e58a32',
    'cloud-courier':'#f9ebdc',
    'miso-mage':'#985884',
    'fern-flute':'#83b44a',
    'pocket-shogun':'#a04535',
    'peony-pilot':'#cb8794',
    'mochi-moth':'#ffe4c1',
    'plum-dancer':'#a07dc0',
    'ginger-guard':'#7e9148',
    'juniper-juggler':'#4c7abe',
    'petal-boxer':'#e18d9b',
    'rainy-raccoon':'#ecb533',
    'velvet-vole':'#89668c',
    'thimble-knight':'#bb6a4a',
    'puddle-bard':'#89ab57',
    'marshmallow-fox':'#ffe6e4',
    'berry-bandit':'#b96b66',
    'twilight-crane':'#495267',
    'koi-keeper':'#e5813e',
    'reef-sentinel':'#236ea7',
    'jetstream-jay':'#637fb3',
    'volt-otter':'#325484',
    'tempest-tortoise':'#819374',
    'neon-narwhal':'#615acf',
    'marina-mechanic':'#e68031',
    'riptide-rook':'#286878',
    'lagoon-archer':'#63934c',
    'isobar':'#b4d8fc',
    'torrent-lynx':'#3e98c4',
    'bolt-manta':'#248998',
    'dynamo-diver':'#db7a39',
    'prism-puffin':'#5c838c',
    'current-kid':'#258368',
    'bubble-bison':'#885554',
    'copper-claw':'#b36737',
    'storm-finch':'#3261a2',
    'ironkelp':'#789633',
    'moonpool-lynx':'#8b8ec3',
    'abyss-lantern':'#3859a1',
    'cinder-cub':'#593837',
    'halo-hare':'#e99c34',
    'terra-horn':'#72903a',
    'comet-hound':'#a39382',
    'crimson-quill':'#c94639',
    'foundry-fox':'#c4763b',
    'ember-ace':'#d7652e',
    'glint-golem':'#d58d69',
    'ashwarden':'#545054',
    'nova-mantis':'#da4082',
    'saffron-skater':'#f3ad27',
    'meteor-wren':'#c06636',
    'flare-moth':'#b62248',
    'orbit-ram':'#b194b7',
    'dusk-prowler':'#422755',
    'sprout-titan':'#b58751',
    'cosmic-badger':'#b3bc46',
    'aurora-kestrel':'#74b6ac',
    'chrome-pangolin':'#b5aebb',
    'solstice-seal':'#5262a1',
     santa:'#c92d42', princess:'#bd439b', horse:'#a26143', dragon:'#149986', watcher:'#302540' };
  const coat = moth ? "#ffe4c1" : palette[id] ?? CHARMS[id as CharmId]?.color ?? '#71bbde';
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
  function solid(bone:T.Bone, color:string, x:number,y:number,z:number,w:number,h:number,d:number, shape='round', tilt=0) {
    const center = bone.getWorldPosition(new T.Vector3());
    const geometry = shape === 'point' ? new T.ConeGeometry(.5,1,6)
      : shape === 'box' ? new T.BoxGeometry() : new T.SphereGeometry(.5,shape==='silk'?36:moth?18:10,shape==='silk'?24:moth?13:7);
    geometry.scale(w,h,d).rotateZ(tilt).translate(center.x+x,center.y+y,center.z+z);
    const count = geometry.attributes.position.count;
    const paint = new T.Color(color);
    const colors = new Float32Array(count*3), indices = new Uint16Array(count*4), weights = new Float32Array(count*4);
    for (let i=0;i<count;i++) {
      if(shape==='silk'){
        const u=geometry.attributes.uv.getX(i)*Math.PI*2;
        const v=geometry.attributes.uv.getY(i)*Math.PI;
        const a=Math.cos(u)*Math.sin(v), b=Math.cos(v);
        const r=Math.hypot(a,b);
        const spot=Math.hypot(a-.31,b+.04);
        paint.set(spot<.17?'#8e6375':spot<.26?'#e8af69':r>.95?'#b78681':r>.85?'#e4bdac':'#ffe3bc');
        paint.multiplyScalar(.95+.05*Math.sin(18*Math.atan2(b,Math.abs(a)+.55)+r*5));
      }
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
  const lids=[-1,1].map(side=>joint(head,side*(moth?.215:.13),0,moth?.4:.284));
  if(moth){
    solid(chest,coat,0,-.09,0,1.02,1.09,.9);
    solid(head,'#fff0da',0,0,0,1.12,.89,.94);
    solid(head,'#642f36',0,-.104,.453,.17,.14,.04);
    solid(head,'#ff8586',0,-.14,.469,.12,.062,.023);
    for(const side of [-1,1]){
      solid(head,'#efb498',side*.326,-.118,.354,.155,.069,.049);
      solid(head,'#9a6951',side*.30,.512,0,.045,.54,.048,'round',-side*.71);
      solid(head,'#f1c5a5',side*.42,.65,0,.255,.56,.095,'round',-side*.77);
      for(let i=0;i<8;i++) solid(head,'#bc876d',side*(.257+i*.043),.484+i*.043,.042,.148,.015,.021,'round',side*.34);
      for(let i=0;i<6;i++) solid(chest,'#fff3dd',side*i*.082,.245,.36-i*i*.009,.27,.31,.26);
    }
  } else {
  solid(chest,coat,0,0,0,.68,beast ? .68 : .82,beast ? 1.43 : .46);
  solid(chest,trim,0,.23,0,.72,.18,beast ? 1.05 : .5);
  solid(chest,gold,0,.18,.24,.13,.14,.06);
  solid(head,beast || monster || robot ? coat : skin,0,0,0,.64,.64,.6);
  solid(head,monster ? ink : trim,0,.15,-.06,.71,.46,.64);
  if (bird) {
    solid(head,coat,0,0,0,.69,.66,.62);
    solid(head,'#ec9538',0,-.074,.396,.23,.145,.32);
    solid(chest,'#fff3d2',0,-.02,.13,.54,.63,.28);
  }
  if (beast) solid(head,trim,0,-.1,.27,.43,.28,.43);
  if (!beast && !monster && !bird) {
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
  }
  const limbs: {upper:T.Bone; lower:T.Bone; arm:boolean; side:number; front:boolean}[] = [];
  for (const side of [-1,1]) {
    const eye=lids[side===1?1:0];
    solid(eye,monster?'#ff5639':robot?'#43ffff':ink,0,0,0,moth?.267:.092,moth?.28:.125,moth?.175:.055);
    if(moth){
      solid(eye,'#734d42',0,-.044,.063,.193,.157,.054);
      solid(eye,'#261a29',0,.013,.074,.184,.188,.05);
      solid(eye,'white',-.049,.062,.098,.066,.066,.022);
    }
    if(monster){
      for(let j=0;j<3;j++) solid(head,'#8e6a65',side*(.22+j*.08),.31+j*.145,0,.105,.36,.115,'point',-side*.43);
      solid(chest,'#771831',side*.26,.23,.14,.42,.23,.33);
      for(let j=0;j<4;j++) solid(head,'#dbb697',side*(.035+j*.042),-.145,.267,.036,.118-j*.011,.035,'point',Math.PI);
    }
    if (bird) solid(eye,ink,0,0,.02,.09,.11,.065);
    if (beast || monster) solid(head,dragon ? gold : trim,side*.22,.36,0,.18,.36,.2,'point');
    for (const front of [false,true]) {
      if(front && bird) continue;
      const arm = front && !beast;
      const upper = joint(arm ? chest : hips,side*(arm ? .39 : beast ? .22 : .16),arm ? .2 : 0,beast ? (front ? .43 : -.43) : 0);
      const lower = joint(upper,0,-.32,0);
      if(moth){
        solid(upper,coat,0,-.155,.095,.26,.42,.29);
        if(!arm) solid(lower,coat,0,-.085,.07,.21,.365,.23);
        solid(lower,'#704638',0,arm?-.034:-.26,.125,.19,.185,.21);
        limbs.push({upper,lower,arm,side,front});
        continue;
      }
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
    if(bird){
      for(let i=0;i<5;i++) solid(wing,i%2?trim:coat,side*(.23+i*.103),-.13+i*.08,-.2,.27,.68-i*.028,.18,'round',side*.75);
    } else if(moth){
      solid(wing,coat,side*.46,.14,-.15,1.36,.79,.17,'silk',side*.45);
      solid(wing,coat,side*.39,-.42,-.12,1.01,.61,.14,'silk',-side*.84);
    } else if (wings) {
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
  addName(object,name,beast);
  let stride=0, blend=0, air=0, collapse=0, landing=0, previousJump=0, lean=0;
  function move(time:number,dt:number,speed=0,jump=0,alive=true,look=0,stairs=false) {
    const ease=1-Math.exp(-14*dt);
    blend+=(Math.min(1,speed/3)-blend)*ease;
    if(previousJump>0 && jump===0) landing=.14;
    previousJump=jump;
    landing*=Math.exp(-9*dt);
    lean+=(Math.min(speed/8.4,1)-lean)*ease;
    const blink=Math.max(.055,Math.min(1,Math.abs((time+id.length*.17)%4.25-2)*15));
    for(const lid of lids) lid.scale.y=blink;
    air+=(jump-air)*ease;
    collapse+=((alive?0:1)-collapse)*ease;
    stride+=Math.min(speed,9)*dt*2.85;
    const wave=Math.sin(stride)*blend;
    hips.position.y=.72+.014*Math.sin(3*time)+.045*Math.abs(wave)-.48*collapse-landing+(moth?.064*Math.sin(time*4):0);
    hips.rotation.x=collapse*1.45;
    chest.rotation.y=wave*.13;
    chest.rotation.x=.21*lean+.18*air+landing;
    head.rotation.y=T.MathUtils.damp(head.rotation.y,.15*Math.sin(time*1.7)*(1-blend)+T.MathUtils.clamp(look,-.65,.65),9,dt);
    head.rotation.x=.06*Math.sin(time*3)-air*.25;
    tail.rotation.y=.42*Math.sin(time*4+stride*.4);
    if(bird) for(const fin of fins) fin.rotation.x=.24*Math.cos(time*7+stride*.3);
    fins.forEach((wing,i)=>wing.rotation.y=(i?1:-1)*(.38+Math.sin(time*(moth?9:5)+stride*.3)*(.28+.22*air)));
    for(const {upper,lower,arm,side,front} of limbs) {
      const swing=wave*side*(front?-1:1);
      upper.rotation.x=(robot ? Math.round(swing*5)/5 : swing)*.79+(arm ? -.28 : -.45)*air;
      if(moth && arm) upper.rotation.x=-.94+swing*.25;
      if(!arm) upper.rotation.x-=landing+(stairs?.28*Math.max(0,-swing):0);
      upper.rotation.z=arm ? side*(.12+.95*air) : 0;
      lower.rotation.x=arm ? -.24-.48*blend : (stairs?1.12:.71)*Math.max(0,-swing)+.72*air+landing*2;
    }
  }
  return {object,move};
}

function addName(object:T.Group,name:string,beast:boolean){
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
}
