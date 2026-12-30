import * as T from 'three'

export type Hit={point:T.Vector3,normal:T.Vector3}
export const newHit=():Hit=>({point:new T.Vector3(),normal:new T.Vector3(0,1,0)})
export type Cast=(x:number,z:number,hit:Hit)=>boolean
// Strips are built in world coordinates. Keep references to the actual indexed
// geometry, never a second heightfield. Only the road and its two verges register.
export class RoadRays{
  private tiles=new Map<number,T.PlaneGeometry[]>()
  add(tile:number,geometry:T.PlaneGeometry){
    const list=this.tiles.get(tile)??[]
    list.push(geometry)
    this.tiles.set(tile,list)
  }
  remove(tile:number){this.tiles.delete(tile)}
  private ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0))
  private a=new T.Vector3()
  private b=new T.Vector3()
  private c=new T.Vector3()
  cast:Cast=(x,z,hit)=>{
    const tile=Math.floor(-z/100),strips=this.tiles.get(tile)
    if(!strips)return false
    for(const g of strips){
      const p=g.attributes.position,indices=g.index!.array
      const {widthSegments:w,heightSegments:h}=g.parameters
      const row=Math.min(h-1,Math.floor((-z-tile*100)*h/100))
      const start=row*(w+1),end=start+w+1
      const t=(-z+p.getZ(start))/(p.getZ(start)-p.getZ(end))
      const left=T.MathUtils.lerp(p.getX(start),p.getX(end),t)
      const right=T.MathUtils.lerp(p.getX(start+w),p.getX(end+w),t)
      const u=(x-left)/(right-left)
      if(u<0||u>1)continue
      // One row only. Check adjacent cells too, including shared diagonal edges.
      this.ray.origin.set(x,Math.max(p.getY(start),p.getY(start+w),p.getY(end),p.getY(end+w))+1,z)
      const col=Math.min(w-1,Math.floor(u*w))
      for(let j=Math.max(0,col-1);j<=Math.min(w-1,col+1);j++){
        const k=(row*w+j)*6
        for(let i=k;i<k+6;i+=3){
          this.a.fromBufferAttribute(p,indices[i])
          this.b.fromBufferAttribute(p,indices[i+1])
          this.c.fromBufferAttribute(p,indices[i+2])
          if(!this.ray.intersectTriangle(this.a,this.b,this.c,false,hit.point))continue
          T.Triangle.getNormal(this.a,this.b,this.c,hit.normal)
          if(hit.normal.y<0)hit.normal.negate()
          return true
        }
      }
    }
    return false
  }
}

