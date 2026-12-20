import { Box3, Ray, Vector3 } from 'three';

// World-space bounds include the hidden source meshes of instanced walls.
export class SpectatorCamera {
  private ray = new Ray();
  private hit = new Vector3();
  private offset = 0;
  private lift = 0;
  private lastSubject?: string;
  private lastRoom = '';
  private angle = 0;
  private pitch = 0;
  private retryAt = 0;

  place(pivot: Vector3, direction: Vector3, walls: Box3[], subject: string,
        room: string, yaw: number, pitch: number, range: number, time: number) {
    const changed = subject !== this.lastSubject || room !== this.lastRoom;
    if (changed || yaw !== this.angle || pitch !== this.pitch) this.retryAt = 0;
    if (changed) {
      this.offset = 0;
      this.lift = 0;
    }
    this.angle = yaw;
    this.pitch = pitch;
    this.lastRoom = room;
    this.lastSubject = subject;
    this.ray.origin.copy(pivot);
    const clearance = (angle: number, rise: number) => {
      this.ray.direction.set(Math.sin(angle)*Math.cos(rise),Math.sin(rise),Math.cos(angle)*Math.cos(rise));
      let free = range;
      for (const box of walls) {
        // A hiding player can be inside the wardrobe's bounds.
        if (box.containsPoint(pivot)) continue;
        if (this.ray.intersectBox(box,this.hit)) free = Math.min(free,this.hit.distanceTo(pivot));
      }
      return free;
    };
    let best = clearance(yaw+this.offset,pitch+this.lift);
    if (best < Math.min(2.15,range-.05) && time >= this.retryAt) {
      this.retryAt = time+180;
      const base = this.offset;
      // Prefer a nearby camera angle and flatten the pitch under low ceilings.
      for (const step of [0,1,-1,2,-2,3,-3,4,-4,5,-5,6]) {
        const offset = base + step*Math.PI/6;
        for (const rise of [pitch,.09,-.08]) {
          const free = clearance(yaw+offset,rise);
          if (free > best+.08) {
            best=free;
            this.offset=offset;
            this.lift=rise-pitch;
          }
        }
        if (best >= range-.05) break;
      }
    }
    direction.set(Math.sin(yaw+this.offset)*Math.cos(pitch+this.lift),Math.sin(pitch+this.lift),
      Math.cos(yaw+this.offset)*Math.cos(pitch+this.lift));
    return best;
  }
}
