// Bundle with esbuild --bundle --platform=node --outfile=/tmp/canyon-test.cjs
import assert from 'node:assert/strict'
import * as T from 'three'
import {buildRoad,bend,yaw} from '../src/components/canyonTrack.ts'
import {RoadRays,suspension,setups,newHit} from '../src/components/canyonContact.ts'
import {halfWidth} from '../src/components/canyonPhysics.ts'
globalThis.document={createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})}
T.TextureLoader.prototype.load=()=>new T.Texture()
const rays=new RoadRays(),road=buildRoad(new T.Scene(),new T.LoadingManager(),rays)
const hit=newHit()
const flat=(x,z,h)=>{h.point.set(x,0,z);h.normal.set(0,1,0);return true}
for(const cfg of setups){
 const parked=suspension(cfg,flat,.064)
 for(let i=0;i<180;i++)parked.update(0,0,0,0,0,0,1/60)
 for(const c of parked.corners)assert.ok(Math.abs(c.center.y-cfg.radius)<1e-6)
 assert.ok(Math.abs(parked.clearance-cfg.clearance)<1e-6)
 const jump=suspension(cfg,(x,z,h)=>{flat(x,z,h);if(z<0)h.point.y=-2;return true},.064)
 jump.update(0,4,0,0,0,0,1/60)
 jump.update(0,-3,0,0,90,0,1/60)
 assert.ok(jump.corners.every(c=>!c.grounded))
}
const rigs=setups.map(cfg=>suspension(cfg,rays.cast,.064))
for(const mode of ['cruise','boost','shoulder']){
 let d=0,frames=0,air=0,missing=0,maxGap=0,penetration=0
 const p=new T.Vector3()
 while(d<7000){
  road(d,0,1)
  const speed=mode==='boost'?84+15*Math.sin(d/130):mode==='cruise'?32:16
  const x=mode==='shoulder'?halfWidth(d)+3.5+1.5*Math.sin(d/64):Math.sin(d/50)*2
  const turn=.32*Math.sin(d/30)
  for(const [i,rig] of rigs.entries()){
   rig.update(bend(d)+x,-d,yaw(d)+(mode==='boost'?turn:0),turn,speed,turn*12,1/60,!frames)
   assert.ok(rig.clearance>=0&&Number.isFinite(rig.clearance))
   for(const c of rig.corners){
    if(!c.valid)missing++
    if(!c.grounded){air++;maxGap=Math.max(maxGap,c.center.y-c.hit.point.y-setups[i].radius);continue}
    p.copy(c.hit.point)
    assert.ok(rays.cast(p.x,p.z,hit))
    penetration=Math.max(penetration,Math.abs(hit.point.y-p.y))
   }
  }
  d+=speed/60;frames++
 }
 console.log({mode,frames,air,missing,maxGap,penetration})
 assert.equal(missing,0)
 assert.equal(air,0)
 assert.ok(penetration<1e-5)
}
