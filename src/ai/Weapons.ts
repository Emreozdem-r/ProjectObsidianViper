import type { GunKind, Outfit } from './Humanoid';

export type Role = 'rifleman' | 'smg' | 'heavy' | 'sniper' | 'officer' | 'courier' | 'bodyguard' | 'boss';

/** Enemy weapon profile. Spread is the cone half-angle in radians before modifiers. */
export interface WeaponProfile {
  name: string;
  gun: GunKind;
  delay: number;      // seconds between bursts
  burst: number;      // rounds per burst
  burstGap: number;   // seconds between rounds inside a burst
  pellets: number;
  spread: number;
  dmg: [number, number];
  range: number;      // effective range; spread grows past it
  settle: number;     // seconds of continuous sight to reach best accuracy
  windup: number;     // sniper laser time before the shot
  tracer: number;
  loud: number;       // gunshot loudness multiplier
}

export const WEAPONS: Record<string, WeaponProfile> = {
  rifle:   { name: 'Assault rifle', gun: 'rifle', delay: 1.1, burst: 3, burstGap: 0.11, pellets: 1, spread: 0.05, dmg: [6, 10], range: 45, settle: 2.2, windup: 0, tracer: 0xffa060, loud: 1 },
  smg:     { name: 'Suppressed SMG', gun: 'smg', delay: 0.9, burst: 5, burstGap: 0.07, pellets: 1, spread: 0.085, dmg: [3, 6], range: 25, settle: 1.6, windup: 0, tracer: 0xffd080, loud: 0.6 },
  shotgun: { name: 'Combat shotgun', gun: 'shotgun', delay: 1.5, burst: 1, burstGap: 0, pellets: 8, spread: 0.12, dmg: [3, 6], range: 14, settle: 1.0, windup: 0, tracer: 0xffb070, loud: 1.3 },
  sniper:  { name: 'Marksman rifle', gun: 'sniper', delay: 3.4, burst: 1, burstGap: 0, pellets: 1, spread: 0.018, dmg: [28, 38], range: 120, settle: 2.5, windup: 1.3, tracer: 0xff4040, loud: 1.6 },
  pistol:  { name: 'Service pistol', gun: 'pistol', delay: 0.85, burst: 2, burstGap: 0.25, pellets: 1, spread: 0.06, dmg: [6, 9], range: 30, settle: 1.8, windup: 0, tracer: 0xffc080, loud: 0.8 },
  jeepMG:  { name: 'Mounted MG', gun: 'rifle', delay: 1.2, burst: 6, burstGap: 0.08, pellets: 1, spread: 0.07, dmg: [3, 5], range: 55, settle: 2, windup: 0, tracer: 0xffa060, loud: 1.2 },
  turret:  { name: 'Turret', gun: 'rifle', delay: 1.7, burst: 4, burstGap: 0.12, pellets: 1, spread: 0.055, dmg: [5, 8], range: 70, settle: 2, windup: 0, tracer: 0xff8050, loud: 1.4 },
};

export interface RoleDef { outfit: Outfit; weapon: WeaponProfile; hp: number; helmet: boolean; stationary: boolean; label: string; }

export const ROLES: Record<Role, RoleDef> = {
  rifleman: { outfit: 'guard', weapon: WEAPONS.rifle, hp: 100, helmet: false, stationary: false, label: 'Rifleman' },
  smg:      { outfit: 'smg', weapon: WEAPONS.smg, hp: 85, helmet: false, stationary: false, label: 'Close-quarters' },
  heavy:    { outfit: 'heavy', weapon: WEAPONS.shotgun, hp: 170, helmet: true, stationary: false, label: 'Heavy' },
  sniper:   { outfit: 'sniper', weapon: WEAPONS.sniper, hp: 70, helmet: false, stationary: true, label: 'Marksman' },
  officer:  { outfit: 'officer', weapon: WEAPONS.pistol, hp: 100, helmet: false, stationary: false, label: 'Officer' },
  courier:  { outfit: 'civilian', weapon: WEAPONS.pistol, hp: 80, helmet: false, stationary: false, label: 'Courier' },
  boss:     { outfit: 'boss', weapon: { ...WEAPONS.pistol, name: 'Engraved pistol', delay: 1.1, dmg: [5, 8] }, hp: 150, helmet: false, stationary: false, label: 'Chairman' },
  bodyguard: { outfit: 'agent', weapon: { ...WEAPONS.pistol, name: 'Compact pistol', delay: 1.3, dmg: [4, 7], settle: 2.4 }, hp: 110, helmet: false, stationary: false, label: 'Bodyguard' },
};
