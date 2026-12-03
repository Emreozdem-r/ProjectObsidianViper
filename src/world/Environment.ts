import * as THREE from 'three';
import { makeSkyTexture, makeDaySkyTexture, makeDawnSkyTexture } from '../engine/Textures';
import { mulberry32 } from '../engine/MathUtil';

/** Night sky, moonlight, fog, animated ocean, GPU rain and occasional lightning. */
export class Environment {
  private rain: THREE.LineSegments;
  private rainMat: THREE.ShaderMaterial;
  private oceanMat: THREE.ShaderMaterial;
  private hemi: THREE.HemisphereLight;
  private moon: THREE.DirectionalLight;
  private lightningT = 8;
  private flash = 0;
  onThunder: (() => void) | null = null;
  rainEnabled = false;
  readonly sky: THREE.Mesh;
  private beam = new THREE.Group();
  private lighthouse: THREE.Object3D[] = [];
  private ocean!: THREE.Mesh;
  /** Daytime operation: sun with shadows, no storm. */
  day = false;
  sun: THREE.DirectionalLight | null = null;
  /** Alpine dawn (Operation III): low pink sun, snowfall, no sea. */
  snow = false;
  private flakes: THREE.Points | null = null;
  private flakeMat: THREE.ShaderMaterial | null = null;
  private sunOff = new THREE.Vector3(70, 140, 55);

  constructor(private scene: THREE.Scene) {
    scene.fog = new THREE.FogExp2(0x0c1220, 0.0058);
    const skyTex = makeSkyTexture();
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0x7d8fbf, 0x2a2430, 1.35);
    scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight(0xaec0ff, 1.0);
    this.moon.position.set(-200, 300, -150);
    scene.add(this.moon);

    this.buildLighthouse();