// Dimensions in metres, relative to each GLB body origin. Contact radius includes tread.
export const setups=[
  {radius:.393,front:1.56,rear:1.59,track:2.072,travel:.245,clearance:.084},
  {radius:.402,front:1.59,rear:1.61,track:2.10,travel:.26,clearance:.091},
  {radius:.388,front:1.54,rear:1.57,track:2.06,travel:.24,clearance:.082},
  {radius:.398,front:1.58,rear:1.60,track:2.12,travel:.255,clearance:.089}
]
export type Setup=typeof setups[number]
const step=1/120
const up=new T.Vector3(0,1,0)
export function suspension(cfg:Setup,cast:Cast,base:number){
  const {radius,front,rear,track,travel,clearance}=cfg
  const corners=[-1,1].flatMap(side=>[-front,rear].map(z=>({
    mount:new T.Vector3(side*track/2,0,z),center:new T.Vector3(),rayEnd:new T.Vector3(),hit:newHit(),
    rotation:new T.Quaternion(),grounded:false,compression:0,
    height:0,velocity:0,previous:0,road:0,spin:0,valid:false
  })))
  const pose=new T.Quaternion(),desired=new T.Quaternion(),basis=new T.Matrix4()
  const position=new T.Vector3(),right=new T.Vector3(),back=new T.Vector3(),normal=new T.Vector3()
  const v=new T.Vector3(),probe=newHit()
  // Bottom edges of the front wing, floor and rear diffuser, in GLB coordinates.
  const hull:T.Vector3[]=[]
  for(const [z,w,y] of [[-2.62,1.1,.064],[-2.32,1.1,.112],[-.7,1.05,.07],[.94,1.07,.07],[2.25,.74,.1]]){
    for(const side of [-1,0,1])hull.push(new T.Vector3(side*w,y,z))
  }
  let acc=0,lastSpeed=0,lastLateral=0,initialized=false,minimum=0
  const rest=clearance-base
  function update(x:number,z:number,heading:number,steer:number,speed:number,lateral:number,dt:number,reset=false){
    const sn=Math.sin(heading),cs=Math.cos(heading)
    const snap=reset||!initialized||Math.hypot(position.x-x,position.z-z)>15
    if(snap){pose.setFromAxisAngle(up,-heading);acc=0}
    const longitudinal=snap?0:T.MathUtils.clamp((speed-lastSpeed)/Math.max(step,dt),-30,30)
    const transverse=snap?0:T.MathUtils.clamp((lateral-lastLateral)/Math.max(step,dt)+speed*speed*Math.tan(steer)/(front+rear),-18,18)
    lastSpeed=speed;lastLateral=lateral
    acc+=dt
    const count=Math.floor(acc/step)
    acc-=count*step
    // Independent sprung corners. Positive velocity is upward. The unloaded
    // spring cannot pull the chassis downward past gravity and aero load.
    for(const c of corners){
      const m=c.mount
      v.copy(m).applyQuaternion(pose)
      const ok=cast(x+v.x,z+v.z,c.hit)
      const h=ok?c.hit.point.y:c.road
      if(snap||!c.valid){c.previous=c.height=c.road=h;c.velocity=0;c.spin=0}
      const transfer=(m.z<0?1:-1)*longitudinal*.0012-Math.sign(m.x)*transverse*.0017
      const roadV=(h-c.road)/Math.max(step,dt)
      for(let i=0;i<count;i++){
        const target=T.MathUtils.lerp(c.road,h,(i+1)/count)
        const spring=(target+transfer-c.height)*625+(roadV-c.velocity)*45
        c.previous=c.height
        // Ground effect falls away at full droop. A drop beyond travel
        // releases the tyre instead of teleporting it onto the next slope.
        const load=9.81+(ok&&c.height-target<travel*.75?speed*speed*.012:0)
        c.velocity+=Math.max(-load,ok?spring:-load)*step
        c.height+=c.velocity*step
        if(ok)c.height=Math.max(c.height,target-travel*.25)
      }
      if(count)c.road=h
      c.valid=ok
      c.center.y=T.MathUtils.lerp(c.previous,c.height,acc/step)
    }
    const [fl,rl,fr,rr]=corners
    const pitch=(rl.center.y+rr.center.y-fl.center.y-fr.center.y)/(2*(front+rear))
    const roll=(fr.center.y+rr.center.y-fl.center.y-rl.center.y)/(2*track)
    right.set(cs,roll,sn).normalize();back.set(-sn,pitch,cs).normalize()
    normal.crossVectors(back,right).normalize();back.crossVectors(right,normal)
    desired.setFromRotationMatrix(basis.makeBasis(right,normal,back))
    pose.slerp(desired,snap?1:1-Math.exp(-dt*25))
    const fy=(fl.center.y+fr.center.y)/2,ry=(rl.center.y+rr.center.y)/2
    position.set(x,(fy*rear+ry*front)/(front+rear)+rest,z)
    minimum=Infinity
    for(const point of hull){
      v.copy(point).applyQuaternion(pose).add(position)
      if(cast(v.x,v.z,probe))minimum=Math.min(minimum,v.y-probe.point.y)
    }
    if(!Number.isFinite(minimum))minimum=clearance
    if(minimum<0){position.y-=minimum;minimum=0}
    for(const c of corners){
      const m=c.mount
      v.copy(m).applyQuaternion(pose).add(position)
      const angle=heading+(m.z<0?steer:0)
      // A vertical ray through the hub hits below the true tangent point on
      // a bank. Project the tyre radius along the triangle normal.
      c.valid=cast(v.x,v.z,c.hit)
      if(!c.valid)c.hit.normal.copy(up)
      c.rayEnd.copy(c.hit.point)
      const n=c.hit.normal
      let groundY=c.hit.point.y+radius/n.y
      // Recast at the tyre tangent, which can lie across a triangle edge.
      const tx=v.x-radius*n.x,tz=v.z-radius*n.z
      if(c.valid&&cast(tx,tz,probe)){
        groundY=probe.point.y+radius*n.y
      }
      const neutral=v.y+radius-rest
      // Check both edges of the flat tread as well as its centre on creases.
      back.set(-Math.sin(angle),0,Math.cos(angle))
      right.crossVectors(n,back).normalize()
      const halfTread=.14*(m.z>0?1.17:1)
      let contactX=0
      for(let side=-1;side<=1;side+=2){
        const dx=side*halfTread
        if(cast(tx+right.x*dx,tz+right.z*dx,probe)){
          const y=probe.point.y+radius*n.y-right.y*dx
          if(y>groundY){groundY=y;contactX=dx}
        }
      }
      c.grounded=c.valid&&groundY>=neutral-travel*.75
      c.center.set(v.x,c.grounded?groundY:neutral-travel*.75,v.z)
      c.compression=c.center.y-neutral
      if(c.grounded)c.hit.point.copy(c.center).addScaledVector(n,-radius).addScaledVector(right,contactX)
      normal.copy(c.grounded?n:up)
      back.set(-Math.sin(angle),0,Math.cos(angle))
      right.crossVectors(normal,back).normalize();back.crossVectors(right,normal)
      c.rotation.setFromRotationMatrix(basis.makeBasis(right,normal,back))
      if(!snap)c.spin=(c.spin-speed*dt/radius*(1-Math.sign(m.x)*Math.tan(steer)*track/(2*(front+rear))))%(2*Math.PI)
    }
    initialized=true
  }
  return {corners,pose,position,hull,update,get clearance(){return minimum}}
}

