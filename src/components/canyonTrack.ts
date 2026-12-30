import {RoadRays} from './canyonContact'
import * as T from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {RACE_METRES,clamp,halfWidth,rough} from './canyonPhysics'

const {sin,cos,abs}=Math
// Uniform 20 m Catmull-Rom samples. Only the active road sections have meshes.
const line=Array.from({length:560},(_,i)=>{
  const t=(i-20)*20
  return 33*sin(t/84)+9*sin(t/38)+65*sin(t/212)
})
export function bend(t:number){
  const u=t/20+20,i=Math.floor(u),f=u-i,a=line[i-1],b=line[i],c=line[i+1],d=line[i+2]
  return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)))
}
export const yaw=(d:number)=>Math.atan((bend(d+1)-bend(d-1))*.5)
export const bank=(d:number)=>clamp((yaw(d-12)-yaw(d+12))*.34,-.115,.115)
export const elevation=(d:number)=>10.64*sin(d/76)+2.145*sin(d/33)
export const ground=(d:number,x:number)=>{
  const off=Math.max(0,abs(x)-halfWidth(d))
  return elevation(d)+x*bank(d)+off*off*.045+(rough(d)?.022*sin(d*2):0)
}
function random(i:number){const n=sin(i*54.177+6.3)*43217.77;return n-Math.floor(n)}
function panel(text:string,color:string){
  const c=document.createElement('canvas');c.width=1024;c.height=128
  const ctx=c.getContext('2d')!
  ctx.fillStyle='#101722';ctx.fillRect(0,0,1024,128)
  ctx.fillStyle=color;ctx.font='italic 900 83px system-ui';ctx.textAlign='center'
  ctx.fillText(text,512,93)
  for(let x=0;x<6;x++)for(let y=0;y<4;y++)if((x+y)%2)
    for(const p of [0,832])ctx.fillRect(p+x*32,y*32,32,32)
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
  return new T.MeshBasicMaterial({map,side:T.DoubleSide})
}
function pine(){
  const pieces:T.BufferGeometry[]=[]
  function branch(a:T.Vector3,b:T.Vector3,r:number,hue:string){
    const delta=b.clone().sub(a)
    const g=new T.CylinderGeometry(r*.15,r,delta.length(),4,1,true)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()))
    g.translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2)
    const color=new T.Color(hue)
    const values=new Float32Array(g.attributes.position.count*3)
    for(let i=0;i<values.length;i+=3)color.toArray(values,i)
    g.setAttribute('color',new T.BufferAttribute(values,3));pieces.push(g)
  }
  const vec=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
  branch(vec(0,-.45,0),vec(.13,7,0),.19,'#604530')
  for(let i=0;i<46;i++){
    const a=i*2.4,h=1.25+i*.119,r=(7.6-h)*(.23+.16*random(i))
    const end=vec(cos(a)*r,h+.19,sin(a)*r)
    branch(vec(0,h,0),end,.055,'#513c2c')
    for(let j=0;j<4;j++){
      const t=.2+j*.207
      const b=a+(j%2?1:-1)*.83
      const tip=vec(end.x*t,h+.16*t,end.z*t)
      const span=.64*(1-t*.45)
      branch(tip,vec(tip.x+cos(b)*span,tip.y+.38+random(i*j)*.55,tip.z+sin(b)*span),.235*(1-t*.5),['#2d4934','#4d632d','#456044','#718348'][(i+j)%4])
    }
  }
  return mergeGeometries(pieces)
}
function meadow(){
  const pos:number[]=[],rgb:number[]=[]
  for(let i=0;i<110;i++){
    const x=random(i)*4-2,z=random(i+111)*4-2,h=.12+random(i+45)*.65
    pos.push(x-.05,0,z,x+.05,0,z,x+.16,h,z+.05)
    rgb.push(.045,.05,.014,.12,.14,.02,.52,.49,.14)
    if(i%9===0){
      pos.push(x+.08,h,z,x+.22,h,z,x+.15,h+.12,z+.03)
      for(let j=0;j<3;j++)rgb.push(1,.4+random(i)*.5,.18)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));geo.computeVertexNormals()
  return geo
}
export function buildRoad(scene:T.Scene, manager:T.LoadingManager,rays:RoadRays){
  const textureLoader=new T.TextureLoader(manager)
  function surface(id:string,color:string){
    function map(suffix:string){
      const texture=textureLoader.load('/canyon/surfaces/'+id+'_'+suffix+'.jpg')
      texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.anisotropy=4
      return texture
    }
    const diffuse=map('Diffuse'),arm=map('arm')
    diffuse.colorSpace=T.SRGBColorSpace
    return new T.MeshStandardMaterial({color,map:diffuse,aoMap:arm,aoMapIntensity:.74,metalnessMap:arm,
      roughnessMap:arm,normalMap:map('nor_gl'),normalScale:new T.Vector2(.68,.68),side:T.DoubleSide,vertexColors:true})
  }
  const road=surface('asphalt_02','#c4c6ce'),cliff=surface('rock_face_03','#e89963'),grass=surface('aerial_grass_rock','#f4cf8d')
  road.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      float u=abs(vMapUv.x-1.);
      float t=vMapUv.y*8.;
      float stripe=max(1.-smoothstep(.005,.012,abs(u-.928)),(1.-smoothstep(.004,.012,abs(u-.315)))*step(.54,fract(t*.095)));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.85,.8,.68),.8*stripe);
      if(u>.953) diffuseColor.rgb*=mix(vec3(4.),vec3(3.,.17,.08),step(.5,fract(t*.32)));
      diffuseColor.rgb*=1.-.29*(1.-smoothstep(.012,.026,abs(fract(u*1.59)-.26)));
    `)
  }
  const metal=new T.MeshStandardMaterial({color:'#aab1b7',metalness:.54,roughness:.47,side:T.DoubleSide})
  const light=new T.MeshBasicMaterial({color:new T.Color(3.5,2.7,1.4),side:T.DoubleSide})
  const tunnel=new T.MeshStandardMaterial({color:'#4c4844',side:T.DoubleSide})
  const clock={value:0}
  const leaf=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.95})
  leaf.onBeforeCompile=s=>{
    s.uniforms.clock=clock
    s.vertexShader='uniform float clock;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      transformed.x+=.035*position.y*sin(clock*2.+instanceMatrix[3].z+position.y);
    `)
  }
  const pineGeo=pine(),grassGeo=meadow(),bushGeo=new T.IcosahedronGeometry(1,1)
  const bushMat=new T.MeshStandardMaterial({color:'#6c7839',roughness:1})
  const signGeo=new T.BoxGeometry(15.6,1.65,.22),posts=new T.BoxGeometry(.26,6,.24)
  const arches=[16,...Array.from({length:RACE_METRES/1000},(_,i)=>(i+1)*1000)].map(t=>{
    const g=new T.Group(),text=t===16?'START':t===RACE_METRES?'FINISH':t/1000+' KM'
    const top=new T.Mesh(signGeo,panel(text,t===RACE_METRES?'#ffffff':'#caff38'));top.position.y=5.4;g.add(top)
    for(const side of [-1,1]){
      const post=new T.Mesh(posts,metal);post.position.set(side*7.7,2.7,0);g.add(post)
    }
    g.rotation.y=-yaw(t);g.position.set(bend(t),elevation(t),-t);scene.add(g)
    return g
  })
  const tiles=new Map<number,T.Group>()
  function tile(index:number){
    const start=index*100,group=new T.Group()
    const type=(index+20)%10,covered=type===6,bridge=type===3
    function strip(mat:T.Material,cols:number,point:(d:number,k:number)=>number[]){
      const g=new T.PlaneGeometry(1,1,cols,64),p=g.attributes.position
      const colors=new Float32Array(p.count*3)
      for(let row=0;row<=64;row++){
        const t=start+row*100/64,w=halfWidth(t)
        for(let j=0;j<=cols;j++){
          const [x,y,u,v,r=1,green=r,b=r]=point(t,j),i=row*(cols+1)+j
          p.setXYZ(i,bend(t)+x,y,-t)
          g.attributes.uv.setXY(i,u,v)
          colors.set([r,green,b],i*3)
        }
      }
      g.setAttribute('color',new T.BufferAttribute(colors,3));g.computeVertexNormals()
      if(mat===road||mat===grass)rays.add(index,g)
      const mesh=new T.Mesh(g,mat);mesh.receiveShadow=true;mesh.userData.tile=true;group.add(mesh)
    }
    strip(road,4,(d,k)=>{
      const x=(k/2-1)*halfWidth(d),r=rough(d)?.52+random(d)*.22:1
      return [x,ground(d,x),k/2,d/8,rough(d)?r*1.53:r,r,r]
    })
    for(const side of [-1,1]){
      strip(grass,6,(d,k)=>{
        const x=side*(halfWidth(d)+k*1.5)
        return [x,ground(d,x),x/7,d/7,1.36-k*.085,.91+k*.012,.58+k*.06]
      })
      if(!bridge)strip(cliff,24,(d,k)=>{
        const x=side*(halfWidth(d)+9+3.5*k)
        const ridge=Math.pow(1-abs(sin(d*.031+side+k*.17)*cos(d*.023+k*.51)),2)
        const rise=k*(1.74+ridge*1.44+sin(d*.016+side)*.4)+Math.min(k,1)*sin(k*2+d*.32)*.7
        return [x,ground(d,side*(halfWidth(d)+9))+rise,d/12,k*.36,1.1-.012*k,.95,.87]
      })
      if(bridge||type===1||covered){
        for(const top of [.36,.85])strip(metal,2,(d,k)=>{
          const x=side*(halfWidth(d)+6.95-.07*(k%2))
          return [x,ground(d,x)+top+k*.14,0,0]
        })
      }
      if(covered){
        strip(tunnel,14,(d,k)=>{
          const angle=k*Math.PI/28,x=side*(halfWidth(d)+7.1)*cos(angle)
          return [x,elevation(d)+1+9*sin(angle),0,0]
        })
        strip(light,1,(d,k)=>[side*(4+k*.21),elevation(d)+8.65,0,0])
      }
    }
    const dummy=new T.Object3D()
    function scatter(geo:T.BufferGeometry,mat:T.Material,n:number,kind:string){
      const mesh=new T.InstancedMesh(geo,mat,n)
      for(let i=0;i<n;i++){
        const seed=1000*index+i,d=start+100*(i+random(seed))/n
        const side=i%2?1:-1,offset=kind==='pine'?7.6+random(seed+7)*1.3:3.5+random(seed+3)*5.5
        const x=side*(halfWidth(d)+offset),size=.64+random(seed+88)*.8
        dummy.position.set(bend(d)+x,ground(d,x)-.1,-d)
        dummy.rotation.set(0,seed*4,side*.12);dummy.scale.setScalar(size)
        if(kind==='bush')dummy.scale.y*=.52
        dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix)
      }
      mesh.name=kind;mesh.castShadow=kind==='pine';mesh.receiveShadow=true;group.add(mesh)
    }
    if(!covered&&!bridge){
      scatter(pineGeo,leaf,17,'pine');scatter(grassGeo,leaf,95,'grass');scatter(bushGeo,bushMat,32,'bush')
    }
    scene.add(group);tiles.set(index,group)
  }
  let previous=NaN
  return (d:number,time:number,quality:number)=>{
    clock.value=time*.001
    const current=Math.floor(d/100)
    if(current!==previous){
      previous=current
      for(const [i,g] of tiles)if(i<current-2||i>current+4){
        scene.remove(g);tiles.delete(i);rays.remove(i)
        for(const m of g.children){
          if(m instanceof T.InstancedMesh)m.dispose()
          if(m.userData.tile&&m instanceof T.Mesh)m.geometry.dispose()
        }
      }
      for(let i=current-2;i<=current+4;i++)if(!tiles.has(i))tile(i)
    }
    for(const [key,g] of tiles){
      const dist=Math.abs(key*100+50-d)
      g.visible=dist<240+quality*55
      for(const m of g.children)if(m instanceof T.InstancedMesh){
        m.count=Math.floor(m.instanceMatrix.count*[.46,.74,1,1][quality]);m.visible=dist<(m.name==='grass'?85:165)+quality*27
        m.castShadow=quality>0&&dist<80&&m.name==='pine'
      }
    }
    for(const arch of arches)arch.visible=-arch.position.z>d-3&&-arch.position.z<d+320
  }
}
