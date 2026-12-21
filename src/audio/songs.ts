import type { Song, ScaleName } from './sequencer';

const grooves = {
  break: ['K.h.S.hk..K.S.h.', 'K..hS.h.Kk.hS..h'],
  disco: ['K.o.S.h.K.o.S.hh', 'K.o.S.hkK.o.S.h.'],
  shuffle: ['K..hS..hK.hkS..h', 'K.h.S..k..h.S..h'],
  half: ['k...h..ks...h..h', 'k..h..h.s..kh...'],
};

// Eight bars of melody per tune, written as eighths. The second pass trades phrases
// with the keys, the middle eight strips the drums back, then the hook returns.
function score(bpm: number, bassRoot: number, scale: ScaleName, leadWave: OscillatorType,
  feel: keyof typeof grooves, changes: number[], hook: string[], bridge: string[]): Song {
  const lead: string[] = [], bass: string[] = [], arp: string[] = [], drums: string[] = [];
  const space = '. . . . . . . .';
  for (let i = 0; i < 32; i++) {
    const j = i % 8, middle = i >= 16 && i < 24, answer = i >= 8 && i < 16 && j % 2 === 1;
    const root = middle ? changes[8 + j % 4] : changes[j];
    const fifth = root + 4, oct = root + 7;
    const pickup = (middle ? changes[8 + (j + 1) % 4] : changes[(j + 1) % 8]) + 1;
    bass.push(middle && j < 4 || feel === 'half' ? `${root} - - . ${fifth} - . ${pickup}`
      : feel === 'shuffle' ? `${root} - . ${root+2} ${fifth} . ${oct} ${pickup}`
      : j % 2 ? `${root} . ${oct} ${root} - ${fifth} . ${pickup}`
      : `${root} - ${oct} . ${root} . ${fifth} ${oct}`);
    lead.push(middle ? bridge[j % 4] : answer ? space : hook[j]);
    arp.push(answer ? hook[j] : i < 4 || i === 31 ? space
      : middle && j < 4 ? `${root} - ${root+2} ${fifth} . ${oct} ${fifth} .`
      : j % 2 ? `. ${root+2} . ${fifth} . . ${root+2} .` : `. . . ${fifth} . ${root+2} . ${root}`);
    drums.push(i === 31 ? 'K.h.S..sK.......' : j === 7 ? 'K.h.S.hkK.ssS.so'
      : middle && j < 4 ? grooves.half[j%2] : grooves[feel][j%2]);
  }
  return { bpm, bassRoot, leadRoot: bassRoot + 24, leadWave, scale,
    swing: feel === 'shuffle' ? 0.28 : feel === 'break' ? 0.09 : 0,
    lead: {grid: 2, bars: lead}, bass: {grid: 2, bars: bass}, arp: {grid: 2, bars: arp}, drums };
}

const midway = score(132, 38, 'dorian', 'triangle', 'disco', [0,3,6,2,5,3,6,0, 2,6,3,4], [
  '. 4 7 - 9 . 8 7', '5 - . 3 . 5 7 .', '6 8 - 6 4 . 3 1', '2 - - . 4 . 2 .',
  '. 2 5 - 7 . 6 5', '3 . 5 7 - 8 7 .', '8 - 6 . 4 3 1 -', '0 - - . . -3 -1 0',
], ['4 - - 2 4 - 6 -','8 - - - . 6 3 .','5 - - 3 5 - 7 -','8 . 6 . 4 - . .']);

const ember = score(152,38,'phrygian','sawtooth','break',[0,1,0,6,5,3,1,0, 3,5,6,1],[
  '0 0 . 4 - 3 1 .','1 - 5 . 4 3 1 .','0 . 0 4 - 7 . 4','6 - - 3 . 1 3 .',
  '5 5 . 7 - 5 4 .','3 . 5 . 7 - 5 3','1 3 5 . 8 - 7 5','4 - 1 . 0 - . .',
],['3 - 5 7 - - . .','9 - - . 7 - 5 .','6 . 8 - 6 . 3 .','5 - 4 3 1 - . .']);

const dockside = score(116,41,'mixolydian','square','shuffle',[0,3,0,6,3,2,4,0, 5,3,6,4],[
  '. 2 4 . 5 4 . 2','3 . 5 - . 3 2 1','0 - . 2 . 4 5 7','6 - 3 . . 1 3 .',
  '5 . 3 5 7 - . 5','4 - 2 . 4 . 6 .','8 7 . 6 4 . 2 1','0 - . . -3 . -1 .',
],['5 - - . 2 3 5 .','7 . 5 - . 3 5 .','6 - . 3 1 - . .','4 6 8 . 6 - . .']);

const cloud = score(126,36,'lydian','sine','disco',[0,1,2,1,0,4,5,1, 2,5,0,1],[
  '7 - - 6 4 - . 2','3 - 5 . 8 - - .','9 - 6 4 - - 2 .','3 . 1 - - . 5 6',
  '7 - - 9 11 - 9 .','8 - 6 - 4 - . .','5 . 7 - 9 8 7 .','5 - - 3 1 - . .',
],['2 - - 4 . 6 - .','5 - - 7 . 9 - .','11 - - - 9 - 7 .','8 - 5 - 3 - . .']);

const summit = score(144,40,'minor','triangle','break',[0,5,2,6,0,3,5,4, 5,6,0,2],[
  '4 . 7 - 4 . 2 1','0 - 2 . 5 - . .','6 . 9 - 6 . 4 2','3 - 1 - . 3 4 6',
  '7 . 4 7 - 9 8 7','5 - 3 5 . 7 - .','9 - 7 5 - 2 . .','4 - - . 1 2 4 .',
],['2 - 5 - 7 - - .','3 - 6 - 8 - - .','9 8 7 - 4 - 2 .','6 - 4 - . . 2 .']);

