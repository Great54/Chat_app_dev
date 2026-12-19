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
