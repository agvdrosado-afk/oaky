// Oaky, el avatar que hace de botón para hablar. Adaptado de "Oaky, avatar 3D.html".
// crearOaky(botón) devuelve { estado(nombre, hablando), arrastrado() }. Al hablar abre los ojos y gira el sol.
// Estados: reposo, escucha, piensa, habla, pregunta, hecho.
// Si no se puede mostrar en 3D, se usa la versión plana.

const T = window.THREE;
const { sin: sn, PI } = Math;
const mix = (a, b, t) => a + (b - a) * t;
const cl = (x, a = -1, b = 1) => Math.min(b, Math.max(a, x));
const COL = { cuerpo: '#a9bcae', ojos: '#18201c', hoja: '#2f6a5c', tallo: '#24544a' };

// abre: 0 = ojo sonriente, 1 = ojo ovalado. hoja: inclinación. pitch positivo = mira abajo.
const base = { abre: 0, dx: 0, dy: 0, pitch: 0, yaw: 0, roll: 0, alto: 1, hoja: 0, talk: 0, think: 0, listen: 0, done: 0 };
const estados = {
  reposo: {},
  escucha: { listen: 1, abre: 1, pitch: .1, roll: -.07, hoja: .42, alto: 1.03 },
  piensa: { think: 1, abre: 1, dx: .09, dy: .12, pitch: -.12, yaw: .24, roll: .05, hoja: -.1 },
  habla: { talk: 1, abre: 1, hoja: .12 },
  pregunta: { abre: 1, roll: .17, yaw: -.1, hoja: .3 },
  hecho: { done: 1, hoja: .2, alto: 1.02 },
};

// Ojo: una sola forma que pasa de arco a óvalo.
const EX = .36, EY = .02, GR = .105;
const ojo = (abre, lid) => ({
  w: mix(.165, .056, abre), k: mix(.5, 1, abre), b: mix(-.05, 0, abre),
  u: mix(.17, .15, abre) * lid, d: mix(.17, -.15, abre) * lid,
});

// Versión plana del sol: varias bolas seguidas, cada una más pequeña y anaranjada.
const solPlano = () => Array.from({ length: 14 }, (_, i) => `<circle r="${(9 - i * .6).toFixed(1)}" fill="hsl(${46 - i * 1.6} 100% 58%)" opacity="${(1 - i / 14).toFixed(2)}"><animateMotion dur="1.5s" begin="${(i * .035 - 1.5).toFixed(3)}s" repeatCount="indefinite" path="M22 112a78 30 0 1 0 156 0a78 30 0 1 0 -156 0"/></circle>`).reverse().join('');

function plano(v, sol) {
  const S = 62, e = ojo(v.abre, 1), f = n => n.toFixed(1);
  const eye = s => {
    const x = 100 + (s * EX + v.dx) * S, y = 112 - (EY + v.dy + e.b) * S, w = e.w * S, q = e.k * w, u = y - e.u * S * 1.33, d = y - e.d * S * 1.33;
    return `M${f(x - w)} ${f(y)}C${f(x - q)} ${f(u)} ${f(x + q)} ${f(u)} ${f(x + w)} ${f(y)}C${f(x + q)} ${f(d)} ${f(x - q)} ${f(d)} ${f(x - w)} ${f(y)}Z`;
  };
  return `<svg viewBox="10 -4 180 184" aria-hidden="true"><g transform="rotate(${f(v.roll * 57)} 100 174)"><g transform="rotate(${f(-v.hoja * 57)} 100 52)"><path d="M100 54Q99 42 105 35" fill="none" stroke="${COL.tallo}" stroke-width="6" stroke-linecap="round"/><path d="M104 36C100 12 124 3 150 9 143 30 124 44 104 36Z" fill="${COL.hoja}"/><path d="M104 36Q122 16 144 11M112 27L112 14M121 20L124 9M115 25L129 28M126 17L138 19" fill="none" stroke="#8fb9a4" stroke-width="1.6" stroke-linecap="round"/></g><path d="M100 50C150 50 162 62 162 112S150 174 100 174 38 162 38 112 50 50 100 50Z" fill="${COL.cuerpo}"/><path d="${eye(-1)}${eye(1)}" fill="${COL.ojos}" stroke="${COL.ojos}" stroke-width="7.4" stroke-linejoin="round"/></g>${sol ? solPlano() : ''}</svg>`;
}