const autumn = score(121,38,'major','triangle','shuffle',[0,2,3,4,5,2,3,0, 1,4,2,5],[
  '2 4 5 - . 4 2 .','-1 . 2 - 4 - . .','3 5 7 - . 5 3 .','1 - . 4 . 6 5 4',
  '5 - 2 . 0 2 5 .','4 . 6 - 9 - 6 .','7 . 5 3 - 1 2 .','0 - - . . 2 1 .',
],['1 . 3 - 5 - 3 .','4 . 6 - 8 - 6 .','9 - 6 . 4 . 2 .','5 - - 4 2 - . .']);

const mushroom = score(128,39,'dorian','square','shuffle',[0,6,3,0,2,3,6,0, 3,4,2,0],[
  '0 . 2 4 . 2 4 .','3 1 . -1 - . . .','3 . 5 7 . 5 3 .','2 - 0 . . -1 0 1',
  '2 . 4 6 . 4 6 .','7 5 . 3 - . 7 .','6 . 3 . 1 3 1 .','0 - . -3 . -1 0 .',
],['5 - 7 - . 3 5 .','6 - 8 - . 4 6 .','4 6 . 2 4 - . .','0 . 2 . 4 . 7 .']);

const rainbow = score(140,37,'major','sine','disco',[3,4,2,5,3,4,0,0, 5,4,3,2],[
  '. 5 7 9 - - 7 .','8 - 6 . 4 - 6 8','9 - - 6 4 . 2 .','5 - 7 - 9 - 7 .',
  '. 5 7 9 - - 10 .','11 - 8 . 6 4 6 .','7 - - - . 4 2 4','7 - - . . . 2 4',
],['9 - - 7 5 - . .','8 - - 6 4 - . .','7 - - 5 3 - . .','6 . 4 . 2 . 4 .']);

const plaza = score(124,41,'dorian','sawtooth','disco',[0,3,0,3,2,6,3,4, 6,2,0,3],[
  '. 0 2 . 4 - . 7','5 . 3 . . 5 7 5','4 . 2 . 0 - - .','3 5 . 7 - . 5 3',
  '. 2 4 . 6 - . 4','3 . 1 . . 3 6 8','7 - . 5 . 3 5 .','4 . 6 . 8 - . .',
],['6 - 3 . 1 - . .','4 - 2 . 6 - . .','7 - 4 . 2 - . .','3 5 7 . 5 - . .']);

// Thunderfoot Park: a low, stomping minor riff over a broken beat, opening out into big major-ish answers.
const jungle = score(112, 36, 'dorian', 'sawtooth', 'break', [0,0,3,6,0,5,3,4, 2,3,5,6], [
  '0 . 0 3 - 2 0 .','4 - . 3 2 . 0 -1','3 . 3 5 - 7 . 5','6 - 4 . 3 - 1 .',
  '0 . 0 4 - 7 4 .','9 - 8 . 7 - 5 .','3 5 . 7 9 - 7 5','4 - 2 . -1 - . .',
], ['2 - - 4 - - 6 .','7 - - 5 - 3 . .','5 - - 7 - - 9 .','8 - 6 - 4 - . -1']);

const lobby = score(101,36,'major','triangle','half',[3,2,1,0,3,2,1,4, 5,2,3,4],[
  '5 - . 7 . 5 3 .','4 - - . 2 . . .','3 . 5 - . 3 1 .','2 - . 0 - . . .',
  '5 - . 7 . 9 7 .','6 - - . 4 - 2 .','3 . 5 . 3 - 1 .','4 - - . . . 1 2',
],['2 - . . 5 - . .','4 - . . 2 - . .','3 - . . 5 - . .','6 - . . 4 - . .']);

const results = score(92,39,'mixolydian','sine','half',[0,6,3,0,5,6,3,0, 3,2,1,0],[
  '0 2 4 7 - - . .','6 - . 3 . 1 - .','3 - 5 7 - . 5 .','4 - - . . . 2 4',
  '5 - 7 9 - . 7 .','6 - - . 3 1 - .','5 . 3 - 1 . 2 .','0 - - - . . . .',
],['7 - . 5 . 3 - .','6 - . 4 . 2 - .','5 - . 3 . 1 - .','4 - . 2 0 - . .']);

export type MusicId = 'lobby' | 'results' | 'ember' | 'dockside' | 'cloud' | 'summit' | 'autumn' | 'mushroom' | 'rainbow' | 'plaza' | 'midway' | 'jungle';

export const SONGS: Record<MusicId, Song> = { lobby, results, ember, dockside, cloud, summit, autumn, mushroom, rainbow, plaza, midway, jungle };

/** Track name (from src/track) -> its tune. Unknown (dev) tracks get a default by index. */
const BY_TRACK_NAME: Record<string, MusicId> = {
  'Ember Peaks': 'ember',
  'Dockside Loop': 'dockside',
  'Cloud Garden': 'cloud',
  'Switchback Summit': 'summit',
  'Autumn Speedway': 'autumn',
  'Mushroom Valley': 'mushroom',
  'Rainbow Route': 'rainbow',
  'Palm Plaza': 'plaza',
  'Midnight Midway': 'midway',
  'Thunderfoot Park': 'jungle',
};
const RACE_TUNES: MusicId[] = ['ember', 'dockside', 'cloud', 'summit', 'autumn', 'mushroom', 'rainbow', 'plaza', 'midway', 'jungle'];

export function musicForTrack(name: string, index = 0): MusicId {
  return BY_TRACK_NAME[name] ?? RACE_TUNES[Math.abs(index) % RACE_TUNES.length];
}
