"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

// The tied case file, built in three.js with the supplied artwork on its cover. It appears as the
// evidence pop-up opens: the two loose ends of the cord are pulled out to the sides, the bow comes
// undone, the cross slides off and the cover swings down on the pages inside. Click it to skip.
export const FOLDER_MS = 1750;
export const FOLDER_COVER = "/evidence/case-file.webp";

// Everything is placed on the artwork's own 1536 x 1024 grid, 100 pixels to a unit.
const at = (px: number, py: number, z = 0) => new THREE.Vector3((px - 768) / 100, (512 - py) / 100, z);
const KNOT = at(880, 640, 0.22);
const HINGE = at(768, 993);

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** How far along a step that starts at `from` and lasts `ms` is, eased. */
const outCubic = (t: number, from: number, ms: number) => 1 - (1 - clamp((t - from) / ms)) ** 3;
const inOut = (t: number, from: number, ms: number) => { const k = clamp((t - from) / ms); return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2; };

/** The cover picture with the case written on its two blank lines. */
function coverArt(img: HTMLImageElement, title: string, count: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 1536;
  canvas.height = 1024;
  const g = canvas.getContext("2d")!;
  g.drawImage(img, 0, 0, 1536, 1024);
  g.fillStyle = "#3b2411";
  g.font = "38px 'EB Garamond', Garamond, Georgia, serif";
  const fit = (text: string) => {
    if (g.measureText(text).width <= 440) return text;
    let cut = text;
    while (cut && g.measureText(`${cut}…`).width > 440) cut = cut.slice(0, -1);
    return `${cut.trimEnd()}…`;
  };
  g.fillText(fit(title), 180, 405);
  g.fillText(`${count} ${count === 1 ? "exhibit" : "exhibits"}`, 180, 474);
  return canvas;
}

