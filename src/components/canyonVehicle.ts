import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import {clamp,type Driver} from './canyonPhysics'
import {suspension,setups,type Cast,contactDebug} from './canyonContact'
import {bend,yaw} from './canyonTrack'

export const paints=['#fa3828','#00d8ba','#ffb00b','#915cff']
const alloy=(color:string,metalness=.12)=>new T.MeshStandardMaterial({color,metalness,roughness:.44})
function suit(color:string){
  const ring=[[-.28,.124,.085],[-.14,.132,.095],[.08,.161,.10],[.17,.18,.09],[.21,.074,.061],[.25,.055,.05]]
  const shape=new T.LatheGeometry(ring.map(([h,r])=>new T.Vector2(r,h)),32)
  shape.scale(1,.98,.67)
  const indices:number[]=[],weights:number[]=[]
  for(let i=0;i<shape.attributes.position.count;i++){
    const weight=clamp((shape.attributes.position.getY(i)+.12)*3,0,1)
    indices.push(0,1,0,0);weights.push(1-weight,weight,0,0)
  }
  shape.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4))
  shape.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4))
  const body=new T.SkinnedMesh(shape,alloy(color)),hips=new T.Bone(),spine=new T.Bone()
  hips.add(spine);body.add(hips);body.bind(new T.Skeleton([hips,spine]));body.frustumCulled=false
  return {body,spine}
}
function pilot(){
  const rig=new T.Group(),head=new T.Group()
  const color='#292e38'
  const {body,spine}=suit(color);rig.add(body);spine.add(head)
  head.position.set(0,.359,-.018)
  const ink=alloy('#141721'),white=alloy('#eceff0')
  const fabric=alloy(color)
  function oval(parent:T.Object3D,mat:T.Material,x:number,y:number,z:number,w:number,h:number,d:number){
    const mesh=new T.Mesh(new T.SphereGeometry(1,20,14),mat)
    mesh.position.set(x,y,z);mesh.scale.set(w,h,d);parent.add(mesh);return mesh
  }
  {
    oval(head,white,0,0,0,.159,.166,.17)
    oval(head,alloy('#122b41',.78),0,-.012,-.067,.157,.078,.13)
    oval(head,alloy('#f3481e'),0,.137,0,.04,.035,.095)
  }
  const steering=new T.Group();rig.add(steering);steering.position.set(0,.106,-.32)
  {
    steering.add(new T.Mesh(new T.TorusGeometry(.166,.019,8,24),ink))
    steering.add(new T.Mesh(new T.BoxGeometry(.27,.065,.027),ink))
  }
  const axis=new T.Vector3(),up=new T.Vector3(0,1,0)
  const arms=[-1,1].map(side=>{
    const shoulder=new T.Vector3(side*.16,.151,0)
    const glove=oval(rig,white,0,0,0,.043,.049,.046)
    const upper=oval(rig,fabric,0,0,0,.05,.14,.05),lower=oval(rig,fabric,0,0,0,.04,.14,.04)
    const elbow=new T.Vector3()
    oval(rig,ink,side*.083,-.218,-.16,.074,.064,.235)
    oval(spine,ink,side*.087,.04,-.09,.021,.164,.013).rotation.z=side*.16
    return {side,glove,upper,lower,shoulder,elbow}
  })
  function limb(mesh:T.Mesh,a:T.Vector3,b:T.Vector3){
    mesh.position.lerpVectors(a,b,.5);axis.subVectors(b,a)
    mesh.scale.y=axis.length()*.62;mesh.quaternion.setFromUnitVectors(up,axis.normalize())
  }
  return {rig,animate(s:Driver,angle:number,time:number){
    steering.rotation.z=-angle*2
    spine.rotation.x=.02*Math.sin(time*.004)-(s.brake??0)*.12+(s.thrust??0)*.08
    spine.rotation.z=angle*.21
    head.rotation.set(.035*Math.sin(time*.003),-angle*.72,angle*.25)
    for(const {side,glove,upper,lower,shoulder,elbow} of arms){
      glove.position.set(side*.16,0,0).applyQuaternion(steering.quaternion).add(steering.position)
      elbow.lerpVectors(shoulder,glove.position,.51);elbow.y-=.09;elbow.x+=side*.046
      limb(upper,shoulder,elbow);limb(lower,elbow,glove.position)
    }
  }}
}

