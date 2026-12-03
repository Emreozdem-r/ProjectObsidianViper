export enum ZoneType { PUBLIC = 0, TRESPASS = 1, HOSTILE = 2 }

export interface Zone {
  name: string;
  type: ZoneType;
  x0: number; x1: number; z0: number; z1: number; y0: number; y1: number;
  indoors: boolean;
}

export const ZONE_LABEL: Record<ZoneType, string> = {
  [ZoneType.PUBLIC]: 'PUBLIC AREA',
  [ZoneType.TRESPASS]: 'TRESPASSING',
  [ZoneType.HOSTILE]: 'HOSTILE AREA',
};
export const ZONE_COLOR: Record<ZoneType, string> = {
  [ZoneType.PUBLIC]: '#9a988f',
  [ZoneType.TRESPASS]: '#ffc22a',
  [ZoneType.HOSTILE]: '#ff4a3a',
};

/** Ordered zone list – first match wins, so list specific rooms before broad yards. */
export class ZoneMap {
  constructor(public zones: Zone[]) {}

  at(x: number, y: number, z: number): Zone | null {
    for (const zn of this.zones) {
      if (x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1 && y >= zn.y0 && y <= zn.y1) return zn;
    }
    return null;
  }

  typeAt(x: number, y: number, z: number): ZoneType {
    return this.at(x, y, z)?.type ?? ZoneType.PUBLIC;
  }
}
