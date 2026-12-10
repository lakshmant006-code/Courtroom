"use client";

import { useEffect, useRef, useState } from "react";
import { drawSigil } from "@/lib/sigil";
import { rig, type Person } from "@/lib/standing";

// The live courtroom: public/scenes/courtroom.glb (modelled in Blender, courtroom.blend) rendered with
// three.js. The camera glides between the same four shots the site cuts to, so whoever has the floor is
// framed. The still images under it are the poster until the model has loaded, and the fallback if WebGL
// isn't available.

export type CourtShot = "wide" | "you" | "defense" | "judge" | "witness";

// Exported from the Blender cameras (Shot_*), converted to three.js axes (Y up).
const SHOTS: Record<CourtShot, { pos: [number, number, number]; dir: [number, number, number]; lens: number }> = {
  wide: { pos: [-0.5, 2.3, 8.2], dir: [0, 0.2, -0.98], lens: 15 },
  you: { pos: [2.7, 1.95, 0.6], dir: [-0.442, -0.032, -0.896], lens: 24 },
  defense: { pos: [1.5, 1.6, -4.8], dir: [-0.94, 0.075, 0.34], lens: 38 },
  judge: { pos: [0.5, 1.82, -4.4], dir: [-0.321, 0.3, -0.899], lens: 50 },
  witness: { pos: [0.9, 2.15, -0.7], dir: [0.45, -0.14, -0.88], lens: 30 },
};

type Props = { shot: CourtShot; speaking?: boolean; night?: boolean; sigils?: { kind: number; text: string }[];
  /** Which witness is on the stand (their place in the case's list), or null. */
  witness?: number | null;
  /** True while an exhibit is being looked at: someone brings it forward. */
  evidence?: boolean;
  onReady?: () => void };

// Where each symbol currently appears on screen, for the overlay that flies into it.
export const sigilAnchor: { get: null | ((kind: number) => { x: number; y: number; r: number; spin: number }) } = { get: null };

// One place per kind of symbol: the first behind the judge, the rest around.
const SIGIL_PLACES: { at: [number, number, number]; r: number }[] = [
  { at: [-0.5, 4.5, -8.5], r: 1.7 },
  { at: [-4.3, 3.9, -8.5], r: 1.15 },
  { at: [3.3, 3.9, -8.5], r: 1.15 },
  { at: [-3.1, 6.9, -8.5], r: 1.05 },
  { at: [2.1, 6.9, -8.5], r: 1.05 },
];

