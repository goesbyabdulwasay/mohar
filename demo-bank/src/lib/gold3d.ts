/**
 * The app's gold, drawn with three.js: the same coin, grains, taraazu and contour lines as the
 * launch film (design canvas, App screens board). Browser only: components/Gold3D.tsx imports
 * this module lazily, so three.js never reaches the server and loads only on screens that use it.
 *
 * Each scene is decoration. The figures it stands for are always printed as text beside it, the
 * canvas is labelled or hidden from screen readers, and when the device asks for reduced motion
 * a scene draws its last frame once and stops.
 */
import * as THREE from "three";
import { SEAL_PATH, SEAL_VIEWBOX } from "@/components/seal-path";

export type GoldScene = "coin" | "mint" | "scale" | "contours";

export interface SceneOptions {
  /** Taraazu only: false when the vault holds less than savers own (the beam stays tipped). */
  balanced?: boolean;
}

const GOLD = 0xe8b64a;
const [SEAL_X, SEAL_Y, SEAL_W, SEAL_H] = SEAL_VIEWBOX.split(" ").map(Number) as [
  number,
  number,
  number,
  number,
];

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);

/**
 * Starts a scene on the canvas and returns the function that stops it and frees the GPU memory.
 * Throws when WebGL is unavailable (the caller leaves the canvas empty).
 */
export function mount(canvas: HTMLCanvasElement, scene: GoldScene, options: SceneOptions = {}) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: scene !== "contours",
    alpha: true,
  });
  renderer.setPixelRatio(scene === "contours" ? 1 : Math.min(2, window.devicePixelRatio));
  renderer.toneMapping = scene === "contours" ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const built = scene === "contours" ? contours() : objectScene(renderer, scene, options);
  let stopped = false;
  let frame = 0;
  const start = performance.now();

  const resize = () => {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    renderer.setSize(width, height, false);
    built.resize(width / height);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const draw = (now: number) => {
    if (stopped) return;
    // Reduced motion: the final, resting frame (scenes settle within 12 s).
    built.update(reduce ? 12 : (now - start) / 1000);
    renderer.render(built.scene, built.camera);
    if (!reduce) frame = requestAnimationFrame(draw);
  };
  // The stamp waits for Poppins, so the coin is drawn once the font is ready.
  void built.ready.then(() => {
    if (!stopped) frame = requestAnimationFrame(draw);
  });

  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    built.dispose();
    renderer.dispose();
    // Hand the WebGL context back now: browsers allow only a few at once, and every screen
    // with gold opens one.
    renderer.forceContextLoss();
  };
}

