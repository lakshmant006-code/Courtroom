// The people who come forward when called: a witness to the stand, and someone carrying an exhibit.
// public/scenes/standing.glb holds four static people (feet at the origin, facing +z, arms at their
// sides). They are rigged here: bones are placed by body proportion, and each vertex is weighted to
// the bones of its body part, then softened across its neighbours.
import type * as Three from "three";

type V3 = [number, number, number];

export type Person = ReturnType<typeof rig>;

export function rig(THREE: typeof Three, source: Three.Mesh) {
  const geometry = source.geometry.clone();
  geometry.computeBoundingBox();
  const H = geometry.boundingBox!.max.y;
  const hipX = H * 0.055, shoulderX = H * 0.115, elbowX = H * 0.14;

  const names = ["hips", "chest", "head", "thighL", "shinL", "thighR", "shinR", "armL", "foreL", "armR", "foreR"] as const;
  type Name = (typeof names)[number];
  const at: Record<Name, [number, number, Name | null]> = {
    hips: [0, 0.5, null], chest: [0, 0.62, "hips"], head: [0, 0.85, "chest"],
    thighL: [hipX, 0.5, "hips"], shinL: [hipX, 0.27, "thighL"],
    thighR: [-hipX, 0.5, "hips"], shinR: [-hipX, 0.27, "thighR"],
    armL: [shoulderX, 0.79, "chest"], foreL: [elbowX, 0.62, "armL"],
    armR: [-shoulderX, 0.79, "chest"], foreR: [-elbowX, 0.62, "armR"],
  };
  const bones = {} as Record<Name, Three.Bone>;
  for (const n of names) {
    const [x, y, parent] = at[n];
    const bone = new THREE.Bone();
    bone.name = n;
    const [px, py] = parent ? at[parent] : [0, 0];
    bone.position.set(x - px, (y - (parent ? py : 0)) * H, 0);
    bones[n] = bone;
    if (parent) bones[parent].add(bone);
  }

  const pos = geometry.attributes.position;
  const tri = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const smooth = (a: number, b: number, v: number) => {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  // Where does the arm end and the body begin? Slice the mesh at many heights and look for the real
  // gap of air between them on each side; heights where they touch borrow from the nearest slice.
  const FROM = 0.37, TO = 0.73, SLICES = 36;
  const edges = [1, -1].map((sign) => {
    const found: (number | null)[] = [];
    for (let k = 0; k <= SLICES; k++) {
      const y = (FROM + ((TO - FROM) * k) / SLICES) * H;
      const spans: [number, number][] = [];
      for (let i = 0; i < tri.length; i += 3) {
        const xs: number[] = [];
        for (let e = 0; e < 3; e++) {
          const p = tri[i + e], q = tri[i + ((e + 1) % 3)];
          const y1 = pos.getY(p), y2 = pos.getY(q);
          if ((y1 - y) * (y2 - y) < 0) xs.push((pos.getX(p) + ((pos.getX(q) - pos.getX(p)) * (y - y1)) / (y2 - y1)) * sign);
        }
        if (xs.length === 2) spans.push([Math.min(...xs), Math.max(...xs)]);
      }
      spans.sort((u, v) => u[0] - v[0]);
      const solid: [number, number][] = [];
      for (const [lo, hi] of spans) {
        const last = solid[solid.length - 1];
        if (last && lo <= last[1] + H * 0.003) last[1] = Math.max(last[1], hi);
        else solid.push([lo, hi]);
      }
      const outer = solid[solid.length - 1], inner = solid[solid.length - 2];
      found.push(outer && inner && outer[0] > H * 0.06 ? (inner[1] + outer[0]) / 2 / H : null);
    }
    return found.map((_, k) => {
      for (let d = 0; d <= SLICES; d++) {
        const near = found[k - d] ?? found[k + d];
        if (near != null) return near;
      }
      return 0.105;
    });
  });

  // First pass: each vertex follows the bones of its body part.
  const N = names.length;
  const first = new Float32Array(pos.count * N);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), h = pos.getY(i) / H, off = Math.abs(x) / H;
    const side = x > 0 ? "L" : "R";
    let a: Name, b: Name, mix: number; // vertex follows `a`, blending into `b`
    const k = Math.round(((Math.min(TO, Math.max(FROM, h)) - FROM) / (TO - FROM)) * SLICES);
    const armEdge = edges[x > 0 ? 0 : 1][k] + Math.max(0, h - TO) * 0.3;
    if (h > 0.36 && h < 0.81 && off > armEdge) {
      a = `fore${side}`; b = `arm${side}`; mix = smooth(0.595, 0.65, h);
      if (h > 0.75) { a = `arm${side}`; b = "chest"; mix = smooth(0.75, 0.81, h); }
    } else if (h < 0.46) {
      a = `shin${side}`; b = `thigh${side}`; mix = smooth(0.245, 0.3, h);
    } else if (h < 0.55) {
      a = `thigh${side}`; b = "hips"; mix = smooth(0.46, 0.55, h);
    } else if (h < 0.82) {
      a = "hips"; b = "chest"; mix = smooth(0.56, 0.68, h);
    } else {
      a = "chest"; b = "head"; mix = smooth(0.825, 0.865, h);
    }
    first[i * N + names.indexOf(a)] += 1 - mix;
    first[i * N + names.indexOf(b)] += mix;
  }

  // Then soften: vertices in the same spot count as one, and each takes some of its neighbours'
  // weights, so joints bend smoothly with no creases or tears.
  const spot = new Map<string, number>();
  const id = Array.from({ length: pos.count }, (_, i) => {
    const key = `${Math.round(pos.getX(i) * 600)},${Math.round(pos.getY(i) * 600)},${Math.round(pos.getZ(i) * 600)}`;
    if (!spot.has(key)) spot.set(key, spot.size);
    return spot.get(key)!;
  });
  const links = Array.from({ length: spot.size }, () => new Set<number>());
  for (let i = 0; i < tri.length; i += 3) {
    for (let e = 0; e < 3; e++) {
      const p = id[tri[i + e]], q = id[tri[i + ((e + 1) % 3)]];
      if (p !== q) { links[p].add(q); links[q].add(p); }
    }
  }
  let soft = new Float32Array(spot.size * N);
  const shared = new Float32Array(spot.size);
  for (let i = 0; i < pos.count; i++) {
    shared[id[i]]++;
    for (let j = 0; j < N; j++) soft[id[i] * N + j] += first[i * N + j];
  }
  for (let v = 0; v < spot.size; v++) for (let j = 0; j < N; j++) soft[v * N + j] /= shared[v];
  for (let round = 0; round < 3; round++) {
    const out = soft.slice();
    links.forEach((near, v) => {
      if (!near.size) return;
      for (let j = 0; j < N; j++) {
        let sum = 0;
        near.forEach((q) => { sum += soft[q * N + j]; });
        out[v * N + j] = soft[v * N + j] * 0.55 + (sum / near.size) * 0.45;
      }
    });
    soft = out;
  }
  const index = new Uint16Array(pos.count * 4);
  const weight = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const best = names.map((_, j) => [j, soft[id[i] * N + j]]).sort((u, v) => v[1] - u[1]).slice(0, 4);
    const total = best.reduce((sum, [, v]) => sum + v, 0);
    best.forEach(([j, v], n) => { index[i * 4 + n] = j; weight[i * 4 + n] = v / total; });
  }
  geometry.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));

  const mesh = new THREE.SkinnedMesh(geometry, source.material);
  mesh.frustumCulled = false;
  mesh.add(bones.hips);
  mesh.bind(new THREE.Skeleton(names.map((n) => bones[n])));

  const root = new THREE.Group();
  root.add(mesh);
  root.visible = false;

  // the exhibit, held in the right hand
  const sheet = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.34, 0.012),
    new THREE.MeshStandardMaterial({ color: 0xf1ecdf, roughness: 0.9, emissive: 0x4a463c }),
  );
  sheet.position.set(0.07, -H * 0.215, -0.035); // behind the fingers, so the hand grips it
  sheet.rotation.x = 1.15;
  sheet.visible = false;
  bones.foreR.add(sheet);

  let path: V3[] = [];
  let next = 0;
  let step = 0; // walk cycle phase
  let stride = 0; // 0 standing, 1 walking, eased so limbs never snap
  let holding = 0;
  let facing = 0;
  let leaving = false;

  return {
    root,
    get busy() { return root.visible; },
    get moving() { return root.visible && (leaving || next < path.length); },
    /** Walks in along `route`, then stands facing `face` (radians, 0 = toward +z). */
    enter(route: V3[], face: number, carrying: boolean, instantly: boolean) {
      path = route;
      next = 1;
      leaving = false;
      facing = face;
      sheet.visible = carrying;
      if (!root.visible) root.position.set(...route[0]);
      if (instantly) { root.position.set(...route[route.length - 1]); next = route.length; root.rotation.y = face; }
      root.visible = true;
    },
    /** Walks back the way they came, then disappears. */
    leave(instantly: boolean) {
      if (!root.visible || leaving) return;
      leaving = true;
      sheet.visible = false; // the exhibit stays with the court
      path = [...path].reverse();
      next = 1;
      if (instantly) root.visible = false;
    },
    update(dt: number, t: number) {
      if (!root.visible) return;
      let walking = false;
      let heading = facing;
      if (next < path.length) {
        const [tx, ty, tz] = path[next];
        const dx = tx - root.position.x, dy = ty - root.position.y, dz = tz - root.position.z;
        const far = Math.hypot(dx, dz);
        const move = 1.15 * dt;
        walking = true;
        heading = Math.atan2(dx, dz);
        if (far <= move) { root.position.set(tx, ty, tz); next++; }
        else root.position.set(root.position.x + (dx / far) * move, root.position.y + dy * (move / far), root.position.z + (dz / far) * move);
      } else if (leaving) {
        root.visible = false;
        return;
      }
      const turn = Math.atan2(Math.sin(heading - root.rotation.y), Math.cos(heading - root.rotation.y));
      root.rotation.y += turn * Math.min(1, dt * 7);

      const ease = Math.min(1, dt * 6);
      stride += ((walking ? 1 : 0) - stride) * ease;
      holding += ((sheet.visible && !walking ? 1 : 0.55 * Number(sheet.visible)) - holding) * ease;
      if (walking) step += dt * 5.8;

      for (const [side, phase] of [["L", 0], ["R", Math.PI]] as const) {
        const s = Math.sin(step + phase);
        bones[`thigh${side}`].rotation.x = -s * 0.33 * stride;
        bones[`shin${side}`].rotation.x = Math.max(0, Math.cos(step + phase)) ** 2 * 0.55 * stride;
        bones[`arm${side}`].rotation.x = s * 0.17 * stride;
        bones[`fore${side}`].rotation.x = -(0.08 + Math.max(0, -s) * 0.12) * stride;
      }
      if (sheet.visible) {
        bones.armR.rotation.x = -0.35 * holding;
        bones.foreR.rotation.x = -1.25 * holding;
      }
      // standing: breathing, and a slow look around
      const still = 1 - stride;
      bones.hips.position.y = H * 0.5 + (Math.cos(step * 2) - 1) * 0.008 * stride;
      bones.chest.rotation.x = Math.sin(t * 1.5) * 0.012 * still;
      bones.chest.rotation.y = Math.sin(step) * 0.035 * stride;
      bones.head.rotation.y = Math.sin(t * 0.55) * 0.1 * still;
      bones.head.rotation.x = Math.sin(t * 0.8) * 0.025 * still;
    },
  };
}
