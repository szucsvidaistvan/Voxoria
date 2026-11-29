import * as THREE from 'three';
import type { Arrow, Mob, MobKind } from '../shared/mobs';
import { BLOCKS } from '../shared/blocks';
import { ITEMS, isItem } from '../shared/items';
import type { Atlas } from './atlas';
import { buildCubeGeo } from './blockgeo';
import { extrudeItem, itemImage } from './itemgeo';
import { MODEL_SCALE, TEXTURED, TINT, VARIANT_SKINS, armorParts, partGeom, type TPart, type TexName } from './mobmodels';

/** ülő póz fajonként: dőlésszög (rad), a forgáspont (px a modell origójától: y fent, z hátra) és a lelapítás */
const SIT: Partial<Record<MobKind, { tilt: number; pz: number; py: number; squash: number; fold: boolean }>> = {
  cat: { tilt: 0.7, pz: 8, py: 3, squash: 1, fold: true },
  wolf: { tilt: 0.6, pz: 8, py: 4, squash: 1, fold: true },
};
const SIT_DEFAULT = { tilt: 0.3, pz: 8, py: 4, squash: 0.82, fold: false };

/**
 * A mobok megjelenítése: a háziállatok a Good Vibes csomag lény-skinjeivel textúrázott dobozmodellek (mobmodels.ts),
 * a zombi és a csontváz is textúrázott modell,
 * járás-animációval, sebzés-villanással, és a halál utáni eldőléssel.
 * A koordináták a lábak alatti ponttól számítanak; az előre a −z irány (a mob yaw szögével forgatva).
 */

type V3 = [number, number, number];

interface View {
  root: THREE.Group;
  /** a lény anyagai (a textúrázottak textúránként egy; a színes részeké `plain`); mind kapja a napszak-színezést */
  mats: THREE.MeshBasicMaterial[];
  limbs: { g: THREE.Group; swing: number; tilt: number; flap: number; aim: number; rz: number; ry: number; wag: number; lift: number; anim?: TPart['anim']; side: number }[];
  /** az íj (a csontváz kezében): a mob célzás-állapotához */
  bow?: THREE.Mesh;
  /** egy rész hozzáadása a modellhez; visszaadja az eltávolítóját */
  addPart: (part: TPart) => () => void;
}

/** A lény-skinek betöltése (közös, egyszer) */
const skins = new Map<TexName, THREE.Texture>();
function skin(base: string, name: TexName): THREE.Texture {
  let t = skins.get(name);
  if (!t) {
    t = new THREE.TextureLoader().load(`${base}textures/entity/${name}.png`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    skins.set(name, t);
  }
  return t;
}

/** Egy tárgy-textúra (a kézben tartott tárgyakhoz) */
const itemTexs = new Map<string, THREE.Texture>();
function itemTex(base: string, name: string): THREE.Texture {
  let t = itemTexs.get(name);
  if (!t) {
    t = new THREE.TextureLoader().load(`${base}textures/item/${name}.png`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    itemTexs.set(name, t);
  }
  return t;
}

/** Egy textúrázott rész BufferGeometry-je: a v tengely a three flipY-os textúrájához megfordítva */
export function texturedGeo(part: Parameters<typeof partGeom>[0]): THREE.BufferGeometry {
  const g = partGeom(part);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv.map((x, i) => (i % 2 ? 1 - x : x)), 2));
  const col: number[] = [];
  for (const sh of g.shade) col.push(sh, sh, sh);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(g.index);
  return geo;
}

