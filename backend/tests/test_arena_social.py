import math
import random
import unittest
from itertools import combinations
from unittest.mock import AsyncMock, patch

from backend.routes.shelter_run import Match, Runner, HOUSES, TICK


class CrowdTests(unittest.TestCase):
    def check_spacing(self, match):
        for a,b in combinations(match.players.values(),2):
            if abs(a.elevation-b.elevation)<1.65:
                self.assertGreaterEqual(math.hypot(a.x-b.x,a.z-b.z),a.radius+b.radius)

    def test_crowd(self):
        match = Match()
        for i in range(40):
            p = Runner(0,0,str(i),'dragon' if i%2 else 'princess')
            match.spawn(p)
            match.players[str(i)] = p
        self.check_spacing(match)
        rng = random.Random(9)
        for task in ('escape','key'):
            with patch.object(random,'choice',return_value=task):
                match.start_round(100)
            self.check_spacing(match)
            for i in range(100):
                for p in match.players.values():
                    p.dx,p.dz,p.last_input = rng.choice([-1,1]),rng.choice([-1,1]),100+i*TICK
                match.tick(100+i*TICK)
                self.check_spacing(match)

    def test_threshold(self):
        for x,z in HOUSES:
            m=Match(phase='round',deadline=200)
            m.players['idle']=Runner(x,z+4,'idle','dragon')
            for j in range(3):
                m.players[str(j)]=Runner(x,z+5.2+j*1.1,'p','dragon',dz=-1)
            for i in range(55):
                for p in m.players.values():
                    p.last_input=100+i*TICK
                m.tick(100+i*TICK)
                self.check_spacing(m)
            self.assertTrue(all(p.z<z+4 for uid,p in m.players.items() if uid!='idle'),m.players)


class ChatTests(unittest.IsolatedAsyncioTestCase):
    async def test_match_chat(self):
        m=Match(phase='round')
        reports=AsyncMock()
        for uid in 'abc':
            m.players[uid]=Runner(0,0,uid,'horse')
            m.chat.profiles[uid]={'name':uid}
        async def send(uid,text,t):
            return await m.chat.command(m,uid,text,t,reports)
        def feed(uid):
            return m.chat.visible(uid,m.players[uid],0)
        await send('outsider','chat:hello',1)
        await send('a','chat:/dm b test',1)
        self.assertFalse(feed('b'))
        await send('a','chat:shit 🌙',2)
        self.assertEqual(feed('b')[0]['text'],'••• 🌙')
        self.assertTrue(await send('a','chat:spam',2.1))
        await send('b','report:1',3)
        reports.insert_one.assert_awaited_once()
        await send('b','mute:a',4)
        self.assertFalse(feed('b'))
        m.players['a'].alive=m.players['c'].alive=False
        await send('b','unmute:a',5)
        await send('a','chat:secret',6)
        self.assertEqual(len(feed('b')),1)
        self.assertEqual(len(feed('c')),2)
        m.phase='finished'
        await send('a','chat:Good game!',9)
        self.assertEqual(feed('b')[-1]['text'],'Good game!')
        self.assertNotIn('chat',m.checkpoint(9))