export function CourtroomScene({ shot, speaking = false, night = false, sigils = [], witness = null, evidence = false, onReady }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const want = useRef({ shot, speaking, night, sigils, witness, evidence });
  const [ready, setReady] = useState(false);
  want.current = { shot, speaking, night, sigils, witness, evidence };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let stop = false;
    let cleanup = () => {};
    void (async () => {
      const THREE = await import("three");
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      if (stop) return;
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      } catch {
        return; // no WebGL: the stills stay
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      el.appendChild(renderer.domElement);
      renderer.domElement.setAttribute("aria-hidden", "true");
      // Used by the page's own checks to frame a shot and grab a still of it.
      (window as unknown as { __court?: unknown }).__court = { renderer, set: (s: CourtShot) => { want.current = { ...want.current, shot: s }; } };

      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#8d8b87");
      scene.fog = new THREE.Fog(0x9b9892, 22, 70);
      const sky = new THREE.HemisphereLight(0xfff6ea, 0x6a645c, 1.0);
      scene.add(sky);
      const sun = new THREE.DirectionalLight(0xfff4e4, 1.5);
      sun.position.set(14, 12, 2);
      sun.target.position.set(-1.5, 0, 1);
      scene.add(sun, sun.target);
      const fill = new THREE.DirectionalLight(0xe8eefc, 0.5);
      fill.position.set(-8, 6, 10);
      scene.add(fill);
      // a soft key on the bench so the judge reads against the dark screens
      const key = new THREE.SpotLight(0xfff2e0, 38, 18, 0.55, 0.7, 1.6);
      key.position.set(1.1, 4.2, -2.2);
      key.target.position.set(-0.5, 2.2, -7.2);
      scene.add(key, key.target);

      // God rays: soft slanted shafts of sunlight pouring in through each side window.
      const rc = document.createElement("canvas");
      rc.width = 64; rc.height = 256;
      const rx = rc.getContext("2d")!;
      const ri = rx.createImageData(64, 256);
      for (let y = 0; y < 256; y++) {
        for (let x = 0; x < 64; x++) {
          const edge = Math.sin((x / 63) * Math.PI);
          const fade = Math.pow(y / 255, 1.4); // canvas bottom lands at the window end of the plane
          const v = Math.pow(edge, 1.4) * fade;
          const i = (y * 64 + x) * 4;
          ri.data[i] = 255; ri.data[i + 1] = 244; ri.data[i + 2] = 224;
          ri.data[i + 3] = Math.round(v * 255);
        }
      }
      rx.putImageData(ri, 0, 0);
      const rayTex = new THREE.CanvasTexture(rc);
      rayTex.colorSpace = THREE.SRGBColorSpace;
      const RAY_LEN = 17;
      const rayMats: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
      const rayGroup = new THREE.Group();
      for (const side of [1, -1]) {
        const d = new THREE.Vector3(-side * 0.85, -0.58, 0.12).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
        const wx = side === 1 ? 11.6 : -12.6;
        [6.5, 3, -0.5, -4, -7.5].forEach((wz, n) => {
          const mat = new THREE.MeshBasicMaterial({
            map: rayTex, transparent: true, opacity: side === 1 ? 0.6 : 0.32, depthWrite: false,
            blending: THREE.NormalBlending, side: THREE.DoubleSide, fog: false, color: 0xfff3dc,
          });
          rayMats.push(mat);
          for (const turn of [0, Math.PI / 2]) {
            const g = new THREE.PlaneGeometry(2.2, RAY_LEN);
            g.translate(0, RAY_LEN / 2, 0);
            const m = new THREE.Mesh(g, mat);
            m.quaternion.copy(q);
            m.rotateY(turn);
            m.position.set(wx, 7.7 + (n % 2) * 0.3, wz);
            m.renderOrder = 5;
            rayGroup.add(m);
          }
        });
      }
      scene.add(rayGroup);
      (window as unknown as { __court?: Record<string, unknown> }).__court!.rays = rayGroup;

      // Dust motes drifting in from the side windows: slow, sparse, just enough to make the air read.
      const NP = 240;
      const dp = new Float32Array(NP * 3);
      const dv = new Float32Array(NP * 3);
      const spawn = (i: number, anywhere: boolean) => {
        const side = Math.random() < 0.5 ? -1 : 1;
        const reach = anywhere ? Math.random() * 9 : Math.random() * 1.2;
        dp[i * 3] = side * (11.4 - reach);
        dp[i * 3 + 1] = 2.5 + Math.random() * 7;
        dp[i * 3 + 2] = -10 + Math.random() * 18;
        dv[i * 3] = -side * (0.05 + Math.random() * 0.12);
        dv[i * 3 + 1] = -0.02 - Math.random() * 0.05;
        dv[i * 3 + 2] = (Math.random() - 0.5) * 0.06;
      };
      for (let i = 0; i < NP; i++) spawn(i, true);
      const dg = new THREE.BufferGeometry();
      dg.setAttribute("position", new THREE.BufferAttribute(dp, 3));
      const sc2 = document.createElement("canvas");
      sc2.width = sc2.height = 64;
      const sx = sc2.getContext("2d")!;
      const grd = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, "rgba(255,246,230,1)");
      grd.addColorStop(0.35, "rgba(255,240,220,0.35)");
      grd.addColorStop(1, "rgba(255,240,220,0)");
      sx.fillStyle = grd;
      sx.fillRect(0, 0, 64, 64);
      const dust = new THREE.Points(dg, new THREE.PointsMaterial({
        map: new THREE.CanvasTexture(sc2), size: 0.16, transparent: true, opacity: 0.38,
        depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
      }));
      dust.frustumCulled = false;
      scene.add(dust);

      // The symbols of letters behind the judge. Each stays hidden until its action is completed.
      const symbols = SIGIL_PLACES.map(({ at, r }) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 768;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
        // the plane is a little wider than the symbol (radius = 1/3 of the plane)
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r * 3, r * 3), mat);
        mesh.position.set(...at);
        mesh.visible = false;
        scene.add(mesh);
        return { canvas, tex, mat, mesh, r, drawn: "" };
      });
      let spin = 0; // radians turned so far, clockwise

      // Day and night: every light and colour is a blend between the two.
      let dusk = want.current.night ? 1 : 0;
      let applied = -1;
      const blend = (target: InstanceType<typeof THREE.Color>, day: number, dark: number) => target.set(day).lerp(new THREE.Color(dark), dusk);

      const camera = new THREE.PerspectiveCamera(40, 1.5, 0.3, 90);
      const fov = (lens: number) => (2 * Math.atan(Math.tan(Math.atan(18 / lens)) / 1.5) * 180) / Math.PI;

      // Current camera state, eased toward the wanted shot.
      const pos = new THREE.Vector3(...SHOTS.wide.pos);
      const dir = new THREE.Vector3(...SHOTS.wide.dir).normalize();
      let lens = SHOTS.wide.lens;
      const tpos = new THREE.Vector3();
      const tdir = new THREE.Vector3();
      const look = new THREE.Vector3();

      let judge: InstanceType<typeof THREE.Object3D> | null = null;
      let judgeY = 1;
      try {
        const gltf = await new GLTFLoader().loadAsync("/scenes/courtroom.glb?v=8");
        if (stop) return;
        scene.add(gltf.scene);
        // Concrete: a procedural speckled/cloudy map, projected in world space so every slab matches.
        // Tileable fractal noise so no repeat grid shows: big soft clouds + mid staining + fine pitting.
        const SZ = 1024;
        const mk = (seed: number) => {
          let t = seed;
          const r = () => ((t = (t * 1664525 + 1013904223) >>> 0) / 4294967296);
          return r;
        };
        const noiseLayer = (cells: number, seed: number) => {
          const r = mk(seed);
          const g = new Float32Array(cells * cells);
          for (let i = 0; i < g.length; i++) g[i] = r();
          const sm = (t: number) => t * t * (3 - 2 * t);
          return (x: number, y: number) => {
            const fx = (x / SZ) * cells, fy = (y / SZ) * cells;
            const x0 = Math.floor(fx), y0 = Math.floor(fy);
            const tx = sm(fx - x0), ty = sm(fy - y0);
            const at = (i: number, j: number) => g[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)];
            return (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
          };
        };
        const L = [noiseLayer(3, 11), noiseLayer(7, 23), noiseLayer(17, 37), noiseLayer(41, 53), noiseLayer(97, 71)];
        const W = [0.16, 0.16, 0.2, 0.26, 0.22];
        const mkTex = (kind: "color" | "bump") => {
          const c = document.createElement("canvas");
          c.width = c.height = SZ;
          const x = c.getContext("2d")!;
          const img = x.createImageData(SZ, SZ);
          const rr = mk(kind === "color" ? 5 : 9);
          for (let py = 0; py < SZ; py++) {
            for (let px = 0; px < SZ; px++) {
              let v = 0;
              for (let k = 0; k < L.length; k++) v += L[k](px, py) * W[k];
              const grain = (rr() - 0.5) * 0.22;
              const pit = L[4](px + 300, py + 200) > 0.82 ? -0.16 : 0;
              const n = v + grain + pit;
              const i = (py * SZ + px) * 4;
              if (kind === "color") {
                const lum = 222 + (n - 0.5) * 70;
                img.data[i] = lum + 8; img.data[i + 1] = lum + 3; img.data[i + 2] = lum - 10;
              } else {
                const b = 128 + (n - 0.5) * 255;
                img.data[i] = img.data[i + 1] = img.data[i + 2] = b;
              }
              img.data[i + 3] = 255;
            }
          }
          x.putImageData(img, 0, 0);
          const t = new THREE.CanvasTexture(c);
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = 8;
          if (kind === "color") t.colorSpace = THREE.SRGBColorSpace;
          return t;
        };
        const concrete = mkTex("color");
        const concreteBump = mkTex("bump");
        concreteBump.repeat.set(3.7, 3.7);
        const CONCRETE = /^M_(SideWall|BackWall|FrontWall|ScreenBackWall|Floor|Ceiling|Arc\d|Disc$|DiscFrame|Platform|Step\d|Tier\d|BenchFront|BenchPlinth|JudgePlinth|ThroneWings)/;
        gltf.scene.traverse((o) => {
          const cm = o as InstanceType<typeof THREE.Mesh>;
          if (cm.isMesh && CONCRETE.test(cm.name) && cm.geometry?.attributes.position) {
            cm.updateWorldMatrix(true, false);
            const g = cm.geometry.clone();
            const p = g.attributes.position;
            const n = g.attributes.normal;
            const uv = new Float32Array(p.count * 2);
            const v = new THREE.Vector3(), nn = new THREE.Vector3();
            const nm = new THREE.Matrix3().getNormalMatrix(cm.matrixWorld);
            for (let i = 0; i < p.count; i++) {
              v.fromBufferAttribute(p, i).applyMatrix4(cm.matrixWorld);
              nn.set(n ? n.getX(i) : 0, n ? n.getY(i) : 1, n ? n.getZ(i) : 0).applyMatrix3(nm);
              const ax = Math.abs(nn.x), ay = Math.abs(nn.y), az = Math.abs(nn.z);
              const s = 0.085;
              if (ay >= ax && ay >= az) { uv[i * 2] = v.x * s; uv[i * 2 + 1] = v.z * s; }
              else if (ax >= az) { uv[i * 2] = v.z * s; uv[i * 2 + 1] = v.y * s; }
              else { uv[i * 2] = v.x * s; uv[i * 2 + 1] = v.y * s; }
            }
            g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
            cm.geometry = g;
            const src = cm.material as InstanceType<typeof THREE.MeshStandardMaterial>;
            const m2 = src.clone();
            m2.map = concrete;
            m2.bumpMap = concreteBump;
            m2.bumpScale = 0.55;
            m2.color.set(0xe4ddd0);
            m2.roughness = Math.max(src.roughness ?? 0.8, 0.88);
            m2.metalness = Math.min(src.metalness ?? 0, 0.1);
            m2.needsUpdate = true;
            cm.material = m2;
          }
        });
        gltf.scene.traverse((o) => {
          if (o.name === "M_ThroneWings") o.visible = false; // no slab over the judge
          if (o.name === "geometry_0" || o.name === "JudgeSovereign") { judge = o; judgeY = o.scale.y; }
          const mesh = o as InstanceType<typeof THREE.Mesh>;
          const mat = mesh.material as InstanceType<typeof THREE.MeshStandardMaterial> | undefined;
          // Blender's glow strengths are far too hot once tone mapped here: bring them down.
          if (mat && "emissiveIntensity" in mat && mat.emissiveIntensity > 0) {
            if (mat.name === "M_Glyph") mat.emissiveIntensity = Math.min(mat.emissiveIntensity, 0.25);
            else if (mat.name === "M_WindowLight") mat.emissiveIntensity = Math.min(mat.emissiveIntensity, 0.9);
            else mat.emissiveIntensity = Math.min(mat.emissiveIntensity, 1.2);
          }
        });
      } catch {
        renderer.dispose();
        renderer.domElement.remove();
        return;
      }

      // People in the public seats. audience.glb holds ten sitters, each with its back at the origin,
      // the seat of its thighs at height 0, facing +z. Not awaited: the courtroom shows without them.
      void new GLTFLoader().loadAsync("/scenes/audience.glb?v=1").then((gltf) => {
        if (stop) return;
        const people = gltf.scene.children;
        let seed = 7;
        const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
        let last = -1;
        const seat = (x: number, y: number, z: number, facing: number) => {
          let pick = Math.floor(random() * people.length);
          if (pick === last) pick = (pick + 3) % people.length; // no twins side by side
          last = pick;
          const person = people[pick].clone();
          person.position.set(x, y, z);
          person.rotation.y = facing + (random() - 0.5) * 0.12;
          scene.add(person);
        };
        // the pews, facing the judge
        for (let row = 0; row < 6; row++) {
          for (const from of [-6.65, 1.05]) {
            for (let i = 0; i < 7; i++) {
              if (random() < 0.62) seat(from + i * 0.76 + (random() - 0.5) * 0.1, 0.5, 2.78 + row * 1.15, Math.PI);
            }
          }
        }
        // the side tiers, facing the middle of the room
        for (let tier = 0; tier < 3; tier++) {
          for (let z = 5; z >= -7; z--) {
            if (random() < 0.4) seat(-9.1 - tier * 0.9, 0.78 + tier * 0.55, z, Math.PI / 2);
            if (random() < 0.4) seat(8.1 + tier * 0.9, 0.78 + tier * 0.55, z, -Math.PI / 2);
          }
        }
      }).catch(() => { /* empty seats are fine */ });

      // Four people who can be called forward. Loaded in the background; rigged in lib/standing.
      let people: Person[] = [];
      void new GLTFLoader().loadAsync("/scenes/standing.glb?v=1").then((gltf) => {
        if (stop) return;
        people = gltf.scene.children.map((o) => rig(THREE, o as InstanceType<typeof THREE.Mesh>));
        people.forEach((p) => scene.add(p.root));
      }).catch(() => { /* the trial still works without them */ });
      let onStand: Person | null = null;
      let bearer: Person | null = null;
      let bearerUntil = 0;
      // the two routes stay more than a body width from where the other person stands
      const TO_STAND: [number, number, number][] = [[-0.5, 0, -0.4], [1.0, 0, -1.9], [2.7, 0, -3.0], [4.0, 0, -4.4], [4.9, 0, -4.8], [4.95, 0.6, -5.65], [4.25, 0.6, -5.65]];
      const TO_WELL: [number, number, number][] = [[-0.5, 0, 0.2], [0.1, 0, -2.2], [1.15, 0, -3.55]];

      // The defense lawyer is a rigged model; he paces the well using his own walk cycle.
      let lawyer: InstanceType<typeof THREE.Object3D> | null = null;
      let mixer: InstanceType<typeof THREE.AnimationMixer> | null = null;
      const stand = [-0.75, -3.7];
      const route = [[-0.75, -3.7], [-0.1, -3.9], [-0.2, -4.4], [-1.0, -4.5], [-1.5, -4.0], [-1.3, -3.5]];
      let leg = 1, heading = Math.PI, settled = true;
      let walkAct: InstanceType<typeof THREE.AnimationAction> | null = null;
      let idleT = 0, clipDur = 1, moving = false;
      const gb: Record<string, InstanceType<typeof THREE.Object3D> | undefined> = {};
      const aimT = new THREE.Vector3(), aimA = new THREE.Vector3(), aimB = new THREE.Vector3();
      const aimQ = new THREE.Quaternion(), aimP = new THREE.Quaternion();
      // Turn a bone so it points from its own position toward a world-space target.
      const aim = (bone: InstanceType<typeof THREE.Object3D> | undefined, child: InstanceType<typeof THREE.Object3D> | undefined, target: InstanceType<typeof THREE.Vector3>) => {
        if (!bone || !child || !bone.parent) return;
        bone.updateWorldMatrix(true, true);
        bone.getWorldPosition(aimA);
        child.getWorldPosition(aimB);
        aimB.sub(aimA).normalize();
        aimT.copy(target).sub(aimA).normalize();
        aimQ.setFromUnitVectors(aimB, aimT);
        bone.parent.getWorldQuaternion(aimP);
        // local = parent^-1 * delta * parent * local
        bone.quaternion.premultiply(aimP).premultiply(aimQ).premultiply(aimP.invert());
      };
      try {
        const lg = await new GLTFLoader().loadAsync("/scenes/lawyer.glb?v=1");
        if (stop) return;
        lawyer = lg.scene;
        lawyer.position.set(stand[0], 0, stand[1]);
        lawyer.rotation.y = heading;
        lawyer.traverse((o) => { (o as InstanceType<typeof THREE.Mesh>).frustumCulled = false; });
        lawyer.traverse((o) => { if (/^(forearm|hand|upper_arm)[LR]$/.test(o.name)) gb[o.name] = o; });
        scene.add(lawyer);
        (window as unknown as { __court?: Record<string, unknown> }).__court!.lawyer = lawyer;
        const clip = lg.animations.find((a) => /walk/i.test(a.name)) ?? lg.animations[0];
        if (clip) {
          // The clip's translation tracks are in the FBX's own units; the skeleton keeps its rest offsets,
          // and the walk is driven in code, so only the bone rotations are used.
          clip.tracks = clip.tracks.filter((tr) => !tr.name.endsWith(".position"));
          mixer = new THREE.AnimationMixer(lawyer);
          walkAct = mixer.clipAction(clip);
          walkAct.play(); walkAct.timeScale = 0.3;
          // Find the frame where his feet are closest together: that's the pose he stands in.
          const feet: InstanceType<typeof THREE.Object3D>[] = [];
          const hands: InstanceType<typeof THREE.Object3D>[] = [];
          lawyer.traverse((o) => {
            if (o.name === "footL" || o.name === "footR") feet.push(o);
            if (o.name === "handL" || o.name === "handR") hands.push(o);
          });
          clipDur = clip.duration;
          if (feet.length === 2 && hands.length === 2) {
            const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
            let best = 1e9;
            for (let i = 0; i < 64; i++) {
              const tt = (i / 64) * clipDur;
              walkAct.time = tt; mixer.update(0); lawyer.updateMatrixWorld(true);
              feet[0].getWorldPosition(a); feet[1].getWorldPosition(b);
              hands[0].getWorldPosition(c); hands[1].getWorldPosition(d);
              // feet together and both hands level with each other = arms hanging naturally
              const sep = Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y) + 0 * (Math.abs(c.z - d.z) + Math.abs(c.y - d.y));
              if (sep < best) { best = sep; idleT = tt; }
            }
          }
          walkAct.time = idleT; mixer.update(0);
          walkAct.paused = true;
        }
      } catch { /* the room still works without him */ }
      const lookAtHim = new THREE.Vector3();

      const resize = () => {
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // The stage is cropped by the form cards below, so the picture sits higher than centre.
        camera.setViewOffset(w, h, 0, Math.round(h * 0.13), w, h);
      };
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();

      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let last = performance.now();
      let raf = 0;
      let shown = false;
      // Mouse parallax for the entrance view: where the pointer is (-1 to 1), and the eased value the camera follows.
      const mouse = { x: 0, y: 0 }, drift = { x: 0, y: 0 };
      const onPointer = (e: PointerEvent) => {
        if (e.pointerType !== "mouse") return;
        mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
        mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
      };
      const onLeave = () => { mouse.x = 0; mouse.y = 0; };
      if (!reduce) {
        window.addEventListener("pointermove", onPointer, { passive: true });
        document.documentElement.addEventListener("pointerleave", onLeave);
      }
      const tick = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const w = want.current;
        const s = SHOTS[w.shot];
        tpos.set(...s.pos);
        tdir.set(...s.dir).normalize();

        if (lawyer) {
          // Only while the defense has the floor does he pace, very slowly, over a small patch of floor.
          moving = w.shot === "defense";
          const tgt = route[leg];
          const dx = tgt[0] - lawyer.position.x, dz = tgt[1] - lawyer.position.z;
          const dist = Math.hypot(dx, dz);
          let dh = 0;
          if (!moving || dist < 0.12) {
            if (moving) leg = (leg + 1) % route.length;
            if (walkAct && !settled && !moving) {
              const ph = walkAct.time % clipDur;
              const gap = (idleT - ph + clipDur) % clipDur;
              if (gap < 0.06 || gap > clipDur - 0.01) { walkAct.time = idleT; walkAct.paused = true; settled = true; }
            }
            if (!moving) {
              dh = Math.PI - heading;
              while (dh > Math.PI) dh -= Math.PI * 2;
              while (dh < -Math.PI) dh += Math.PI * 2;
              heading += Math.sign(dh) * Math.min(Math.abs(dh), 1.0 * dt);
            }
          } else {
            if (walkAct) { walkAct.paused = false; settled = false; }
            dh = Math.atan2(dx, dz) - heading;
            while (dh > Math.PI) dh -= Math.PI * 2;
            while (dh < -Math.PI) dh += Math.PI * 2;
            heading += Math.sign(dh) * Math.min(Math.abs(dh), 1.4 * dt);
            const sp = 0.3 * Math.max(0.2, 1 - Math.abs(dh) / 1.0);
            lawyer.position.x += Math.sin(heading) * sp * dt;
            lawyer.position.z += Math.cos(heading) * sp * dt;
          }
          lawyer.rotation.y = heading;
          mixer?.update(dt);
          // Arms stay fixed in front of him, hands together, whatever the walk cycle does to them.
          lawyer.updateMatrixWorld(true);
          const pt = (x: number, y: number, z: number) => lawyer!.localToWorld(aimT.set(x, y, z)).clone();
          for (const sd of [1, -1]) {
            const S = sd > 0 ? "L" : "R";
            aim(gb["upper_arm" + S], gb["forearm" + S], pt(0.22 * sd, 1.2, 0.08));
            aim(gb["forearm" + S], gb["hand" + S], pt(0.06 * sd, 1.08, 0.26));
          }
        }
        if (lawyer && w.shot === "defense") {
          lookAtHim.set(lawyer.position.x, 1.62, lawyer.position.z);
          tpos.set(Math.min(lawyer.position.x + 2.4, 6.4), 1.55, lawyer.position.z + 0.3);
          tdir.copy(lookAtHim).sub(tpos).normalize();
        }
        const k = reduce ? 1 : 1 - Math.exp(-2.2 * dt);
        pos.lerp(tpos, k);
        dir.lerp(tdir, k).normalize();
        lens += (s.lens - lens) * k;

        // A slow drift keeps the room alive; a touch of push-in while someone is speaking.
        const t = now / 1000;
        if (people.length) {
          // One person walks at a time, so nobody passes through anybody else.
          const free = () => !people.some((p) => p.moving);
          const called = w.witness === null ? null : people[w.witness % people.length];
          if (onStand && onStand !== called && free()) { onStand.leave(reduce); onStand = null; }
          if (bearer && bearer === called && free()) { bearer.leave(reduce); bearer = null; }
          if (called && !onStand && !called.busy && free()) { called.enter(TO_STAND, -0.5, false, reduce); onStand = called; }
          if (w.evidence) bearerUntil = t + 12;
          if (t < bearerUntil && !bearer && (!called || onStand) && free()) {
            bearer = people.find((p) => p !== called && p !== onStand && !p.busy) ?? null;
            bearer?.enter(TO_WELL, 0.35, true, reduce);
          } else if (bearer && t >= bearerUntil && free()) {
            bearer.leave(reduce);
            bearer = null;
          }
          people.forEach((p) => p.update(dt, t));
        }
        const sway = reduce ? 0 : 1;
        look.copy(pos).add(dir);
        camera.position.copy(pos);
        camera.position.x += Math.sin(t * 0.21) * 0.03 * sway;
        camera.position.y += Math.sin(t * 0.17 + 1) * 0.012 * sway;
        camera.lookAt(look);
        // Step the camera a little with the mouse while still facing a point deep in the room,
        // so near benches slide against the far wall. Eases out on the close-up shots.
        const wide = w.shot === "wide" ? 1 : 0;
        const ease = 1 - Math.exp(-3 * dt);
        drift.x += (mouse.x * wide - drift.x) * ease;
        drift.y += (mouse.y * wide - drift.y) * ease;
        const ox = drift.x * 0.35, oy = -drift.y * 0.16, pivot = 12;
        camera.translateX(ox);
        camera.translateY(oy);
        camera.rotateY(Math.atan(ox / pivot));
        camera.rotateX(-Math.atan(oy / pivot));
        camera.fov = fov(lens) * (w.speaking && !reduce ? 0.94 : 1);
        camera.updateProjectionMatrix();

        dusk += ((w.night ? 1 : 0) - dusk) * (reduce ? 1 : 1 - Math.exp(-2.5 * dt));
        if (Math.abs(dusk - applied) > 0.002) {
          applied = dusk;
          const mix = (day: number, dark: number) => day + (dark - day) * dusk;
          blend(scene.background as InstanceType<typeof THREE.Color>, 0x8d8b87, 0x070a14);
          blend(scene.fog!.color, 0x9b9892, 0x0a0f1e);
          blend(sky.color, 0xfff6ea, 0x6f86c4);
          blend(sky.groundColor, 0x6a645c, 0x14121a);
          blend(sun.color, 0xfff4e4, 0x86a2e6);
          sky.intensity = mix(1.0, 0.32);
          sun.intensity = mix(1.5, 0.4);
          fill.intensity = mix(0.5, 0.12);
          blend(key.color, 0xfff2e0, 0xffc47a); // at night a warm lamp holds the bench
          key.intensity = mix(38, 55);
          renderer.toneMappingExposure = mix(1.0, 0.92);
          rayMats.forEach((m) => blend(m.color, 0xfff3dc, 0x7f9be6));
          blend((dust.material as InstanceType<typeof THREE.PointsMaterial>).color, 0xffffff, 0x9fb4f0);
        }
        rayMats.forEach((m, i) => { const base = (i < 5 ? 0.6 : 0.32) * (1 - 0.65 * dusk); m.opacity = reduce ? base : base * (0.85 + 0.15 * Math.sin(t * 0.35 + i * 1.7)); });

        if (!reduce) spin = (spin + dt * 0.35) % (Math.PI * 2); // one turn about every 18 seconds
        symbols.forEach((sym, kind) => {
          const mine = w.sigils.filter((x) => x.kind === kind).map((x) => x.text).join(" ");
          const wanted = mine ? `${w.night}|${mine}` : "";
          if (wanted && wanted !== sym.drawn) {
            const g = sym.canvas.getContext("2d")!;
            g.clearRect(0, 0, 768, 768);
            drawSigil(g, 384, 384, 256, mine, w.night, kind);
            sym.tex.needsUpdate = true;
            sym.drawn = wanted;
          }
          sym.mat.opacity += ((wanted ? 1 : 0) - sym.mat.opacity) * (reduce ? 1 : 1 - Math.exp(-7 * dt));
          sym.mesh.visible = sym.mat.opacity > 0.01;
          sym.mesh.rotation.z = kind % 2 ? spin : -spin; // neighbours turn opposite ways
          sym.mesh.scale.setScalar(reduce ? 1 : 1 + Math.sin(t * 0.9 + kind) * 0.012);
        });
        if (!reduce) {
          for (let i = 0; i < NP; i++) {
            dp[i * 3] += dv[i * 3] * dt;
            dp[i * 3 + 1] += dv[i * 3 + 1] * dt + Math.sin(t * 0.6 + i) * 0.0015;
            dp[i * 3 + 2] += dv[i * 3 + 2] * dt;
            if (Math.abs(dp[i * 3]) < 1.5 || dp[i * 3 + 1] < 1.2) spawn(i, false);
          }
          dg.attributes.position.needsUpdate = true;
        }

        renderer.render(scene, camera);
        if (!shown) { shown = true; setReady(true); onReady?.(); }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);

      sigilAnchor.get = (kind: number) => {
        const sym = symbols[kind % symbols.length];
        const box = renderer.domElement.getBoundingClientRect();
        const screen = (v: InstanceType<typeof THREE.Vector3>) => {
          v.project(camera);
          return { x: box.left + ((v.x + 1) / 2) * box.width, y: box.top + ((1 - v.y) / 2) * box.height };
        };
        const c = screen(sym.mesh.position.clone());
        const edge = screen(sym.mesh.position.clone().add(new THREE.Vector3(sym.r, 0, 0)));
        return { ...c, r: Math.abs(edge.x - c.x), spin: kind % 2 ? -spin : spin };
      };

      cleanup = () => {
        sigilAnchor.get = null;
        symbols.forEach((sym) => sym.tex.dispose());
        cancelAnimationFrame(raf);
        window.removeEventListener("pointermove", onPointer);
        document.documentElement.removeEventListener("pointerleave", onLeave);
        ro.disconnect();
        scene.traverse((o) => {
          const m = o as unknown as { geometry?: { dispose: () => void }; material?: { dispose: () => void } | { dispose: () => void }[] };
          m.geometry?.dispose();
          (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach((x) => x.dispose());
        });
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();
    return () => { stop = true; cleanup(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={host} className={`cw-root${ready ? " on" : ""}`} aria-hidden>
      <style>{`
        .cw-root{ position:absolute; inset:0; opacity:0; transition:opacity 900ms ease; }
        .cw-root.on{ opacity:1; }
        .cw-root canvas{ display:block; width:100%; height:100%; }
      `}</style>
    </div>
  );
}
