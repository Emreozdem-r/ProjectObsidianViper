import { MISSIONS, bestRating, currentMission, isUnlocked, launchMission, missionInfo, ratingRank, type MissionId } from '../engine/Missions';

/** Title (operation select) / briefing / pause / debrief / game-over screens. */
const css = `
#menu{position:fixed;inset:0;z-index:10;display:flex;align-items:center;justify-content:center;font-family:'Segoe UI',Roboto,Helvetica,sans-serif;color:#e8e6df;
 background:radial-gradient(ellipse at 70% 30%,rgba(40,60,110,.35),rgba(0,0,0,.92) 70%),rgba(0,0,0,.6);overflow:auto}
#menu.day{background:radial-gradient(ellipse at 70% 25%,rgba(80,150,210,.35),rgba(0,0,0,.88) 72%),rgba(0,0,0,.5)}
#menu.dawn{background:radial-gradient(ellipse at 70% 30%,rgba(240,170,160,.28),rgba(10,14,30,.9) 72%),rgba(0,0,0,.5)}
#menu.hidden{display:none}
#menu .card{width:min(900px,92vw);padding:40px 48px;border-left:2px solid #d9a441;background:rgba(5,6,10,.8);backdrop-filter:blur(4px);margin:auto}
#menu h1{margin:0;font-weight:200;font-size:54px;letter-spacing:10px}
#menu h1 b{font-weight:700;color:#d9a441}
#menu h2{margin:0;font-weight:300;font-size:36px;letter-spacing:8px}
#menu .sub{letter-spacing:6px;font-size:12px;color:#9a988f;margin:6px 0 26px}
#menu p{line-height:1.6;color:#c9c6bc;font-size:14px;max-width:680px}
#menu button{pointer-events:auto;background:transparent;color:#e8e6df;border:1px solid #d9a441;padding:12px 28px;font-size:13px;letter-spacing:4px;margin:18px 12px 0 0;cursor:pointer;font-family:inherit}
#menu button:hover{background:#d9a441;color:#000}
#menu .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4px 26px;font-size:12px;margin-top:20px;color:#bbb}
#menu .grid h4{margin:10px 0 4px;color:#d9a441;letter-spacing:3px;font-size:11px;font-weight:600}
#menu kbd{display:inline-block;min-width:22px;text-align:center;border:1px solid #555;padding:0 5px;margin-right:6px;color:#fff;font-family:inherit;font-size:11px}
#menu .opts{display:flex;gap:30px;margin-top:22px;font-size:12px;letter-spacing:2px;color:#aaa;align-items:center;flex-wrap:wrap}
#menu input[type=range]{width:140px;vertical-align:middle;accent-color:#d9a441}
#menu .stats{display:grid;grid-template-columns:1fr 1fr;gap:6px 30px;margin-top:16px;font-size:14px}
#menu .stats span{color:#9a988f}
#menu .rating{font-size:30px;letter-spacing:8px;color:#d9a441;margin-top:18px;font-weight:300}
#menu .ops{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:18px;margin-top:8px}
#menu .op{position:relative;text-align:left;margin:0;padding:0;border:1px solid #3a3a3a;cursor:pointer;background:#0b0c10;overflow:hidden;letter-spacing:0;color:#e8e6df}
#menu .op:hover{border-color:#d9a441;background:#0b0c10;color:#e8e6df}
#menu .op .art{height:120px;position:relative}
#menu .op .art.night{background:linear-gradient(180deg,#05070d 0%,#101a2e 55%,#1b2232 56%,#0a0d14 100%)}
#menu .op .art.night:after{content:'';position:absolute;left:12%;bottom:42%;width:38%;height:28%;background:#07090e;clip-path:polygon(0 100%,8% 40%,20% 40%,20% 0,34% 0,34% 40%,70% 40%,70% 20%,82% 20%,82% 40%,100% 40%,100% 100%)}
#menu .op .art.night:before{content:'';position:absolute;right:16%;top:16%;width:18px;height:18px;border-radius:50%;background:#d7e2ff;box-shadow:0 0 22px #9fb6ff}
#menu .op .art.day{background:linear-gradient(180deg,#2f72c2 0%,#8cc0e8 52%,#1d8fb0 53%,#0f5f86 100%)}
#menu .op .art.day:before{content:'';position:absolute;left:20%;top:14%;width:26px;height:26px;border-radius:50%;background:#fff6d8;box-shadow:0 0 30px #fff0b0}
#menu .op .art.day:after{content:'';position:absolute;right:10%;bottom:47%;width:55%;height:40%;border-right:3px solid #f0b21c;border-top:3px solid #f0b21c;clip-path:inset(0 0 0 0)}
#menu .op .art.snow{background:linear-gradient(180deg,#22336a 0%,#8e8fc2 40%,#f4bba6 52%,#dfe5f0 53%,#f4f7fb 100%)}
#menu .op .art.snow:before{content:'';position:absolute;left:8%;bottom:47%;width:84%;height:42%;background:#e9eef6;clip-path:polygon(0 100%,18% 30%,30% 60%,46% 0,62% 55%,74% 25%,100% 100%);opacity:.95}
#menu .op .art.snow:after{content:'';position:absolute;right:22%;bottom:30%;width:40px;height:22px;border-radius:40px 40px 0 0;background:#c9d0d8;box-shadow:0 0 0 3px #e4e7eb}
#menu .op .body{padding:14px 16px 16px}
#menu .dossier{margin-top:26px;border-top:1px solid #3a3a3a;padding-top:18px;position:relative}
#menu .dossier .head{font-size:10px;letter-spacing:4px;color:#9a988f;line-height:1.9}
#menu .dossier .head b{color:#e8e6df;font-weight:500}
#menu .dossier h3{margin:14px 0 6px;font-weight:300;letter-spacing:6px;font-size:22px;color:#d9a441}
#menu .dossier .ops3{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0 4px}
#menu .dossier .ops3 div{border:1px solid #2c2c2c;padding:8px 10px;font-size:10px;letter-spacing:3px;color:#8c8a82}
#menu .dossier .ops3 div b{display:block;color:#e8e6df;font-weight:400;font-size:12px;margin-top:3px;letter-spacing:2px}
#menu .dossier .letter{font-family:'Courier New',Consolas,monospace;font-size:14px;line-height:1.7;color:#d8d4c8;white-space:pre-wrap;min-height:150px;margin-top:10px}
#menu .stamp{position:absolute;right:10px;top:4px;transform:rotate(-12deg);border:3px solid #c8392f;color:#c8392f;padding:6px 14px;font-size:20px;letter-spacing:6px;font-weight:700;opacity:0;transition:opacity .4s}
#menu .stamp.on{opacity:.85}
#menu .op .code{font-size:10px;letter-spacing:4px;color:#d9a441}
#menu .op .t{font-size:20px;letter-spacing:4px;margin:4px 0 2px;font-weight:300}
#menu .op .pl{font-size:10px;letter-spacing:2px;color:#8c8a82}
#menu .op .best{font-size:11px;letter-spacing:3px;color:#9fe0b0;margin-top:10px;min-height:14px}
#menu .op.locked{cursor:not-allowed;opacity:.55;filter:grayscale(.9)}
#menu .op.locked:hover{border-color:#3a3a3a}
#menu .op .lock{position:absolute;inset:0 0 auto 0;height:120px;display:flex;align-items:center;justify-content:center;font-size:12px;letter-spacing:5px;background:rgba(0,0,0,.55)}
#menu .outfit{font-size:12px;letter-spacing:3px;color:#9a988f;margin-top:4px}
#menu .outfit b{color:#e8e6df;font-weight:500}
`;

