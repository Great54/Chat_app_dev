import './index.css';
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {CHARMS,companionPortrait} from './utils/mysteryShop';
import ModelViewer from './components/ModelViewer';
import {studioIds} from './components/companionDesigns';
const ids=studioIds as (keyof typeof CHARMS|'watcher')[];
function Studio(){
 const [id,select]=useState<typeof ids[number]>('miso-mage');
 return <section className="mx-auto max-w-5xl p-5">
 <p className="text-xs font-bold tracking-widest text-amber-200">NIGHTFALL ARENA / MODEL STUDIES</p>
 <nav className="my-4 flex items-center gap-2">
 <button className="p-3" aria-label="Previous companion" onClick={()=>select(ids[(ids.indexOf(id)+ids.length-1)%ids.length])}>←</button>
 <select className="min-w-0 flex-1 rounded-xl bg-violet-900 p-3" aria-label="Companion" value={id} onChange={e=>select(e.target.value as typeof id)}>
 {ids.map(k=><option key={k} value={k}>{k==='watcher'?'Watcher':CHARMS[k].name+' · '+CHARMS[k].origin}</option>)}</select>
 <span>{ids.indexOf(id)+1} / {ids.length}</span>
 <button className="p-3" aria-label="Next companion" onClick={()=>select(ids[(ids.indexOf(id)+1)%ids.length])}>→</button></nav>
 <div className="grid gap-3 sm:grid-cols-2"><div className="grid place-items-center rounded-2xl bg-[#191634] p-3">{id==='watcher'?'Original monster study · no portrait':<img className="max-h-[48vh]" src={companionPortrait(id)} alt="Collectible artwork"/>}</div>
 <div className="relative h-[62vh] overflow-hidden rounded-2xl"><ModelViewer key={id} id={id}/></div></div>
 <p className="mt-4 text-center text-indigo-200">Drag to rotate the arena model. Use + and − to inspect details.</p></section>
}
createRoot(document.getElementById('studio')!).render(<Studio/>);