function buildView(kind: string, scene: THREE.Scene, base: string): View {
  {
    const root = new THREE.Group();
    const mats: THREE.MeshBasicMaterial[] = [];
    const limbs: View['limbs'] = [];
    const matFor = new Map<string, THREE.MeshBasicMaterial>();
    const material = (tex: TexName): THREE.MeshBasicMaterial => {
      const key = tex;
      let m = matFor.get(key);
      if (!m) {
        // a gyapjú és a lábak áttetsző pixeleket tartalmaznak: alphaTest
        m = new THREE.MeshBasicMaterial({ vertexColors: true, map: skin(base, tex), alphaTest: 0.5 });
        matFor.set(key, m); mats.push(m);
      }
      return m;
    };
    /** a rész a (pivot) csomóponton lóg, a doboz a közepénél van */
    const attach = (mesh: THREE.Mesh, p: V3, pivot: V3 | undefined, tilt: number | undefined, swing: number | undefined, flap: number | undefined, aim?: number, st?: { rz?: number; ry?: number; wag?: number; lift?: number; anim?: TPart['anim']; side?: number }, parent?: THREE.Group): THREE.Group | undefined => {
      mesh.frustumCulled = false;
      if (pivot || tilt || st?.rz || st?.ry) {
        const pv = pivot ?? p;
        const g = new THREE.Group();
        g.position.set(...pv);
        if (parent) g.position.sub(parent.position); // a szülő csomópont rendszerében (a szülő forgása a gyereket is viszi)
        mesh.position.set(p[0] - pv[0], p[1] - pv[1], p[2] - pv[2]);
        g.add(mesh);
        (parent ?? root).add(g);
        const rz = st?.rz ?? 0, ry = st?.ry ?? 0;
        g.rotation.z = rz;
        g.rotation.y = ry;
        if (swing !== undefined || flap !== undefined || tilt || rz || ry || st?.anim) limbs.push({ g, swing: swing ?? 0, tilt: tilt ?? 0, flap: flap ?? 0, aim: aim ?? tilt ?? 0, rz, ry, wag: st?.wag ?? 0, lift: st?.lift ?? 0, anim: st?.anim, side: st?.side ?? 1 });
        return g;
      }
      mesh.position.set(...p);
      root.add(mesh);
      return undefined;
    };
    let bow: THREE.Mesh | undefined;
    const k = 1 / 16;
    let prevG: THREE.Group | undefined;
    for (const part of TEXTURED[kind] ?? []) {
      const mesh = new THREE.Mesh(texturedGeo(part), material(part.tex));
      const g = attach(mesh, part.p.map((x) => x * k) as V3, part.pivot?.map((x) => x * k) as V3 | undefined, part.tilt, part.swing, part.flap, part.aim, part, part.child ? prevG : undefined);
      prevG = g;
      // a csontváz jobb keze (az egyetlen 1.55-ös célzó kar) tartja az íjat
      if (kind === 'skeleton' && g && part.aim === 1.55) {
        const geo = new THREE.PlaneGeometry(0.8, 0.8);
        geo.rotateY(Math.PI / 2);
        geo.rotateX(-Math.PI / 2);
        geo.scale(1, -1, 1); // az íj hasa előre néz
        bow = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: itemTex(base, 'bow'), alphaTest: 0.5, side: THREE.DoubleSide }));
        bow.frustumCulled = false;
        bow.position.set(0.02, -0.62, -0.18);
        g.add(bow);
        mats.push(bow.material as THREE.MeshBasicMaterial);
      }
    }
    const addPart = (part: TPart): (() => void) => {
      const k2 = 1 / 16;
      const before = limbs.length;
      const mesh = new THREE.Mesh(texturedGeo(part), material(part.tex));
      const g = attach(mesh, part.p.map((x) => x * k2) as V3, part.pivot?.map((x) => x * k2) as V3 | undefined, part.tilt, part.swing, part.flap, part.aim);
      const node = g ?? mesh;
      const limb = limbs.length > before ? limbs[limbs.length - 1] : undefined;
      return () => {
        root.remove(node);
        if (limb) { const i = limbs.indexOf(limb); if (i >= 0) limbs.splice(i, 1); }
      };
    };
    scene.add(root);
    return { root, mats, limbs, bow, addPart };
  }
}

const arrowMats = {
  shaft: new THREE.MeshBasicMaterial({ color: 0x8a6a3c }),
  head: new THREE.MeshBasicMaterial({ color: 0x9a9a9a }),
  fletch: new THREE.MeshBasicMaterial({ color: 0xe8e8e0 }),
};
/** Egy nyíl: szár, hegy elöl (−z) és tollazat hátul; a közepe a repülő pont */
function makeArrow(): THREE.Group {
  const g = new THREE.Group();
  const add = (s: V3, p: V3, m: THREE.MeshBasicMaterial) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...s), m);
    mesh.position.set(...p);
    mesh.frustumCulled = false;
    g.add(mesh);
  };
  add([0.03, 0.03, 0.6], [0, 0, 0], arrowMats.shaft);
  add([0.07, 0.07, 0.1], [0, 0, -0.33], arrowMats.head);
  add([0.1, 0.02, 0.14], [0, 0, 0.26], arrowMats.fletch);
  add([0.02, 0.1, 0.14], [0, 0, 0.26], arrowMats.fletch);
  return g;
}