function controls(id: MissionId): string {
  const car = id === 1 || id === 3;
  return `
<div class="grid">
 <div><h4>ON FOOT</h4>
  <kbd>WASD</kbd>Move<br><kbd>Shift</kbd>Sprint (loud)<br><kbd>C</kbd>Crouch (quiet, low profile)<br><kbd>Space</kbd>Jump<br>
  <kbd>LMB</kbd>Fire / throw / punch<br><kbd>RMB</kbd>Aim down sights · EMP (slot 3)<br><kbd>Q / E</kbd>Lean left / right<br><kbd>R</kbd>Reload<br><kbd>1-4</kbd>PPK · Tranq · Coin/EMP · Hands<br><kbd>5</kbd>Scavenged gun</div>
 <div><h4>STEALTH</h4>
  <kbd>F</kbd>Takedown / interact / pick up gun${car ? ' / enter car' : ''}<br><kbd>Hold F</kbd>Take disguise${car ? ' · free hostage' : ''}<br><kbd>G</kbd>${car ? 'Drag / drop / hide body' : 'Drag body · shoulder-carry the courier'}<br>
  <kbd>T</kbd>Raise wrist – dive-watch sonar<br>${car ? '<kbd>B</kbd>Watch: summon Spy-Car (autopilot)<br><kbd>H</kbd>Vera: follow / hold<br>' : ''}<kbd>M</kbd>Music on / off<br><kbd>Esc</kbd>Pause
  ${id === 3 ? '<h4>FRESH SNOW</h4>Walking and crouching leave no tracks.<br>Sprinting and jumping do – patrols follow them.' : ''}</div>
 ${car ? `<div><h4>SPY-CAR</h4>
  <kbd>W/S</kbd>Throttle / brake-reverse<br><kbd>A/D</kbd>Steer<br><kbd>Space</kbd>Handbrake drift<br><kbd>Shift</kbd>Jet afterburner<br>
  <kbd>Q</kbd>Smoke screen<br><kbd>E</kbd>Oil slick / EMP mine<br><kbd>Tab/RMB</kbd>Combat mode<br><kbd>LMB</kbd>Autocannons · <kbd>R</kbd>Missiles<br><kbd>V</kbd>Chase / hood view</div>`
    : `<div><h4>THE CHASE</h4>
  The courier bolts when you get close or draw attention.<br>Follow him over the rooftops – jump the alleys.<br>
  He never runs far ahead, but he never waits either.<br>Knock him out: takedown <kbd>F</kbd> or tranq dart.<br>
  <kbd>G</kbd>Lift him onto your shoulder – slow, no sprint,<br>no jumping, no weapons. Get him to the speedboat.</div>`}
</div>`;
}

