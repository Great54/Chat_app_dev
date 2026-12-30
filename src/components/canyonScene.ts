import {RoadRays} from './canyonContact'
import {EffectComposer} from 'three/examples/jsm/postprocessing/EffectComposer.js'
import {RenderPass} from 'three/examples/jsm/postprocessing/RenderPass.js'
import {ShaderPass} from 'three/examples/jsm/postprocessing/ShaderPass.js'
import {OutputPass} from 'three/examples/jsm/postprocessing/OutputPass.js'
import * as T from 'three'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {buildRoad,bend,ground,yaw,bank,elevation} from './canyonTrack'
import {loadCars,vehicle} from './canyonVehicle'
import {RACE_METRES,Driver,clamp,slope,spacing,pickupX,obstacle,halfWidth} from './canyonPhysics'
import {UnrealBloomPass} from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import {SMAAPass} from 'three/examples/jsm/postprocessing/SMAAPass.js'

export type Settings={quality:number;camera:number;paused:boolean;count:number}
const material = (color:string,metalness=.22) => new T.MeshStandardMaterial({color,metalness,roughness:.39})
function part(group:T.Object3D, geometry:T.BufferGeometry, mat:T.Material,x:number,y:number,z:number){
  const mesh=new T.Mesh(geometry,mat)
  mesh.position.set(x,y,z)
  mesh.castShadow=mesh.receiveShadow=true
  group.add(mesh)
  return mesh
}
function dispose(root:T.Object3D){
  const seen=new Set<unknown>()
  root.traverse(o=>{
    if(o instanceof T.SkinnedMesh)o.skeleton.dispose()
    if(o instanceof T.Mesh || o instanceof T.Sprite || o instanceof T.Line){
      if(o instanceof T.InstancedMesh)o.dispose()
      if(o instanceof T.Mesh||o instanceof T.Line)o.geometry.dispose()
      for(const m of [o.material].flat()){
        if(seen.has(m))continue
        seen.add(m)
        for(const t of Object.values(m))if(t instanceof T.Texture)t.dispose()
        m.dispose()
      }
    }
  })
}

