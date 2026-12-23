import {useState} from 'react';
import type {CharmId} from '../utils/mysteryShop';
import Scene from './ShelterArenaScene';

export default function ModelViewer({id}:{id:CharmId|'watcher'}){
 const [angle,turn]=useState(0),[zoom,setZoom]=useState(4.55);
 const [motion,setMotion]=useState<'Idle'|'Run'|'Victory'>('Idle');
 const adjust=(d:number)=>setZoom(z=>Math.max(2.7,Math.min(8,z+d)));
 return <div className="absolute inset-0 z-10 flex flex-col bg-[#15172c] text-white">
  <div className="min-h-0 flex-1"><Scene preview={id} quality="standard" angle={angle} zoom={zoom} motion={motion} onRotate={d=>turn(a=>a-d)} onZoom={adjust}/></div>
  <div className="flex flex-wrap justify-center gap-1 p-2 text-sm">
   {(['Idle','Run','Victory'] as const).map(m=><button type="button" className="rounded-xl px-3 py-2 aria-pressed:bg-violet-600" aria-pressed={motion===m} key={m} onClick={()=>setMotion(m)}>{m}</button>)}
   <button type="button" className="px-2" aria-label="Zoom out" onClick={()=>adjust(.45)}>−</button>
   <button type="button" className="px-2" aria-label="Zoom in" onClick={()=>adjust(-.45)}>+</button>
   <button type="button" className="px-2" onClick={()=>turn(a=>a+Math.PI/2)}>Turn 90°</button>
  </div>
 </div>
}
