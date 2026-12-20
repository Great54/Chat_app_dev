"""Offline regression checks for Nightfall Arena."""
import random
import unittest
from unittest.mock import patch

from backend.routes.shelter_run import HOUSES, Match, Runner, TICK


class PracticeTests(unittest.TestCase):
    def test_rules_and_timing(self):
        durations = []
        for mode in ("easy", "normal", "hard"):
            match = Match(practice=True, difficulty=mode)
            match.players["pilot"] = Runner(0, 0, "Pilot", "mochi-moth")
            with patch.object(random, "choice", return_value="upstairs"), patch.object(random, "randrange", return_value=0):
                match.start_round(100)
            durations.append(match.deadline)
        self.assertGreater(durations[0], durations[1])
        self.assertGreater(durations[1], durations[2])

    def test_watchers_sight(self):
        match = Match(phase="chase")
        x, z = HOUSES[0]
        match.monster.x, match.monster.z = x, z + 6
        match.players["pilot"] = Runner(x, z, "Pilot", "mochi-moth")
        match.doors[0] = False
        match.move_monster(100)
        self.assertIsNone(match.search)
        match.doors[0] = True
        match.move_monster(101)
        self.assertEqual(match.search, (x, z))

    def test_complete_practice_match(self):
        state = random.getstate()
        self.addCleanup(random.setstate, state)
        random.seed(16)
        for mode in ("easy", "normal", "hard"):
            match = Match(practice=True, difficulty=mode)
            match.players["pilot"] = Runner(0, 1, "Pilot", "mochi-moth")
            for i in range(1, 10):
                match.players[f"bot-{i}"] = Runner(i-5, 0, "Scout", "horse")
            for step in range(10000):
                match.tick(100+step*TICK)
                if match.phase == "finished":
                    break
            self.assertEqual(match.phase, "finished")
            self.assertTrue(all(p.completed <= len(match.used) for p in match.players.values()))

    def test_no_timeout_elimination_and_protected_player(self):
        match = Match(phase="round", challenge="plaza", started=100, deadline=120)
        safe = Runner(0, 0, "Safe", "horse")
        missed = Runner(18, 18, "Missed", "dragon")
        match.players = {"safe": safe, "missed": missed}
        for tick in range(401):
            match.tick(100 + tick*TICK)
            self.assertEqual((match.monster.x, match.monster.z), (0, -18))
            self.assertTrue(missed.alive)
        self.assertEqual(match.phase, "chase")
        # A delayed server tick must not cause a remote elimination.
        match.tick(150)
        self.assertTrue(missed.alive)
        self.assertEqual(match.snapshot(150)["remaining"], 0)
        self.assertEqual(match.quarry, "missed")
        for i in range(400):
            match.tick(150+(i+1)*TICK)
            if match.strike:
                self.assertTrue(missed.alive)
                break
        self.assertGreater(match.strike, 0)
        for j in range(50):
            match.tick(150+(i+2+j)*TICK)
        self.assertFalse(missed.alive)
        self.assertTrue(safe.alive)
        self.assertEqual(match.phase, "finished")

    def test_hunt_across_stairs_and_tunnel(self):
        match = Match(phase="chase", started=100, deadline=100)
        match.players = {
            "loft": Runner(-11, -10, "Loft", "horse", floor=1),
            "tunnel": Runner(0, 0, "Tunnel", "dragon", floor=-1),
            "safe": Runner(0, -18, "Protected", "dragon", safe=True),
        }
        caught = set()
        for i in range(1200):
            match.tick(100+i*TICK)
            if match.strike:
                target = match.players[match.quarry]
                self.assertEqual(target.floor, match.monster_floor)
                self.assertLessEqual((target.x-match.monster.x)**2+(target.z-match.monster.z)**2, 1.18**2)
                caught.add(match.quarry)
            if match.phase == "finished":
                break
        self.assertEqual(caught, {"loft", "tunnel"})
        self.assertTrue(match.players["safe"].alive)
        self.assertEqual(match.phase, "finished")