interface Built {
  scene: THREE.Scene;
  camera: THREE.Camera;
  ready: Promise<unknown>;
  update(t: number): void;
  resize(aspect: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------- contour lines

/** Slow gold isolines of value noise on a transparent ground, as in the film's background. */
function contours(): Built {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { t: { value: 0 }, aspect: { value: 1 } },
    vertexShader: "varying vec2 v; void main() { v = uv; gl_Position = vec4(position, 1.0); }",
    fragmentShader: `
      varying vec2 v;
      uniform float t;
      uniform float aspect;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 p = (v - 0.5) * vec2(aspect, 1.0) * 2.6;
        float f = noise(p + vec2(t * 0.012, 0.0)) * 0.62 + noise(p * 2.1 - vec2(0.0, t * 0.009)) * 0.3;
        float k = f * 8.0;
        float d = abs(fract(k) - 0.5);
        float w = fwidth(k);
        float line = 1.0 - smoothstep(w * 0.4, w * 1.2, d);
        gl_FragColor = vec4(0.80, 0.62, 0.30, line * 0.38);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  scene.add(quad);
  return {
    scene,
    camera,
    ready: Promise.resolve(),
    update: (t) => {
      material.uniforms.t!.value = t;
    },
    resize: (aspect) => {
      material.uniforms.aspect!.value = aspect;
    },
    dispose: () => {
      quad.geometry.dispose();
      material.dispose();
    },
  };
}

// ---------------------------------------------------------------- coin, grains, taraazu

function objectScene(
  renderer: THREE.WebGLRenderer,
  kind: Exclude<GoldScene, "contours">,
  options: SceneOptions,
): Built {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 100);
  const key = new THREE.DirectionalLight(0xfff1d6, 2.2);
  key.position.set(-3, 6, 4);
  scene.add(key, new THREE.HemisphereLight(0xfff4e6, 0x15100c, 0.45));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(studio(), 0.02);
  scene.environment = envTarget.texture;
  pmrem.dispose();

  const disposables: { dispose(): void }[] = [envTarget];
  const gold = (roughness: number) => {
    const m = new THREE.MeshStandardMaterial({
      color: GOLD,
      metalness: 1,
      roughness,
      envMapIntensity: 1.4,
    });
    disposables.push(m);
    return m;
  };
  const geometry = <G extends THREE.BufferGeometry>(g: G) => {
    disposables.push(g);
    return g;
  };

  const ready = document.fonts?.load("800 40px Poppins").catch(() => []) ?? Promise.resolve();
  let update: (t: number) => void = () => {};

  if (kind === "coin") {
    const coin = makeCoin(gold, geometry, disposables, ready);
    coin.rotation.x = 1.25;
    scene.add(coin);
    camera.position.set(0, 0, 4.4);
    update = (t) => {
      coin.rotation.z = t * 0.6;
      coin.rotation.x = 1.25 + Math.sin(t * 0.7) * 0.08;
      key.position.x = Math.sin(t * 0.5) * 5;
    };
  } else if (kind === "mint") {
    // Grains fall into a disc, then the struck coin fades in where they landed.
    const coin = makeCoin(gold, geometry, disposables, ready);
    scene.add(coin);
    const count = 900;
    const grains = new THREE.InstancedMesh(
      geometry(new THREE.IcosahedronGeometry(0.03, 0)),
      gold(0.25),
      count,
    );
    scene.add(grains);
    const drop = Array.from({ length: count }, () => {
      const r = Math.sqrt(Math.random()) * 0.95;
      const a = Math.random() * Math.PI * 2;
      return {
        x: r * Math.cos(a),
        z: r * Math.sin(a),
        from: 2.5 + Math.random() * 2,
        delay: Math.random() * 1.2,
        fall: 0.5 + Math.random() * 0.3,
      };
    });
    const dummy = new THREE.Object3D();
    const coinMaterials = collectMaterials(coin);
    coinMaterials.forEach((m) => (m.transparent = true));
    camera.position.set(0, 4.2, 4.2);
    camera.lookAt(0, 0.2, 0);
    update = (t) => {
      drop.forEach((g, i) => {
        const p = clamp01((t - g.delay) / g.fall);
        dummy.position.set(g.x, g.from * (1 - p * p) + 0.09, g.z);
        dummy.scale.setScalar(t < g.delay ? 0 : 1 - easeOut((t - 1.9) / 0.4));
        dummy.updateMatrix();
        grains.setMatrixAt(i, dummy.matrix);
      });
      grains.instanceMatrix.needsUpdate = true;
      const shown = easeOut((t - 1.6) / 0.5);
      coin.visible = shown > 0.01;
      coinMaterials.forEach((m) => (m.opacity = shown));
      coin.rotation.y = 0.4 + Math.max(0, t - 2) * 0.2;
    };
  } else {
    update = makeScale(
      scene,
      camera,
      gold,
      geometry,
      disposables,
      ready,
      options.balanced !== false,
    );
  }

  return {
    scene,
    camera,
    ready,
    update,
    resize: (aspect) => {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/** A soft studio for reflections: warm top, dark floor, three light panels. */
function studio(): THREE.Scene {
  const env = new THREE.Scene();
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, 0, 128);
  (
    [
      [0, "#fbf6ec"],
      [0.3, "#cdbfa6"],
      [0.46, "#4a3f32"],
      [0.52, "#efe6d4"],
      [0.6, "#2e271f"],
      [1, "#0e0c0a"],
    ] as const
  ).forEach(([at, colour]) => g.addColorStop(at, colour));
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 128);
  const sky = new THREE.CanvasTexture(c);
  sky.colorSpace = THREE.SRGBColorSpace;
  env.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(20, 24, 12),
      new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide }),
    ),
  );
  (
    [
      [-6, 6, 3, 3.6],
      [7, 4, -1, 2.6],
      [0, 9, -5, 4.5],
    ] as const
  ).forEach(([a, b, d, s]) => {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(s * 2, s),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
    );
    panel.position.set(a, b, d);
    panel.lookAt(0, 0, 0);
    env.add(panel);
  });
  return env;
}

/** The coin's face: bead ring, the seal, "mohar" and the fineness, as a grey height map. */
function stamp(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const x = c.getContext("2d")!;
  x.fillStyle = "#7a7a7a";
  x.fillRect(0, 0, 512, 512);
  x.strokeStyle = "#dcdcdc";
  x.lineWidth = 6;
  x.beginPath();
  x.arc(256, 256, 215, 0, Math.PI * 2);
  x.stroke();
  x.fillStyle = "#e6e6e6";
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    x.beginPath();
    x.arc(256 + 198 * Math.cos(a), 256 + 198 * Math.sin(a), 4, 0, Math.PI * 2);
    x.fill();
  }
  const sealHeight = 165;
  const scale = sealHeight / SEAL_H;
  x.save();
  x.translate(256 - (SEAL_W * scale) / 2, 205 - sealHeight / 2);
  x.scale(scale, scale);
  x.translate(-SEAL_X, -SEAL_Y);
  x.fillStyle = "#f2f2f2";
  x.fill(new Path2D(SEAL_PATH), "evenodd");
  x.restore();
  x.fillStyle = "#ececec";
  x.textAlign = "center";
  x.font = "800 40px Poppins, sans-serif";
  x.fillText("mohar", 256, 348);
  x.font = "600 18px Poppins, sans-serif";
  x.fillText("999.9 · 24K", 256, 380);
  return c;
}

function makeCoin(
  gold: (roughness: number) => THREE.MeshStandardMaterial,
  geometry: <G extends THREE.BufferGeometry>(g: G) => G,
  disposables: { dispose(): void }[],
  ready: Promise<unknown>,
): THREE.Group {
  const face = gold(0.34);
  const back = gold(0.34);
  // Draw the stamp once Poppins has loaded; until then the faces are plain gold.
  void ready.then(() => {
    const front = new THREE.CanvasTexture(stamp());
    const mirrored = front.clone();
    // The bottom face is seen from below, so its stamp is flipped to read the right way.
    mirrored.wrapS = THREE.RepeatWrapping;
    mirrored.repeat.x = -1;
    mirrored.needsUpdate = true;
    disposables.push(front, mirrored);
    for (const [m, t] of [
      [face, front],
      [back, mirrored],
    ] as const) {
      m.bumpMap = t;
      m.bumpScale = 0.06;
      m.roughnessMap = t;
      m.needsUpdate = true;
    }
  });
  const coin = new THREE.Group();
  coin.add(
    new THREE.Mesh(geometry(new THREE.CylinderGeometry(1, 1, 0.17, 120)), [gold(0.18), face, back]),
  );
  for (const side of [1, -1]) {
    const rim = new THREE.Mesh(geometry(new THREE.TorusGeometry(0.97, 0.032, 10, 120)), gold(0.18));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = side * 0.085;
    coin.add(rim);
  }
  return coin;
}

function collectMaterials(object: THREE.Object3D): THREE.Material[] {
  const found = new Set<THREE.Material>();
  object.traverse((o) => {
    if (o instanceof THREE.Mesh)
      ([] as THREE.Material[]).concat(o.material).forEach((m) => found.add(m));
  });
  return [...found];
}

/**
 * The taraazu: a coin on the left pan, the ledger on the right. The ledger drops in, the beam
 * swings and settles level (1 : 1). When the reserve is short it settles tipped toward the
 * ledger instead, so the picture never claims more than the figures beside it.
 */
function makeScale(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  gold: (roughness: number) => THREE.MeshStandardMaterial,
  geometry: <G extends THREE.BufferGeometry>(g: G) => G,
  disposables: { dispose(): void }[],
  ready: Promise<unknown>,
  balanced: boolean,
): (t: number) => void {
  const metal = gold(0.16);
  const group = new THREE.Group();
  scene.add(group);
  const add = (g: THREE.BufferGeometry, x: number, y: number, z = 0) => {
    const mesh = new THREE.Mesh(geometry(g), metal);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  add(new THREE.CylinderGeometry(0.7, 0.8, 0.12, 48), 0, 0.06);
  add(new THREE.CylinderGeometry(0.05, 0.07, 2.4, 24), 0, 1.3);
  add(new THREE.SphereGeometry(0.09, 20, 12), 0, 2.55);
  const beam = new THREE.Group();
  beam.position.y = 2.5;
  group.add(beam);
  const bar = new THREE.Mesh(geometry(new THREE.CylinderGeometry(0.04, 0.04, 3.4, 16)), metal);
  bar.rotation.z = Math.PI / 2;
  beam.add(bar);

  const HANG = 1.35;
  const pan = () => {
    const p = new THREE.Group();
    p.add(new THREE.Mesh(geometry(new THREE.CylinderGeometry(0.75, 0.55, 0.08, 48)), metal));
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const from = new THREE.Vector3(0.6 * Math.cos(a), 0.04, 0.6 * Math.sin(a));
      const span = new THREE.Vector3(0, HANG, 0).sub(from);
      const rod = new THREE.Mesh(
        geometry(new THREE.CylinderGeometry(0.008, 0.008, span.length(), 6)),
        metal,
      );
      rod.position.copy(from).addScaledVector(span, 0.5);
      rod.quaternion.setFromUnitVectors(up, span.normalize());
      p.add(rod);
    }
    group.add(p);
    return p;
  };
  const left = pan();
  const right = pan();
  const coin = makeCoin(gold, geometry, disposables, ready);
  coin.scale.setScalar(0.5);
  coin.position.y = 0.13;
  left.add(coin);

  // The ledger: a cream slab with "1 : 1" on top.
  const label = document.createElement("canvas");
  label.width = 256;
  label.height = 160;
  const lx = label.getContext("2d")!;
  const paper = new THREE.MeshStandardMaterial({ color: 0xefe8dd, roughness: 0.55 });
  const top = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  disposables.push(paper, top);
  void ready.then(() => {
    lx.fillStyle = "#efe8dd";
    lx.fillRect(0, 0, 256, 160);
    lx.fillStyle = "#2a1a10";
    lx.textAlign = "center";
    lx.font = "800 64px Poppins, sans-serif";
    lx.fillText("1 : 1", 128, 102);
    const texture = new THREE.CanvasTexture(label);
    texture.colorSpace = THREE.SRGBColorSpace;
    disposables.push(texture);
    top.map = texture;
    top.needsUpdate = true;
  });
  const ledger = new THREE.Mesh(geometry(new THREE.BoxGeometry(1.1, 0.18, 0.7)), [
    paper,
    paper,
    top,
    paper,
    paper,
    paper,
  ]);
  group.add(ledger);

  group.scale.setScalar(0.85);
  group.rotation.y = -0.15;
  camera.position.set(0, 3.3, 7.4);
  camera.lookAt(0, 1.1, 0);

  const rest = balanced ? 0 : -0.12;
  return (t) => {
    // Left pan down until the ledger lands, then a damped swing to rest.
    const angle =
      t < 1.2 ? 0.3 : rest + (0.3 - rest) * Math.exp(-(t - 1.2) * 2.2) * Math.cos((t - 1.2) * 4.2);
    beam.rotation.z = angle;
    const ex = 1.7 * Math.cos(angle);
    const ey = 1.7 * Math.sin(angle);
    left.position.set(-ex, 2.5 - ey - HANG, 0);
    right.position.set(ex, 2.5 + ey - HANG, 0);
    const landed = easeOut((t - 0.3) / 0.9);
    ledger.visible = t > 0.3;
    ledger.position.set(ex, right.position.y + 0.13 + (1 - landed) * 2.4, 0);
  };
}
