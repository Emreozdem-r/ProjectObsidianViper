/**
 * Minimalist diegetic spy HUD – pure DOM/CSS overlay. The HUD knows nothing about game
 * classes; the Game pushes plain data into it each frame.
 */
export interface ArcData { angle: number; level: number; } // angle rad relative to view, level 0..1
export interface VehicleHUD {
  speed: number; boost: number; health: number; combat: boolean;
  smokeCd: number; oilCd: number; missileCd: number; ammo: number; locks: number; view: string; companion: boolean;
}
export interface Marker { x: number; y: number; z: number; label: string; color?: string; }

const css = `
#hud{position:fixed;inset:0;pointer-events:none;font-family:'Segoe UI',Roboto,Helvetica,sans-serif;color:#e8e6df;user-select:none;z-index:5}
#hud *{box-sizing:border-box}
.h-cross{position:absolute;left:50%;top:50%;width:22px;height:22px;transform:translate(-50%,-50%)}
.h-cross i{position:absolute;background:rgba(255,255,255,.85);box-shadow:0 0 3px #000}
.h-cross i:nth-child(1){left:10px;top:0;width:2px;height:6px}.h-cross i:nth-child(2){left:10px;bottom:0;width:2px;height:6px}
.h-cross i:nth-child(3){top:10px;left:0;width:6px;height:2px}.h-cross i:nth-child(4){top:10px;right:0;width:6px;height:2px}
.h-cross.dot i{display:none}.h-cross.dot:after{content:'';position:absolute;left:9px;top:9px;width:4px;height:4px;border-radius:2px;background:#fff}
.h-hit{position:absolute;left:50%;top:50%;width:30px;height:30px;transform:translate(-50%,-50%) rotate(45deg);opacity:0;transition:opacity .15s}
.h-hit:before,.h-hit:after{content:'';position:absolute;background:#fff}.h-hit:before{left:14px;top:0;width:2px;height:30px}.h-hit:after{top:14px;left:0;height:2px;width:30px}
.h-hit.kill:before,.h-hit.kill:after{background:#ff3b3b}
#h-arcs{position:absolute;left:50%;top:50%;width:260px;height:260px;transform:translate(-50%,-50%)}
.h-obj{position:absolute;left:28px;top:24px;max-width:420px}
.h-obj .t{font-size:11px;letter-spacing:4px;color:#d9a441;margin-bottom:6px}
.h-obj .o{font-size:15px;margin:4px 0;padding-left:14px;position:relative;text-shadow:0 1px 3px #000}
.h-obj .o:before{content:'';position:absolute;left:0;top:7px;width:7px;height:7px;border:1px solid #d9a441}
.h-obj .o.done{color:#7b7a74;text-decoration:line-through}.h-obj .o.done:before{background:#d9a441}
.h-obj .o.opt{color:#9fc6d9}.h-obj .o.opt:before{border-color:#9fc6d9;border-radius:4px}
.h-zone{position:absolute;right:28px;top:24px;text-align:right}
.h-badge{display:inline-block;padding:5px 12px;font-size:12px;letter-spacing:3px;border:1px solid currentColor;background:rgba(0,0,0,.45)}
.h-zonebadge{margin-top:6px;font-size:11px;letter-spacing:3px}
.h-weap{position:absolute;right:28px;bottom:26px;text-align:right}
.h-weap .n{font-size:13px;letter-spacing:3px;color:#d9a441}.h-weap .a{font-size:34px;font-weight:300}
.h-weap .slots{margin-top:6px;font-size:11px;letter-spacing:2px;color:#888}.h-weap .slots b{color:#fff}
.h-hp{position:absolute;left:28px;bottom:30px;width:220px}
.h-hp .bar{height:4px;background:rgba(255,255,255,.15)}.h-hp .bar i{display:block;height:100%;background:#e8e6df;transition:width .2s}
.h-hp .lbl{font-size:10px;letter-spacing:3px;margin-bottom:5px;color:#aaa}
.h-prompt{position:absolute;left:50%;top:62%;transform:translateX(-50%);font-size:15px;letter-spacing:1px;text-shadow:0 1px 4px #000;text-align:center}
.h-prompt kbd{display:inline-block;border:1px solid #d9a441;color:#d9a441;padding:1px 7px;margin-right:6px;font-family:inherit;font-size:13px}
.h-prog{position:absolute;left:50%;top:67%;width:240px;height:3px;transform:translateX(-50%);background:rgba(255,255,255,.2);display:none}
.h-prog i{display:block;height:100%;background:#d9a441}
.h-toast{position:absolute;left:50%;top:18%;transform:translateX(-50%);text-align:center}
.h-toast div{font-size:15px;margin:4px;padding:6px 16px;background:rgba(0,0,0,.55);border-left:2px solid #d9a441;animation:hfade 4s forwards}
@keyframes hfade{0%{opacity:0;transform:translateY(-6px)}8%{opacity:1;transform:none}80%{opacity:1}100%{opacity:0}}
.h-dmg{position:absolute;inset:0;box-shadow:inset 0 0 160px rgba(200,0,0,.0);transition:box-shadow .4s}
.h-hack{position:absolute;left:50%;top:26%;transform:translateX(-50%);width:420px;display:none;text-align:center}
.h-hack .bar{height:8px;border:1px solid #20e0ff;margin-top:6px}.h-hack .bar i{display:block;height:100%;background:linear-gradient(90deg,#0aa,#20e0ff)}
.h-hack .l{font-size:12px;letter-spacing:4px;color:#20e0ff}
.h-veh{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);width:520px;display:none}
.h-veh .spd{text-align:center;font-size:48px;font-weight:200;line-height:1}.h-veh .spd small{font-size:12px;letter-spacing:3px;color:#999;margin-left:6px}
.h-veh .row{display:flex;gap:10px;margin-top:10px}
.h-veh .cell{flex:1;font-size:10px;letter-spacing:2px;color:#aaa}
.h-veh .cell .bar{height:4px;background:rgba(255,255,255,.15);margin-top:4px}.h-veh .cell .bar i{display:block;height:100%}
.h-veh .mode{text-align:center;font-size:11px;letter-spacing:4px;margin-top:8px}
.h-mk{position:absolute;transform:translate(-50%,-100%);text-align:center;font-size:11px;letter-spacing:2px;text-shadow:0 1px 3px #000;white-space:nowrap}
.h-mk:after{content:'';display:block;margin:3px auto 0;width:8px;height:8px;border:2px solid currentColor;transform:rotate(45deg)}
.h-lock{position:absolute;width:44px;height:44px;border:2px solid #ff3b3b;transform:translate(-50%,-50%) rotate(45deg)}
.h-flash{position:absolute;inset:0;background:#fff;opacity:0;transition:opacity .6s}
.h-vign{position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.55) 100%)}
.h-alarm{position:absolute;top:0;left:0;right:0;height:3px;background:#ff2a2a;display:none;animation:hblink 1s infinite}
@keyframes hblink{50%{opacity:.2}}
.h-companion{position:absolute;left:28px;bottom:70px;font-size:11px;letter-spacing:2px;color:#9fc6d9;display:none}
.h-fps{position:absolute;right:6px;bottom:4px;font-size:10px;color:#666}
`;