export function createMobView(scene: THREE.Scene, base: string = import.meta.env.BASE_URL) {
  const views = new Map<number, View>();
  const baseUrl = base;
  const build = (kind: MobKind): View => buildView(kind, scene, base);
  const arrowViews = new Map<number, THREE.Group>();
  const FWD = new THREE.Vector3(0, 0, -1);
  const dir = new THREE.Vector3();

  return {
    /**
     * A mobok és a képernyő szinkronja.
     * @param light a napszak fénye (RGB, 0..1); a mobok sosem lesznek teljesen feketék
     */
    sync(mobs: Mob[], light: [number, number, number], time: number): void {
      const alive = new Set<number>();
      for (const m of mobs) {
        alive.add(m.id);
        let v = views.get(m.id);
        if (!v) { v = build(m.kind); views.set(m.id, v); const sc = MODEL_SCALE[m.kind]; if (sc) v.root.scale.setScalar(sc); }
        if (m.kind === 'wolf') v.mats[0].map = skin(baseUrl, m.angry ? 'wolf_angry' : 'wolf');
        const vs = VARIANT_SKINS[m.kind];
        if (vs) v.mats[0].map = skin(baseUrl, vs[m.variant % vs.length] as TexName);
        // a nyúl ugrál: járás közben a lépés ritmusában felpattan
        const hop = m.kind === 'rabbit' && m.onGround ? Math.abs(Math.sin(m.walk * 3.2)) * 0.2 * Math.min(1, Math.hypot(m.vx, m.vz) / 1.5) : 0;
        v.root.position.set(m.x, m.y + hop, m.z);
        v.root.rotation.y = m.yaw;
        const dtv = Math.min(0.1, Math.max(0, time - ((v.root.userData.t as number | undefined) ?? time)));
        v.root.userData.t = time;
        if (m.kind === 'squid' && !m.dead) {
          // a test a haladás irányába dől (a csápok húzódnak utána), lassan áll vissza függőlegesbe; a test közepe körül
          const th = Math.atan2(Math.hypot(m.vx, m.vz), Math.max(0.4, 1.5 + m.vy * 0.5));
          const prev = (v.root.userData.th as number | undefined) ?? 0;
          const cur = prev + (th - prev) * Math.min(1, dtv * 5);
          v.root.userData.th = cur;
          v.root.rotation.order = 'YXZ';
          v.root.rotation.set(-cur, m.yaw, 0);
          const c = new THREE.Vector3(0, 0.55, 0);
          const rc = c.clone().applyQuaternion(v.root.quaternion);
          v.root.position.set(m.x + c.x - rc.x, m.y + c.y - rc.y, m.z + c.z - rc.z);
        } else if (m.kind === 'turtle' && m.inWater && !m.dead) {
          // vízben az orra a mozgás irányába billen
          const want = Math.max(-0.5, Math.min(0.5, m.vy * 0.5));
          const prev = (v.root.userData.th as number | undefined) ?? 0;
          const cur = prev + (want - prev) * Math.min(1, dtv * 4);
          v.root.userData.th = cur;
          v.root.rotation.order = 'YXZ';
          v.root.rotation.set(cur, m.yaw, 0);
        }
        if (m.kind === 'pufferfish') {
          // védekezés: ha fenyegetés van a közelben (variant = 1), a gömbhal felfúvódik, utána lassan visszafogy
          const prev = (v.root.userData.pf as number | undefined) ?? 1;
          const cur = prev + ((m.variant ? 2 : 1) - prev) * Math.min(1, dtv * 7);
          v.root.userData.pf = cur;
          v.root.scale.setScalar((MODEL_SCALE.pufferfish ?? 1) * cur);
        }
        if (m.def.hop) {
          // a nyálka a földön összenyomódik, ugrás közben megnyúlik
          const base = MODEL_SCALE[m.kind] ?? 1, sy = m.onGround ? 0.85 : 1.2, sxz = 1 / Math.sqrt(sy);
          v.root.scale.set(base * sxz, base * sy, base * sxz);
        }

        let sitK = 0, sitTilt = 0, sitFold = false;
        if (m.tamed) {
          // ülő póz: a szelídített mob a hátsó részére ül (a törzs a feneke körül megemelkedik, az első lábak függőlegesek maradnak)
          const prev = (v.root.userData.sit as number | undefined) ?? 0;
          sitK = prev + ((m.sitting ? 1 : 0) - prev) * Math.min(1, dtv * 8);
          v.root.userData.sit = sitK;
          if (sitK > 0.002) {
            const sp = SIT[m.kind] ?? SIT_DEFAULT;
            sitTilt = sp.tilt * sitK;
            sitFold = sp.fold;
            const base = MODEL_SCALE[m.kind] ?? 1;
            v.root.scale.set(base, base * (1 - (1 - sp.squash) * sitK), base);
            v.root.rotation.order = 'YXZ';
            v.root.rotation.set(sitTilt, m.yaw, 0);
            // a forgás a fenék (hátsó láb tövének) pontja körül történjen, ne a test közepe körül
            const P = new THREE.Vector3(0, (sp.py / 16) * base, (sp.pz / 16) * base);
            const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), m.yaw);
            v.root.position.add(P.clone().applyQuaternion(qYaw).sub(P.clone().applyQuaternion(v.root.quaternion)));
          }
        }

        // járás: a lábak a megtett úttal lendülnek, a szárnyak csapkodnak, ha a csirke a levegőben van
        const speed = Math.min(1, Math.hypot(m.vx, m.vz, m.climb ? m.vy : 0) / 2.5);
        const sw = Math.sin(m.walk * 3.2) * 0.85 * speed;
        for (const l of v.limbs) {
          if (l.anim === 'tent') {
            // a polipcsápok együtt nyílnak a lüktetés fázisa szerint (Minecraft: sin(f²π)·π/4 a ciklus első felében), majd lecsukódnak
            const rot = ((m.variant + 0.5) / 256) * Math.PI * 2;
            const f = rot / Math.PI;
            l.g.rotation.order = 'YXZ';
            l.g.rotation.set(rot < Math.PI ? Math.sin(f * f * Math.PI) * Math.PI * 0.25 : 0, l.ry, 0);
            continue;
          }
          if (l.anim) {
            // a teknős uszonyai: szárazon kúsznak (mellső: legyezés, hátsó: lépés), vízben csapkodnak
            const sp = Math.min(1, Math.hypot(m.vx, m.vz) / 0.5);
            const ph = m.walk * 2.2 + (l.side > 0 ? 0 : Math.PI);
            if (m.inWater) {
              const stroke = Math.sin(time * 5 + (l.anim === 'hflip' ? 1.2 : 0));
              l.g.rotation.set(0, l.anim === 'fflip' ? -l.side * 0.35 * stroke * (0.4 + 0.6 * sp) : 0, l.side * (l.anim === 'fflip' ? 0.7 : 0.25) * stroke * (0.5 + 0.5 * sp));
            } else if (l.anim === 'fflip') {
              l.g.rotation.set(0, l.side * Math.sin(ph) * 0.8 * sp, 0);
            } else {
              l.g.rotation.set(Math.sin(ph + Math.PI) * 0.5 * sp, 0, 0);
            }
            continue;
          }
          l.g.rotation.x = (m.aim > 0 ? l.aim : l.tilt) + (m.aim > 0 ? 0 : sw * l.swing);
          if (sitTilt > 0 && l.swing) {
            // ülve az első lábak függőlegesek maradnak; a hátsók (macska, farkas) előre összehajtva a földön fekszenek
            l.g.rotation.x = sitFold && l.g.position.z > 0 ? 1.25 * sitK - sitTilt : -sitTilt;
          }
          if (l.flap) l.g.rotation.z = l.flap * (m.onGround ? 0.1 : 0.9 + Math.sin(time * 30) * 0.5);
          if (l.lift) {
            // pókláb: előre lendítés közben felemelkedik, hátra lendítés közben (a talajon) tolja a testet; az előjel adja a fázist
            const ang = m.walk * 3.2 + (l.wag < 0 ? Math.PI : 0);
            l.g.rotation.y = l.ry + Math.sin(ang) * Math.abs(l.wag) * 1.4 * speed;
            l.g.rotation.z = l.rz + Math.max(0, Math.cos(ang)) * l.lift * speed * Math.sign(l.rz || 1);
          } else if (l.wag) l.g.rotation.y = l.ry + sw * l.wag;
        }

        // halál: oldalra dől; 
        if (m.dead) {
          const k = Math.min(1, m.deadT / 0.25);
          v.root.rotation.z = (Math.PI / 2) * k;
          v.root.position.y += 0.2 * k;
        } else v.root.rotation.z = 0;

        // szín: napszak szerinti fény; sebzéskor piros
        const base = m.exposed ? 1 : 0.55;
        let r = Math.max(light[0] * base, 0.3), g = Math.max(light[1] * base, 0.3), b = Math.max(light[2] * base, 0.34);
        if (m.hurtT > 0 || m.dead) { g *= 0.4; b *= 0.4; r = Math.min(1.2, r * 1.3 + 0.1); }
        const tn = TINT[m.kind];
        if (tn !== undefined) { r *= ((tn >> 16) & 255) / 255; g *= ((tn >> 8) & 255) / 255; b *= (tn & 255) / 255; }
        for (const mt of v.mats) mt.color.setRGB(r, g, b);
      }
      for (const [id, v] of views) {
        if (alive.has(id)) continue;
        scene.remove(v.root);
        for (const mt of v.mats) mt.dispose();
        views.delete(id);
      }
    },
    /** a repülő és a beleállt nyilak */
    syncArrows(list: Arrow[]): void {
      const alive = new Set<number>();
      for (const a of list) {
        alive.add(a.id);
        let g = arrowViews.get(a.id);
        if (!g) { g = makeArrow(); scene.add(g); arrowViews.set(a.id, g); }
        g.position.set(a.x, a.y, a.z);
        g.scale.setScalar(a.spit ? 0.45 : 1); // a láma köpése kisebb
        const len = Math.hypot(a.vx, a.vy, a.vz);
        if (len > 0.01) g.quaternion.setFromUnitVectors(FWD, dir.set(a.vx / len, a.vy / len, a.vz / len));
      }
      for (const [id, g] of arrowViews) if (!alive.has(id)) { scene.remove(g); arrowViews.delete(id); }
    },
    clear(): void {
      for (const g of arrowViews.values()) scene.remove(g);
      arrowViews.clear();
      for (const v of views.values()) { scene.remove(v.root); for (const mt of v.mats) mt.dispose(); }
      views.clear();
    },
  };
}