// Artwork is projected over the body by build-canyon-cars.mjs.
function livery(model:number){
  const sheet=document.createElement('canvas');sheet.width=1536;sheet.height=1024
  const c=sheet.getContext('2d')!
  const dark='#09152d',white='#fff9e8'
  c.fillStyle=paints[model];c.fillRect(0,0,1536,1024)
  for(const sign of [-1,1]){
    c.save();c.translate(0,512);c.scale(1,sign)
    function stripe(color:string,width:number,...points:number[]){
      c.strokeStyle=color;c.lineWidth=width;c.beginPath()
      for(let i=0;i<points.length;i+=2)c.lineTo(points[i],points[i+1])
      c.stroke()
    }
    if(model===0){
      stripe(dark,65,0,29,1536,29)
      stripe(white,13,0,55,1536,55)
      stripe(white,95,290,540,900,260,1540,140)
      stripe(dark,58,300,545,900,280,1540,160)
    }else if(model===1){
      for(let i=0;i<4;i++){
        c.beginPath();c.moveTo(0,45+i*98)
        c.bezierCurveTo(500,282+i*98,780,-90+i*98,1540,190+i*98)
        c.strokeStyle=dark;c.lineWidth=62;c.stroke()
        c.strokeStyle=i%2?'#ccff52':white;c.lineWidth=13;c.stroke()
      }
    }else if(model===2){
      for(let x=0;x<1540;x+=64)for(let y=0;y<512;y+=64){
        if((x+y)%128===0&&x+y>660){
          c.fillStyle=dark;c.fillRect(x,y,65,65)
        }
      }
      stripe(white,23,115,520,680,0)
      stripe(dark,28,0,32,650,32)
    }else{
      for(let i=0;i<3;i++){
        const x=i*530
        const bolt=[x-200,0,x+190,265,x+115,248,x+515,520]
        stripe(dark,94,...bolt);stripe('#ff3d9c',59,...bolt);stripe('#94faff',19,...bolt)
      }
    }
    c.restore()
  }
  const map=new T.CanvasTexture(sheet);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
  return map
}