// Opt in with ?wheelDebug=1. All lines are local to the vehicle.
export function contactDebug(rig:ReturnType<typeof suspension>,cfg:Setup,bounds:T.Box3){
  const object=new T.Group(),inv=new T.Quaternion()
  function line(color:number,points:number){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.BufferAttribute(new Float32Array(points*3),3))
    const path=new T.Line(g,new T.LineBasicMaterial({color,depthTest:false,transparent:true}))
    path.frustumCulled=false;path.renderOrder=100;object.add(path)
    return (i:number,v:T.Vector3)=>{
      g.attributes.position.setXYZ(i,v.x,v.y,v.z)
      g.attributes.position.needsUpdate=true
    }
  }
  const hull=new T.Box3Helper(bounds,0xffb300);object.add(hull)
  const limits=new T.Box3().setFromPoints(rig.hull)
  object.add(new T.Box3Helper(limits,0xff6722))
  const floor=line(0xffb300,2),v=new T.Vector3(),local=new T.Vector3()
  const wheels=rig.corners.map(c=>{
    const ray=line(0x00ffff,2),axis=line(0x00ff66,2),spring=line(0xff00ff,2),ring=line(0xffffff,33)
    const dot=new T.Mesh(new T.SphereGeometry(.04),new T.MeshBasicMaterial({color:0x00ff66,depthTest:false,transparent:true}))
    dot.renderOrder=101;object.add(dot)
    return ()=>{
      local.copy(c.center).sub(rig.position).applyQuaternion(inv)
      dot.position.copy(c.hit.point).sub(rig.position).applyQuaternion(inv)
      dot.visible=c.grounded
      ray(0,v.copy(c.center).addScaledVector(up,cfg.travel).sub(rig.position).applyQuaternion(inv))
      ray(1,v.copy(c.rayEnd).sub(rig.position).applyQuaternion(inv))
      axis(0,dot.position);axis(1,v.copy(c.hit.normal).applyQuaternion(inv).multiplyScalar(.65).add(dot.position))
      spring(0,local);spring(1,v.copy(local).addScaledVector(up,cfg.travel*.25-c.compression))
      for(let i=0;i<=32;i++){
        const a=i*Math.PI/16
        ring(i,v.set(0,cfg.radius*Math.sin(a),cfg.radius*Math.cos(a)).applyQuaternion(c.rotation).applyQuaternion(inv).add(local))
      }
    }
  })
  return {object,update(){
    inv.copy(rig.pose).invert();wheels.forEach(draw=>draw())
    floor(0,v.set(0,bounds.min.y,0));floor(1,v.set(0,bounds.min.y-rig.clearance,0))
  }}
}
