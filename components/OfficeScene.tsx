"use client";

import { useEffect, useRef, useState } from "react";
import type { Evidence } from "@/lib/caseFile";

// The scene of the dispute, modelled in Blender (scenes/office.blend) and exported to
// public/scenes/office.glb. Walk with W A S D or the arrow keys, drag to look around.
// Each exhibit found somewhere in the room has a marker on the empty named Hotspot_<spot>.

type Props = {
  evidence: Evidence[];
  /** Frame this exhibit's spot, like a scene photo. */
  focus?: string | null;
  onOpen?: (id: string) => void;
};

const ROOM = { minX: -3.7, maxX: 3.7, minZ: -2.7, maxZ: 2.7 };
const EYE = 1.6;

export function OfficeScene({ evidence, focus, onOpen }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const markerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const placed = evidence.filter((e) => e.spot);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let stop = false;
    let cleanup = () => {};
    void (async () => {
      const THREE = await import("three");
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      if (stop) return;
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      el.prepend(renderer.domElement);
      renderer.domElement.tabIndex = 0;
      renderer.domElement.setAttribute("aria-label", "The office. Use W A S D or the arrow keys to walk, drag to look around.");

      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#e9e8e5");
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 1.6));
      const sun = new THREE.DirectionalLight(0xfff3e0, 1.4);
      sun.position.set(5, 6, 2);
      scene.add(sun);
      const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 50);

      let spots: Record<string, InstanceType<typeof THREE.Vector3>> = {};
      try {
        const gltf = await new GLTFLoader().loadAsync("/scenes/office.glb");
        if (stop) return;
        scene.add(gltf.scene);
        const glow = new THREE.MeshBasicMaterial({ color: 0xfbfaf6 });
        gltf.scene.traverse((o) => {
          if (o.name.startsWith("CeilLight")) (o as InstanceType<typeof THREE.Mesh>).material = glow;
          if (o.name.startsWith("Hotspot_")) spots[o.name.slice(8)] = o.getWorldPosition(new THREE.Vector3());
        });
        setState("ready");
      } catch {
        setState("failed");
        spots = {};
      }

      // Where to stand: at the door, or a step back from the exhibit's spot, looking at it.
      let yaw = 0, pitch = -0.08;
      const pos = new THREE.Vector3(-0.9, EYE, 2.4);
      const target = focus ? spots[evidence.find((e) => e.id === focus)?.spot ?? ""] : undefined;
      if (target) {
        // Step 1.5 m from the spot toward the middle of the room.
        const toward = new THREE.Vector3(-target.x, 0, -target.z);
        if (toward.lengthSq() < 0.01) toward.set(0, 0, 1);
        pos.set(target.x, EYE, target.z).add(toward.setLength(1.5));
        pos.x = Math.min(ROOM.maxX, Math.max(ROOM.minX, pos.x));
        pos.z = Math.min(ROOM.maxZ, Math.max(ROOM.minZ, pos.z));
        const d = target.clone().sub(pos);
        yaw = Math.atan2(-d.x, -d.z);
        pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      }

      const keys = new Set<string>();
      const down = (e: KeyboardEvent) => {
        if (!["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) return;
        e.preventDefault();
        keys.add(e.code);
      };
      const up = (e: KeyboardEvent) => keys.delete(e.code);
      const canvas = renderer.domElement;
      canvas.addEventListener("keydown", down);
      canvas.addEventListener("keyup", up);
      canvas.addEventListener("blur", () => keys.clear());
      let drag: { x: number; y: number } | null = null;
      const pd = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); canvas.focus(); };
      const pm = (e: PointerEvent) => {
        if (!drag) return;
        yaw += (e.clientX - drag.x) * 0.005;
        pitch = Math.max(-1.2, Math.min(1.2, pitch + (e.clientY - drag.y) * 0.004));
        drag = { x: e.clientX, y: e.clientY };
      };
      const pu = () => { drag = null; };
      canvas.addEventListener("pointerdown", pd);
      canvas.addEventListener("pointermove", pm);
      canvas.addEventListener("pointerup", pu);
      canvas.addEventListener("pointercancel", pu);

      const resize = () => {
        const w = el.clientWidth, h = el.clientHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();

      const v = new THREE.Vector3();
      let last = performance.now();
      let raf = 0;
      const tick = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const fwd = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
        const side = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
        const turn = (keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0);
        yaw += turn * 1.6 * dt;
        const speed = 1.8 * dt;
        pos.x += (-Math.sin(yaw) * fwd + Math.cos(yaw) * side) * speed;
        pos.z += (-Math.cos(yaw) * fwd - Math.sin(yaw) * side) * speed;
        pos.x = Math.min(ROOM.maxX, Math.max(ROOM.minX, pos.x));
        pos.z = Math.min(ROOM.maxZ, Math.max(ROOM.minZ, pos.z));
        camera.position.copy(pos);
        camera.rotation.set(pitch, yaw, 0, "YXZ");
        renderer.render(scene, camera);

        const w = el.clientWidth, h = el.clientHeight;
        for (const ev of placed) {
          const m = markerRefs.current[ev.id];
          const p = spots[ev.spot!];
          if (!m || !p) continue;
          v.copy(p).project(camera);
          const behind = v.z > 1;
          m.style.opacity = behind ? "0" : "1";
          m.style.pointerEvents = behind ? "none" : "auto";
          m.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%)`;
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        renderer.dispose();
        scene.traverse((o) => {
          const mesh = o as unknown as { geometry?: { dispose: () => void }; material?: { dispose: () => void } | { dispose: () => void }[] };
          mesh.geometry?.dispose();
          (Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []).forEach((m) => m.dispose());
        });
        canvas.remove();
      };
    })();
    return () => { stop = true; cleanup(); };
    // The scene is built once per exhibit list and focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, evidence.map((e) => `${e.id}:${e.spot ?? ""}`).join(",")]);

  return (
    <div ref={host} className="os-root">
      <style>{CSS}</style>
      {placed.map((e) => (
        <button key={e.id} ref={(n) => { markerRefs.current[e.id] = n; }} type="button" className={`os-mark${focus === e.id ? " on" : ""}`}
          onClick={() => onOpen?.(e.id)} aria-label={`${e.id}: ${e.title}`} title={e.title}>
          <span>{e.id}</span>
        </button>
      ))}
      {state === "loading" && <p className="os-note">Loading the office…</p>}
      {state === "failed" && <p className="os-note">The 3D scene couldn&apos;t load in this browser.</p>}
      {state === "ready" && <p className="os-help">W A S D or arrow keys to walk · drag to look · click a marker to open the exhibit</p>}
    </div>
  );
}

const CSS = `
  .os-root{ position:relative; width:100%; height:100%; min-height:320px; overflow:hidden; border-radius:10px; background:#e9e8e5; }
  .os-root canvas{ display:block; width:100%; height:100%; outline:none; cursor:grab; touch-action:none; }
  .os-root canvas:active{ cursor:grabbing; }
  .os-root canvas:focus-visible{ box-shadow:inset 0 0 0 2px #4c4c4c; }
  .os-mark{ position:absolute; left:0; top:0; display:flex; align-items:center; justify-content:center; min-width:30px; height:30px; padding:0 8px; border-radius:15px; cursor:pointer;
    font:inherit; font-size:11px; font-weight:700; color:#1b1b1b; border:1px solid rgba(255,255,255,0.95);
    background:rgba(255,255,255,0.72); -webkit-backdrop-filter:blur(8px); backdrop-filter:blur(8px); box-shadow:0 3px 10px rgba(0,0,0,0.18); transition:opacity 160ms linear; }
  .os-mark.on{ background:#1b1b1b; color:#fff; border-color:#1b1b1b; }
  .os-mark:focus-visible{ outline:2px solid #4c4c4c; outline-offset:2px; }
  .os-note, .os-help{ position:absolute; left:12px; bottom:10px; margin:0; font-size:11px; color:#4c4c4c; background:rgba(255,255,255,0.7); padding:4px 10px; border-radius:12px; pointer-events:none; }
  .os-note{ top:50%; bottom:auto; left:50%; transform:translate(-50%,-50%); }
`;
