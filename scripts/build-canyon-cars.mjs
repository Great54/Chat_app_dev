// Original Canyon GP body tooling. Run with node scripts/build-canyon-cars.mjs.
import * as T from 'three'
import { MeshoptEncoder } from 'meshoptimizer'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { writeFileSync } from 'node:fs'
await MeshoptEncoder.ready
const pi=Math.PI
const palettes=['#ec2416','#02bfaa','#ff9705','#7942eb']
const profiles=[
  [.19,.65,.78,1.00,.90,.68,.18],
  [.48,.72,.73,1.16,.94,.74,.42],
  [.32,.58,.76,1.09,.81,.63,.25],
  [.23,.69,.79,.94,1.09,.95,.32],
]
for(const [model,[nose,waist,back,wing,flank,deck,sweep]] of profiles.entries()){
  const groups=new Map()
  function add(material,geometry,x=0,y=0,z=0,rx=0,ry=0,rz=0){
    geometry.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z)
    // Wrap the same artwork continuously across the nose and both sidepods.
    if(material==='Paint'){
      const {position,uv}=geometry.attributes
      for(let i=0;i<position.count;i++){
        const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
        uv.setXY(i,(z+2.7)/5.4,.5+x*(1.6-y)/3.5)
      }
    }
    if(!groups.has(material))groups.set(material,[])
    groups.get(material).push(geometry)
  }
  // Interpolate independent centerline, section heights and half breadths.
  function loft(m,sections,exponent=.58){
    const position=[],uv=[],index=[],n=40,steps=sections.length*5
    const spine=new T.CatmullRomCurve3(sections.map(([z,x,y])=>new T.Vector3(x,y,z)),false,'catmullrom',.42)
    const profile=new T.CatmullRomCurve3(sections.map(([,,,w,h],i)=>new T.Vector3(w,h,i)),false,'catmullrom',.36)
    const power=x=>Math.sign(x)*Math.abs(x)**exponent
    for(let i=0;i<=steps;i++){
      const t=i/steps,c=spine.getPoint(t),r=profile.getPoint(t)
      for(let j=0;j<=n;j++){
        const a=2*pi*j/n
        position.push(c.x+Math.max(.001,r.x)*power(Math.cos(a)),c.y+Math.max(.001,r.y)*power(Math.sin(a)),c.z)
        uv.push(j/n,t)
        const k=i*(n+1)+j
        if(i&&j)index.push(k-n-2,k-n-1,k,k-n-2,k,k-1)
      }
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(position,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.setIndex(index);g.computeVertexNormals();add(m,g)
  }
  function box(m,x,y,z,w,h,d,rx=0,ry=0,rz=0){
    add(m,new RoundedBoxGeometry(w,h,d,2,.04),x,y,z,rx,ry,rz)
  }
  function pipe(m,points,r){
    add(m,new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p))),20,r,8))
  }
  loft('Paint',[[-2.57,0,.25,.008,.002],[-2.48,0,.26,nose,.09],[-1.62,0,.38,nose+.08,.18],[-.87,0,.45,waist,.26],[-.52,0,.36,.72,.17],[.28,0,.35,back,.18],[.85,0,.41,.75,.29],[1.66,0,.43,.64,.26],[2.18,0,.39,.65,.21],[2.23,0,.4,.001,.001]])
  loft('Carbon',[[-2.34,0,.14,.01,.01],[-1.1,0,.13,.6,.045],[-.7,0,.13,1.05,.06],[.94,0,.13,1.07,.056],[1.32,0,.13,.72,.05],[2.25,0,.19,.74,.09],[2.28,0,.2,.001,.001]],.3)
  loft('Paint',[[.17,0,.53,.01,.01],[.35,0,.73,.24,.28],[.64,0,.76,.33,.33],[1.32,0,.65,.46,.21],[2.04,0,.53,.36,.09],[2.1,0,.5,.001,.001]],.85)
  loft('Stripe',[[-2.5,0,.34,.021,.01],[-1.62,0,.566,.043,.008],[-.87,0,.71,.065,.017],[-.7,0,.66,.01,.018]])
  box('Carbon',0,.54,-.13,.68,.09,1.16)
  box('Carbon',0,.66,.19,.52,.34,.19,-.25)
  box('Carbon',0,.84,.24,.3,.21,.145)
  for(const side of [-1,1])box('Paint',side*.475,.583,-.16,.34,.19,1.01)
  for(let i=-3;i<=3;i++)box('Carbon',i*.204,.176,2.06,.028,.193,.53,-.14)
  for(const s of [-1,1]){
    loft('Paint',[[-1.03,.55*s,.42,.004,.01],[-.81,.7*s,.46,.19,.22],[-.48,.79*s,.45,.25,.26],[.12,.76*s,.45,flank*.32,.29],[.86,.67*s,.46,.29,.24],[1.22,.52*s,.47,.2,.14],[1.83,.46*s,.49,.005,.005]])
    pipe('Stripe',[[-.84,.62,.67],[-1,.61,.05],[-.98,.59,-.51],[-.87,.55,-.81]].map(([x,y,z])=>[x*s,y,z]),.022)
    box('Carbon',s*.805,.45,-.8,.245,.21,.092,.16)
    for(let j=0;j<4;j++)box('Carbon',s*.85,.711,-.35+j*.114,.21,.02,.044,-.14,s*.21)
    pipe('Lamp',[[s*.56,.57,-.98],[s*.69,.64,-.88],[s*.82,.6,-.78]],.028)
    pipe('Brake',[[s*.08,.556,2.19],[s*.4,.55,2.215],[s*.65,.46,2.18]],.035)
    pipe('Carbon',[[s*.34,.44,-.73],[s*.46,.73,-.45],[s*.42,1.08,.14],[s*.24,1.11,.24],[s*.16,.75,.24]],.03)
    add('Alloy',new T.CylinderGeometry(.105,.13,.31,32,1,true),s*.38,.345,2.18,pi/2)
    add('Carbon',new T.CircleGeometry(.096,32),s*.38,.345,2.31)
    pipe('Carbon',[[s*.29,.56,1.65],[s*.35,wing-.06,1.92],[s*.44,wing,2.13]],.053)
    box('Paint',s*1.03,wing+.02,2.05,.045,.32,.62,-sweep)
    box('Paint',s*1.102,.225,-2.29,.046,.22,.64,-.24)
  }
  for(let j=0;j<2;j++){
    box(j?'Paint':'Carbon',0,wing+.106*j,1.94+j*.22,2.03,.054,.29,-.18)
    box(j?'Paint':'Carbon',0,.115+.082*j,-2.47+j*.23,2.21,.052,.31,-.16)
  }
  // Build a single referenced wheel asset around its local X axle.
  add('Tyre',new T.LatheGeometry([[.227,-.16],[.257,-.203],[.345,-.204],[.385,-.175],[.39,-.14],[.39,.14],[.385,.175],[.345,.204],[.257,.203],[.227,.16],[.227,-.16]].map(p=>new T.Vector2(...p)),72),0,0,0,0,0,pi/2)
  for(const x of [-.115,-.044,.044,.115])add('Groove',new T.TorusGeometry(.389,.004,5,72),x,0,0,0,pi/2)
  for(let i=0;i<48;i++){
    const a=i*pi/24
    add('Groove',new T.BoxGeometry(.29,.003,.009),0,.39*Math.cos(a),.39*Math.sin(a),a)
  }
  add('Rim',new T.CylinderGeometry(.073,.073,.42,20),0,0,0,0,0,pi/2)
  for(const s of [-1,1]){
    add('Rim',new T.TorusGeometry(.235,.014,8,64),s*.195,0,0,0,pi/2)
    add('Rotor',new T.CylinderGeometry(.201,.201,.016,48),s*.129,0,0,0,0,pi/2)
    for(let i=0;i<10;i++){
      const a=i*pi/5
      add('Rim',new T.BoxGeometry(.035,.197,.026),s*.19,.143*Math.cos(a),.143*Math.sin(a),a+.19)
    }
  }
  // Pack indexed geometry directly into EXT_meshopt_compression buffer views.
  const ext='EXT_meshopt_compression',chunks=[]
  const doc={asset:{version:'2.0',generator:'GenC Vibez Canyon GP'},extensionsUsed:[ext],extensionsRequired:[ext],scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],accessors:[],bufferViews:[]}
  let offset=0,raw=0
  function accessor(array,size,indices=false){
    const count=array.length/size,byteStride=size*4
    const bytes=new Uint8Array(array.buffer,array.byteOffset,array.byteLength)
    const mode=indices?'TRIANGLES':'ATTRIBUTES'
    const encoded=MeshoptEncoder.encodeGltfBuffer(bytes,count,byteStride,mode)
    const view={buffer:1,byteOffset:raw,byteLength:array.byteLength,extensions:{[ext]:{buffer:0,byteOffset:offset,byteLength:encoded.length,byteStride,count,mode}}}
    chunks.push(encoded,Buffer.alloc((4-encoded.length%4)%4));offset+=encoded.length+(4-encoded.length%4)%4;raw+=array.byteLength
    const a={bufferView:doc.bufferViews.push(view)-1,componentType:indices?5125:5126,count,type:indices?'SCALAR':size===2?'VEC2':'VEC3'}
    if(!indices&&size===3){
      a.min=[Infinity,Infinity,Infinity];a.max=[-Infinity,-Infinity,-Infinity]
      array.forEach((x,i)=>{a.min[i%3]=Math.min(a.min[i%3],x);a.max[i%3]=Math.max(a.max[i%3],x)})
    }
    return doc.accessors.push(a)-1
  }
  const colors={Paint:palettes[model],Stripe:'#ffffeb',Carbon:'#222430',Alloy:'#afaeb7',Lamp:'#ffffff',Brake:'#ee0011',Tyre:'#212127',Groove:'#080810',Rim:'#c2c5ce',Rotor:'#69696d'}
  for(const [name,geos] of groups){
    const g=mergeGeometries(geos.map(g=>{
      if(!g.index)g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i))
      return g
    }))
    const col=new T.Color(colors[name])
    const material=doc.materials.push({name,doubleSided:true,pbrMetallicRoughness:{baseColorFactor:[...col.toArray(),1],metallicFactor:name==='Paint'?.63:name==='Tyre'?0:.38,roughnessFactor:name==='Paint'?.21:name==='Tyre'?.73:.37}})-1
    const attributes={}
    for(const [key,attr] of Object.entries({POSITION:'position',NORMAL:'normal',TEXCOORD_0:'uv'})){
      const a=g.attributes[attr];attributes[key]=accessor(a.array,a.itemSize)
    }
    const mesh=doc.meshes.push({name,primitives:[{attributes,indices:accessor(Uint32Array.from(g.index.array),1,true),material}]})-1
    doc.scenes[0].nodes.push(doc.nodes.push({name,mesh})-1)
  }
  doc.buffers=[{byteLength:offset},{byteLength:raw,extensions:{[ext]:{fallback:true}}}]
  let json=JSON.stringify(doc);json+=' '.repeat((4-json.length%4)%4)
  const header=Buffer.from(new Uint32Array([0x46546c67,2,28+json.length+offset,json.length,0x4e4f534a]).buffer)
  const bin=Buffer.from(new Uint32Array([offset,0x004e4942]).buffer)
  writeFileSync('public/canyon/car-'+model+'.glb',Buffer.concat([header,Buffer.from(json),bin,...chunks]))
}