export async function loadCars(manager:T.LoadingManager){
  const loader=new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder)
  const cars=await Promise.all(paints.map((_,i)=>loader.loadAsync('/canyon/car-'+i+'.glb')))
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128
  const c=canvas.getContext('2d')!
  for(let i=0;i<16;i++)for(let j=0;j<16;j++){
    c.fillStyle=(i+j)%4<2?'#353743':'#17191c';c.fillRect(i*8,j*8,8,8)
  }
  const weave=new T.CanvasTexture(canvas);weave.wrapS=weave.wrapT=T.RepeatWrapping;weave.repeat.set(16,16)
  for(const car of cars)car.scene.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return
    const m=obj.material as T.MeshStandardMaterial
    if(m.name==='Paint')obj.material=new T.MeshPhysicalMaterial({map:livery(cars.indexOf(car)),clearcoat:.62,clearcoatRoughness:.095,metalness:.62,roughness:.22,side:T.DoubleSide})
    if(m.name==='Carbon'){m.map=weave;m.color.set('#747783');m.metalness=.58}
    if(m.name==='Lamp')m.emissive.setRGB(2.5,3.4,4.4)
    obj.castShadow=obj.receiveShadow=true
  })
  return cars.map(car=>car.scene)
}
export function vehicle(asset:T.Group,local:boolean,model:number,cast:Cast){
  const root=new T.Group(),body=new T.Group(),tyre=new T.Group()
  root.add(body)
  const brake=alloy('#ff1823')
  for(const mesh of asset.children){
    const clone=mesh.clone() as T.Mesh
    if(mesh.name==='Brake')clone.material=brake
    if(['Tyre','Groove','Rotor','Rim'].includes(mesh.name))tyre.add(clone)
    else body.add(clone)
  }
  const driver=pilot()
  driver.rig.position.set(0,.787,-.153);body.add(driver.rig)
  const wheels:T.Group[]=[],hubs:T.Group[]=[]
  const caliper=alloy('#dc3211'),flare=new T.MeshBasicMaterial({color:new T.Color(.21,2.2,5),transparent:true,blending:T.AdditiveBlending,depthWrite:false})
  const flames:T.Mesh[]=[]
  const cfg=setups[model]
  const bounds=new T.Box3().setFromObject(body)
  const rig=suspension(cfg,cast,bounds.min.y)
  const debug=new URLSearchParams(location.search).has('wheelDebug')
  const overlay=debug?contactDebug(rig,cfg,bounds):null
  const tyreBounds=new T.Box3().setFromObject(tyre)
  const scale=cfg.radius/Math.max(tyreBounds.max.y,-tyreBounds.min.y,tyreBounds.max.z,-tyreBounds.min.z)
  for(const side of [-1,1]){
    for(const z of [-cfg.front,cfg.rear]){
      const hub=new T.Group(),spin=tyre.clone()
      spin.scale.set(z>0?1.17:1,scale,scale)
      hub.add(spin)
      const jaw=new T.Mesh(new T.BoxGeometry(.066,.175,.086),caliper)
      jaw.position.set(side*.154*spin.scale.x,0,.135*scale);hub.add(jaw)
      root.add(hub);wheels.push(spin);hubs.push(hub)
    }
    const fire=new T.Mesh(new T.ConeGeometry(.103,1.35,20),flare)
    fire.rotation.x=Math.PI/2;fire.position.set(side*.38,.345,2.33);body.add(fire);flames.push(fire)
  }
  const shadow=new T.Mesh(new T.CircleGeometry(1,32),new T.MeshBasicMaterial({color:0x140f14,opacity:.47,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}))
  shadow.rotation.x=-Math.PI/2;shadow.scale.set(1.1,2.4,1);root.add(shadow)
  const patches=hubs.map(hub=>{
    const patch=shadow.clone()
    patch.position.y=-cfg.radius;patch.scale.set(.25,.31,1);hub.add(patch)
    return patch
  })
  const lod=new T.LOD(),far=new T.Group()
  for(const obj of body.children)if(obj.name==='Paint'||obj.name==='Brake'||obj.name==='Carbon')far.add(obj.clone())
  const distant=hubs.map(hub=>{
    const simple=hub.children[0].getObjectByName('Tyre')!.clone()
    simple.scale.copy(hub.children[0].scale);far.add(simple);return simple
  })
  lod.addLevel(root,0);lod.addLevel(far,local?500:45)
  if(overlay)lod.add(overlay.object)
  // Wishbones follow the upright. The brake caliper stays on the upright,
  // outside the rotating tyre/rim/disc group.
  const rods=new T.InstancedMesh(new T.CylinderGeometry(.021,.021,1,8),alloy('#9299a8',.8),8)
  rods.frustumCulled=false;root.add(rods)
  const rod=new T.Object3D(),axis=new T.Vector3(),up=new T.Vector3(0,1,0)
  const inverse=new T.Quaternion()
  let lastTime=-Infinity
  return {object:lod,update(s:Driver,d:number,x:number,dt:number,time:number,reset:boolean){
    const steer=(s.steer??0)*.36+clamp(yaw(d+6)-yaw(d),-.12,.12)
    const heading=yaw(d)+(s.lateral??0)*(s.drift?.032:.008)
    rig.update(bend(d)+x,-d,heading,steer,s.speed,s.lateral??0,dt,reset||time-lastTime>250)
    lastTime=time
    lod.position.copy(rig.position);lod.quaternion.copy(rig.pose)
    inverse.copy(rig.pose).invert()
    shadow.position.y=bounds.min.y-rig.clearance
    shadow.visible=rig.clearance<cfg.travel
    for(let i=0;i<hubs.length;i++){
      const hub=hubs[i],c=rig.corners[i]
      hub.position.copy(c.center).sub(lod.position).applyQuaternion(inverse)
      hub.quaternion.multiplyQuaternions(inverse,c.rotation)
      for(let j=0;j<2;j++){
        rod.position.set(Math.sign(c.mount.x)*.36,.22+j*.28,c.mount.z+(j?1:-1)*.32)
        axis.subVectors(hub.position,rod.position)
        rod.position.addScaledVector(axis,.5)
        rod.scale.y=axis.length()
        rod.quaternion.setFromUnitVectors(up,axis.normalize())
        rod.updateMatrix()
        rods.setMatrixAt(i*2+j,rod.matrix)
      }
      wheels[i].rotation.x=c.spin
      patches[i].visible=c.grounded
      distant[i].position.copy(hub.position)
      distant[i].quaternion.multiplyQuaternions(hub.quaternion,wheels[i].quaternion)
    }
    rods.instanceMatrix.needsUpdate=true
    overlay?.update()
    brake.emissive.setRGB(s.brake||s.drift?5:1.22,.012,.01)
    for(const f of flames){
      const k=(s.thrust??0)*(.82+.15*Math.sin(time*.083))
      f.visible=k>.02;f.scale.y=k;f.position.z=2.34+.675*k
    }
    driver.animate(s,steer,time)
  }}
}
