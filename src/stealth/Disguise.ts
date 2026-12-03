import { ZoneType } from '../world/Zones';

export enum DisguiseType { SUIT = 0, GUARD = 1, OFFICER = 2 }

export const DISGUISE_SLEEVE: Record<DisguiseType, number> = {
  [DisguiseType.SUIT]: 0x141518,
  [DisguiseType.GUARD]: 0x2f3a2a,
  [DisguiseType.OFFICER]: 0x3a3c42,
};

/**
 * Social-stealth state. A disguise grants access to zones; being fully detected while
 * disguised (or read by an Enforcer) burns it until a fresh uniform is taken.
 */
export class DisguiseSystem {
  current = DisguiseType.SUIT;
  compromised = false;
  changes = 0;
  /** HUD name of the agent's own clothes in this operation. */
  ownLabel = 'SUIT';

  wear(t: DisguiseType): void {
    this.current = t;
    this.compromised = false;
    this.changes++;
  }

  /** Is the player allowed to be in this zone as currently dressed? */
  allowed(zone: ZoneType): boolean {
    if (this.compromised) return zone === ZoneType.PUBLIC && this.current === DisguiseType.SUIT;
    if (this.current === DisguiseType.OFFICER) return true;
    if (this.current === DisguiseType.GUARD) return zone !== ZoneType.HOSTILE;
    return zone === ZoneType.PUBLIC;
  }

  get disguised(): boolean { return this.current !== DisguiseType.SUIT; }

  label(): [string, string] {
    if (this.compromised) return ['COMPROMISED', '#ff3b3b'];
    switch (this.current) {
      case DisguiseType.GUARD: return ['GUARD DISGUISE', '#ffc22a'];
      case DisguiseType.OFFICER: return ['OFFICER DISGUISE', '#9fc6d9'];
      default: return [this.ownLabel, '#e8e6df'];
    }
  }
}
