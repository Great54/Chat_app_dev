import countries from '../../backend/country-rooms.json';
import { Room, User } from '../types';


export const INITIAL_ROOMS: Room[] = [
  {
    id: 'room-world',
    roomName: 'World Vibez',
    roomCategory: 'Global & General',
    roomDescription: 'Meet people from around the world, share your culture, and make new friends.',
    roomBanner: '/rooms/philippines.png',
    currentUserCount: 0,
    maxCapacity: 36,
    tags: ['Trending', 'Global', 'Active Chat'],
  },
  {
    id: 'room-games',
    roomName: 'Games Hub',
    roomCategory: 'Gaming & High Stakes',
    roomDescription: 'Meet other players, challenge a friend to Card Duel or Dice, and join knockout tournaments.',
    roomBanner: '/rooms/birthday.png',
    currentUserCount: 0,
    maxCapacity: 36,
    tags: ['Mini Games', 'Tournaments', 'High Stakes'],
  },
  {
    id: 'room-bts',
    roomName: 'BTS Army',
    roomCategory: 'Music & K-Pop',
    roomDescription: 'Meet fellow ARMY, share your favorite BTS songs, and talk about comebacks and concert memories.',
    roomBanner: '/rooms/philippines.png',
    currentUserCount: 0,
    maxCapacity: 36,
    tags: ['K-Pop', 'Music', 'Borahae'],
  },
  {
    id: 'room-hp',
    roomName: 'Harry Potter Fans',
    roomCategory: 'Fandom & Lounge',
    roomDescription: 'Meet fellow Harry Potter fans, compare Hogwarts houses, and talk about your favorite books, films, and spells.',
    roomBanner: '/rooms/birthday.png',
    currentUserCount: 0,
    maxCapacity: 36,
    tags: ['Fantasy', 'Trivia', 'Hogwarts'],
  },
  ...countries.map(({ name, flag, bio, scene, landmark }) => ({
    id: 'room-' + name.toLowerCase(),
    roomName: name,
    roomCategory: 'Country',
    flag,
    landmark,
    roomDescription: bio,
    roomBackground: '/scenes/' + scene + '.jpg',
    currentUserCount: 0,
    maxCapacity: 36,
    tags: ['country', name, landmark],
  })),
];

export const INITIAL_USER: User = {
  id: '', email: '', username: '', displayName: '', photoUrl: '', bio: '',
  coins: 0, xp: 0, level: 0, vipTier: null, onlineStatus: false, createdAt: '',
};
