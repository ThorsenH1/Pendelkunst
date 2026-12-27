import * as THREE from 'three';
import { PAPER } from '../physics';

// The sheet and floor share world-space window lighting. Approximate an area
// light by projecting the pail onto the receiver with height-dependent blur.
const vertexShader = `
  varying vec2 tex;
  varying vec3 world;
  void main() {
    tex = uv;
    vec4 p = modelMatrix * vec4(position, 1.);
    world = p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`;

const lighting = `
  varying vec2 tex;
  varying vec3 world;
  uniform vec3 bob;
  uniform vec2 centre;
  uniform float pivot;
  uniform bool rig;
  uniform bool overhead;

  float noise(vec2 p) {
    vec3 a = fract(p.xyx * vec3(.1031,.1030,.0973));
    a += dot(a, a.yzx + 33.33);
    return fract((a.x + a.y) * a.z);
  }
  float windowLight(vec2 p) {
    vec2 w = mat2(.925, .38, -.38, .925) * p;
    float side = 1. - smoothstep(.35, 1.67, w.x + .16*w.y);
    float pane = smoothstep(-1.55, -.48, w.y) * (1.-smoothstep(.65,1.80,w.y));
    float mullion = 1.-.52*(1.-smoothstep(.01,.14,abs(w.x + .90)));
    float rail = 1.-.36*(1.-smoothstep(.02,.12,abs(w.y + .91)));
    return side * pane * mullion * rail;
  }
  float shadow(vec2 p) {
    if (!rig) return 1.;
    vec2 ray = vec2(.72,.38);
    vec2 b = bob.xz + ray * bob.y;
    vec2 a = p - b;
    float penumbra = bob.y * .21;
    float body = (1. - smoothstep(.085 - penumbra, .142 + penumbra, length(a * vec2(.76, 1.)))) * .55;
    float occlusion = exp(-dot(p-bob.xz,p-bob.xz) / (.028 + .35*bob.y*bob.y)) * .23;
    vec2 rope = ray*pivot - b;
    float t = clamp(dot(a,rope) / max(dot(rope,rope), .00001), 0., 1.);
    float blur = mix(bob.y,pivot,t) * .16;
    float line = (1. - smoothstep(0., blur, length(a - rope*t))) * .06;
    return 1. - (body+occlusion+line) / (1. + 2.25*bob.y);
  }
`;

const paperShader = lighting + `
  uniform sampler2D art;
  uniform vec3 ground;
  float thickness(vec2 u) { return min(1.,length(ground-texture2D(art,u).rgb)*1.35); }
  void main() {
    vec3 c = texture2D(art,tex).rgb;
    if (!overhead) {
      float wet = min(1.,length(ground-c)*1.35);
      float light = windowLight(world.xz);
      float grain = noise(gl_FragCoord.xy);
      c *= mix(vec3(.60,.63,.68),vec3(.97,.96,.93), light);
      c *= .972 + grain*.052;
      // A shallow ridge along each bead catches the window at grazing angles.
      if (wet>.035) {
        vec2 d = vec2(.00075,0.);
        vec3 n = normalize(vec3(thickness(tex-d.xy)-thickness(tex+d.xy),1.65,
                                thickness(tex+d.yx)-thickness(tex-d.yx)));
        vec3 v = normalize(cameraPosition-world);
        vec3 h = normalize(v+normalize(vec3(-.72,1.,-.38)));
        c *= .92+.17*n.y-.16*n.x;
        c += wet*(.22*pow(max(dot(n,h),0.),54.)+.035*pow(1.-max(dot(v,n),0.),3.));
      }
      c *= shadow(world.xz);
    }
    gl_FragColor = vec4(c,1.);
    #include <colorspace_fragment>
  }
`;

const floorShader = lighting + `
  uniform sampler2D surface;
  uniform bool loaded;
  void main() {
    vec2 p = world.xz;
    vec3 albedo = loaded ? texture2D(surface,p/3.8 + .46).rgb : vec3(.25);
    float sky = windowLight(p);
    vec3 c = mix(albedo,vec3(dot(albedo,vec3(.33))),.38) *
        mix(vec3(.29,.32,.37), vec3(1.06,1.00,.93), sky);
    vec2 outside = max(abs(p-centre-vec2(.002,.003)) - .9, 0.);
    float edge = length(outside);
    c *= 1.-.52*exp(-edge*140.)-.19*exp(-edge*42.);
    c *= shadow(p);
    float v = smoothstep(.88,2.7,length(p));
    c *= 1.-.36*v;
    gl_FragColor = vec4(c,1.);
    #include <colorspace_fragment>
  }
`;

export function makeSurfaces(source: HTMLCanvasElement, repaint: () => void) {
  const art = new THREE.CanvasTexture(source);
  art.colorSpace = THREE.SRGBColorSpace;
  art.anisotropy = 4;
  const common = {
    bob: { value: new THREE.Vector3() }, pivot: { value: 1 },
    centre: { value: new THREE.Vector2() }, rig: { value: true }, overhead: { value: false },
  };
  const ground = new THREE.Color();
  const geometry = new THREE.PlaneGeometry(PAPER, PAPER, 72, 72).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    // Small uneven lift from the floor at the paper's free edges.
    p.setY(i, 0.004 * (x / 0.9) ** 24 * (1 + Math.sin(5*z)) + 0.002 * (z / 0.9) ** 18);
  }
  const paper = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    vertexShader, fragmentShader: paperShader, uniforms: { ...common, art: { value: art }, ground: { value: ground } },
  }));

  const loaded = { value: false };
  const surface = new THREE.TextureLoader().load('/studio/garage_floor_diff_2k.jpg', () => {
    loaded.value = true;
    repaint();
  });
  surface.colorSpace = THREE.SRGBColorSpace;
  surface.wrapS = surface.wrapT = THREE.RepeatWrapping;
  surface.anisotropy = 4;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({ vertexShader, fragmentShader: floorShader, uniforms: {
      ...common, surface: { value: surface }, loaded,
    } }));
  floor.position.y = -0.003;

  function dispose() {
    for (const mesh of [floor, paper]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    surface.dispose();
    art.dispose();
  }
  return { floor, paper, art, ground, common, dispose };
}