export function mountTrack(canvas:HTMLCanvasElement){
  const manager=new T.LoadingManager()
  const models=loadCars(manager)
  const renderer=new T.WebGLRenderer({canvas,antialias:false,powerPreference:"high-performance"})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=.93
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(57,1,.08,430)
  const composer=new EffectComposer(renderer)
  const grade=new ShaderPass({
    uniforms:{tDiffuse:{value:null},velocity:{value:0}},
    vertexShader:`varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D tDiffuse; uniform float velocity; varying vec2 v;
    void main(){
      vec2 dir=v-vec2(.5,.56);
      float edge=smoothstep(.23,.69,length(dir));
      float pulse=max(0.,velocity-.008)*44.;
      float ray=fract(sin(floor(atan(dir.y,dir.x)*139.))*43758.54);
      dir*=1.+pulse*edge*.21;
      vec3 sum=texture2D(tDiffuse,v).rgb;
      if(velocity>0.){
        for(int i=1;i<6;i++)sum+=texture2D(tDiffuse,v-dir*edge*velocity*float(i)).rgb;
        sum/=6.;
      }
      sum+=max(ray-.975,0.)*edge*pulse*6.;
      gl_FragColor=vec4(sum*vec3(1.05,.99,.94)*(1.-.32*edge)+vec3(.002,.005,.011),1.);
    }`
  })
  const output=new OutputPass()
  const bloom=new UnrealBloomPass(new T.Vector2(320,180),.22,.42,1.16)
  const aa=new SMAAPass()
  composer.addPass(new RenderPass(scene,camera));composer.addPass(bloom);composer.addPass(grade);composer.addPass(output);composer.addPass(aa)
  scene.background=new T.Color('#b4d4ef');scene.fog=new T.FogExp2('#edc7a4',.008)
  let closed=false
  new HDRLoader(manager).load('/canyon/sky.hdr',map=>{
    if(closed)return map.dispose()
    map.mapping=T.EquirectangularReflectionMapping
    scene.environment=scene.background=map
    scene.backgroundIntensity=.54
  })
  const sun=new T.DirectionalLight(0xffe4bc,3)
  sun.position.set(-12,17,9);sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-17,right:17,top:19,bottom:-19,far:62})
  sun.shadow.mapSize.set(1024,1024);sun.shadow.normalBias=.024
  scene.add(sun,new T.HemisphereLight(0xddeeff,0xbf8058,1.1))
  const rays=new RoadRays()
  const updateTrack=buildRoad(scene,manager,rays)
  const rocks=new T.Group();scene.add(rocks)
  new GLTFLoader(manager).load('/canyon/rock.gltf',({scene:rock})=>{
    if(closed)return dispose(rock)
    const size=new T.Box3().setFromObject(rock).getSize(new T.Vector3()).length()
    for(let i=0;i<4;i++){
      const copy=rock.clone();copy.scale.setScalar((7+i)/size);copy.rotation.y=i*2
      copy.position.set(i%2?12:-12,0,-i*32);rocks.add(copy)
    }
  })

  const holes=Array.from({length:3},()=>{
    const hole=new T.Group();scene.add(hole)
    for(const [size,color,y] of [[1.25,'#af997e',.035],[1.07,'#262325',.05],[.78,'#100e10',.07]] as const){
      const rim=part(hole,new T.CircleGeometry(size,11),material(color,0),0,y,0)
      rim.rotation.x=-Math.PI/2;rim.scale.y=1.43;(rim.material as T.Material).side=T.DoubleSide
    }
    return hole
  })
  const mirror=new T.PerspectiveCamera(38,3.8,.1,230)
  const bottles=Array.from({length:3},()=>{
    const group=new T.Group();scene.add(group)
    const blue=new T.MeshBasicMaterial({color:'#00cdff'})
    part(group,new T.CylinderGeometry(.32,.32,1.1,24),blue,0,1,0)
    part(group,new T.CylinderGeometry(.15,.26,.18,16),material('#ffffff'),0,1.63,0)
    part(group,new T.BoxGeometry(.35,.14,.29),material('#ff4400'),0,1.8,0)
    part(group,new T.TorusGeometry(1,.05,8,36),blue,0,1.06,0)
    const bolt=new T.Shape()
    bolt.moveTo(.14,.45);bolt.lineTo(-.22,-.04);bolt.lineTo(-.04,-.04)
    bolt.lineTo(-.14,-.45);bolt.lineTo(.22,.09);bolt.lineTo(.04,.09)
    part(group,new T.ShapeGeometry(bolt),new T.MeshBasicMaterial({color:'#ffff24',side:T.DoubleSide}),0,1,.33)
    return group
  })
  const cars:ReturnType<typeof vehicle>[]=[],keys:string[]=[]
  const skid=new T.InstancedMesh(new T.PlaneGeometry(.19,2.4),new T.MeshBasicMaterial({color:'#111018',opacity:.55,transparent:true,depthWrite:false}),96)
  skid.frustumCulled=false;skid.count=0;scene.add(skid)
  const ember=new T.InstancedMesh(new T.SphereGeometry(.029,5,4),new T.MeshBasicMaterial({color:new T.Color(5,2.3,.28)}),36)
  ember.frustumCulled=false;scene.add(ember)
  const smoke=new T.InstancedMesh(new T.IcosahedronGeometry(1,1),new T.MeshBasicMaterial({transparent:true,opacity:.11,depthWrite:false}),60)
  smoke.frustumCulled=false;scene.add(smoke)
  // Integrate the density along the chord of each translucent smoke puff.
  smoke.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 vEye; varying vec3 vSphere;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      vEye=mvPosition.xyz;
      vSphere=mat3(modelViewMatrix)*mat3(instanceMatrix)*normal;`)
    shader.fragmentShader='varying vec3 vEye; varying vec3 vSphere;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float chord=abs(dot(normalize(vEye),normalize(vSphere)));
      diffuseColor.a*=1.-exp(-2.*chord*chord*chord);`)
  }
  const point=new T.Object3D()
  let width=0,height=0,lastTime=0,progress=0,adaptive=1,frames=0,elapsed=0
  let previousQuality=-1,wasGarage=true,mark=0,lastSkid=0,begin=0,view=-1
  const cam=new T.Vector3(),target=new T.Vector3(),aim=new T.Vector3()
  const anchor=new T.Vector3(),previousAnchor=new T.Vector3()
  const roadHeight=(d:number,x:number)=>elevation(d)+x*bank(d)+Math.max(0,Math.abs(x)-halfWidth(d))**2*.045
  let garageCars:T.Group[]=[]
  const rigs=new Map<string,ReturnType<typeof vehicle>>()
  const velocities:number[]=[],positions:number[]=[]
  const assetsReady=new Promise<void>((resolve,reject)=>{
    manager.onLoad=()=>resolve()
    manager.onError=url=>reject(new Error('Missing race asset '+url))
  })
  const ready=Promise.all([models,assetsReady]).then(async ([list])=>{
    if(closed){list.forEach(dispose);return}
    garageCars=list
    camera.position.set(0,3,7);camera.lookAt(0,1,0)
    updateTrack(0,0,1)
    const warm=vehicle(list[0],true,0,rays.cast)
    rigs.set('0:true',warm)
    scene.add(warm.object)
    await renderer.compileAsync(scene,camera)
    scene.remove(warm.object)
  })
  return {
    ready,
    draw(drivers:Driver[],garage:boolean,time:number,options:Settings){
      if(!garageCars.length||closed)return
      const dt=Math.min(.10,(time-lastTime)*.001)
      lastTime=time
      if(!garage&&dt>0){
        elapsed+=dt;frames++
        if(elapsed>=1){
          const fps=frames/elapsed
          adaptive=clamp(adaptive+(fps<34?-1:fps>56?1:0),0,3)
          frames=elapsed=0
        }
      }
      const quality=options.quality<0?adaptive:options.quality
      if(canvas.clientWidth!==width||canvas.clientHeight!==height||quality!==previousQuality){
        previousQuality=quality
        width=Math.max(1,canvas.clientWidth);height=Math.max(1,canvas.clientHeight)
        const ratio=Math.min(devicePixelRatio,[.75,1,1.35,1.8][quality],Math.sqrt([550000,980000,1650000,3100000][quality]/(width*height)))
        renderer.setPixelRatio(ratio)
        renderer.setSize(width,height,false);composer.setPixelRatio(ratio);composer.setSize(width,height)
        camera.aspect=width/height;camera.updateProjectionMatrix()
        bloom.enabled=quality>1;aa.enabled=quality>0
        sun.castShadow=quality>0
        const shadow=[512,768,1024,2048][quality]
        if(sun.shadow.mapSize.x!==shadow){
          sun.shadow.mapSize.setScalar(shadow);sun.shadow.map?.dispose();sun.shadow.map=null
        }
        camera.far=[195,255,335,410][quality]
        scene.fog=new T.FogExp2('#f6d2aa',1.68/camera.far)
      }
      const me=drivers[0]
      if(garage!==wasGarage){wasGarage=garage;begin=time;view=-1;positions.length=velocities.length=0;skid.count=mark=lastSkid=0}
      progress=me.d
      const d=progress
      updateTrack(d,time,quality)
      sun.target.position.set(bend(d),elevation(d),-d);sun.target.updateMatrixWorld()
      sun.position.copy(sun.target.position).add(new T.Vector3(-12,17,9))
      rocks.visible=quality>0;rocks.children.forEach((r,i)=>{
        const t=d+125-((d+i*53+245)%212),x=(i%2?1:-1)*(halfWidth(t)+12)
        r.position.set(bend(t)+x,elevation(t)+4,-t)
      })
      holes.forEach((hole,i)=>{
        const n=Math.max(1,Math.ceil((d-80)/183))+i,t=n*183,x=obstacle(n)
        hole.position.set(bend(t)+x,ground(t,x)+.027,-t)
        hole.rotation.set(Math.atan(slope(t)),0,bank(t));hole.visible=t<RACE_METRES
      })
      const interval=spacing(drivers.length)
      bottles.forEach((group,i)=>{
        const n=Math.max(0,Math.ceil((d-116)/interval))+i,t=110+n*interval,x=pickupX(n)
        group.visible=!garage&&n>(me.pickup??-1)&&t<RACE_METRES-10&&t-d<290
        group.position.set(bend(t)+x,ground(t,x)+.15+.13*Math.sin(time*.005),-t)
        group.rotation.y=-yaw(t)+.39*Math.sin(time*.004)
      })
      cars.forEach(car=>car.object.visible=false)
      drivers.forEach((p,i)=>{
        if(i&&(p.retired||p.place||Math.abs(me.d-p.d)>camera.far-10))return
        const key=p.model+':'+(i===0)
        if(keys[i]!==key){
          if(cars[i])scene.remove(cars[i].object)
          let rig=i===0?rigs.get(key):undefined
          if(!rig){rig=vehicle(garageCars[p.model],i===0,p.model,rays.cast);rigs.set(i===0?key:i+':'+key,rig)}
          keys[i]=key;cars[i]=rig;scene.add(rig.object)
        }
        const obj=cars[i].object,x=p.x,t=p.d
        obj.visible=true
        cars[i].update(p,t,x,dt,time,begin===time)
      })
      const center=cars[0].object.position,x=me.x
      bloom.enabled=quality>1&&!me.place
      const speed=me.place?0:me.speed/99,boost=me.place?0:me.thrust??0
      const mode=garage?0:me.place?1:options.camera+2
      if(me.place){
        const angle=Math.PI-yaw(d)-.78,r=Math.max(6.8,6.1/camera.aspect)
        cam.set(center.x+Math.sin(angle)*r,center.y+r*.38,center.z+Math.cos(angle)*r)
        aim.copy(center);aim.y+=.56
      }else if(garage){
        const a=time*.00028,r=Math.max(6,4.7/camera.aspect)
        cam.set(Math.sin(a)*r,2.34,Math.cos(a)*r);aim.set(0,.69,0)
      }else{
        const intro=options.count>0?clamp(1-(time-begin)/2700,0,1)**2:0
        const back=options.camera===1?-1.08:options.camera===2?.02:7.4+Math.min(3,Math.max(0,.78/camera.aspect-1)*3)+boost*1.3
        const h=options.camera===1?1.04:options.camera===2?1.19:3.05+speed*.36+intro*2.2
        cam.set(bend(d-back)+x*.96+intro*3.25,roadHeight(d-back,x)+h,-d+back)
        if(options.camera===2){cam.x=center.x;cam.z=center.z-.37}
        if(!options.camera){
          for(let i=1;i<drivers.length;i++){
            const other=drivers[i],gap=d-other.d
            if(gap>0&&gap<back+1&&Math.abs(other.x-x)<2)cam.y=Math.max(cam.y,roadHeight(d-back,x)+h+.55*(1-Math.abs(other.x-x)/2)*Math.min(1,gap/2,(back+1-gap)/2))
          }
        }
        const ahead=options.camera?19:7+speed*3
        aim.set(bend(d+ahead)+x*.87,roadHeight(d+ahead,x)+.72,-d-ahead)
      }
      // Translate both ends by the same road displacement before damping the framing.
      // Surface vibration belongs to the suspension, not the driver's horizon.
      anchor.set(bend(d)+x,roadHeight(d,x),-d)
      if(mode!==view||garage){
        camera.position.copy(cam);target.copy(aim);view=mode
      }else{
        previousAnchor.subVectors(anchor,previousAnchor)
        camera.position.add(previousAnchor).lerp(cam,1-Math.exp(-dt*(options.camera?20:8)))
        target.add(previousAnchor).lerp(aim,1-Math.exp(-dt*7))
      }
      previousAnchor.copy(anchor)
      camera.lookAt(target)
      camera.fov=T.MathUtils.damp(camera.fov,garage||me.place?52:54+speed*11+boost*7,6,dt)
      camera.updateProjectionMatrix()
      const dusty=Math.abs(x)>halfWidth(d)
      const sliding=me.drift||(me.brake??0)>.45
      if(!garage&&sliding&&Math.abs(lastSkid-d)>1.35){
        lastSkid=d
        for(const side of [-1,1]){
          const y=x+side,t=d-1.65
          point.position.set(bend(t)+y,ground(t,y)+.034,-t)
          point.rotation.set(-Math.PI/2+Math.atan(slope(t)),-yaw(t),bank(t),'YXZ')
          point.scale.setScalar(1);point.updateMatrix();skid.setMatrixAt(mark++%96,point.matrix)
        }
        skid.count=Math.min(mark,96);skid.instanceMatrix.needsUpdate=true
      }
      point.rotation.set(0,0,0)
      smoke.visible=!garage&&!me.place&&!!(dusty||sliding)&&me.speed>3
      smoke.material.color.set(dusty?'#d4a278':'#e6edf4')
      smoke.count=[14,26,42,60][quality]
      if(smoke.visible)for(let i=0;i<smoke.count;i++){
        const f=(i/smoke.count+time*.0014)%1
        point.position.set(center.x+(i%2?1:-1)+Math.sin(i)*f,center.y+.17+f*f,center.z+1.7+f*4)
        point.scale.setScalar(.14+f*.78);point.updateMatrix();smoke.setMatrixAt(i,point.matrix)
      }
      smoke.instanceMatrix.needsUpdate=true
      ember.visible=!garage&&(!!me.boost||!!me.drift)
      if(ember.visible)for(let i=0;i<36;i++){
        const f=(time*.003+i*.027)%1
        point.position.set(center.x+Math.sin(i)*(.5+f),center.y+.25+f*Math.cos(i),center.z+2+f*4)
        point.scale.set(1,1,3);point.updateMatrix();ember.setMatrixAt(i,point.matrix)
      }
      ember.instanceMatrix.needsUpdate=true
      grade.uniforms.velocity.value=garage?0:boost*.016+speed*.004
      if(quality===0)renderer.render(scene,camera);else composer.render()
      if(!garage&&!me.place){
        const w=Math.min(width*.43,244),h=w/3.8,left=(width-w)/2,bottom=height-78-h
        mirror.position.set(center.x,anchor.y+1.6,center.z+1.6)
        mirror.lookAt(bend(d-18)+x,roadHeight(d-18,x)+.8,18-d)
        mirror.scale.x=-1
        cars[0].object.visible=false
        renderer.setScissorTest(true);renderer.setScissor(left,bottom,w,h);renderer.setViewport(left,bottom,w,h)
        renderer.shadowMap.autoUpdate=false;renderer.render(scene,mirror);renderer.shadowMap.autoUpdate=true
        renderer.setScissorTest(false);renderer.setViewport(0,0,width,height)
        cars[0].object.visible=true
      }
    },
    close(){
      closed=true;composer.dispose();grade.dispose();output.dispose();aa.dispose();bloom.dispose()
      rigs.forEach(r=>scene.add(r.object));garageCars.forEach(g=>scene.add(g))
      dispose(scene);scene.environment?.dispose();sun.shadow.dispose();renderer.dispose()
    }
  }
}