export function crearOaky(boton) {
  try {
    if (T) return oaky3D(boton);
  } catch (e) { console.warn('Oaky se muestra en versión plana:', e); }
  const estado = (k, hablando) => { boton.innerHTML = plano({ ...base, ...estados[k], ...(hablando && { abre: 1 }) }, hablando || k === 'piensa'); };
  estado('reposo');
  return { estado, arrastrado: () => false };
}

function oaky3D(boton) {
  const cv = document.createElement('canvas');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const R = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 2));
  R.shadowMap.enabled = true;
  R.shadowMap.type = T.PCFSoftShadowMap;
  const S = new T.Scene(), cam = new T.PerspectiveCamera(24, 1, .1, 60), V = (x, y, z) => new T.Vector3(x, y, z);

  // ---------- Luces y sombra de contacto ----------
  S.add(new T.HemisphereLight(0xffffff, 0xb9c8bf, 2.15));
  const key = new T.DirectionalLight(0xfffaf2, 1.75);
  key.position.set(-3, 5.5, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2.4, bottom: -2 });
  key.shadow.normalBias = .03;
  key.shadow.radius = 6;
  S.add(key);
  const rim = new T.DirectionalLight(0xffffff, .9);
  rim.position.set(4, 3, -4);
  S.add(rim);
  const sc = document.createElement('canvas');
  sc.width = sc.height = 256;
  {
    const x = sc.getContext('2d'), g = x.createRadialGradient(128, 128, 20, 128, 128, 128);
    g.addColorStop(0, 'rgba(15,31,24,.42)'); g.addColorStop(.5, 'rgba(15,31,24,.16)'); g.addColorStop(1, 'rgba(15,31,24,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  }
  const som = new T.Mesh(new T.PlaneGeometry(3.3, 2.5), new T.MeshBasicMaterial({ map: new T.CanvasTexture(sc), transparent: true, depthWrite: false }));
  som.rotation.x = -PI / 2;
  S.add(som);

  const grp = (p, x = 0, y = 0, z = 0) => { const g = new T.Group(); g.position.set(x, y, z); p.add(g); return g; };
  const mesh = (p, g, m) => { const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
  const root = grp(S), ch = grp(root), cuerpo = grp(ch, 0, 1, 0);

  // ---------- Cuerpo ----------
  const A = 1, B = 1, C = .74, N = 3.7;
  const q = (v, a) => Math.sign(v) * Math.abs(v / a) ** (N - 1) / a;
  const normal = (x, y, z) => V(q(x, A), q(y, B), q(z, C)).normalize();
  {
    const g = new T.BoxGeometry(2, 2, 2, 56, 56, 56), p = g.attributes.position, n = g.attributes.normal, t = v => Math.tan(v * PI / 4);
    for (let i = 0; i < p.count; i++) {
      const d = V(t(p.getX(i)), t(p.getY(i)), t(p.getZ(i))).normalize();
      d.multiplyScalar((Math.abs(d.x / A) ** N + Math.abs(d.y / B) ** N + Math.abs(d.z / C) ** N) ** (-1 / N));
      p.setXYZ(i, d.x, d.y, d.z);
      const m = normal(d.x, d.y, d.z);
      n.setXYZ(i, m.x, m.y, m.z);
    }
    mesh(cuerpo, g, new T.MeshStandardMaterial({ color: COL.cuerpo, roughness: .62 }));
  }

  // ---------- Cara: parche que sigue la curva frontal ----------
  const FX = .8, FY = .55, fc = document.createElement('canvas');
  fc.width = 1024; fc.height = 704;
  const fx = fc.getContext('2d'), ft = new T.CanvasTexture(fc);
  ft.colorSpace = T.SRGBColorSpace;
  ft.anisotropy = 8;
  {
    const g = new T.PlaneGeometry(FX * 2, FY * 2, 40, 28), p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = C * Math.max(0, 1 - Math.abs(x / A) ** N - Math.abs(y / B) ** N) ** (1 / N);
      p.setZ(i, z + .004);
      const m = normal(x, y, z);
      n.setXYZ(i, m.x, m.y, m.z);
    }
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: ft, transparent: true, roughness: .4, depthWrite: false }));
    m.receiveShadow = true;
    cuerpo.add(m);
  }
  let fk = '';
  const cara = v => {
    const k = [v.abre, v.lid, v.dx, v.dy].map(n => n.toFixed(3)).join();
    if (k === fk) return;
    fk = k;
    const e = ojo(v.abre, v.lid), s = 1024 / (FX * 2);
    fx.clearRect(0, 0, 1024, 704);
    fx.fillStyle = fx.strokeStyle = COL.ojos;
    fx.lineWidth = (GR + .012) * s;
    fx.lineJoin = 'round';
    for (const o of [-1, 1]) {
      const x = 512 + (o * EX + v.dx) * s, y = 352 - (EY + v.dy + e.b) * s, w = e.w * s, c = e.k * w, u = y - e.u * s * 1.33, d = y - e.d * s * 1.33;
      fx.beginPath();
      fx.moveTo(x - w, y);
      fx.bezierCurveTo(x - c, u, x + c, u, x + w, y);
      fx.bezierCurveTo(x + c, d, x - c, d, x - w, y);
      fx.closePath(); fx.fill(); fx.stroke();
    }
    ft.needsUpdate = true;
  };

  // ---------- Hoja ----------
  const tallo = grp(cuerpo, 0, .97, 0);
  mesh(tallo, new T.TubeGeometry(new T.CubicBezierCurve3(V(0, -.06, 0), V(-.015, .08, 0), V(-.01, .19, 0), V(.075, .285, 0)), 24, .046, 16), new T.MeshStandardMaterial({ color: COL.tallo, roughness: .6 }));
  const hoja = grp(tallo, .06, .27, 0);
  {
    // La hoja nace de la punta del tallo y sigue su misma dirección.
    const nu = 64, nv = 48, p = [], uv = [], ix = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j < nv; j++) {
      const t = i / nu, a = j / nv * PI * 2, c = Math.cos(a), pie = .044 * (1 - t) ** 9;
      const w = .285 * Math.max(0, sn(PI * t ** .8)) ** .95 + pie, h = .045 * Math.max(0, sn(PI * t)) ** .6 + pie;
      // Un poco doblada por el nervio central.
      p.push(t * .92, c * w + .13 * sn(PI * t * .9) - .02 * t, sn(a) * h - .05 * t * t + .05 * (1 - Math.abs(c)) * sn(PI * t));
      uv.push(t, (c + 1) / 2);
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = i * nv + j, b = i * nv + (j + 1) % nv, c = a + nv, d = b + nv;
      ix.push(a, b, c, b, d, c);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(p.map(n => n || 0), 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    // Nervios: el mismo dibujo da el color y el relieve.
    const dibujo = (fondo, nervio, borde) => {
      const c = document.createElement('canvas'), W = c.width = 1024, H = c.height = 512, x = c.getContext('2d');
      const q = x.createLinearGradient(0, 0, 0, H);
      q.addColorStop(0, borde); q.addColorStop(.3, fondo); q.addColorStop(.7, fondo); q.addColorStop(1, borde);
      x.fillStyle = q; x.fillRect(0, 0, W, H);
      x.strokeStyle = x.fillStyle = nervio; x.lineCap = 'round';
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
        const u = (.17 + i * .2 + (s > 0 ? .04 : 0)) * W, largo = (.22 - i * .02) * W;
        // Cada nervio se afina hacia el borde.
        for (let k = 0; k < 40; k++) {
          const e = n => [u + largo * (n * .75 + n * n * .25), H / 2 + s * H * .43 * n ** .85];
          x.lineWidth = mix(20, 7, k / 40);
          x.beginPath(); x.moveTo(...e(k / 40)); x.lineTo(...e((k + 1) / 40)); x.stroke();
        }
      }
      x.beginPath(); x.moveTo(0, H / 2 - 26); x.lineTo(W * .97, H / 2 - 5); x.lineTo(W * .97, H / 2 + 5); x.lineTo(0, H / 2 + 26); x.fill();
      const tx = new T.CanvasTexture(c); tx.anisotropy = 8;
      return tx;
    };
    const tono = (a, b, k) => '#' + new T.Color(a).lerp(new T.Color(b), k).getHexString();
    const color = dibujo(COL.hoja, tono(COL.hoja, '#d9f2dc', .5), tono(COL.hoja, '#0c2a22', .25));
    color.colorSpace = T.SRGBColorSpace;
    mesh(hoja, g, new T.MeshStandardMaterial({ map: color, bumpMap: dibujo('#555', '#fff', '#555'), bumpScale: 2, roughness: .55, side: T.DoubleSide }));
    hoja.rotation.z = .5;
    hoja.scale.setScalar(1.14);
  }
  // ---------- Sol que da vueltas mientras piensa o habla ----------
  const VUELTA = 1.5, ESTELA = 3.4, RADIO = 1.42, PASOS = 72;   // segundos por vuelta; largo de la estela en radianes
  const sol = grp(S);
  const bola = new T.Mesh(new T.SphereGeometry(.15, 32, 24), new T.MeshBasicMaterial({ color: '#ffc62e', transparent: true }));
  const halo = (() => {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = c.height = 128;
    const g = x.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,214,80,.95)'); g.addColorStop(.4, 'rgba(255,170,40,.5)'); g.addColorStop(1, 'rgba(255,140,20,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    const tx = new T.CanvasTexture(c);
    tx.colorSpace = T.SRGBColorSpace;
    return new T.Sprite(new T.SpriteMaterial({ map: tx, transparent: true, depthWrite: false }));
  })();
  halo.scale.setScalar(.86);
  const luz = new T.PointLight(0xffa030, 0, 6);   // ilumina a Oaky al pasar
  // La estela es una cinta que siempre mira a la cámara: opaca en el centro y difuminada en los bordes.
  const cinta = new T.BufferGeometry(), cp = new Float32Array((PASOS + 1) * 9), cc = new Float32Array((PASOS + 1) * 12);
  {
    const ix = [];
    for (let i = 0; i < PASOS; i++) for (const j of [0, 1]) { const a = i * 3 + j, b = a + 3; ix.push(a, b, a + 1, b, b + 1, a + 1); }
    cinta.setAttribute('position', new T.BufferAttribute(cp, 3));
    cinta.setAttribute('color', new T.BufferAttribute(cc, 4));
    cinta.setIndex(ix);
  }
  const estela = new T.Mesh(cinta, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide }));
  estela.frustumCulled = false;
  // Se dibujan después de la cara para que pasen por delante de los ojos.
  estela.renderOrder = 2; halo.renderOrder = 3; bola.renderOrder = 4;
  sol.add(bola, halo, luz, estela);
  sol.visible = false;
  const orbita = a => V(Math.cos(a) * RADIO, 1.02 - sn(a) * .5, sn(a) * RADIO);
  const amarillo = new T.Color('#ffc21f'), naranja = new T.Color('#ff6a0a'), tinte = new T.Color();
  let brillo = 0, giro = 2.6, quieto = 9;
  const amanecer = (dt, activo) => {
    // Aunque la respuesta llegue enseguida, da al menos una vuelta.
    quieto = activo ? Math.min(quieto + dt, 8) : quieto + dt;
    brillo = mix(brillo, activo || quieto < VUELTA ? 1 : 0, 1 - Math.exp(-dt * (activo ? 9 : 5)));
    sol.visible = brillo > .01;
    luz.intensity = brillo * 2.6;
    if (!sol.visible) return;
    if (!calm.matches) giro += dt * PI * 2 / VUELTA;
    const pos = orbita(giro);
    for (const o of [bola, halo, luz]) o.position.copy(pos);
    bola.scale.setScalar(mix(.4, 1, brillo));
    bola.material.opacity = halo.material.opacity = brillo;
    for (let i = 0; i <= PASOS; i++) {
      const n = i / PASOS, a = giro - n * ESTELA * brillo, q = orbita(a);
      const lado = orbita(a + .01).sub(q).cross(cam.position.clone().sub(q)).normalize().multiplyScalar(.25 * (1 - n) ** .6);
      tinte.copy(amarillo).lerp(naranja, Math.min(1, n * 1.7));
      for (const j of [0, 1, 2]) {
        const k = i * 3 + j, d = j - 1;
        cp.set([q.x + lado.x * d, q.y + lado.y * d, q.z + lado.z * d], k * 3);
        cc.set([tinte.r, tinte.g, tinte.b, d ? 0 : brillo * (1 - n) ** .75], k * 4);
      }
    }
    cinta.attributes.position.needsUpdate = cinta.attributes.color.needsUpdate = true;
  };

  // ---------- Mirada y giro ----------
  const FRENTE = -.2;
  let px = 0, py = 0, rot = FRENTE, rotT = FRENTE, drag = null, mov = 0;
  addEventListener('pointermove', e => {
    const b = cv.getBoundingClientRect();
    px = cl((e.clientX - b.left - b.width / 2) / b.width);
    py = cl(-(e.clientY - b.top - b.height / 2) / b.height);
    if (drag != null) { const d = e.clientX - drag; mov += Math.abs(d); rotT += d * .012; drag = e.clientX; }
  });
  boton.addEventListener('pointerdown', e => { if (e.button === 0) { drag = e.clientX; mov = 0; } });
  // Al soltarlo vuelve a mirar de frente.
  const soltar = () => { if (drag != null) { drag = null; rotT = Math.round(rotT / (PI * 2)) * PI * 2 + FRENTE; } };
  addEventListener('pointerup', soltar);
  addEventListener('pointercancel', soltar);

  // ---------- Animación ----------
  const now = { ...base };
  let hablando = false, est = 'reposo', te = 0, t = 0, bl = 2.6, gx = 0, gy = 0, hv = 0, ha = 0;
  const pose = dt => {
    t += dt; te += dt;
    const on = calm.matches ? 0 : 1, k = 1 - Math.exp(-dt * 6), tg = { ...base, ...estados[est], ...(hablando && { abre: 1 }) }, p = now;
    for (const i in base) p[i] = mix(p[i], tg[i], k);
    rot = mix(rot, rotT, 1 - Math.exp(-dt * 10));
    const br = sn(t * 1.7) * on, fr = on * p.talk * (.5 + .5 * sn(t * 1.3)) * sn(t * 7.2);
    const as = on * p.done * (te < 1.15 ? sn(te / 1.15 * PI * 2) ** 2 : 0), vis = Math.cos(rot) > .2 ? 1 : 0;
    gx = mix(gx, px * vis, k * .6); gy = mix(gy, py * vis, k * .6);
    const m = 1 - p.think;
    bl -= dt;
    if (bl < -.17) bl = 2.6 + Math.random() * 3.6;
    const lid = on && bl < 0 ? Math.max(.06, Math.abs(bl + .085) / .085) : 1;
    const roll = p.roll + sn(t * .9) * .012 * on + fr * .02, alto = p.alto + br * .008 + fr * .018 - as * .05, ancho = 1 / Math.sqrt(alto);
    root.rotation.y = rot + p.yaw + gx * .16 * m;
    ch.scale.set(ancho, alto, ancho);
    ch.rotation.set(p.pitch - gy * .05 * m + as * .17 + fr * .02, 0, -roll);
    // La hoja va con muelle: reacciona con un pequeño retraso.
    const ht = p.hoja + sn(t * 1.2) * .04 * on + p.think * sn(t * 2.1) * .2 * on + p.listen * sn(t * 4) * .03 * on + fr * .14 - as * .35;
    if (on) for (let i = 0; i < 4; i++) { hv += ((ht - ha) * 90 - hv * 9) * dt / 4; ha += hv * dt / 4; } else ha = ht;
    tallo.rotation.set(-.05, 0, ha);
    cara({ abre: p.abre, lid, dx: p.dx + gx * .07 * m, dy: p.dy + gy * .05 * m });
    som.scale.setScalar(ancho);
    som.rotation.z = root.rotation.y;
    amanecer(dt, hablando || est === 'piensa');
  };

  boton.replaceChildren(cv);
  const talla = () => {
    const w = boton.clientWidth, h = boton.clientHeight;
    if (!w || !h) return;
    R.setSize(w, h, false);
    cam.aspect = w / h;
    cam.position.set(0, 2.1, 9);
    cam.lookAt(0, 1.48, 0);
    cam.updateProjectionMatrix();
  };
  new ResizeObserver(talla).observe(boton);
  talla();
  let last = 0;
  const loop = ts => { pose(cl((ts - last) / 1000, 0, .05)); last = ts; R.render(S, cam); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);

  return {
    estado: (k, habla) => { hablando = !!habla; if (k !== est && estados[k]) { est = k; te = 0; if (k === 'piensa') quieto = 0; } },
    arrastrado: () => mov >= 12,   // margen para el temblor del dedo
  };
}
