"""Authoritative Nightfall matches. Run the API with one matchmaking worker."""
import asyncio
from .arena_chat import ArenaChat
from collections import deque
from contextlib import suppress
from dataclasses import asdict, dataclass, field
import logging
import math
import random
import time
from uuid import uuid4
from datetime import datetime
from functools import lru_cache

from fastapi import WebSocket, WebSocketDisconnect

HOUSES = [(-11, -10), (11, -10), (-11, 10), (11, 10)]
HATCHES = [(-18, 0), (18, 0)]
TICK = .05
MIN_PLAYERS = 10
MAX_PLAYERS = 40
ROUND_COUNT = 6
CHALLENGES = ('shelter', 'blue-door', 'upstairs', 'key', 'hide', 'cross', 'symbol', 'escape', 'still', 'plaza')
WARN_TIME = 30
STRIKE_TIME = .65
RECONNECT_TIME = 25
CHECKPOINT_SECONDS = 2
logger = logging.getLogger(__name__)
TREES = [(x, z, .35, .35) for x in (-20, 20) for z in (-17, -12, 6, 16, 20)]
WALLS = TREES + [
    (x + dx, z + dz, w, d)
    for x, z in HOUSES
    for dx, dz, w, d in [
        (-4, 0, .35, 8), (4, 0, .35, 8), (0, -4, 8, .35),
        (-2.65, 4, 2.7, .35), (2.65, 4, 2.7, .35),
        (-2.9, -2.7, 1.25, 1.05), (2.6, -2.7, 1.75, .95),
    ]
]


def near(x, z, position, radius):
    return math.hypot(x - position[0], z - position[1]) <= radius


def walkable(x, z, doors):
    if abs(x) > 21 or abs(z) > 21:
        return False
    if any(abs(x - wx) < w / 2 + .23 and abs(z - wz) < d / 2 + .23 for wx, wz, w, d in WALLS):
        return False
    return not any(not doors[i] and abs(x - hx) < 1.5 and abs(z - hz - 4) < .44
                   for i, (hx, hz) in enumerate(HOUSES))


def move(entity, dx, dz, doors):
    if getattr(entity, "floor", 0) > 0:
        x, z = HOUSES[entity.floor-1]
        entity.x = max(x-3.5, min(x+3.5, entity.x+dx))
        entity.z = max(z-3.5, min(z+3.5, entity.z+dz))
        return
    if walkable(entity.x + dx, entity.z, doors):
        entity.x += dx
    if walkable(entity.x, entity.z + dz, doors):
        entity.z += dz


@lru_cache(maxsize=48)
def bot_routes(goal, doors):
    # Share one reverse path map across runners heading to the same objective.
    queue = deque([goal])
    routes = {goal: goal}
    while queue:
        x, z = queue.popleft()
        for node in ((x+1, z), (x-1, z), (x, z+1), (x, z-1)):
            if node not in routes and walkable(*node, doors):
                routes[node] = (x, z)
                queue.append(node)
    return routes


def navigation_anchor(point, doors):
    """Use the reachable side of a wall even if rounding lands inside it."""
    x, z = point
    cx, cz = round(x), round(z)
    nodes = sorted(((cx+i, cz+j) for i in range(-2, 3) for j in range(-2, 3)),
                   key=lambda node: math.dist(point, node))
    for nx, nz in nodes:
        if all(walkable(x+(nx-x)*i/12, z+(nz-z)*i/12, doors) for i in range(12, 0, -1)):
            return nx, nz
    return cx, cz


def next_waypoint(start, goal, doors):
    """Bounded breadth-first search over the arena's one-metre navigation grid."""
    origin = tuple(round(i) for i in start)
    target = tuple(round(i) for i in goal)
    if origin == target:
        return goal
    queue = deque([origin])
    first_steps = {origin: origin}
    nearest = origin
    while queue:
        current = queue.popleft()
        if current == target:
            return first_steps[current]
        if math.dist(current, target) < math.dist(nearest, target):
            nearest = current
        for dx, dz in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            node = (current[0] + dx, current[1] + dz)
            if node in first_steps or not walkable(*node, doors):
                continue
            first_steps[node] = node if current == origin else first_steps[current]
            queue.append(node)
    return first_steps[nearest]


@dataclass
class Position:
    x: float
    z: float


