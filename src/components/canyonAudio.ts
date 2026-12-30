import {areSoundsEnabled} from '../utils/sound'
import {rpm, type Driver} from './canyonPhysics'

export function powertrain(){
  const ctx=new AudioContext()
  const volume=ctx.createGain();volume.gain.value=0;volume.connect(ctx.destination)
  function voice(type:OscillatorType){
    const osc=ctx.createOscillator(),gain=ctx.createGain()
    osc.type=type;osc.connect(gain);gain.gain.value=0;gain.connect(volume);osc.start()
    return {osc,gain:gain.gain}
  }
  const engine=voice('sawtooth'),harmonic=voice('triangle'),squeal=voice('sine')
  const buffer=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate)
  const data=buffer.getChannelData(0)
  for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1
  const noise=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),air=ctx.createGain()
  noise.buffer=buffer;noise.loop=true;noise.connect(filter);filter.connect(air);air.connect(volume);noise.start()
  let prev=0
  return {
    update(s:Driver,muted:boolean){
      const t=ctx.currentTime,f=rpm(s.speed)/30
      volume.gain.setTargetAtTime(!muted&&areSoundsEnabled()?.25:0,t,.04)
      engine.osc.frequency.setTargetAtTime(f,t,.057);engine.gain.setTargetAtTime(s.gas?.25:.105,t,.045)
      harmonic.osc.frequency.setTargetAtTime(f*1.51,t,.05);harmonic.gain.value=.17
      squeal.osc.frequency.setTargetAtTime(725+s.speed*3,t,.09)
      squeal.gain.setTargetAtTime(s.speed>8&&(s.drift||(s.brake??0)>.5)?.11:0,t,.035)
      filter.frequency.setTargetAtTime(430+s.speed*7+2500*(s.thrust??0),t,.07)
      if(prev-s.speed>4)air.gain.setValueAtTime(1.8,t)
      air.gain.setTargetAtTime(s.speed/260+(s.thrust??0)*.56,t,.08)
      prev=s.speed
    },
    close(){void ctx.close()}
  }
}