export class HUD {
  private root: HTMLDivElement;
  private el: Record<string, HTMLElement> = {};
  private arcs: SVGSVGElement;
  private markersEl: HTMLDivElement;
  private locksEl: HTMLDivElement;
  private lastObjectives = '';
  private lastPrompt = '';

  constructor() {
    const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);
    this.root = document.createElement('div'); this.root.id = 'hud';
    this.root.innerHTML = `
      <div class="h-vign"></div>
      <div class="h-dmg" data-k="dmg"></div>
      <div class="h-flash" data-k="flash"></div>
      <div class="h-alarm" data-k="alarm"></div>
      <div data-k="markers"></div>
      <div data-k="locks"></div>
      <svg id="h-arcs" viewBox="-130 -130 260 260"></svg>
      <div class="h-cross" data-k="cross"><i></i><i></i><i></i><i></i></div>
      <div class="h-hit" data-k="hit"></div>
      <div class="h-obj" data-k="obj"></div>
      <div class="h-zone"><div class="h-badge" data-k="disg">SUIT</div><div class="h-zonebadge" data-k="zone"></div></div>
      <div class="h-weap" data-k="weap"><div class="n" data-k="wname"></div><div class="a" data-k="wammo"></div><div class="slots" data-k="wslots"></div></div>
      <div class="h-hp" data-k="hp"><div class="lbl">VITALS</div><div class="bar"><i data-k="hpbar"></i></div></div>
      <div class="h-companion" data-k="comp"></div>
      <div class="h-prompt" data-k="prompt"></div>
      <div class="h-prog" data-k="prog"><i data-k="progbar"></i></div>
      <div class="h-toast" data-k="toast"></div>
      <div class="h-hack" data-k="hack"><div class="l" data-k="hacklbl">UPLINK</div><div class="bar"><i data-k="hackbar"></i></div></div>
      <div class="h-veh" data-k="veh">
        <div class="spd"><span data-k="spd">0</span><small>KM/H</small></div>
        <div class="row">
          <div class="cell">HULL<div class="bar"><i data-k="vhp" style="background:#e8e6df"></i></div></div>
          <div class="cell">AFTERBURNER [SHIFT]<div class="bar"><i data-k="vboost" style="background:#3aa8ff"></i></div></div>
          <div class="cell">SMOKE [Q]<div class="bar"><i data-k="vsmoke" style="background:#bbb"></i></div></div>
          <div class="cell">OIL/EMP [E]<div class="bar"><i data-k="voil" style="background:#d9a441"></i></div></div>
          <div class="cell">MISSILES [R]<div class="bar"><i data-k="vmis" style="background:#ff4a3a"></i></div></div>
        </div>
        <div class="mode" data-k="vmode"></div>
      </div>
      <div class="h-fps" data-k="fps"></div>`;
    document.body.appendChild(this.root);
    this.root.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => { this.el[e.dataset.k!] = e; });
    this.arcs = this.root.querySelector('#h-arcs') as SVGSVGElement;
    this.markersEl = this.el.markers as HTMLDivElement;
    this.locksEl = this.el.locks as HTMLDivElement;
  }

  setVisible(v: boolean): void { this.root.style.display = v ? '' : 'none'; }

  toast(msg: string): void {
    const d = document.createElement('div'); d.textContent = msg;
    this.el.toast.appendChild(d);
    setTimeout(() => d.remove(), 4000);
    while (this.el.toast.children.length > 4) this.el.toast.firstChild!.remove();
  }

  flashDamage(): void {
    const e = this.el.dmg;
    e.style.transition = 'none'; e.style.boxShadow = 'inset 0 0 160px rgba(200,0,0,.75)';
    requestAnimationFrame(() => { e.style.transition = 'box-shadow .6s'; e.style.boxShadow = 'inset 0 0 160px rgba(200,0,0,0)'; });
  }

  flashWhite(strength = 0.6): void {
    const e = this.el.flash;
    e.style.transition = 'none'; e.style.opacity = String(strength);
    requestAnimationFrame(() => { e.style.transition = 'opacity .8s'; e.style.opacity = '0'; });
  }

  hitMarker(kill: boolean): void {
    const e = this.el.hit;
    e.classList.toggle('kill', kill);
    e.style.transition = 'none'; e.style.opacity = '1';
    requestAnimationFrame(() => { e.style.transition = 'opacity .35s'; e.style.opacity = '0'; });
  }

  setCrosshair(mode: 'cross' | 'dot' | 'none'): void {
    const c = this.el.cross;
    c.style.display = mode === 'none' ? 'none' : '';
    c.classList.toggle('dot', mode === 'dot');
  }

  setObjectives(list: { text: string; done: boolean; optional?: boolean }[]): void {
    const key = JSON.stringify(list);
    if (key === this.lastObjectives) return;
    this.lastObjectives = key;
    this.el.obj.innerHTML = '<div class="t">OBJECTIVES</div>' + list.map((o) =>
      `<div class="o ${o.done ? 'done' : ''} ${o.optional ? 'opt' : ''}">${o.text}</div>`).join('');
  }

  setDisguise(label: string, color: string): void {
    const e = this.el.disg;
    if (e.textContent !== label) e.textContent = label;
    e.style.color = color;
  }

  setZone(label: string, color: string): void {
    const e = this.el.zone;
    if (e.textContent !== label) e.textContent = label;
    e.style.color = color;
  }

  private lastSlots = '';
  setWeapon(name: string, ammo: string, slot: number, visible: boolean, extra: string | null = null): void {
    this.el.weap.style.display = visible ? '' : 'none';
    if (this.el.wname.textContent !== name) this.el.wname.textContent = name;
    if (this.el.wammo.textContent !== ammo) this.el.wammo.textContent = ammo;
    const names = ['PPK', 'TRANQ', 'COIN/EMP', 'HANDS'];
    if (extra) names.push(extra);
    const html = names.map((n, i) => (i === slot ? `<b>${i + 1} ${n}</b>` : `${i + 1} ${n}`)).join(' · ');
    if (html !== this.lastSlots) { this.lastSlots = html; this.el.wslots.innerHTML = html; }
  }

  private scopeEl: HTMLDivElement | null = null;
  /** Full-screen marksman scope (reticle + black surround). */
  setScope(on: boolean): void {
    if (!this.scopeEl) {
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:4;display:none;' +
        'background:radial-gradient(circle at 50% 50%,rgba(0,0,0,0) 0,rgba(0,0,0,0) 37vmin,#000 37.6vmin)';
      d.innerHTML = '<svg viewBox="-100 -100 200 200" style="position:absolute;left:50%;top:50%;width:75vmin;height:75vmin;transform:translate(-50%,-50%)">' +
        '<g stroke="#000" stroke-width="0.6" fill="none"><line x1="-100" y1="0" x2="-4" y2="0"/><line x1="4" y1="0" x2="100" y2="0"/>' +
        '<line x1="0" y1="4" x2="0" y2="100"/><line x1="0" y1="-100" x2="0" y2="-4"/>' +
        '<line x1="-100" y1="0" x2="-40" y2="0" stroke-width="2.4"/><line x1="40" y1="0" x2="100" y2="0" stroke-width="2.4"/><line x1="0" y1="40" x2="0" y2="100" stroke-width="2.4"/>' +
        '<line x1="-3" y1="12" x2="3" y2="12"/><line x1="-2" y1="22" x2="2" y2="22"/><line x1="-3" y1="32" x2="3" y2="32"/></g>' +
        '<circle r="0.9" fill="#ff2a1a"/></svg>';
      document.body.appendChild(d);
      this.scopeEl = d;
    }
    const want = on ? 'block' : 'none';
    if (this.scopeEl.style.display !== want) this.scopeEl.style.display = want;
  }

  private cpEl: HTMLDivElement | null = null;
  private cpTimer = 0;
  /** "CHECKPOINT REACHED" banner. */
  checkpoint(name: string): void {
    if (!this.cpEl) {
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;left:50%;top:30%;transform:translateX(-50%);z-index:6;pointer-events:none;text-align:center;' +
        "font-family:'Segoe UI',Roboto,sans-serif;color:#e8e6df;letter-spacing:6px;transition:opacity .6s;opacity:0;text-shadow:0 0 12px #000";
      document.body.appendChild(d);
      this.cpEl = d;
    }
    this.cpEl.innerHTML = `<div style="font-size:12px;color:#d9a441">CHECKPOINT REACHED</div><div style="font-size:20px;font-weight:300;margin-top:4px">${name.toUpperCase()}</div>`;
    this.cpEl.style.opacity = '1';
    clearTimeout(this.cpTimer);
    this.cpTimer = window.setTimeout(() => { if (this.cpEl) this.cpEl.style.opacity = '0'; }, 3200);
  }

  setHealth(f: number, visible: boolean): void {
    this.el.hp.style.display = visible ? '' : 'none';
    (this.el.hpbar as HTMLElement).style.width = `${Math.max(0, Math.min(1, f)) * 100}%`;
    (this.el.hpbar as HTMLElement).style.background = f < 0.35 ? '#ff3b3b' : '#e8e6df';
  }

  setPrompt(html: string): void {
    if (html === this.lastPrompt) return;
    this.lastPrompt = html;
    this.el.prompt.innerHTML = html;
  }

  setProgress(f: number | null): void {
    const p = this.el.prog;
    if (f === null) { p.style.display = 'none'; return; }
    p.style.display = 'block';
    (this.el.progbar as HTMLElement).style.width = `${f * 100}%`;
  }

  setHack(f: number | null, label = ''): void {
    const h = this.el.hack;
    if (f === null) { h.style.display = 'none'; return; }
    h.style.display = 'block';
    this.el.hacklbl.textContent = label;
    (this.el.hackbar as HTMLElement).style.width = `${f * 100}%`;
  }

  setAlarm(on: boolean): void { this.el.alarm.style.display = on ? 'block' : 'none'; }

  setCompanion(text: string | null): void {
    const e = this.el.comp;
    e.style.display = text ? 'block' : 'none';
    if (text && e.textContent !== text) e.textContent = text;
  }

  setFps(n: number): void { this.el.fps.textContent = `${n} FPS`; }

  /** Directional suspicion arcs around the crosshair. */
  setArcs(arcs: ArcData[]): void {
    let html = '';
    for (const a of arcs) {
      if (a.level < 0.02) continue;
      const r = 110;
      const span = 0.35;
      const a0 = a.angle - span / 2, a1 = a.angle + span / 2;
      // screen: angle 0 = up, positive = right
      const x0 = Math.sin(a0) * r, y0 = -Math.cos(a0) * r, x1 = Math.sin(a1) * r, y1 = -Math.cos(a1) * r;
      const col = a.level >= 1 ? '#ff2a2a' : a.level > 0.5 ? '#ffc22a' : '#ffffff';
      const op = 0.35 + Math.min(1, a.level) * 0.65;
      // background track + fill proportional to level
      html += `<path d="M${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1}" stroke="rgba(255,255,255,.18)" stroke-width="7" fill="none"/>`;
      const af = a0 + span * Math.min(1, a.level);
      const xf = Math.sin(af) * r, yf = -Math.cos(af) * r;
      html += `<path d="M${x0},${y0} A${r},${r} 0 0 1 ${xf},${yf}" stroke="${col}" stroke-opacity="${op}" stroke-width="7" fill="none"/>`;
    }
    this.arcs.innerHTML = html;
  }

  setMarkers(list: { sx: number; sy: number; label: string; color: string }[]): void {
    let html = '';
    for (const m of list) html += `<div class="h-mk" style="left:${m.sx}px;top:${m.sy}px;color:${m.color}">${m.label}</div>`;
    this.markersEl.innerHTML = html;
  }

  setLocks(list: { sx: number; sy: number }[]): void {
    let html = '';
    for (const m of list) html += `<div class="h-lock" style="left:${m.sx}px;top:${m.sy}px"></div>`;
    this.locksEl.innerHTML = html;
  }

  setVehicle(v: VehicleHUD | null): void {
    const e = this.el.veh;
    if (!v) { e.style.display = 'none'; return; }
    e.style.display = 'block';
    this.el.spd.textContent = String(Math.round(v.speed));
    const w = (k: string, f: number) => { (this.el[k] as HTMLElement).style.width = `${Math.max(0, Math.min(1, f)) * 100}%`; };
    w('vhp', v.health); w('vboost', v.boost); w('vsmoke', 1 - v.smokeCd); w('voil', 1 - v.oilCd); w('vmis', 1 - v.missileCd);
    this.el.vmode.innerHTML = (v.combat
      ? `<span style="color:#ff4a3a">COMBAT MODE</span> · CANNONS ${v.ammo} · LOCKS ${v.locks}`
      : `<span style="color:#888">CRUISE</span> · [TAB]/[RMB] COMBAT MODE`) + ` · VIEW [V] ${v.view}` + (v.companion ? ' · <span style="color:#9fc6d9">VERA LUNE ON BOARD</span>' : '');
  }
}