@dataclass
class Runner(Position):
    name: str
    companion: str
    connected: bool = True
    disconnect_until: float = 0
    ready: bool = True
    dx: float = 0
    dz: float = 0
    sprint: bool = False
    crouch: bool = False
    stamina: float = 100
    jump_until: float = 0
    floor: int = 0
    elevation: float = .1
    hidden: bool = False
    key: bool = False
    safe: bool = False
    alive: bool = True
    completed: int = 0
    failed: str | None = None
    survived: int | None = None
    still_since: float = 0
    spotted: bool = False
    last_input: float = 0
    last_interaction: float = 0
    reaction: float = 0
    detour: float = 0
    wardrobe: int = 0
    pace: float = 0
    blocked: int = 0

    @property
    def radius(self):
        return .47 if self.companion in ("dragon", "horse") else .41


# Keep the stair lane and furniture clear, even for a full escape round.
SLOTS = sorted(((i, j) for i in range(-3, 4) for j in range(-3, 4)
                if not (j == -3 and abs(i) >= 2 or i == -2 and -1 <= j <= 2 or (i,j)==(3,1))),
               key=lambda point: math.hypot(*point))


def surface(x, z, floor):
    if floor < 0:
        return -1, -3
    for i, (hx, hz) in enumerate(HOUSES):
        if abs(x-hx+2.3) <= .72 and -1.4 <= z-hz <= 2.75:
            progress = min(1, max(0, (2.6 - (z-hz))/3.5))
            return (i+1 if progress >= .99 else 0 if progress <= .03 else floor), .1 + 2.55*progress
    return floor, 2.65 if floor else .1