    // ocean
    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uFlash: { value: 0 }, fogColor: { value: new THREE.Color(0x0c1220) }, uAmp: { value: 1 }, uFogD: { value: 0.0045 },
        uDeep: { value: new THREE.Vector3(0.01, 0.025, 0.05) }, uCrest: { value: new THREE.Vector3(0.12, 0.18, 0.26) }, uGlint: { value: new THREE.Vector3(0.5, 0.55, 0.7) }, uGlintK: { value: 0.35 },
      },
      vertexShader: `uniform float uTime; uniform float uAmp; varying vec3 vW; varying float vH;
        void main(){ vec3 p = position; vec4 w = modelMatrix * vec4(p,1.0);
          float h = (sin(w.x*0.05+uTime*0.8)*1.2 + sin(w.z*0.08+uTime*1.3)*0.6 + sin((w.x+w.z)*0.2+uTime*2.0)*0.2) * uAmp;
          w.y += h; vH = h; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uFlash; uniform vec3 fogColor; uniform vec3 uDeep; uniform vec3 uCrest; uniform vec3 uGlint; uniform float uGlintK; uniform float uAmp; uniform float uFogD; varying vec3 vW; varying float vH;
        void main(){ vec3 deep = uDeep; vec3 crest = uCrest;
          vec3 c = mix(deep, crest, smoothstep(-0.5, 1.6, vH / max(uAmp, 0.05)));
          // moon glitter
          float g = pow(max(0.0, sin(vW.x*1.3)*sin(vW.z*1.1+vH*3.0)), 18.0);
          c += uGlint * g * uGlintK + uFlash * 0.25;
          float d = length(cameraPosition - vW); float f = 1.0 - exp(-d*uFogD);
          gl_FragColor = vec4(mix(c, fogColor, f), 1.0); }`,
    });
    const ocean = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400, 120, 120), this.oceanMat);
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(-1300, -42, 0);
    scene.add(ocean);
    this.ocean = ocean;

    // rain: line segments wrapped around the camera in the vertex shader
    const N = 5000;
    const rnd = mulberry32(5);
    const pos = new Float32Array(N * 6);
    const end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const x = rnd() * 60 - 30, y = rnd() * 30, z = rnd() * 60 - 30;
      pos.set([x, y, z, x, y, z], i * 6);
      end[i * 2] = 0; end[i * 2 + 1] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector2(-2.5, 1.2) } },
      vertexShader: `uniform float uTime; uniform vec3 uCam; uniform vec2 uWind; attribute float aEnd; varying float vA;
        void main(){ vec3 p = position; float fall = 24.0;
          p.y = mod(p.y - uTime*fall - uCam.y, 30.0) - 12.0 + uCam.y;
          p.x = mod(p.x - uCam.x + uWind.x * uTime * 0.3, 60.0) - 30.0 + uCam.x;
          p.z = mod(p.z - uCam.z + uWind.y * uTime * 0.3, 60.0) - 30.0 + uCam.z;
          p += vec3(uWind.x, -fall, uWind.y) * 0.022 * aEnd;
          vA = aEnd; gl_Position = projectionMatrix * viewMatrix * vec4(p,1.0); }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(0.65,0.72,0.85, 0.28 * (1.0 - vA*0.6)); }`,
      transparent: true, depthWrite: false,
    });
    this.rain = new THREE.LineSegments(g, this.rainMat);
    this.rain.frustumCulled = false;
    scene.add(this.rain);
  }

  /** Wet-look reflections: prefiltered environment from the night sky (one-off cost). */
  initReflections(renderer: THREE.WebGLRenderer): void {
    const pm = new THREE.PMREMGenerator(renderer);
    const tex = (this.sky.material as THREE.MeshBasicMaterial).map!;
    this.scene.environment = pm.fromEquirectangular(tex).texture;
    this.scene.environmentIntensity = 0.55;
    pm.dispose();
  }

  /** Lighthouse on a sea stack off the cliffs with a sweeping volumetric beam. */
  private buildLighthouse(): void {
    const rock = new THREE.Mesh(new THREE.CylinderGeometry(14, 22, 50, 9), new THREE.MeshStandardMaterial({ color: 0x2c2e2a, roughness: 1 }));
    rock.position.set(-190, -20, 60);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.6, 22, 14), new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.8 }));
    tower.position.set(-190, 16, 60);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(3.05, 3.2, 3, 14), new THREE.MeshStandardMaterial({ color: 0x8a1a1a, roughness: 0.7 }));
    band.position.set(-190, 14, 60);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
    lamp.position.set(-190, 28.5, 60);
    this.scene.add(rock, tower, band, lamp);
    this.lighthouse.push(rock, tower, band, lamp);
    const g = new THREE.ConeGeometry(14, 160, 20, 1, true);
    g.translate(0, -80, 0);
    g.rotateZ(Math.PI / 2);
    const m = new THREE.ShaderMaterial({
      vertexShader: `varying float vX; void main(){ vX = clamp(position.x / 160.0, 0.0, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying float vX; void main(){ gl_FragColor = vec4(1.0,0.95,0.8, 0.16 * (1.0 - vX)); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.beam.add(new THREE.Mesh(g, m));
    this.beam.position.copy(lamp.position);
    this.scene.add(this.beam);
  }

  /**
   * Switch to a clear Mediterranean afternoon: bright sky, warm sun with a shadow map that follows
   * the camera, turquoise sea at harbour level, no storm. Call before `initReflections`.
   */
  setDay(seaY: number): void {
    this.day = true;
    this.scene.fog = new THREE.FogExp2(0xbcd6ea, 0.0019);
    const sky = makeDaySkyTexture();
    (this.sky.material as THREE.MeshBasicMaterial).map = sky;
    (this.sky.material as THREE.MeshBasicMaterial).needsUpdate = true;
    this.hemi.color.setHex(0xcfe4ff); this.hemi.groundColor.setHex(0x9a8466); this.hemi.intensity = 0.75;
    this.moon.visible = false;
    const sun = new THREE.DirectionalLight(0xfff0d8, 4.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55; sc.near = 1; sc.far = 400;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.045;
    this.scene.add(sun, sun.target);
    this.sun = sun;
    this.lighthouse.forEach((o) => (o.visible = false));
    this.beam.visible = false;
    const u = this.oceanMat.uniforms;
    u.uAmp.value = 0.22;
    u.uDeep.value.set(0.015, 0.16, 0.3);
    u.uCrest.value.set(0.12, 0.48, 0.58);
    u.uGlint.value.set(1.6, 1.5, 1.3);
    u.uGlintK.value = 0.6;
    u.uFogD.value = 0.0016;
    (u.fogColor.value as THREE.Color).setHex(0xbcd6ea);
    this.ocean.position.set(0, seaY, 0);
    this.rainEnabled = false;
  }

  /**
   * Switch to a snowbound alpine dawn: rose-gold sky, a low sun from the east with long shadows,
   * cold hazy fog and gentle snowfall. Call before `initReflections`.
   */
  setSnow(): void {
    this.setDay(-600);
    this.snow = true;
    this.scene.fog = new THREE.FogExp2(0xc9cfe2, 0.0042);
    const sky = makeDawnSkyTexture();
    (this.sky.material as THREE.MeshBasicMaterial).map = sky;
    (this.sky.material as THREE.MeshBasicMaterial).needsUpdate = true;
    this.hemi.color.setHex(0xaec0ef); this.hemi.groundColor.setHex(0xd8dcec); this.hemi.intensity = 0.95;
    this.sun!.color.setHex(0xffc9a4); this.sun!.intensity = 3.3;
    this.sunOff.set(150, 75, 20); // low, from the east: long blue shadows across the snow
    this.ocean.visible = false;
    // snowfall: point sprites wrapped around the camera in the vertex shader
    const N = 3200;
    const rnd = mulberry32(9);
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos.set([rnd() * 50 - 25, rnd() * 24, rnd() * 50 - 25], i * 3); seed[i] = rnd(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.flakeMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() } },
      vertexShader: `uniform float uTime; uniform vec3 uCam; attribute float aSeed; varying float vA;
        void main(){ vec3 p = position; float fall = 1.1 + aSeed * 0.9;
          p.y = mod(p.y - uTime*fall - uCam.y, 24.0) - 8.0 + uCam.y;
          p.x += sin(uTime*0.7 + aSeed*40.0) * 0.6 + uTime * 0.6;
          p.z += cos(uTime*0.5 + aSeed*25.0) * 0.5;
          p.x = mod(p.x - uCam.x, 50.0) - 25.0 + uCam.x;
          p.z = mod(p.z - uCam.z, 50.0) - 25.0 + uCam.z;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp((2.0 + aSeed * 2.5) * 30.0 / max(1.0, -mv.z), 1.0, 9.0);
          vA = clamp(1.0 - (-mv.z) / 26.0, 0.0, 1.0);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d);
          if (r > 0.25) discard; gl_FragColor = vec4(1.0, 1.0, 1.0, vA * 0.85 * (1.0 - r * 4.0)); }`,
      transparent: true, depthWrite: false,
    });
    this.flakes = new THREE.Points(g, this.flakeMat);
    this.flakes.frustumCulled = false;
    this.scene.add(this.flakes);
  }

  update(dt: number, time: number, cam: THREE.Camera, indoors: boolean): void {
    if (this.flakes && this.flakeMat) {
      this.flakeMat.uniforms.uTime.value = time;
      this.flakeMat.uniforms.uCam.value.copy(cam.position);
      this.flakes.visible = !indoors;
    }
    if (this.day) {
      this.oceanMat.uniforms.uTime.value = time;
      this.sky.position.copy(cam.position);
      this.rain.visible = false;
      if (this.sun) {
        // keep the shadow frustum centred on the player; snap to texels to avoid shimmering
        const step = 110 / 2048;
        const cx = Math.round(cam.position.x / step) * step, cz = Math.round(cam.position.z / step) * step;
        this.sun.target.position.set(cx, 0, cz);
        this.sun.position.set(cx + this.sunOff.x, this.sunOff.y, cz + this.sunOff.z);
      }
      return;
    }
    this.rainMat.uniforms.uTime.value = time;
    this.rainMat.uniforms.uCam.value.copy(cam.position);
    this.rain.visible = this.rainEnabled && !indoors;
    this.oceanMat.uniforms.uTime.value = time;
    this.beam.rotation.y = time * 0.5;
    this.sky.position.copy(cam.position);

    this.lightningT -= dt;
    if (this.lightningT <= 0) {
      this.lightningT = 14 + Math.random() * 20;
      this.flash = 1;
      setTimeout(() => this.onThunder?.(), 600 + Math.random() * 1200);
    }
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 3.5);
      const flicker = this.flash * (0.6 + 0.4 * Math.sin(time * 60));
      this.hemi.intensity = 1.35 + flicker * 3;
      this.moon.intensity = 1.0 + flicker * 4;
      this.oceanMat.uniforms.uFlash.value = flicker;
    }
  }
}
