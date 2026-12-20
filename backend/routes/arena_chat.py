"""Ephemeral, match-owned feed. Only reports leave the match."""
from collections import defaultdict, deque
from datetime import datetime
import re
import time
import unicodedata

BAD = re.compile(r"\b(?:fuck\w*|shit\w*|bitch\w*|asshole\w*|cunt\w*|bastard\w*|madarchod|behenchod|chutiya)\b", re.I)


class ArenaChat:
    def __init__(self):
        self.events = deque(maxlen=80)
        self.serial = 0
        self.profiles = {}
        self.muted = defaultdict(set)
        self.recent = defaultdict(deque)
        self.reported = set()

    def post(self, text, uid=None, spectators=False):
        self.serial += 1
        self.events.append(dict(seq=self.serial, text=text, uid=uid, spectators=spectators,
                                at=int(time.time()*1000)))

    def visible(self, uid, player, cursor):
        return [event for event in self.events if event['seq'] > cursor
                and event['uid'] not in self.muted[uid]
                and (not event['spectators'] or not player.alive)]

    async def command(self, match, uid, raw, now, reports):
        player = match.players.get(uid)
        if not player or not player.connected or uid not in self.profiles or len(raw)>300:
            return
        action, _, value = raw.partition(':')
        if action in ('mute','unmute') and value != uid and value in self.profiles:
            if action == 'mute':
                self.muted[uid].add(value)
            else:
                self.muted[uid].discard(value)
            return
        if action == 'report':
            event = next((e for e in self.visible(uid,player,0) if str(e['seq']) == value),None)
            if not event or event['uid'] in (None,uid) or (uid,event['uid']) in self.reported:
                return
            if reports is None:
                return 'Reporting unavailable'
            try:
                await reports.insert_one(dict(reporterId=uid,reportedId=event['uid'],reason='Nightfall chat',
                    details=f"{match.id} #{value} {event['text']}",createdAt=datetime.utcnow(),status='open'))
            except Exception:
                return 'Report failed. Please retry.'
            self.reported.add((uid,event['uid']))
            return 'Report received'
        if action != 'chat':
            return
        normalized = unicodedata.normalize('NFKC',value)
        text = ' '.join(''.join(c for c in normalized if c=='\u200d' or not unicodedata.category(c).startswith('C')).split())
        if not text or len(text)>200 or text.startswith('/'):
            return 'Use public messages of 1–200 characters.'
        text = BAD.sub('•••',text)
        recent = self.recent[uid]
        while recent and now-recent[0][0]>=8:
            recent.popleft()
        if len(recent)>=4 or recent and (now-recent[-1][0]<.75 or any(t==text.casefold() for _,t in recent)):
            return 'Slow down or try a different message.'
        recent.append((now,text.casefold()))
        self.post(text,uid,not player.alive and match.phase!='finished')