@dataclass
class Match:
    id: str = field(default_factory=lambda: uuid4().hex)
    players: dict[str, Runner] = field(default_factory=dict)
    phase: str = "lobby"
    deadline: float | None = None
    started: float = 0
    finished: float = 0
    round: int = 0
    challenge: str = "shelter"
    used: list[str] = field(default_factory=list)
    target: int = 0
    doors: list[bool] = field(default_factory=lambda: [True] * len(HOUSES))
    monster: Position = field(default_factory=lambda: Position(0, -18))
    waypoint: tuple[float, float] = (0, -18)
    next_route: float = 0
    monster_floor: int = 0
    stair_house: int = 0
    quarry: str | None = None
    strike: float = 0
    recovery: float = 0
    hunting: float = 0
    difficulty: str = "normal"
    search: tuple[float, float] | None = None
    practice: bool = False
    paused: bool = False

    weather: str = field(default_factory=lambda: random.choice(("clear","fog","rain","storm")))

    def __post_init__(self):
        self.chat = ArenaChat()

    def free(self, actor, x, z, height):
        return all(other is actor or not other.alive or abs(height-other.elevation) >= 1.65
                   or abs(x-other.x) >= 1 or abs(z-other.z) >= 1
                   or (x-other.x)**2 + (z-other.z)**2 >= (actor.radius+other.radius+.02)**2
                   for other in self.players.values())

    def spawn(self, actor):
        actor.x, actor.z = next((x,z) for x,z in SLOTS if self.free(actor,x,z,.1))

    def advance(self, actor, dx, dz, bot):
        # Small swept steps with tangent sliding. Commit floor and position together.
        steps = max(1, math.ceil(math.hypot(dx,dz)/.16))
        dx, dz = dx/steps, dz/steps
        for _ in range(steps):
            options = [(dx,dz)]
            for sign in (1,-1):
                options.append((.6*dx-sign*.8*dz, .6*dz+sign*.8*dx))
            if bot or actor.blocked or not self.free(actor,actor.x+dx,actor.z+dz,actor.elevation):
                options.extend(((-dz,dx),(dz,-dx)))
            for vx,vz in options:
                x,z = actor.x+vx, actor.z+vz
                if actor.floor < 0:
                    if abs(x)>18 or abs(z)>1.6:
                        continue
                elif actor.floor:
                    hx,hz = HOUSES[actor.floor-1]
                    if max(abs(x-hx),abs(z-hz))>3.5:
                        continue
                elif not walkable(x,z,self.doors):
                    continue
                floor,height = surface(x,z,actor.floor)
                if self.free(actor,x,z,height):
                    actor.x,actor.z,actor.floor,actor.elevation = x,z,floor,height
                    actor.blocked = 0
                    break
            else:
                actor.blocked += 1
                break

    def checkpoint(self, now):
        payload = asdict(self)
        payload.pop("next_route")
        for field_name in ("started", "finished", "deadline"):
            value = payload[field_name]
            if value:
                payload[field_name] = value - now
        return payload

    @classmethod
    def restore(cls, payload, now):
        saved = dict(payload)
        saved["paused"] = False
        for field_name in ("started", "finished", "deadline"):
            offset = saved[field_name]
            if offset is not None and (field_name == "deadline" or offset):
                saved[field_name] = now + offset
        if saved["phase"] == "round":
            saved["deadline"] += RECONNECT_TIME
        saved["monster"] = Position(**saved["monster"])
        saved["players"] = {uid: Runner(**values) for uid, values in saved["players"].items()}
        for uid, player in saved["players"].items():
            player.connected = uid.startswith("bot-")
            player.disconnect_until = now + RECONNECT_TIME
            player.dx = player.dz = 0
            player.last_input = player.last_interaction = player.jump_until = 0
            player.still_since = now
        return cls(**saved)

    def watcher_height(self):
        if self.stair_house:
            return surface(self.monster.x, self.monster.z, self.monster_floor)[1]
        if self.monster_floor == -1:
            return -3
        return 2.65 if self.monster_floor else .1

    def snapshot(self, now):
        return {
            "id": self.id, "weather": self.weather, "phase": self.phase, "round": self.round,
            "challenge": self.challenge, "target": self.target,
            "remaining": max(0, math.ceil(self.deadline - now)) if self.deadline else None,
            "elapsed": int((self.finished or now) - self.started) if self.started else 0,
            "doors": self.doors,
            "monster": {"x": round(self.monster.x, 2), "z": round(self.monster.z, 2), "floor": self.monster_floor,
                        "elevation": round(self.watcher_height(), 3), "target": self.quarry, "strike": round(self.strike, 2)},
            "players": [
                {"id": uid, "name": p.name, "companion": p.companion, "x": round(p.x, 2), "z": round(p.z, 2),
                 "ready": p.ready, "connected": p.connected, "alive": p.alive, "stamina": int(p.stamina),
                 "elevation": round(p.elevation, 3), "jump": max(0, round(p.jump_until - now, 2)), "floor": p.floor, "crouch": p.crouch,
                 "hidden": p.hidden, "key": p.key, "safe": p.safe, "spotted": p.spotted, "completed": p.completed, "failed": p.failed,
                 "survived": p.survived}
                for uid, p in self.players.items()
            ],
        }

    def start_round(self, now):
        self.phase = "round"
        self.chat.post(f"Round {self.round+1} has begun." if self.round else "Match started · Round 1")
        self.challenge = random.choice([challenge for challenge in CHALLENGES if challenge not in self.used])
        self.used.append(self.challenge)
        self.target = random.randrange(len(HOUSES))
        # Budget for the walk to a doorway, detours around walls and interactions.
        x,z = HOUSES[self.target]
        goal = (0,0) if self.challenge in ("plaza","escape","key") else (x,z+5)
        distance = max((abs(p.x-goal[0])+abs(p.z-goal[1]) for p in self.players.values() if p.alive),default=0)
        if self.challenge=="key":
            distance=abs(x)+abs(z+5)
        if self.challenge=="cross":
            distance=max((max(0,7-p.z) for p in self.players.values() if p.alive),default=0)
        extra=7 if self.challenge in ("key","upstairs","hide") else 0
        pace=2.1 if self.challenge in ("cross","hide") else 4
        duration=12 if self.challenge=="still" else max(19,12+math.ceil((distance+7)/pace)+extra)
        self.deadline=now+math.ceil(duration*({"easy":1.3,"hard":.85}.get(self.difficulty,1) if self.practice else 1))
        self.search=None
        self.quarry=None
        self.strike=self.recovery=self.hunting=0
        self.next_route = 0
        self.doors[:] = [True] * len(HOUSES)
        if self.challenge == "key":
            self.doors[self.target] = False
        for index, player in enumerate(self.players.values()):
            if self.practice:
                player.wardrobe=min(range(len(HOUSES)), key=lambda i:math.dist(HOUSES[i],(player.x,player.z)))
                skill=(index*7%11)/11
                delay={"easy":2.5,"normal":1.5,"hard":.65}[self.difficulty]
                player.reaction=delay*(.4+skill)
                player.detour=random.uniform(3,9)*delay if random.random() < (.12+skill*.29)*delay else 0
            player.safe = player.key = player.spotted = False
            player.still_since = now
            if self.challenge in ("escape", "key") and player.alive:
                x, z = HOUSES[self.target] if self.challenge == "escape" else (0, 0)
                sx,sz = SLOTS[index]
                player.x,player.z = x+sx,z+sz
                player.floor,player.elevation,player.pace = 0,.1,0
                player.hidden = False

    def satisfied(self, player, now):
        home = HOUSES[self.target]
        if player.floor < 0:
            return False
        if self.challenge == "shelter":
            return any(near(player.x, player.z, house, 3.5) for house in HOUSES)
        if self.challenge in ("blue-door", "symbol"):
            return near(player.x, player.z, home, 3.5)
        if self.challenge == "upstairs":
            return player.floor == self.target + 1
        if self.challenge == "key":
            return player.key and near(player.x, player.z, home, 3.5)
        if self.challenge == "hide":
            return player.hidden
        if self.challenge == "cross":
            return player.z >= 6 and not player.spotted
        if self.challenge == "escape":
            return not near(player.x, player.z, home, 5.7)
        if self.challenge == "still":
            return now - player.still_since >= 3
        return near(player.x, player.z, (0, 0), 3.6)

    def interact(self, player, now):
        if not player.alive or self.phase != "round" or now < player.last_interaction + .35:
            return
        player.last_interaction = now
        if player.hidden:
            player.hidden = False
            return
        if self.phase == "round" and self.challenge == "key" and not player.key and near(player.x, player.z, (0, 0), 2.5):
            player.key = True
            return
        for hatch in HATCHES:
            if player.floor <= 0 and near(player.x, player.z, hatch, 1.5):
                floor = 0 if player.floor == -1 else -1
                height = -3 if floor < 0 else .1
                if self.free(player,max(-18,min(18,player.x)) if floor < 0 else player.x,player.z,height):
                    player.floor,player.elevation = floor,height
                    player.x = max(-18,min(18,player.x)) if floor < 0 else player.x
                return
        if player.floor < 0:
            return
        for index, (x, z) in enumerate(HOUSES):
            if near(player.x, player.z, (x + 2.4, z + .6), 1.75):
                player.hidden = player.crouch
                if player.hidden:
                    return
            if player.floor > 0:
                continue
            if near(player.x, player.z, (x, z + 4), 1.65) and not near(player.x, player.z, (x, z + 4), .65):
                if self.challenge == "key" and index == self.target and self.phase == "round" and not player.key:
                    return
                if self.doors[index] and any(p.alive and not p.floor and abs(p.x-x)<1.5 and abs(p.z-z-4)<.65
                                             for p in self.players.values()):
                    return
                self.doors[index] = not self.doors[index]
                return

    def eliminate(self, player, now, cause):
        player.alive = False
        self.chat.post(f"{player.name} was eliminated. {sum(p.alive for p in self.players.values())} remaining.")
        player.failed = cause
        player.survived = int(now - self.started)

    def finish_round(self, now):
        if sum(p.alive for p in self.players.values()) <= 1 or self.round + 1 == ROUND_COUNT:
            winners = [p.name for p in self.players.values() if p.alive]
            self.chat.post("Winners · " + ", ".join(winners) if winners else "No survivors.")
            self.phase, self.finished, self.deadline = "finished", now, None
        else:
            self.round += 1
            self.start_round(now)

    def steer_bot(self, player, index, now):
        player.dx = player.dz = 0
        player.last_input = now
        player.crouch = self.challenge in ("cross", "hide")
        if self.phase=="chase" and not player.safe:
            dx,dz=player.x-self.monster.x,player.z-self.monster.z
            if math.hypot(dx,dz)<8:
                player.dx,player.dz=dx,dz
                player.sprint=True
            return
        player.sprint=False
        if player.reaction>0:
            player.reaction-=TICK
            return
        if self.phase != "round" or (self.satisfied(player, now) and self.challenge in ("still","hide","cross","escape")):
            return
        if player.hidden:
            self.interact(player, now)
            return
        x, z = HOUSES[self.target]
        goal = (x, z)
        if self.challenge == "shelter":
            goal = HOUSES[index % len(HOUSES)]
        elif self.challenge in ("escape", "plaza"):
            goal = (index % 3 - 1, 0)
        elif self.challenge == "cross":
            goal = (index - 5, 8)
        elif self.challenge == "upstairs":
            if not player.floor and abs(player.x-x+2.3) < .72 and z-1.5 <= player.z <= z+3.3:
                player.dx = x-2.3-player.x
                player.dz = -1
                return
            goal = (x - 2, z + 2)
        elif self.challenge == "hide":
            hx,hz=HOUSES[player.wardrobe]
            goal = (hx + 2, hz + 1)
        elif self.challenge == "key":
            if not player.key:
                goal = (0, 0)
            elif not self.doors[self.target]:
                goal = (x, z + 5)
        elif self.challenge == "still":
            return
        if self.challenge == "upstairs" and player.floor == self.target+1:
            gx,gz = SLOTS[index]
            if player.x < x-1.55 and player.z>z-1.5:
                player.dz=-1
            elif player.x < x-1.55:
                player.dx=1
            elif not near(player.x,player.z,(x+gx,z+gz),.18):
                player.dx,player.dz = x+gx-player.x,z+gz-player.z
            return
        if player.floor > 0:
            hx, hz = HOUSES[player.floor - 1]
            player.dx = hx - 2.3 - player.x
            player.dz = hz + 3.1 - player.z if abs(player.dx)<.55 else 0
            return
        if self.challenge in ("shelter","blue-door","symbol","plaza") or (self.challenge=="key" and player.key and self.doors[self.target]):
            gx,gz = SLOTS[index]
            goal = (0,0) if self.challenge=="plaza" else goal
            if near(player.x,player.z,goal,3.55):
                if not near(player.x,player.z,(goal[0]+gx,goal[1]+gz),.18):
                    player.dx,player.dz = goal[0]+gx-player.x,goal[1]+gz-player.z
                return
        if self.challenge=="hide" and near(player.x,player.z,goal,1.25):
            self.interact(player,now)
            return
        if near(player.x, player.z, goal, .65) and self.challenge != "upstairs":
            self.interact(player, now)
            return
        if player.detour>0:
            player.detour-=TICK
            goal=(16 if index%2 else -16, 4 if index%3 else -4)
        origin = (round(player.x), round(player.z))
        waypoint = bot_routes(goal, tuple(self.doors)).get(origin, goal)
        player.dx = waypoint[0] - player.x
        player.dz = waypoint[1] - player.z

    def tick(self, now):
        if self.paused:
            if self.deadline:
                self.deadline += TICK
            if self.started:
                self.started += TICK
            for player in self.players.values():
                player.still_since += TICK
                player.jump_until += TICK
            return
        if self.phase == "lobby":
            ready = sum(p.connected and p.ready for p in self.players.values())
            if ready < MIN_PLAYERS:
                self.deadline = None
            elif self.deadline is None:
                self.deadline = now + (3 if self.practice else WARN_TIME)
            elif now >= self.deadline:
                self.players = {uid: p for uid, p in self.players.items() if p.connected and p.ready}
                self.started = now
                self.start_round(now)
            return
        if self.phase == "finished":
            return

        for index, (uid, player) in enumerate(self.players.items()):
            if not player.alive:
                continue
            if not player.connected and now >= player.disconnect_until:
                self.eliminate(player, now, "Disconnected")
                continue
            if uid == self.quarry and self.strike:
                continue
            if uid.startswith("bot-"):
                self.steer_bot(player, index, now)
            can_move = player.connected and not player.hidden and now - player.last_input < .65
            walking = can_move and bool(player.dx or player.dz)
            sprinting = walking and player.sprint and not player.crouch and player.stamina > 0
            speed = 2.1 if player.crouch else 8.4 if sprinting else 5.5
            player.stamina = max(0, min(100, player.stamina + (-24 if sprinting else 14) * TICK))
            if walking:
                player.still_since = now
                length = max(1, math.hypot(player.dx, player.dz))
                player.pace = min(speed,player.pace+2)
                self.advance(player,player.dx/length*player.pace*TICK,player.dz/length*player.pace*TICK,uid.startswith("bot-"))
            else:
                player.pace = 0
            # Clear busy thresholds slowly, including idle/disconnected blockers.
            for hx,hz in HOUSES:
                if player.floor==0 and abs(player.x-hx)<1.08 and abs(player.z-hz-4)<.8:
                    if any(q is not player and q.alive and q.floor==0 and near(q.x,q.z,(player.x,player.z),1.45)
                           and (q.dx or q.dz) for q in self.players.values()):
                        if not walking or player.blocked:
                            side = 1 if player.x>=hx else -1
                            self.advance(player,.13*side,0,False)
                    break
            if self.phase == "round":
                if self.challenge == "cross" and abs(player.z) <= 2.3 and walking and not player.crouch:
                    distance = math.hypot(player.x - self.monster.x, player.z - self.monster.z)
                    player.spotted = player.spotted or distance <= 3
                player.safe = self.satisfied(player, now)

        if self.phase == "round" and now >= self.deadline:
            for player in self.players.values():
                if player.alive and player.safe:
                    player.completed += 1
            self.phase = "chase"
            self.chat.post("The Watcher is hunting!")
            # All failed tasks are now locked in. Doors cannot strand the hunt.
            self.doors[:] = [True] * len(HOUSES)
            self.deadline = now
            self.next_route = 0
            for player in self.players.values():
                if not player.safe:
                    player.hidden = False
            return
        if self.phase == "chase":
            self.move_monster(now)
            if not self.recovery and not any(p.alive and not p.safe for p in self.players.values()):
                self.finish_round(now)

    def move_monster(self, now):
        if self.phase != "chase":
            return
        if self.recovery > 0:
            self.recovery = max(0, self.recovery - TICK)
            return
        pos = self.monster
        here = (pos.x, pos.z)
        target = self.players.get(self.quarry)
        if not target or not target.alive or target.safe:
            self.strike = self.hunting = self.next_route = 0
            self.quarry = min(
                (uid for uid, p in self.players.items() if p.alive and not p.safe),
                key=lambda uid: math.dist(here, (self.players[uid].x, self.players[uid].z)),
                default=None)
            if self.quarry is None:
                return
            target = self.players[self.quarry]

        self.hunting += TICK
        dest = (target.x, target.z)
        distance = math.dist(here, dest)
        same_floor = self.monster_floor == target.floor
        # Proximity alone must never allow a strike through a wall.
        samples = max(1, math.ceil(distance * 6))
        clear = same_floor and (self.monster_floor != 0 or all(
            walkable(pos.x + (target.x-pos.x)*i/samples, pos.z + (target.z-pos.z)*i/samples, self.doors)
            for i in range(1, samples+1)))
        self.search = dest if clear else None
        # The floor flag alone cannot distinguish a runner halfway up the ramp.
        height_gap = abs(self.watcher_height() - surface(target.x, target.z, target.floor)[1])
        if clear and distance <= 1.18 and height_gap <= .86:
            self.strike += TICK
            if self.strike >= STRIKE_TIME:
                self.eliminate(target, now, self.challenge)
                self.strike = 0
                self.quarry = None
                self.recovery = .85
            return
        self.strike = 0
        # Finish crossing the ramp even if the quarry changes floors mid-climb.
        if self.stair_house:
            hx, hz = HOUSES[self.stair_house - 1]
            end = hz + (2.6 if self.monster_floor else -.9)
            pos.x = hx - 2.3
            pos.z += max(-.32, min(.32, end - pos.z))
            if abs(end - pos.z) < .001:
                self.monster_floor = 0 if self.monster_floor else self.stair_house
                self.stair_house = 0
            return
        if not same_floor or height_gap > .86:
            level = self.monster_floor or target.floor
            if not level:
                level = min(range(1, len(HOUSES)+1), key=lambda i: math.dist(dest, HOUSES[i-1]))
            if level == -1:
                dest = min(HATCHES, key=lambda point: math.dist(here, point))
            else:
                x, z = HOUSES[level-1]
                dest = (x-2.3, z + (-.9 if self.monster_floor else 2.6))
            if math.dist(here, dest) < .45:
                if level == -1:
                    self.monster_floor = 0 if self.monster_floor else target.floor
                else:
                    self.stair_house = level
                    pos.x, pos.z = dest
                self.next_route = 0
                return

        if self.monster_floor or (clear and height_gap <= .86):
            self.waypoint = dest
            self.next_route = 0
        elif not self.next_route or math.dist(here, self.waypoint) < .01:
            anchor = navigation_anchor(here, self.doors)
            goal = navigation_anchor(dest, self.doors)
            if anchor == goal:
                self.waypoint = dest
            else:
                self.waypoint = anchor if math.dist(anchor, here) > .01 else next_waypoint(anchor, goal, self.doors)
            self.next_route = now
        dx, dz = self.waypoint[0]-pos.x, self.waypoint[1]-pos.z
        length = math.hypot(dx, dz)
        if length < .001:
            self.next_route = 0
            return
        # Accelerate past sprint speed, retaining small collision-tested steps.
        step = min(length, min(12, 6.5 + self.hunting*.85)*TICK)
        pieces = math.ceil(step/.16)
        for _ in range(pieces):
            sx, sz = dx/length*step/pieces, dz/length*step/pieces
            if self.monster_floor:
                pos.x += sx
                pos.z += sz
            else:
                move(pos, sx, sz, self.doors)
        if here == (pos.x, pos.z):
            self.next_route = 0


