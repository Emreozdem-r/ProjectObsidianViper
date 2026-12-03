/**
 * Operation registry + campaign progress.
 * The world for one operation is built per page load, so switching operation stores the
 * choice in sessionStorage and reloads; unlocks and best ratings live in localStorage.
 */
export type MissionId = 1 | 2 | 3;

export interface MissionInfo {
  id: MissionId;
  code: string;
  title: string;
  place: string;
  brief: string;
  outfit: string;
}

export const MISSIONS: MissionInfo[] = [
  {
    id: 1, code: 'OPERATION I', title: 'OBSIDIAN VIPER', place: 'CLIFFSIDE FORTRESS · 02:40 HRS · STORM',
    brief: 'The Syndicate has brought a Quantum Mainframe online beneath its cliffside fortress. Your contact, cryptographer <b style="color:#9fc6d9">Vera Lune</b>, was taken during the handoff and is held somewhere inside the villa. Infiltrate the compound, extract the data, find Vera if you can, and get out in the Spy-Car before the coast road shuts down.',
    outfit: 'Black dinner suit',
  },
  {
    id: 2, code: 'OPERATION II', title: 'CORAL HARBOUR', place: 'MEDITERRANEAN PORT · 14:10 HRS · CLEAR SKY',
    brief: 'The Syndicate courier <b style="color:#ffcf7a">Silas Marrow</b> – the man who carried the mainframe keys – is having lunch at a café on the harbour plaza with two bodyguards. He will run the moment he makes you. Chase him across the rooftops and the construction site, knock him out (no corpses: we need what is in his head), and carry him to the speedboat at the north pier.',
    outfit: 'Short-sleeve linen shirt',
  },
  {
    id: 3, code: 'OPERATION III', title: 'WHITE SUMMIT', place: 'ALPINE OBSERVATORY · 06:20 HRS · DAWN SNOW',
    brief: 'Marrow talked. The Syndicate chairman, <b style="color:#bfe0ff">Corvin Hale</b>, runs everything from the Aurora Observatory on a snowbound summit. Ride the cable car up, cross the restricted ridge and take Hale down inside the observatory – alive if you can. <b style="color:#bfe0ff">Fresh snow betrays you</b>: walk or crouch and the powder keeps your secret, sprint or jump and you leave tracks the patrols will follow. Hale wired the station to his heartbeat. The moment he drops, <b style="color:#9fc6d9">Vera Lune</b> brings the Spy-Car in – destroy the interceptors on your tail and reach the extraction tunnel.',
    outfit: 'White arctic parka and gloves',
  },
];

const SEL = 'ov-mission';
const PROG = 'ov-progress';

const RANK = ['BLUNT INSTRUMENT', 'LICENSED TO KILL', 'DOUBLE-O'];

interface Progress { completed: MissionId[]; best: Partial<Record<MissionId, string>>; }

function load(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(PROG) ?? '') as Progress;
    if (p && Array.isArray(p.completed)) return { completed: p.completed, best: p.best ?? {} };
  } catch { /* first run */ }
  return { completed: [], best: {} };
}

export function currentMission(): MissionId {
  const v = Number(sessionStorage.getItem(SEL));
  return v === 2 || v === 3 ? v : 1;
}

export function missionInfo(id: MissionId): MissionInfo { return MISSIONS.find((m) => m.id === id)!; }

/** Each operation opens once the previous one has been completed. */
export function isUnlocked(id: MissionId): boolean {
  if (id === 1) return true;
  return load().completed.includes((id - 1) as MissionId);
}

export function bestRating(id: MissionId): string | null { return load().best[id] ?? null; }

/** 0 = BLUNT INSTRUMENT, 1 = LICENSED TO KILL, 2 = DOUBLE-O (−1 = never completed). */
export function ratingRank(r: string | null): number { return r ? RANK.indexOf(r.split(' · ')[0]) : -1; }


export function markComplete(id: MissionId, rating: string): void {
  const p = load();
  if (!p.completed.includes(id)) p.completed.push(id);
  const prev = p.best[id];
  if (!prev || RANK.indexOf(rating) > RANK.indexOf(prev)) p.best[id] = rating;
  try { localStorage.setItem(PROG, JSON.stringify(p)); } catch { /* storage disabled */ }
}

/** Switch operation: remember the choice, flag an auto-briefing, rebuild the world. */
export function launchMission(id: MissionId): void {
  try {
    sessionStorage.setItem(SEL, String(id));
    sessionStorage.setItem('ov-brief', '1');
  } catch { /* ignore */ }
  location.reload();
}

/** True once after `launchMission` reloads the page: skip the title and show the briefing. */
export function takeBriefFlag(): boolean {
  try {
    const f = sessionStorage.getItem('ov-brief');
    sessionStorage.removeItem('ov-brief');
    return !!f;
  } catch { return false; }
}