export interface MenuSettings { sensitivity: number; volume: number; invertY: boolean; rain: boolean; bloom: boolean; }

export class Menu {
  private root: HTMLDivElement;
  private readonly mission = currentMission();
  onStart: (() => void) | null = null;
  onResume: (() => void) | null = null;
  onRestart: (() => void) | null = null;
  onCheckpoint: (() => void) | null = null;
  /** Leave the current operation for the operation-select screen. */
  onOperations: (() => void) | null = null;

  constructor(private settings: MenuSettings, private onSettings: () => void) {
    const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);
    this.root = document.createElement('div'); this.root.id = 'menu';
    if (this.mission === 2) this.root.classList.add('day');
    if (this.mission === 3) this.root.classList.add('dawn');
    document.body.appendChild(this.root);
  }

  private optsHTML(): string {
    return `<div class="opts">
      <label>MOUSE SENSITIVITY <input type="range" min="0.2" max="3" step="0.05" value="${this.settings.sensitivity}" data-o="sens"></label>
      <label>VOLUME <input type="range" min="0" max="1" step="0.05" value="${this.settings.volume}" data-o="vol"></label>
      <label><input type="checkbox" data-o="inv" ${this.settings.invertY ? 'checked' : ''}> INVERT Y</label>
      ${this.mission === 1 ? `<label><input type="checkbox" data-o="rain" ${this.settings.rain ? 'checked' : ''}> RAIN PARTICLES (costly)</label>` : ''}
      <label><input type="checkbox" data-o="bloom" ${this.settings.bloom ? 'checked' : ''}> GLOW / BLOOM</label>
    </div>`;
  }

  private bind(): void {
    this.root.querySelectorAll<HTMLInputElement>('[data-o]').forEach((inp) => {
      inp.addEventListener('input', () => {
        if (inp.dataset.o === 'sens') this.settings.sensitivity = parseFloat(inp.value);
        if (inp.dataset.o === 'vol') this.settings.volume = parseFloat(inp.value);
        if (inp.dataset.o === 'inv') this.settings.invertY = inp.checked;
        if (inp.dataset.o === 'rain') this.settings.rain = inp.checked;
        if (inp.dataset.o === 'bloom') this.settings.bloom = inp.checked;
        this.onSettings();
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('button[data-a]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const a = b.dataset.a;
        if (a === 'start') this.onStart?.();
        if (a === 'resume') this.onResume?.();
        if (a === 'restart') this.onRestart?.();
        if (a === 'checkpoint') this.onCheckpoint?.();
        if (a === 'ops') this.onOperations?.();
        if (a === 'title') this.showTitle();
        if (a === 'op') {
          const id = Number(b.dataset.id) as MissionId;
          if (!isUnlocked(id)) return;
          if (id === this.mission) this.showBrief();
          else launchMission(id);
        }
        if (a === 'next') launchMission(Number(b.dataset.id) as MissionId);
      });
    });
  }

  hide(): void { this.root.classList.add('hidden'); }

  /** Title screen: operation select. Operations unlock one after another. */
  showTitle(): void {
    this.root.classList.remove('hidden');
    const cards = MISSIONS.map((m) => {
      const open = isUnlocked(m.id);
      const best = bestRating(m.id);
      return `<button class="op ${open ? '' : 'locked'}" data-a="op" data-id="${m.id}">
        <div class="art ${m.id === 3 ? 'snow' : m.id === 2 ? 'day' : 'night'}"></div>
        ${open ? '' : `<div class="lock">🔒 COMPLETE ${missionInfo((m.id - 1) as MissionId).title}</div>`}
        <div class="body"><div class="code">${m.code}</div><div class="t">${m.title}</div><div class="pl">${m.place}</div>
        <div class="best">${best ? `★ ${best}` : open ? 'NOT YET COMPLETED' : ''}</div></div>
      </button>`;
    }).join('');
    this.root.innerHTML = `<div class="card">
      <h1>PROJECT: <b>OBSIDIAN VIPER</b></h1>
      <div class="sub">A NEO-NOIR ESPIONAGE CAMPAIGN · SELECT OPERATION</div>
      <div class="ops">${cards}</div>
      ${this.optsHTML()}
    </div>`;
    this.bind();
  }

  /** Briefing for the operation this page has built. */
  showBrief(): void {
    const m = missionInfo(this.mission);
    this.root.classList.remove('hidden');
    this.root.innerHTML = `<div class="card">
      <div class="sub" style="margin:0 0 6px;color:#d9a441">${m.code} · BRIEFING</div>
      <h1>${m.title.split(' ')[0]} <b>${m.title.split(' ').slice(1).join(' ')}</b></h1>
      <div class="sub">${m.place}</div>
      <p>${m.brief}</p>
      <div class="outfit">CLOTHING: <b>${m.outfit}</b> · steel dive watch</div>
      ${controls(this.mission)}
      ${this.optsHTML()}
      <button data-a="start">BEGIN OPERATION</button><button data-a="title">OPERATIONS</button>
    </div>`;
    this.bind();
  }

  /** Shown after a reload when resuming from a checkpoint (a click is needed for pointer lock + audio). */
  showCheckpoint(name: string): void {
    this.root.classList.remove('hidden');
    this.root.innerHTML = `<div class="card"><h1>CHECKPOINT</h1><div class="sub">${missionInfo(this.mission).title} · ${name.toUpperCase()}</div>
      ${controls(this.mission)}${this.optsHTML()}
      <button data-a="start">CONTINUE</button><button data-a="restart">RESTART MISSION</button><button data-a="ops">OPERATIONS</button></div>`;
    this.bind();
  }

  showPause(checkpoint: string | null = null): void {
    this.root.classList.remove('hidden');
    this.root.innerHTML = `<div class="card"><h1>PAUSED</h1><div class="sub">${missionInfo(this.mission).title} · OPERATION ON HOLD</div>
      ${controls(this.mission)}${this.optsHTML()}
      <button data-a="resume">RESUME</button>${checkpoint ? `<button data-a="checkpoint">LOAD CHECKPOINT · ${checkpoint.toUpperCase()}</button>` : ''}<button data-a="restart">RESTART MISSION</button><button data-a="ops">ABORT · OPERATIONS</button></div>`;
    this.bind();
  }

  showComplete(stats: Record<string, string>, rating: string, note = ''): void {
    this.root.classList.remove('hidden');
    const next = MISSIONS.find((m) => m.id === this.mission + 1);
    this.root.innerHTML = `<div class="card"><h1>MISSION <b>COMPLETE</b></h1><div class="sub">${missionInfo(this.mission).title} · DEBRIEF · EXTRACTION CONFIRMED</div>
      <div class="stats">${Object.entries(stats).map(([k, v]) => `<div><span>${k}</span></div><div>${v}</div>`).join('')}</div>
      <div class="rating">RATING: ${rating}</div>${note ? `<div class="sub" style="margin-top:6px">${note}</div>` : ''}
      ${next && isUnlocked(next.id) ? `<button data-a="next" data-id="${next.id}">NEXT OPERATION · ${next.title}</button>` : ''}
      <button data-a="ops">OPERATIONS</button><button data-a="restart">PLAY AGAIN</button></div>`;
    this.bind();
  }

  /**
   * Operation III debrief + the campaign finale: the three operation ratings and a sealed
   * letter from the Director whose tone depends on how the whole campaign was played.
   */
  showFinale(stats: Record<string, string>, rating: string, note: string, haleAlive: boolean): void {
    this.root.classList.remove('hidden');
    const ranks = MISSIONS.map((m) => ratingRank(bestRating(m.id)));
    const tier = ranks.every((r) => r === 2) ? 'legend' : ranks.filter((r) => r <= 0).length >= 2 ? 'blunt' : 'balanced';
    const title = tier === 'legend' ? 'FILE CLOSED · A GHOST, THREE TIMES OVER' : tier === 'blunt' ? 'FILE CLOSED · WITH EXTREME PREJUDICE' : 'FILE CLOSED · THE LICENCE, WELL USED';
    const body = tier === 'legend'
      ? 'Agent,\n\nThe Syndicate is finished – and not one of them can say how. No alarms worth the name. No bodies. No trail in the snow. Three operations, and the only proof you were ever there is the empty chair where the Syndicate used to sit.\n\nIn forty years I have signed this commendation twice. This is the third.\nOfficially, you were never there. Unofficially, it is the finest work this service has ever seen.'
      : tier === 'blunt'
        ? 'Agent,\n\nThe Syndicate is finished. So, very nearly, is half the coastline, a harbour, a cable car and an observatory – along with the Directorate\'s repair budget for the next decade.\n\nYou went through them like an avalanche: loud, direct and impossible to stop. Headquarters cannot decide whether to decorate you or invoice you, so we have done both.\nTake a long leave. Somewhere with nothing left to blow up.'
        : 'Agent,\n\nThe Syndicate is finished. Fortress, harbour, summit: you read every situation and chose the tool it needed – a whisper here, a bullet there, and rarely one more than the job required. That is exactly what a licence is for.\n\nThe network is being rolled up across four countries as you read this. The service is in your debt.\nRest. We will need you again.';
    const ps = (haleAlive ? 'P.S. Corvin Hale is in a cell beneath this building, and he is talking.' : 'P.S. Corvin Hale will not be standing trial. Few will mourn him.')
      + '\nP.P.S. Vera Lune asks whether you are free for dinner. I told her that is classified.';
    const letter = `${body}\n\n– The Director\n\n${ps}`;
    const ops = MISSIONS.map((m) => `<div>${m.code}<b>${m.title}</b><span style="color:${ratingRank(bestRating(m.id)) === 2 ? '#9fe0b0' : ratingRank(bestRating(m.id)) === 0 ? '#ff8a6a' : '#d9a441'}">★ ${bestRating(m.id) ?? '—'}</span></div>`).join('');
    this.root.innerHTML = `<div class="card"><h1>OPERATION <b>COMPLETE</b></h1><div class="sub">WHITE SUMMIT · DEBRIEF · THE SYNDICATE HAS FALLEN</div>
      <div class="stats">${Object.entries(stats).map(([k, v]) => `<div><span>${k}</span></div><div>${v}</div>`).join('')}</div>
      <div class="rating">RATING: ${rating}</div>${note ? `<div class="sub" style="margin-top:6px">${note}</div>` : ''}
      <div class="dossier"><div class="stamp">CASE CLOSED</div>
        <div class="head">CAMPAIGN DOSSIER · <b>PROJECT: OBSIDIAN VIPER</b><br>FROM: <b>THE DIRECTOR</b> · TO: <b>FIELD AGENT</b> · CLASSIFICATION: <b>EYES ONLY</b></div>
        <div class="ops3">${ops}</div>
        <h3>${title}</h3>
        <div class="letter"></div>
      </div>
      <button data-a="ops">OPERATIONS</button><button data-a="restart">PLAY AGAIN</button></div>`;
    this.bind();
    // typewriter
    const el = this.root.querySelector<HTMLDivElement>('.letter')!;
    const stamp = this.root.querySelector<HTMLDivElement>('.stamp')!;
    let i = 0;
    const tick = () => {
      if (!el.isConnected) return;
      i = Math.min(letter.length, i + 2);
      el.textContent = letter.slice(0, i) + (i < letter.length ? '▍' : '');
      if (i < letter.length) setTimeout(tick, 18);
      else stamp.classList.add('on');
    };
    setTimeout(tick, 600);
  }

  showGameOver(reason: string, checkpoint: string | null = null): void {
    this.root.classList.remove('hidden');
    this.root.innerHTML = `<div class="card"><h1 style="color:#ff4a3a">MISSION <b style="color:#ff4a3a">FAILED</b></h1>
      <div class="sub">${reason}</div>${checkpoint ? `<button data-a="checkpoint">RETRY FROM CHECKPOINT · ${checkpoint.toUpperCase()}</button>` : ''}<button data-a="restart">RESTART MISSION</button><button data-a="ops">OPERATIONS</button></div>`;
    this.bind();
  }
}