class ShelterRun:
    def __init__(self, checkpoint_store=None, results=None):
        self.results = results
        self.pending_results = {}
        self.checkpoint_store = checkpoint_store
        self.saved_active_matches = False
        self.matches: list[Match] = []
        self.connected: set[str] = set()
        self.task: asyncio.Task | None = None

    async def restore(self):
        if self.checkpoint_store is None:
            return
        saved = await self.checkpoint_store.find_one({"_id": "nightfall"})
        if saved:
            self.saved_active_matches = bool(saved["matches"])
            now = time.monotonic()
            self.matches = [Match.restore(payload, now) for payload in saved["matches"]]
            if self.matches:
                self.task = asyncio.create_task(self.clock())

    def record_finish(self, match):
        if self.results is None or getattr(match, "_recorded", False):
            return
        match._recorded = True
        self.pending_results[match.id] = dict(
            game="Nightfall practice" if match.practice else "Nightfall Arena",
            completedAt=datetime.utcnow(), rounds=match.round,
            players=[dict(uid=uid, outcome="Survived" if p.alive else "Eliminated", delta=0)
                     for uid,p in match.players.items() if not uid.startswith("bot-")])

    async def checkpoint(self, now):
        for mid, row in list(self.pending_results.items()):
            await self.results.update_one({"_id": "nightfall-"+mid}, {"$setOnInsert": row}, upsert=True)
            self.pending_results.pop(mid, None)
        if self.checkpoint_store is None:
            return
        payload = [match.checkpoint(now) for match in self.matches if match.phase != "finished"]
        if not payload and not self.saved_active_matches:
            return
        await self.checkpoint_store.replace_one({"_id": "nightfall"}, {"_id": "nightfall", "matches": payload}, upsert=True)
        self.saved_active_matches = bool(payload)

    async def save_periodically(self):
        while True:
            await asyncio.sleep(CHECKPOINT_SECONDS)
            try:
                await asyncio.wait_for(self.checkpoint(time.monotonic()), timeout=2)
            except Exception:
                logger.exception("Nightfall checkpoint failed")

    async def clock(self):
        while self.matches:
            now = time.monotonic()
            for match in self.matches:
                if match.phase == "lobby":
                    match.players = {uid: p for uid, p in match.players.items()
                                     if p.connected or p.disconnect_until > now}
                if match.practice and not any(
                    not uid.startswith("bot-") and (p.connected or p.disconnect_until > now)
                    for uid, p in match.players.items()
                ):
                    match.players.clear()
                    continue
                match.tick(now)
                if match.phase == "finished":
                    self.record_finish(match)
            self.matches = [m for m in self.matches if m.players and (not m.finished or now - m.finished < 120)]
            await asyncio.sleep(TICK)

    async def join(self, socket: WebSocket, uid: str, name: str, companion: str, practice: bool = False, difficulty: str = "normal", username=None, photo=None, reports=None):
        if uid in self.connected:
            await socket.close(code=1008, reason="Already connected")
            return
        now = time.monotonic()
        match = next((m for m in self.matches if m.practice == practice and uid in m.players and m.players[uid].disconnect_until > now
                      and m.phase != "finished" and m.players[uid].alive), None)
        if match:
            player = match.players[uid]
            player.connected = True
        else:
            match = next((m for m in self.matches if not practice and not m.practice and m.phase == "lobby" and len(m.players) < MAX_PLAYERS), None)
            if match is None:
                match = Match(practice=practice, difficulty=difficulty if practice and difficulty in ("easy","hard") else "normal")
                self.matches.append(match)
            player = Runner(0, 0, name, companion)
            match.spawn(player)
            match.players[uid] = player
            if practice:
                for index in range(1, MIN_PLAYERS):
                    avatar = random.choice(("dragon", "horse", "princess"))
                    bot = Runner(
                        0, 0, f"Bot {index}", avatar
                    )
                    match.spawn(bot)
                    match.players[f"bot-{index}"] = bot
        match.chat.profiles[uid] = dict(name=username or name, photo=photo)
        self.connected.add(uid)
        if self.task is None or self.task.done():
            self.task = asyncio.create_task(self.clock())

        notices = deque(maxlen=3)

        async def send_updates():
            cursor = 0
            known = set()
            while uid in match.players:
                packet = match.snapshot(time.monotonic())
                chat = match.chat
                if cursor < chat.serial:
                    packet["chat"] = chat.visible(uid,player,cursor)
                    cursor = chat.serial
                    authors = {e["uid"] for e in packet["chat"] if e["uid"]} - known
                    packet["profiles"] = {key:chat.profiles[key] for key in authors}
                    known.update(authors)
                if notices:
                    packet["notice"] = notices.popleft()
                await asyncio.wait_for(socket.send_json(packet), timeout=3)
                await asyncio.sleep(.1 if match.phase in ("round", "chase") else .25)
            await socket.close(code=1000, reason="Queue again for the next match")

        async def receive_input():
            while True:
                raw = await socket.receive_text()
                if match.practice and raw in ("pause", "resume"):
                    match.paused = raw == "pause"
                    continue
                if raw == "leave":
                    return True
                now = time.monotonic()
                if match.players.get(uid) is not player:
                    return False
                if raw.startswith(("chat:", "mute:", "unmute:", "report:")):
                    notice = await match.chat.command(match,uid,raw,now,reports)
                    if notice:
                        notices.append(notice)
                    continue
                if len(raw) > 128:
                    await socket.close(code=1008)
                    return False
                if raw == "ready" and match.phase == "lobby":
                    player.ready = not player.ready
                elif raw == "interact":
                    match.interact(player, now)
                elif raw == "jump" and not (match.strike and uid == match.quarry) and player.alive and not player.crouch and not player.hidden and now >= player.jump_until:
                    player.jump_until = now + .65
                elif len(raw) == 4 and all(axis in "-0+" for axis in raw[:2]) and raw[2:] in ("00", "01", "10", "11"):
                    axes = {"-": -1, "0": 0, "+": 1}
                    player.dx, player.dz = axes[raw[0]], axes[raw[1]]
                    player.sprint, player.crouch = raw[2] == "1", raw[3] == "1"
                    player.last_input = now

        sender = asyncio.create_task(send_updates())
        receiver = asyncio.create_task(receive_input())
        try:
            done, _ = await asyncio.wait((sender, receiver), return_when=asyncio.FIRST_COMPLETED)
            if receiver in done and receiver.result():
                if match.phase == "lobby":
                    match.players.pop(uid, None)
                elif player.alive and match.phase != "finished":
                    match.eliminate(player, time.monotonic(), "Left the match")
        except (WebSocketDisconnect, TimeoutError, RuntimeError):
            pass
        finally:
            for task in (sender, receiver):
                task.cancel()
                with suppress(asyncio.CancelledError, WebSocketDisconnect, TimeoutError, RuntimeError):
                    await task
            match.paused = False
            self.connected.discard(uid)
            if uid in match.players and match.phase!="finished":
                match.chat.post(f"{name} disconnected.")
            player.connected = False
            player.disconnect_until = time.monotonic() + RECONNECT_TIME
            player.dx = player.dz = 0