/**
 * A játékos modellje (saját terv, public/textures/entity/player.png): a kamera mögötti nézethez és a későbbi társakhoz.
 * `set` állítja a helyét, az irányát és a járás-animációt.
 */
export function createPlayerView(scene: THREE.Scene, base: string = import.meta.env.BASE_URL, atlas?: Atlas) {
  const v = buildView('player', scene, base);
  v.root.visible = false;
  const armorRemovers: (() => void)[] = [];
  const isRightArm = (g: THREE.Group) => Math.abs(g.position.x - 6 / 16) < 1e-3 && Math.abs(g.position.y - 24 / 16) < 1e-3;
  const rightArm = v.limbs.find((l) => isRightArm(l.g))!.g;
  const isHead = (g: THREE.Group) => Math.abs(g.position.x) < 1e-3 && Math.abs(g.position.y - 24 / 16) < 1e-3;
  // a test iránya lemarad a fej mögött (mint a minecraftban): a fej legfeljebb 50°-ot fordul a testhez képest
  let bodyYaw = 0, bodyInit = false, leanS = 0;
  const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  v.root.rotation.order = 'YXZ';

  // a kézben tartott tárgy: a jobb kar csomópontján lóg (a kéz a kar alsó vége)
  const flatMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const cubeMat = atlas ? new THREE.MeshBasicMaterial({ map: atlas.texture, vertexColors: true, alphaTest: 0.5 }) : null;
  const heldFlat = new THREE.Mesh(new THREE.BufferGeometry(), flatMat);
  // Minecraft 1.8 harmadik személyű tartás: a kéz a kar alján, a tárgy átalakítása „handheld”: eltolás (0, 4, 0.5)/16,
  // forgatás Y 90°, Z −55°, méret 0,85; a modell y-tengelye lefelé néz (a teljes karakter z körül 180°-kal fordított), ezért
  // a tárgy így áll: a penge előre mutat, kb. 28°-kal a vízszintes fölé (a kar 18°-os előredőlésével együtt), a lap függőleges.
  heldFlat.quaternion
    .setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (-55 * Math.PI) / 180));
  heldFlat.position.set(0.0625, -0.6875, 0.09375);
  const heldQuat = heldFlat.quaternion.clone();
  // a horgászbot: ugyanúgy áll, a hegye előre-fel néz, de a lap a hossztengelye (a kép átlója) körül 180°-kal megfordul,
  // így a lap elülső oldala látszik, és a zsinór íve a bot alatt lóg (különben tükrözöttnek, fordítottnak látszik)
  const rodQuat = heldQuat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 1, 0).normalize(), Math.PI));
  const isRod = () => ITEMS[heldId]?.tex === 'fishing_rod';
  const heldPos = heldFlat.position.clone();
  const blockWorldQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (105 * Math.PI) / 180);
  const armInv = new THREE.Quaternion();
  // a kéz a markolatot fogja: a kép bal alsó sarkától kb. 2,5 képpontra, vagyis a kép közepétől (−5,5; −5,5)/16-ra
  // (×0,85 méret): a lapot a markolat irányából a kézhez toljuk
  const grip = new THREE.Vector3(0.29, 0.29, 0);
  const heldCube = new THREE.Mesh(new THREE.BufferGeometry(), cubeMat ?? flatMat);
  heldCube.scale.setScalar(0.22);
  heldCube.position.set(0, -0.72, -0.12);
  for (const m of [heldFlat, heldCube]) { m.visible = false; m.frustumCulled = false; rightArm.add(m); }
  let heldId = 0;
  let heldShown = -1;

  let heldReady = false;
  const refreshHeld = () => {
    if (heldId === heldShown && heldReady) return;
    heldShown = heldId;
    heldReady = true;
    heldFlat.visible = heldCube.visible = false;
    if (heldId <= 0) return;
    if (isItem(heldId)) {
      const name = ITEMS[heldId]?.tex;
      const img = name ? itemImage(base, name) : null;
      if (img && img.width > 0) { heldFlat.geometry = extrudeItem(img, 0.85); heldFlat.visible = true; }
      else heldReady = false; // a textúra még töltődik: a következő képkockán újra
    } else if (atlas) {
      const def = BLOCKS[heldId];
      if (def && !def.parts && !def.conn && !def.door) {
        heldCube.geometry = buildCubeGeo(atlas, heldId);
        heldCube.visible = true;
      }
    }
  };

  return {
    get visible() { return v.root.visible; },
    set visible(on: boolean) { v.root.visible = on; },
    /** a kézben lévő tárgy (0: üres kéz) */
    setHeld(id: number): void { heldId = id; },
    /** a kézben tartott horgászbot hegye a világban (a zsinór innen indul); false, ha nincs bot a kézben */
    rodTip(out: THREE.Vector3): boolean {
      if (!isRod() || !heldFlat.visible) return false;
      v.root.updateMatrixWorld(true);
      out.set(0.24, 0.35, 0);
      heldFlat.localToWorld(out);
      return true;
    },
    /**
     * @param walk a megtett út fázisa (nő járás közben), @param speed 0..1 a járás üteme, @param light a napszak színe (RGB)
     * @param act az ütés fázisa (0..1, 0: nincs), az evés előrehaladása (0..1) és a rágás fázisa
     */
    set(x: number, y: number, z: number, yaw: number, walk: number, speed: number, light: [number, number, number], act: { swing: number; eat: number; chewPhase: number; block?: boolean; pitch?: number; sprint?: number; snap?: boolean } = { swing: 0, eat: 0, chewPhase: 0 }): void {
      v.root.position.set(x, y, z);
      if (!bodyInit) { bodyYaw = yaw; bodyInit = true; }
      // a test a mozgás / ütés / evés irányába fordul, állva csak akkor, ha a fej több mint 50°-ot fordult
      const busy = speed > 0.05 || act.swing > 0 || act.eat > 0 || !!act.block;
      let d = angDiff(yaw, bodyYaw);
      if (act.snap) bodyYaw = yaw;
      else if (busy) bodyYaw += d * 0.25;
      else if (Math.abs(d) > 0.87) bodyYaw = yaw - Math.sign(d) * 0.87;
      d = angDiff(yaw, bodyYaw);
      v.root.rotation.y = bodyYaw;
      // futás: a test előre dől, a lendítés nagyobb
      const sprint = act.sprint ?? 0;
      leanS += (sprint - leanS) * 0.2;
      v.root.rotation.x = -0.22 * leanS;
      const sw = Math.sin(walk * 3.2) * 0.85 * Math.min(1.3, speed);
      for (const l of v.limbs) {
        l.g.rotation.x = l.tilt + sw * l.swing;
        if (isHead(l.g)) { l.g.rotation.order = 'YXZ'; l.g.rotation.y = d; l.g.rotation.x = Math.max(-1.3, Math.min(1.3, act.pitch ?? 0)) + 0.22 * leanS; }
      }
      // a tárgyat tartó jobb kar (a kockajátékok szerint): tartáskor kissé előre áll, ütéskor gyorsan előre-fel lendül,
      // lassabban visszatér (a lendítés lüktetése 1−(1−p)³ szerint), a törzs felé billen; evéskor a szájhoz emelkedik és rág
      const p = act.swing;
      const ease = 1 - Math.pow(1 - p, 3);
      const lift = p > 0 ? Math.sin(ease * Math.PI) * 1.2 + Math.sin(p * Math.PI) * 0.52 : 0;
      for (const l of v.limbs) {
        if (!isRightArm(l.g)) continue;
        let rx = l.g.rotation.x * 0.5 + (heldId > 0 ? 0.314 : 0) + lift; // pozitív x: a kar előre emelkedik
        let rz = p > 0 ? -Math.sin(p * Math.PI) * 0.4 : 0;
        // evés: a kéz az arc elé, a szájhoz emelkedik (nem előre kinyújtva): kevésbé magasra, és befelé fordul a test közepe felé
        if (act.eat > 0) { rx += (1.55 - rx) * act.eat + Math.abs(Math.cos(act.chewPhase * 5 * Math.PI)) * 0.1 * act.eat; rz = 0; }
        // védekező kard (MC: x −54°, y −30°): a kar a mellkas elé emelkedik, és befelé, a test közepe felé fordul
        // (YXZ sorrend: előbb emelkedik, aztán fordul a függőleges tengely körül)
        l.g.rotation.order = 'YXZ';
        l.g.rotation.y = act.block ? 0.52 : act.eat > 0 ? 0.62 * act.eat : 0;
        if (act.block) { rx = 0.94; rz = 0; }
        l.g.rotation.x = rx;
        l.g.rotation.z = rz;
        l.g.updateMatrix();
        if (act.block) {
          // védekezéskor a kard a test előtt átlósan áll (a lapja elölről látszik): a világban Z körül 90°-kal forgatott lap,
          // a kar dőlését visszafordítva; a penge fölfelé, a test közepe felé mutat
          armInv.copy(l.g.quaternion).invert();
          heldFlat.quaternion.copy(armInv).multiply(blockWorldQ);
          // a kéz a markolatot fogja: a lap a penge irányába (fölfelé, befelé) tolva
          heldFlat.position.copy(grip).applyQuaternion(blockWorldQ).applyQuaternion(armInv).add(heldPos);
        } else {
          const hq = isRod() ? rodQuat : heldQuat;
          heldFlat.quaternion.copy(hq);
          heldFlat.position.copy(grip).applyQuaternion(hq).add(heldPos);
        }
      }
      refreshHeld();
      const r = Math.max(light[0], 0.35), g = Math.max(light[1], 0.35), b = Math.max(light[2], 0.4);
      for (const mt of v.mats) mt.color.setRGB(r, g, b);
      flatMat.color.setRGB(r, g, b);
      cubeMat?.color.setRGB(r, g, b);
    },
    /** a viselt páncél (4 azonosító: sisak, mellvért, nadrág, csizma; 0: nincs) */
    setArmor(ids: number[]): void {
      for (const r of armorRemovers) r();
      armorRemovers.length = 0;
      ids.forEach((id, slot) => {
        const a = id ? ITEMS[id]?.armor : undefined;
        if (a) for (const part of armorParts(a.material, slot)) armorRemovers.push(v.addPart(part));
      });
    },
    dispose(): void { scene.remove(v.root); for (const mt of v.mats) mt.dispose(); },
  };
}
