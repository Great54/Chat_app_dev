// Run with node scripts/check-companions.mjs from the app root.
import {build} from 'esbuild';
const result=await build({stdin:{resolveDir:process.cwd(),contents:`
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {existsSync} from 'node:fs';
import {CHARMS,companionPortrait} from './src/utils/mysteryShop';
import {studioIds} from './src/components/companionDesigns';
import {arenaRig} from './src/components/arenaRig';
const legacy = ['naruto','doraemon','pussInBoots'];
assert.deepEqual([...studioIds].sort(),[...Object.keys(CHARMS).filter(id=>!legacy.includes(id)),'watcher'].sort());
for(const id of studioIds){
 if(id!=='watcher')assert(existsSync('public'+companionPortrait(id)),id);
 const rig=arenaRig(id), copy=arenaRig(id);
 const mesh=rig.object.children[0];
 assert(mesh.isSkinnedMesh,id);
 assert.notEqual(mesh.skeleton,copy.object.children[0].skeleton,id);
 const point=new Vector3();
 for(const args of [[0,0,true],[5,0,true],[3,1,true],[0,0,false],[0,0,true,0,false,true]]){
  rig.move(1,.1,...args);
  rig.object.updateMatrixWorld();
  for(let i=0;i<mesh.geometry.attributes.position.count;i++){
   mesh.getVertexPosition(i,point);
   assert(Number.isFinite(point.length()),id);
  }
 }
}
console.log(studioIds.length,'rigs checked');
`},write:false,bundle:true,platform:'node',format:'cjs'});
const {createRequire}=await import('node:module');
new Function('require',result.outputFiles[0].text)(createRequire(import.meta.url));