/** Builds the folder into `host` and plays it. Returns a function that takes it all down. */
function play(host: HTMLElement, img: HTMLImageElement, title: string, count: number) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  const resize = () => {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    const tan = Math.tan(THREE.MathUtils.degToRad(15));
    camera.position.set(0, 0.6, Math.max(7.4 / tan, 8.4 / (tan * camera.aspect)));
    camera.lookAt(0, 0.6, 0);
    camera.updateProjectionMatrix();
  };
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(host);

  // lit so a surface facing the front shows the artwork at its own colour
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.66));
  const sun = new THREE.DirectionalLight(0xfff1dc, Math.PI * 0.46);
  sun.position.set(-7, 9, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 45 });
  sun.shadow.bias = -0.0006;
  sun.shadow.radius = 4;
  scene.add(sun);

  const folder = new THREE.Group();
  scene.add(folder);

  const art = new THREE.CanvasTexture(coverArt(img, title, count));
  const plain = new THREE.Texture(img);
  plain.needsUpdate = true;
  for (const t of [art, plain]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }
  const outline = new THREE.PlaneGeometry(15.36, 10.24);

  // the back leaf has the same outline as the cover, a shade darker
  const back = new THREE.Mesh(outline, new THREE.MeshLambertMaterial({ map: plain, color: 0xb08a68, alphaTest: 0.5 }));
  back.position.set(0, 0.08, -0.45);
  back.receiveShadow = true;
  folder.add(back);

  // the pages inside
  const paper = new THREE.BoxGeometry(12.6, 7.6, 0.03);
  const pages = [0xf1e4c6, 0xfbf4e4, 0xf6ecd4].map((color, i) => {
    const page = new THREE.Mesh(paper, new THREE.MeshLambertMaterial({ color }));
    page.position.set(0, -0.45, -0.34 + i * 0.09);
    page.castShadow = page.receiveShadow = true;
    folder.add(page);
    return page;
  });

  // the cover turns about its bottom edge
  const hinge = new THREE.Group();
  hinge.position.copy(HINGE);
  const cover = new THREE.Mesh(outline, new THREE.MeshLambertMaterial({ map: art, alphaTest: 0.5, side: THREE.DoubleSide }));
  cover.position.copy(HINGE).negate();
  cover.receiveShadow = true;
  hinge.add(cover);
  folder.add(hinge);

  // the cord
  const twine = () => new THREE.MeshLambertMaterial({ color: 0x5a381d, transparent: true });
  const cord = (points: THREE.Vector3[]) => {
    const material = twine();
    const group = new THREE.Group();
    group.position.copy(KNOT);
    const curve = new THREE.CatmullRomCurve3(points.map((p) => p.clone().sub(KNOT)), false, "centripetal");
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 90, 0.062, 10), material);
    tube.castShadow = true;
    group.add(tube);
    for (const t of [0, 1]) {
      const end = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), material);
      end.position.copy(curve.getPoint(t));
      group.add(end);
    }
    folder.add(group);
    return { group, material };
  };
  // each arm of the cross runs to the edge of the folder and wraps round behind it
  const arm = (px: number, py: number) => cord([KNOT, at((880 + px) / 2, (640 + py) / 2, 0.14), at(px, py, 0.1), at(px, py, -0.3)]);
  const cross = [
    { ...arm(54, 640), to: new THREE.Vector2(-9, 0) },
    { ...arm(1480, 640), to: new THREE.Vector2(7, 0) },
    { ...arm(880, 105), to: new THREE.Vector2(0, 6) },
    { ...arm(880, 993), to: new THREE.Vector2(0, -4.5) },
  ];
  const tail = (pts: [number, number, number][]) => cord([KNOT, ...pts.map(([x, y, z]) => at(x, y, z))]);
  const left = tail([[815, 665, 0.35], [705, 695, 0.2], [695, 745, 0.28], [750, 800, 0.18], [730, 852, 0.3], [660, 885, 0.2], [645, 930, 0.16]]);
  const right = tail([[886, 690, 0.35], [990, 705, 0.2], [1012, 755, 0.3], [970, 820, 0.18], [990, 862, 0.3], [1060, 895, 0.2], [1105, 936, 0.16]]);
  const bow = cord([KNOT, at(842, 570, 0.4), at(840, 536, 0.45), at(868, 545, 0.4), at(880, 636, 0.3), at(893, 545, 0.4), at(920, 537, 0.45), at(918, 575, 0.4), at(881, 641, 0.24)]);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), twine());
  knot.position.copy(KNOT);
  knot.castShadow = true;
  folder.add(knot);

  const start = performance.now();
  let frame = 0;
  const draw = () => {
    const t = performance.now() - start;

    // it swings in at an angle and settles facing you, so the depth of it shows
    const arrive = outCubic(t, 0, 460);
    folder.position.y = (1 - arrive) * -1.4;
    folder.scale.setScalar(0.86 + 0.14 * arrive);
    folder.rotation.set(0.05 - 0.34 * (1 - arrive), -0.62 * (1 - arrive) - 0.13 * (1 - inOut(t, 420, 900)), -0.07 * (1 - arrive));

    const pull = inOut(t, 330, 640);
    for (const [end, side] of [[left, -1], [right, 1]] as const) {
      end.group.position.set(KNOT.x + side * 7.4 * pull, KNOT.y - 2.2 * pull, KNOT.z + 3 * Math.sin(Math.PI * pull * 0.8));
      end.group.rotation.set(-0.5 * pull, side * 0.6 * pull, -side * 0.75 * pull);
      end.material.opacity = 1 - clamp((pull - 0.55) / 0.45);
      end.group.visible = end.material.opacity > 0;
    }

    const undo = inOut(t, 480, 380);
    bow.group.scale.set(1 - undo + 0.35 * Math.sin(Math.PI * undo), 1 - undo, 1 - undo);
    bow.group.visible = undo < 1;
    knot.scale.setScalar(Math.max(0.001, 1 - inOut(t, 700, 180)));
    knot.visible = t < 880;

    const slip = clamp((t - 760) / 400) ** 2;
    for (const c of cross) {
      c.group.position.set(KNOT.x + c.to.x * slip, KNOT.y + c.to.y * slip, KNOT.z + 2.2 * slip);
      c.material.opacity = 1 - slip;
      c.group.visible = slip < 1;
    }

    hinge.rotation.x = 1.3 * inOut(t, 960, 620);
    pages.forEach((page, i) => {
      const rise = outCubic(t, 1070 + i * 70, 520);
      page.position.y = -0.45 + rise * (1.5 + i * 0.75);
      page.position.z = -0.34 + i * 0.09 + rise * i * 0.5;
      page.rotation.z = rise * [0.07, -0.055, 0.015][i];
    });

    const leave = clamp((t - 1430) / 320) ** 2;
    camera.zoom = 1 + 0.18 * leave;
    camera.updateProjectionMatrix();
    renderer.domElement.style.opacity = String(Math.min(clamp(t / 220), 1 - leave));

    renderer.render(scene, camera);
    frame = requestAnimationFrame(draw);
  };
  draw();

  return () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
    art.dispose();
    plain.dispose();
    sun.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };
}

export function EvidenceFolder({ title, count, onDone }: { title: string; count: number; onDone: () => void }) {
  const host = useRef<HTMLSpanElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    let gone = false;
    let stop: (() => void) | undefined;
    let timer = 0;
    const img = new window.Image();
    // never leave anyone waiting on the folder: if the cover is slow or 3D isn't available, move on
    const giveUp = window.setTimeout(() => done.current(), 2500);
    img.onload = () => {
      if (gone || !host.current) return;
      window.clearTimeout(giveUp);
      try {
        stop = play(host.current, img, title, count);
        timer = window.setTimeout(() => done.current(), FOLDER_MS);
      } catch {
        done.current();
      }
    };
    img.onerror = () => done.current();
    img.src = FOLDER_COVER;
    return () => {
      gone = true;
      window.clearTimeout(giveUp);
      window.clearTimeout(timer);
      stop?.();
    };
  }, [title, count]);

  return (
    <button type="button" className="ef" onClick={onDone} aria-label="Opening the case file. Press to skip.">
      <style>{CSS}</style>
      <span ref={host} className="ef-stage" />
    </button>
  );
}

const CSS = `
  .ef{ position:absolute; inset:0; display:block; width:100%; height:100%; padding:0; border:0; background:none; cursor:pointer; }
  .ev-dialog button.ef:focus-visible{ outline:none; }
  .ef-stage{ position:absolute; inset:0; display:block; pointer-events:none; }
  .ef-stage canvas{ display:block; opacity:0; }
`;
