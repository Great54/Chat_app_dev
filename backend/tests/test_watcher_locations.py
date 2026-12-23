"""Location and timing regressions for the authoritative Nightfall match loop."""
import math
import unittest

from backend.routes.shelter_run import HOUSES, Match, Runner, STRIKE_TIME, TICK, surface, walkable


class WatcherLocations(unittest.TestCase):
    def hunt(self, x, z, floor=0, *, bot=False, challenge="key", origin=(0,-18), practice=False):
        m = Match(phase="round", started=99, deadline=100, challenge=challenge, practice=practice)
        m.monster.x, m.monster.z = origin
        uid = "bot-1" if bot else "miss"
        victim = Runner(x,z,"Miss","horse",floor=floor,elevation=surface(x,z,floor)[1],reaction=10)
        safe = Runner(*HOUSES[0],"Safe","dragon",key=True)
        m.players = {uid:victim, "safe":safe}
        m.doors[:] = [False]*4
        for i in range(21):
            m.tick(99+i*TICK)
            self.assertEqual((m.monster.x,m.monster.z),origin)
            self.assertTrue(victim.alive and safe.alive)
            self.assertFalse(m.strike)
        self.assertEqual(m.phase,"chase")
        self.assertTrue(safe.safe and not victim.safe)
        frames = 0
        heights = []
        for i in range(1,601):
            now = 100+i*TICK
            m.tick(now)
            state = m.snapshot(now)
            heights.append(state["monster"].get("elevation",2.65 if m.monster_floor else .1))
            self.assertTrue(safe.alive)
            self.assertEqual(state["remaining"],0)
            if not m.monster_floor:
                self.assertTrue(walkable(m.monster.x,m.monster.z,m.doors))
            if m.strike or not victim.alive:
                if not victim.floor:
                    for j in range(1,11):
                        self.assertTrue(walkable(m.monster.x+(victim.x-m.monster.x)*j/10,
                                                 m.monster.z+(victim.z-m.monster.z)*j/10,m.doors))
                frames += 1
                self.assertEqual(m.monster_floor,victim.floor)
                self.assertLessEqual(math.hypot(m.monster.x-victim.x,m.monster.z-victim.z),1.18)
            else:
                frames = 0
            if not victim.alive:
                self.assertGreaterEqual(frames*TICK,STRIKE_TIME)
                return heights
        self.fail(f"Stalled at {m.monster}, floor {m.monster_floor}, chasing {victim.x}, {victim.z}")

    def test_rooms(self):
        for x,z in HOUSES:
            for dx,dz in [(0,0),(3,3),(-3,3),(0,-3)]:
                with self.subTest(x=x,z=z,dx=dx,dz=dz):
                    self.hunt(x+dx,z+dz)

    def test_upstairs(self):
        for floor,(x,z) in enumerate(HOUSES,1):
            with self.subTest(floor=floor):
                heights = self.hunt(x+3,z-3,floor)
                self.assertTrue(any(.4<h<2.3 for h in heights),"Skipped the staircase")
                self.assertLess(max(abs(a-b) for a,b in zip(heights,heights[1:])),.55)

    def test_roads_and_circle(self):
        for point in [(0,0),(3.6,0),(0,3.61),(0,-20),(0,20),(-17,0),(17,0)]:
            with self.subTest(point=point):
                self.hunt(*point,challenge="shelter")

    def test_trees(self):
        for x in (-20,20):
            for z in (-17,-12,6,16,20):
                with self.subTest(x=x,z=z):
                    self.hunt(x+.55,z,origin=(x-.55,z))
                    self.assertFalse(walkable(x,z,[True]*4),"Tree trunk is passable")

    def test_fleeing_bots(self):
        for x,z,f in [(0,0,0),(16,0,0),(19,6,0),(-11,10,0),(11,-10,2)]:
            with self.subTest(x=x,z=z):
                self.hunt(x,z,f,bot=True,practice=True)

    def test_mid_stair_from_both_directions(self):
        for floor in (0,1):
            for dz in (-.6,.8,2.1):
                with self.subTest(floor=floor,dz=dz):
                    self.hunt(-13.3,-10+dz,floor)

    def test_protected_objectives(self):
        for task,x,z,floor in [('plaza',3.6,0,0),('upstairs',-11,-10,1),('shelter',-11,-10,0)]:
            with self.subTest(task=task):
                m=Match(phase='round',challenge=task,deadline=100,started=99)
                p=Runner(x,z,'Safe','horse',floor=floor)
                m.players={'safe':p}
                m.tick(100)
                m.tick(100+TICK)
                self.assertTrue(p.safe and p.alive)
                self.assertEqual(p.completed,1)
                self.assertIsNone(m.quarry)

    def test_full_lobby_multiple_floors(self):
        m = Match(phase="round", challenge="plaza", started=99, deadline=100)
        positions = [(0,0,0),(3.6,0,0),(3.61,0,0),(0,-18,0)]
        for floor,(x,z) in enumerate(HOUSES,1):
            positions.extend((x+dx,z+dz,f) for f in (0,floor)
                             for dx,dz in [(1,1),(-1,2),(2,-1)])
        positions.extend((x+.55,z,0) for x in (-20,20) for z in (-17,-12,6,16,20))
        positions.extend([(0,0,-1),(0,17,0)])
        for i,(x,z,f) in enumerate(positions):
            m.players[str(i)] = Runner(x,z,str(i),"dragon",floor=f,elevation=surface(x,z,f)[1])
        self.assertEqual(len(m.players),40)
        m.tick(100)
        struck=set()
        for i in range(1,5001):
            m.tick(100+i*TICK)
            if m.strike:
                self.assertFalse(m.players[m.quarry].safe)
                struck.add(m.quarry)
            if m.phase != "chase":
                break
        self.assertNotEqual(m.phase,"chase")
        self.assertEqual(struck,set(m.players)-{"0","1"})
        self.assertEqual({uid for uid,p in m.players.items() if p.alive},{"0","1"})
