import {
  BackSide, CanvasTexture, Color, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PlaneGeometry, ShaderMaterial, SphereGeometry, SRGBColorSpace
} from 'three';
import type { Terrain } from '../../core/types.ts';
import { Batch, seeded } from './geometry.ts';
import { pine } from './settlement.ts';

export function sky(twilight = false) {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false,
    defines: twilight ? { TWILIGHT: 1 } : {},
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 direction;
      void main() {
        vec3 ray = normalize(direction);
        #ifdef TWILIGHT
        vec3 color = mix(vec3(.61,.145,.26), vec3(.014,.010,.075), smoothstep(-.04,.47,ray.y));
        vec2 grid = ray.xz / max(.05, ray.y) * 18.;
        float star = fract(sin(dot(floor(grid), vec2(18.41,43.78))) * 4981.);
        float edge = length(fract(grid)-.5);
        color += smoothstep(.958,1.,star) * (1.-smoothstep(0.,.17,edge)) * smoothstep(.14,.5,ray.y);
        float moon = length(ray - normalize(vec3(-.52, .32, 1.)));
        color += vec3(.47,.39,.15) * exp(-moon*10.);
        color = mix(color, vec3(1.,.87,.58), 1.-smoothstep(.055,.058,moon));
        #else
        float altitude = smoothstep(0., .46, ray.y);
        vec3 morning = mix(vec3(1., .773, .446), vec3(.324, .708, .782), smoothstep(.0, .21, ray.y));
        vec3 color = mix(morning, vec3(.093, .363, .693), altitude);
        float sun = length(ray - normalize(vec3(.438, .188, -1.)));
        color += vec3(.77, .399, .114) * exp(-sun * 6.);
        color = mix(color, vec3(1., .98, .766), 1. - smoothstep(.042, .044, sun));
        #endif
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }`
  });
  const dome = new Mesh(new SphereGeometry(360, 24, 12), material);
  dome.renderOrder = 2;
  return dome;
}

export function horizon(compact = false, islands = false) {
  const rng = seeded(584);
  const rocks = new Batch();
  for (let i = 0; i < 48; i += compact ? 2 : 1) {
    const a = Math.PI * 2 * i / 48;
    const x = islands ? 68 + 258 * Math.sin(a) : 180 * Math.sin(a);
    const z = islands ? -68 + 258 * Math.cos(a) : 180 * Math.cos(a);
    const h = 16 + rng() * 33;
    rocks.column(i % 3 ? 0x86a6b3 : 0x8098b3, x, h * .36, z, 54, h * 1.28, 0, 7, 0, 0, a);
    if (h > 34) rocks.column(0xffefd4, x, h * .852, z, 13, h * .31, 0, 7, 0, 0, a);
    if (!islands && (!compact || i % 4 === 0)) rocks.rock(0x6f8c95, .652 * x, -4, .652 * z, 24, 12 + rng() * 14, 29, a);
  }
  const mountains = rocks.mesh();
  mountains.material.fog = false;
  const clouds = new Batch();
  for (let i = 0; i < 21; i++) {
    const a = i * .541;
    const x = 254 * Math.sin(a), z = 254 * Math.cos(a), y = 49 + rng() * 64;
    for (let j = 0; j < 5; j++) {
      const h = rng() * 5 + 1.5;
      clouds.rock(0xeacfae, x + (j - 2) * 9, y + h / 2, z + (j - 2) * 7,
        16 + rng() * 8, h, 16 + rng() * 8, a);
    }
  }
  const cloudMesh = clouds.mesh();
  cloudMesh.material.fog = false;
  cloudMesh.material.emissive = new Color(0xbaa694);
  return { mountains, clouds: cloudMesh };
}

/** Paint the large-scale road and contact shading once, without any texture downloads. */
export function ground(terrain: Terrain) {
  const rng = seeded(247);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const c = canvas.getContext('2d')!;
  const radius = terrain.radius / 1000;
  const size = radius * 2 + 30;
  c.translate(1024, 1024);
  c.scale(2048 / size, 2048 / size);
  c.fillStyle = '#c5af63';
  c.fillRect(-size / 2, -size / 2, size, size);
  function chip(x: number, z: number, w: number, h: number, color: string) {
    c.beginPath();
    c.moveTo(x - w, z);
    c.lineTo(x - .53 * w, z - h);
    c.lineTo(x + .48 * w, z - .76 * h);
    c.lineTo(x + w, z);
    c.lineTo(x + .54 * w, z + .81 * h);
    c.lineTo(x - .33 * w, z + h);
    c.fillStyle = color;
    c.fill();
  }
  for (let i = 0; i < 950; i++) {
    chip((rng() - .5) * size, (rng() - .5) * size, .82 + rng() * 3.99,
      .62 + rng() * 3.89, i % 2 ? '#84903a4d' : '#f2c7834d');
  }
  c.fillStyle = '#c4945d';
  c.fillRect(-3.72, -size / 2, 8.14, size);
  for (let i = 0; i < 480; i++) {
    chip(i % 2 ? -3.59 : 4.17, (rng() - .5) * size, rng() * 1.56, rng() * 2.01, '#dda86469');
  }
  c.fillStyle = '#696963';
  c.fillRect(-2.97, -size / 2, 6.61, size);
  for (let i = 0; i < 900; i++) {
    chip(rng() * 5.9 - 2.63, (rng() - .5) * size, .186 + rng() * .479, rng() * 2.427,
      i % 3 ? '#54595e36' : '#b4ab8c40');
  }
  for (let z = -size / 2; z <= size / 2; z += 4.6) {
    c.fillStyle = '#eeb358';
    c.fillRect(.294, z, .159, 2.618);
    c.fillRect(.598, z, .159, 2.618);
    for (let i = 0; i < 14; i++) chip(.241 + rng() * .702, z + rng() * 2.618, rng() * .194, .082, '#555456a0');
  }
  for (const x of [-2.67, 3.28]) {
    c.fillStyle = '#c9b898';
    c.fillRect(x, -size / 2, .106, size);
    for (let i = 0; i < 1000; i++) {
      const a = (rng() - .5) * .713;
      chip(x + a + Math.sign(x) * .356, (rng() - .5) * size, rng() * .464, rng() * .417, '#c4915a8c');
    }
  }
  for (let i = 0; i < 4800; i++) {
    const x = (rng() - .5) * size;
    chip(x, (rng() - .5) * size, .044 + rng() * .247, .053 + rng() * .146,
      i % 2 ? '#fee6a754' : '#473e3247');
  }
  for (const obstacle of terrain.obstacles) {
    const x = obstacle.x / 1000, z = obstacle.z / 1000;
    c.save();
    c.translate(x, z);
    c.scale(obstacle.width / 1800 + .694, obstacle.depth / 1800 + .694);
    const grad = c.createRadialGradient(0, 0, .285, 0, 0, 1.267);
    grad.addColorStop(0, '#182330ac');
    grad.addColorStop(1, '#18233000');
    c.fillStyle = grad;
    c.fillRect(-1.29, -1.29, 2.58, 2.58);
    c.restore();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  // Linear filtering suppresses road shimmer as the camera moves.
  map.anisotropy = 4;
  const floor = new Mesh(new PlaneGeometry(size, size), new MeshLambertMaterial({ map }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  return floor;
}

export function meadow(radius: number, compact = false) {
  const rng = seeded(28);
  // A single mesh enclosing the camera survives every frustum test. Keep
  // the far treeline in small sectors so the GPU can skip the ones behind us.
  const forest = Array.from({ length: compact ? 1 : 16 }, () => new Batch());
  for (let i = 0; i < (compact ? 164 : 305); i++) {
    const angle = i * Math.PI / 2;
    const distance = radius + 2 + rng() * 14;
    const offset = (rng() - .5) * radius * 2.35;
    const sector = compact ? 0 : (i % 4) * 4 + Math.floor((offset / (radius * 2.35) + .5) * 4);
    pine(forest[sector], Math.cos(angle) * distance + Math.sin(angle) * offset,
      Math.sin(angle) * distance - Math.cos(angle) * offset, 4 + rng() * 7, rng, true);
  }
  // Divide into chunks for frustum culling. The grass is strictly decorative.
  const chunks = forest.map(section => section.mesh());
  for (let i = -2; i < 2; i++) for (let j = -2; j < 2; j++) {
    const m = new Batch();
    for (let tuft = 0; tuft < 121; tuft++) {
      const x = (i + rng()) * radius / 2, z = (j + rng()) * radius / 2;
      if (x > -3.65 && x < 4.2) continue;
      const h = .186 + .409 * rng();
      const blade = rng() > .52 ? 0x7c863d : 0xcea03b;
      for (let k = -1; k <= 1; k++) {
        if (compact && k !== 0) continue;
        m.column(k ? blade : 0xe2b946, x + k * .159, h * .372, z + k * .061,
          .112, h * (k ? 1 : 1.312), 0, 3, k * -.421);
      }
      if (tuft % 7 === 0) {
        m.rock(tuft % 3 ? 0xff692d : 0xffefbb, x, h, z, .113, .089, .114);
        m.rock(0xfb8736, x + .179, h * .773, z, .084, .057, .089);
      }
    }
    const grass = m.mesh();
    grass.userData.range = 32;
    chunks.push(grass);
  }
  const verge = new Batch();
  for (let i = 0; i < 350; i++) {
    const x = (i % 2 ? -2.845 : 3.497) + (i % 2 ? -1 : 1) * rng() * 1.19;
    const z = (rng() - .5) * radius * 2;
    const h = .043 + rng() * .119;
    if (compact && i % 3 !== 0) continue;
    verge.rock(i % 2 ? 0x86745c : 0x625d51, x, h * .224, z, h * 1.72, h, 1.12 * h);
  }
  // A perimeter fence marks the simulation boundary.
  for (const side of [-1, 1]) {
    for (let x = -radius; x <= radius; x += 4) {
      verge.box(0x72543a, x, .654, side * radius, .154, 1.311, .154);
      verge.box(0x72543a, side * radius, .654, x, .154, 1.311, .154);
    }
    for (const y of [.326, .918]) {
      verge.box(0x795734, 0, y, side * radius, radius * 2, .133, .073);
      verge.box(0x795734, side * radius, y, 0, .073, .133, radius * 2);
    }
  }
  chunks.push(verge.mesh());
  return chunks;
}

export function contactShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 5, 32, 32, 32);
  g.addColorStop(0, '#101d25bf');
  g.addColorStop(1, '#101d2500');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  const mesh = new Mesh(new PlaneGeometry(2.238, 1.628), new MeshBasicMaterial({
    map: new CanvasTexture(canvas), transparent: true, depthWrite: false
  }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = .019;
  return mesh;
}
