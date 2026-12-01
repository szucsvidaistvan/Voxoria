/** Új állatok: változatok, drop, pillanatkép-jelzők. `npx tsx scripts/test-mobs.ts` */
import { MOB_DEFS, Mob, MobManager, mobDrops, gainXp, PET_MAX_LVL, catOf, type MobKind } from '../src/shared/mobs';
import { World } from '../src/shared/world';
import { B } from '../src/shared/blocks';
import { EXTRA_ID } from '../src/shared/items';

let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.error('HIBA:', m); } else console.log('ok  ', m); };

for (const k of ['rabbit', 'cat', 'parrot', 'llama', 'donkey', 'mule', 'turtle', 'horse'] as MobKind[]) ok(!!MOB_DEFS[k], `${k} létezik`);
for (const k of ['rabbit', 'cat', 'parrot', 'llama', 'horse'] as MobKind[]) {
  const n = MOB_DEFS[k].variants!;
  const seen = new Set<number>();
  for (let i = 0; i < 400; i++) { const m = new Mob(k, 0, 0, 0); if (m.variant < 0 || m.variant >= n) ok(false, `${k} változata tartományon kívül`); seen.add(m.variant); }
  ok(seen.size === n, `${k}: mind a ${n} változat előfordul`);
  // a flags-ben a 8. bittől utazik: a kis jelzők nem keverednek vele
  const m = new Mob(k, 0, 0, 0); m.variant = n - 1;
  const flags = 5 | (m.variant << 8);
  ok((flags >> 8) === n - 1 && (flags & 255) === 5, `${k}: a változat sértetlenül átmegy a jelzőkön`);
}
const leather = (k: MobKind) => mobDrops(k, () => 0.99).some((d) => d.id === EXTRA_ID.leather);
for (const k of ['llama', 'donkey', 'mule', 'rabbit'] as MobKind[]) ok(leather(k), `${k} bőrt ejthet`);
ok(mobDrops('parrot', () => 0).some((d) => d.id === EXTRA_ID.feather), 'a papagáj tollat ejt');
ok(mobDrops('cat', () => 0.99).some((d) => d.id === EXTRA_ID.string), 'a macska cérnát ejt');
ok(mobDrops('rabbit', () => 0.99).some((d) => d.id === EXTRA_ID.rabbit), 'a nyúl nyúlhúst ejt');

// ---- lebegő mobok: denevér (levegőben), polip (vízben) ----
{
  const w = new World(1);
  for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) w.ensureChunk(cx, cz);
  // sík kő padló y=100 alatt, fölötte 10 magas üres „barlang"; egy 6 mély víztartály
  for (let x = -20; x < 20; x++) for (let z = -20; z < 20; z++) {
    for (let y = 90; y <= 120; y++) w.setBlock(x, y, z, y < 100 ? B.STONE : y > 110 ? B.STONE : 0);
  }
  for (let x = -6; x <= 6; x++) for (let z = -6; z <= 6; z++) for (let y = 100; y < 105; y++) w.setBlock(x, y, z, y === 100 ? B.STONE : 9);
  const mm = new MobManager(w);
  const ctx = { players: [], day: true, onDie: () => {} };
  const bat = mm.spawn('bat', 12.5, 105, 12.5), squid = mm.spawn('squid', 0.5, 102, 0.5);
  let minBy = 999, maxBy = -999, minSy = 999, maxSy = -999, sqOut = 0;
  for (let i = 0; i < 60 * 30; i++) {
    mm.update(1 / 60, ctx);
    minBy = Math.min(minBy, bat.y); maxBy = Math.max(maxBy, bat.y);
    minSy = Math.min(minSy, squid.y); maxSy = Math.max(maxSy, squid.y);
    if (!squid.inWater) sqOut++;
  }
  ok(!bat.dead && minBy > 100 && maxBy < 111, `a denevér a levegőben marad (${minBy.toFixed(1)}..${maxBy.toFixed(1)})`);
  ok(Math.abs(bat.x - 12.5) + Math.abs(bat.z - 12.5) > 0.5, 'a denevér mozog');
  ok(!squid.dead && minSy >= 100.9 && maxSy < 105 && sqOut < 30, `a polip a vízben marad (${minSy.toFixed(1)}..${maxSy.toFixed(1)}, kint: ${sqOut} tick)`);
  ok(Math.abs(squid.x) <= 7 && Math.abs(squid.z) <= 7, 'a polip nem hagyja el a tartályt');
  // szárazon a polip elpusztul
  const dry = mm.spawn('squid', 12.5, 101, 12.5);
  for (let i = 0; i < 60 * 8; i++) mm.update(1 / 60, ctx);
  ok(dry.hp < dry.def.hp, 'a szárazra vetett polip sérül');
  ok(mm.count(false) === 0, 'a lebegő mobok nem számítanak a szárazföldi állatok közé');
  // halak: kószálnak a vízben, a csalihoz úsznak, a játékos elől menekülnek, szárazon elpusztulnak; a halak nem szárazföldi állatok
  {
    const fishes = [mm.spawn('cod', -4, 102, -4), mm.spawn('salmon', 4, 102, 4), mm.spawn('pufferfish', -4, 102, 4)];
    ok(MOB_DEFS.cod.fish && MOB_DEFS.salmon.fish && MOB_DEFS.pufferfish.fish, 'a halak fish jelzésűek');
    for (let i = 0; i < 60 * 20; i++) mm.update(1 / 60, ctx);
    ok(fishes.every((f) => !f.dead && f.inWater), 'a halak a vízben maradnak');
    ok(fishes.some((f) => Math.hypot(f.x + (f.kind === 'salmon' ? -4 : f.kind === 'cod' ? 4 : 4), f.z) > 1), 'a halak mozognak');
    const lure = { x: 0.5, y: 103.2, z: 0.5 };
    const c2 = { ...ctx, lure };
    for (let i = 0; i < 60 * 25; i++) mm.update(1 / 60, c2);
    ok(fishes.every((f) => Math.hypot(f.x - lure.x, f.z - lure.z) < 1.5), `a halak a csalihoz úsznak (${fishes.map((f) => Math.hypot(f.x - lure.x, f.z - lure.z).toFixed(1)).join(', ')})`);
    // a játékos elől elúsznak
    const f0 = fishes[0];
    f0.x = 0; f0.z = 0; f0.y = 102;
    const near = { players: [{ x: 1, y: 102, z: 0, target: true, hurt: () => {} }], day: true, onDie: () => {} };
    let d0 = 0;
    for (let i = 0; i < 60 * 3; i++) { mm.update(1 / 60, near); d0 = Math.max(d0, Math.hypot(f0.x - 1, f0.z)); }
    ok(d0 > 2.5, `a hal elmenekül a játékos elől (${d0.toFixed(1)} blokk)`);
    ok(mobDrops('cod', () => 0).some((d) => d.n > 0) && mobDrops('salmon', () => 0).length === 1, 'a halak ejtenek (hal)');
    ok(mm.count(false) === 0 && mm.countFish() >= 3, 'a halak nem számítanak a szárazföldi állatok közé');
    // gömbhal: ha ember vagy más hal a közelében van, felfúvódik (variant=1) és érintésre sebez; távolabb visszafogy
    const savedMobs = mm.mobs; mm.mobs = []; // a többi mob ne zavarja a gömbhal tesztjét (véletlenül a közelbe úszhatnának)
    const pf = mm.spawn('pufferfish', 0.5, 102, 0.5);
    const far = { players: [{ x: 10, y: 102, z: 10, target: true, hurt: () => {} }], day: true, onDie: () => {} };
    for (let i = 0; i < 60; i++) mm.update(1 / 60, far);
    ok(pf.variant === 0, 'a gömbhal nyugodtan kicsi, ha nincs a közelben senki');
    let pdmg = 0;
    const pl1 = { x: pf.x + 1.2, y: 101.1, z: pf.z, target: true, hurt: () => { pdmg++; } };
    mm.update(1 / 60, { players: [pl1], day: true, onDie: () => {} });
    ok(pf.variant === 1, 'a gömbhal felfúvódik az ember közelében');
    const pl2 = { x: pf.x + 0.4, y: 101.1, z: pf.z, target: true, hurt: () => { pdmg++; } };
    mm.update(1 / 60, { players: [pl2], day: true, onDie: () => {} });
    ok(pdmg >= 1 && pdmg <= 2, 'a felfúvódott gömbhal érintésre sebez (nem minden tickben)');
    for (let i = 0; i < 60 * 6; i++) mm.update(1 / 60, far);
    ok(pf.variant === 0, 'a veszély elmúltával a gömbhal visszafogy');
    const other = mm.spawn('cod', pf.x + 1, pf.y, pf.z);
    for (let i = 0; i < 5; i++) mm.update(1 / 60, far);
    ok(pf.variant === 1, 'a gömbhal más hal közelében is felfúvódik');
    mm.mobs = savedMobs;
    // fal mellett nem vibrál: a fal felé néző hal ritkán fordul (nem minden tickben új irány)
    const wf = mm.spawn('cod', 5.2, 102, 0);
    wf.yaw = -Math.PI / 2; // +x felé néz, a tartály fala x=6.5-nél van
    let turns = 0, last = wf.yaw;
    const chase = { players: [{ x: 3.7, y: 102, z: 0, target: true, hurt: () => {} }], day: true, onDie: () => {} }; // a játékos a fal felé hajtja
    for (let i = 0; i < 60 * 10; i++) {
      mm.update(1 / 60, chase);
      if (Math.abs(wf.yaw - last) > 0.15) turns++;
      last = wf.yaw;
    }
    ok(turns < 40 && !wf.dead, `a fal mellett nem vibrál a hal (${turns} irányváltás 10 mp alatt)`);
    mm.mobs.splice(mm.mobs.indexOf(wf), 1);
    for (const f of fishes) mm.mobs.splice(mm.mobs.indexOf(f), 1);
  }
  // polip: lüktetve úszik (lökések és szinte megállás váltják egymást), a fázis a variantban van
  const sq2 = mm.spawn('squid', 0, 103, 0);
  let vMax = 0, vMin = 99, phMin = 999, phMax = -1;
  for (let i = 0; i < 60 * 40; i++) {
    mm.update(1 / 60, ctx);
    if (i > 60 * 8) { const v = Math.hypot(sq2.vx, sq2.vz); vMax = Math.max(vMax, v); vMin = Math.min(vMin, v); }
    phMin = Math.min(phMin, sq2.variant); phMax = Math.max(phMax, sq2.variant);
  }
  ok(vMax > 2 && vMin < 0.6, `a polip lüktetve úszik (sebesség ${vMin.toFixed(2)}..${vMax.toFixed(2)} b/s)`);
  ok(phMax > 200 && phMin < 20, 'a lüktetés fázisa a variantban halad');
  // teknős: vízben úszik (nem a felszínre lebeg), szárazon jár
  const tu = mm.spawn('turtle', -3, 102, 3);
  let ty0 = 999, ty1 = -999, tmoved = 0;
  for (let i = 0; i < 60 * 30; i++) {
    mm.update(1 / 60, ctx);
    ty0 = Math.min(ty0, tu.y); ty1 = Math.max(ty1, tu.y); tmoved = Math.max(tmoved, Math.hypot(tu.x + 3, tu.z - 3));
  }
  ok(!tu.dead && tmoved > 2, `a teknős vízben mozog (${tmoved.toFixed(1)} blokk)`);
  ok(tu.inWater || tu.y > 100, 'a teknős a víztartályban vagy a parton marad');
}

// ---- ellenségek: nyálka ugrál és szétesik, szellem üldöz és csap, husk/fulladt/tarantula létezik ----
{
  for (const k of ['husk', 'drowned', 'tarantula', 'ghost', 'slime', 'slimelet'] as MobKind[]) ok(MOB_DEFS[k].hostile, `${k} ellenséges`);
  ok(mobDrops('husk', () => 0.99).length > 0 && mobDrops('tarantula', () => 0.99).length > 0, 'husk és tarantula ejt');
  const w = new World(1);
  for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) w.ensureChunk(cx, cz);
  for (let x = -20; x < 20; x++) for (let z = -20; z < 20; z++) for (let y = 90; y <= 120; y++) w.setBlock(x, y, z, y < 100 ? B.STONE : 0);
  const mm = new MobManager(w);
  let hits = 0;
  const player = { x: 8.5, y: 100, z: 0.5, target: true, hurt: () => { hits++; } };
  const ctx = { players: [player], day: false, onDie: () => {} };
  const sl = mm.spawn('slime', 0.5, 100, 0.5);
  let airT = 0;
  for (let i = 0; i < 60 * 12; i++) { mm.update(1 / 60, ctx); if (!sl.onGround) airT++; }
  ok(sl.x > 3, `a nyálka a játékos felé ugrál (x=${sl.x.toFixed(1)})`);
  ok(airT > 60 && airT < 60 * 10, `a nyálka ugrál, nem folyamatosan a levegőben (${airT} tick)`);
  ok(hits > 0, 'a nyálka megüti a játékost');
  sl.hurt(100, 0, 0);
  for (let i = 0; i < 60 * 2; i++) mm.update(1 / 60, ctx);
  ok(mm.countKind('slimelet') >= 2 && mm.countKind('slime') === 0, `a nagy nyálka kis nyálkákra esik szét (${mm.countKind('slimelet')})`);
  const g = mm.spawn('ghost', 0.5, 104, 0.5);
  hits = 0;
  for (let i = 0; i < 60 * 10; i++) mm.update(1 / 60, ctx);
  ok(Math.hypot(g.x - player.x, g.z - player.z) < 3 && hits > 0, `a szellem a játékoshoz száll és csap (${hits} találat)`);
  const w2 = mm.spawn('ghost', 0.5, 104, 0.5);
  w2.hp = 100;
  ctx.day = true; player.target = false;
  for (let i = 0; i < 60 * 3; i++) mm.update(1 / 60, ctx);
  ok(w2.hp < 100, 'a szellem napfényben ég');
}

// ---- spawn/perzisztencia rework: távoli mobok ritkított frissítése, tartós mobok, mentés ----
{
  const w = new World(1);
  for (let cx = -8; cx <= 8; cx++) for (let cz = -8; cz <= 8; cz++) w.ensureChunk(cx, cz);
  const mm = new MobManager(w);
  const top = w.heightAt(0, 0) + 1;
  const player = { x: 0, y: top, z: 0, target: true, hurt: () => {} };
  const ctx = { players: [player], day: true, onDie: () => {} };
  const near = mm.spawn('pig', 4.5, top, 4.5), far = mm.spawn('pig', 50.5, top, 0.5);
  const farStart = [far.x, far.z];
  let farUpdates = 0;
  for (let i = 0; i < 60 * 20; i++) {
    mm.update(1 / 60, ctx);
    if (far.lodT === 0) farUpdates++;
  }
  ok(farUpdates > 60 * 20 / 9 && farUpdates < 60 * 20 / 3, `a távoli mob ritkítva frissül (${farUpdates} / 1200 tick)`);
  ok(Math.hypot(far.x - farStart[0], far.z - farStart[1]) > 0.5 || far.idle || far.wanderT > 0, 'a távoli mob így is él és mozog');
  ok(near.lodT === 0, 'a közeli mob minden tickben frissül');
  // szárazföldi állat soha nem tűnik el; a szörny messziről igen; a tartós nem számít a létszámba
  const pers = mm.spawn('wolf', 100.5, top, 0.5); pers.persistent = true;
  const pig2 = mm.spawn('pig', 100.5, top, 2.5);
  const zom = mm.spawn('zombie', 100.5, top, 4.5);
  for (let i = 0; i < 60; i++) mm.update(1 / 60, ctx);
  ok(mm.mobs.includes(pers) && mm.mobs.includes(pig2) && !mm.mobs.includes(zom), 'állat és tartós mob messziről sem tűnik el, a szörny igen (80+ blokk)');
  const t0 = (mm as any).tally();
  ok(t0.cat.creature === 2 && t0.of('wolf') === 0, 'a távoli (96+) állat és a tartós mob nem számít a létszámba');
  // véletlen eltűnés: 30 mp élet és 32+ blokk után lassan
  const z2 = mm.spawn('zombie', 50.5, top, 6.5);
  for (let i = 0; i < 60 * 20; i++) mm.update(1 / 60, ctx);
  ok(mm.mobs.includes(z2), '30 mp előtt a távoli szörny nem tűnik el');
  for (let i = 0; i < 60 * 400 && mm.mobs.includes(z2); i++) mm.update(1 / 30, ctx);
  ok(!mm.mobs.includes(z2), '30 mp után a távoli szörny idővel eltűnik');
  // mentés-visszatöltés (a tartós és az állatok maradnak, a szörnyek nem)
  pers.hp = 5; pers.variant = 1; pers.yaw = 1.5;
  const saved = JSON.parse(JSON.stringify(mm.exportPersistent()));
  const mm2 = new MobManager(w);
  mm2.importPersistent([...saved, { k: 'nincs_ilyen', x: 0, y: 0, z: 0, yaw: 0, hp: 1, v: 0 }], ['1,2']);
  const back = mm2.mobs.find((m) => m.kind === 'wolf');
  ok(!!back && back.persistent && back.hp === 5 && back.variant === 1 && Math.abs(back.x - 100.5) < 0.01, 'a tartós mob mentésből visszatöltődik (ismeretlen fajt kihagy)');
  ok(mm2.mobs.every((m) => catOf(m.kind) === 'creature') && mm2.mobs.length === saved.length && mm2.populated.has('1,2'), 'csak állatok mentődnek, a populált chunkok is');
  // létszámkeret a betöltött chunkok számával nő
  ok(mm.capFor('monster') > mm.capFor('creature') && new MobManager(new World(2)).capFor('creature') === 1, 'a létszámkeret a chunkok számával skálázódik');
  // chunk-populálás: egyszer, ~10% eséllyel; újratöltéskor nem újra
  const w3 = new World(7); const mm3 = new MobManager(w3);
  w3.onChunkLoad = (cx, cz) => mm3.chunkLoaded(cx, cz);
  for (let cx = 0; cx < 14; cx++) for (let cz = 0; cz < 14; cz++) w3.ensureChunk(cx, cz);
  const n1 = mm3.mobs.length;
  const groups = n1 / 2.5;
  ok(mm3.populated.size === 196 && groups > 4 && groups < 60 && mm3.mobs.every((m) => catOf(m.kind) === 'creature'), `a chunkok létrejöttekor állatcsoportok születnek (${n1} állat 196 chunkon)`);
  w3.chunks.clear();
  for (let cx = 0; cx < 14; cx++) for (let cz = 0; cz < 14; cz++) w3.ensureChunk(cx, cz);
  ok(mm3.mobs.length === n1, 'a már benépesített chunk újratöltéskor nem szül újra');
}
if (fails) { console.error(fails, 'hiba'); process.exit(1); }

// ---- viselkedések: farkasfalka, láma köpése, papagáj csípése, macska sprint ----
{
  const w = new World(1);
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) w.ensureChunk(cx, cz);
  const mm = new MobManager(w);
  // lapos aréna a levegőben (a fák és a domborzat ne zavarjon): kő padló y=200-on, fölötte üres tér
  for (let x = -12; x <= 48; x++) for (let z = -12; z <= 12; z++) { w.setBlock(x, 200, z, B.STONE); for (let y = 201; y < 212; y++) w.setBlock(x, y, z, 0); }
  const top = 201;
  let howls = 0;
  const noPl = { players: [] as any[], day: true, onDie: () => {}, onHowl: () => { howls++; } };
  const w1 = mm.spawn('wolf', 0.5, top, 0.5), w2 = mm.spawn('wolf', 6.5, top, 0.5), w3 = mm.spawn('wolf', 40.5, top, 0.5);
  w1.hurt(1, -5, 0);
  mm.update(1 / 60, noPl);
  ok(w1.angry && w2.angry && !w3.angry, 'a megsebzett farkas falkatársai (20 blokkon belül) haragra gerjednek, a távoliak nem');
  ok(w1.boostT > 3 && w2.boostT > 3 && howls === 1, 'a falka rohamoz (gyorsul) és a farkas vonyít (egyszer)');
  for (let i = 0; i < 60 * 6; i++) mm.update(1 / 60, noPl);
  ok(w1.boostT <= 0, 'a rohamozás néhány másodperc után véget ér');
  for (let i = 0; i < 60 * 30; i++) mm.update(1 / 30, noPl);
  ok(!w1.angry && !w2.angry, 'a harag idővel elmúlik');

  // láma: megsebezve köp (1 sebzés), nem harap
  let hits = 0, dmgs = 0;
  const pl = { x: 8.5, y: top, z: 0.5, target: true, hurt: (d: number) => { hits++; dmgs += d; } };
  const ctx = { players: [pl], day: true, onDie: () => {} };
  const lla = mm.spawn('llama', 0.5, top + 0.1, 0.5);
  lla.hurt(1, -3, 0.5);
  let sawSpit = false;
  for (let i = 0; i < 60 * 25; i++) { mm.update(1 / 60, ctx); if (mm.arrows.some((a) => a.spit)) sawSpit = true; }
  ok(sawSpit, 'a megsebzett láma köp');
  ok(hits >= 1 && dmgs === hits, `a köpés eltalálja a játékost, találatonként 1 sebzés (${hits} találat)`);

  // papagáj: megsebezve csip, nagyon kicsit (1)
  const mm2 = new MobManager(w);
  let pd = 0, pn = 0;
  const pl2 = { x: 0.5, y: top, z: 0.5, target: true, hurt: (d: number) => { pd = d; pn++; } };
  const par = mm2.spawn('parrot', 1.1, top, 0.5);
  par.hurt(1, 5, 0.5);
  for (let i = 0; i < 60 * 8; i++) mm2.update(1 / 60, { players: [pl2], day: true, onDie: () => {} });
  ok(pn >= 1 && pd === 1, `a megsebzett papagáj csíp (1 sebzés, ${pn} csípés)`);

  // macska és nyúl: néha rövid sprintet futnak
  const mm3 = new MobManager(w);
  const cat = mm3.spawn('cat', 0.5, top, 0.5);
  let boosted = 0;
  for (let i = 0; i < 60 * 120; i++) { mm3.update(1 / 30, { players: [], day: true, onDie: () => {} }); if (cat.boostT > 0) boosted++; }
  ok(boosted > 0, 'a macska időnként sprintel');
  ok(MOB_DEFS.turtle.speed < MOB_DEFS.pig.speed * 0.8, 'a teknős lassú');
}

// ---- szelídítés ----
{
  const w = new World(1);
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) w.ensureChunk(cx, cz);
  for (let x = -12; x <= 48; x++) for (let z = -12; z <= 12; z++) { w.setBlock(x, 200, z, B.STONE); for (let y = 201; y < 212; y++) w.setBlock(x, y, z, 0); }
  const top = 201;
  const mm = new MobManager(w);
  const wolf = mm.spawn('wolf', 0.5, top, 0.5);
  const tameNow = (m: any, owner = 0) => { m.tamed = true; m.persistent = true; m.owner = owner; };
  ok(mm.beginTame(mm.spawn('pig', 3.5, top, 0.5), 0, 0.5, 0.5, false) === 'no', 'a disznó nem szelídíthető');
  // varázslás: a gazda mozdulatlanul áll, a mob megáll; 6 mp után szelídül
  const cp = { id: 0, x: 3.5, y: top, z: 0.5, target: true, hurt: () => {} };
  const cctx = { players: [cp], day: true, onDie: () => {} };
  ok(mm.beginTame(wolf, 0, cp.x, cp.z, false) === 'started' && mm.tameProgress(0) === 0, 'a szelídítés-varázslás elindul');
  for (let i = 0; i < 60 * 3; i++) mm.update(1 / 60, cctx);
  ok(!wolf.tamed && mm.tameProgress(0) > 0.4 && mm.tameProgress(0) < 0.6, 'félidőben még nem szelídített, a folyamatjelző ~50%');
  for (let i = 0; i < 60 * 3.3; i++) mm.update(1 / 60, cctx);
  ok(wolf.tamed && wolf.persistent && wolf.owner === 0 && mm.tameProgress(0) === -1 && !wolf.angry, 'a varázslás végén a mob a gazdáé és tartós');
  // a kedvelt tárggyal fele idő (3 mp)
  ok(mm.beginTame(mm.spawn('cat', 2.5, top, 1.5), 0, cp.x, cp.z, true) === 'hasPet', 'egyszerre csak egy kísérő lehet');
  const mq = new MobManager(w), cq = mq.spawn('cat', 2.5, top, 0.5);
  ok(mq.beginTame(cq, 0, cp.x, cp.z, true) === 'started', 'a kedvelt tárggyal is indul');
  for (let i = 0; i < 60 * 3.2; i++) mq.update(1 / 60, cctx);
  ok(cq.tamed, 'a kedvelt tárggyal 3 mp elég');
  // megszakítás: elmozdulás, sebzés, nagy távolság
  const mi = new MobManager(w);
  const m1 = mi.spawn('wolf', 0.5, top, 0.5);
  const mp = { id: 0, x: 3.5, y: top, z: 0.5, target: true, hurt: () => {} };
  const ictx = { players: [mp], day: true, onDie: () => {} };
  mi.beginTame(m1, 0, mp.x, mp.z, false);
  for (let i = 0; i < 60; i++) mi.update(1 / 60, ictx);
  mp.x += 3;
  mi.update(1 / 60, ictx);
  ok(!m1.tamed && m1.tameTotal === 0 && mi.tameProgress(0) === -1, 'ha a varázsló elmozdul, a szelídítés megszakad');
  mp.x = 3.5; mi.beginTame(m1, 0, mp.x, mp.z, false);
  for (let i = 0; i < 30; i++) mi.update(1 / 60, ictx);
  m1.hurt(1, 5, 5);
  mi.update(1 / 60, ictx);
  ok(!m1.tamed && m1.tameTotal === 0, 'ha a mobot megsebzik, a szelídítés megszakad');
  const m2 = mi.spawn('horse', 0.5, top, 2.5);
  ok(mi.beginTame(m2, 1, 40, 40, false) === 'no', 'túl messziről nem indítható');
  ok(mi.beginTame(m2, 1, 3.5, 2.5, false) === 'started' && mi.beginTame(m2, 0, 3.5, 2.5, false) === 'busy', 'egy mobot egyszerre egy játékos szelídít');
  // a gazdán kívül más nem parancsolhat
  ok(mm.interact(wolf, null, 1) === 'none', 'idegen játékos nem ülteti le a kísérőt');
  const cat = mm.spawn('cat', 2.5, top, 0.5), par = mm.spawn('parrot', 2.5, top, 2.5), hor = mm.spawn('horse', 5.5, top, 2.5);
  tameNow(cat); tameNow(par); tameNow(hor);
  // követés: a gazdát követi, nem a legközelebbi játékost
  const mf = new MobManager(w), fw = mf.spawn('wolf', 0.5, top, 0.5); tameNow(fw, 1);
  const stranger = { id: 0, x: 1.5, y: top, z: 0.5, target: true, hurt: () => {} }, boss = { id: 1, x: 30.5, y: top, z: 0.5, target: true, hurt: () => {} };
  for (let i = 0; i < 60 * 10; i++) mf.update(1 / 60, { players: [stranger, boss], day: true, onDie: () => {} });
  ok(Math.hypot(fw.x - boss.x, fw.z - boss.z) < 6, 'a kísérő a gazdáját követi, nem a legközelebbi idegent');

  // követés
  const pl = { id: 0, x: 20.5, y: top, z: 0.5, target: true, hurt: () => {} };
  const ctx = { players: [pl], day: true, onDie: () => {} };
  const d0 = Math.hypot(wolf.x - pl.x, wolf.z - pl.z);
  for (let i = 0; i < 60 * 8; i++) mm.update(1 / 60, ctx);
  const d1 = Math.hypot(wolf.x - pl.x, wolf.z - pl.z);
  ok(d0 > 15 && d1 < 5, `a szelídített farkas követi a játékost (${d0.toFixed(0)} → ${d1.toFixed(1)} blokk)`);
  // ülve marad
  ok(mm.interact(wolf, null, 0) === 'sit' && wolf.sitting, 'jobb klikk leülteti');
  pl.x = 30.5;
  const sx = wolf.x;
  for (let i = 0; i < 60 * 3; i++) mm.update(1 / 60, ctx);
  ok(Math.abs(wolf.x - sx) < 0.5, 'az ülő mob nem követ');
  ok(mm.interact(wolf, null, 0) === 'stand' && !wolf.sitting, 'újabb klikk feláll');
  // teleport, ha túl messze marad
  pl.x = 46.5;
  mm.update(1 / 60, ctx);
  ok(Math.hypot(wolf.x - pl.x, wolf.z - pl.z) < 3, 'a túl messzi szelídített mob a gazdához teleportál');
  // etetés gyógyít
  wolf.hp = 5;
  ok(mm.interact(wolf, 'bone', 0) === 'fed' && wolf.hp === 9, 'a csont gyógyítja a szelídített farkast');
  // mentés
  wolf.sitting = true;
  const saved = JSON.parse(JSON.stringify(mm.exportPersistent()));
  const mm2 = new MobManager(w); mm2.importPersistent(saved);
  const wb = mm2.mobs.find((m) => m.kind === 'wolf');
  ok(!!wb && wb.tamed && wb.sitting && wb.persistent, 'a szelídített, ülő mob mentésből visszatöltődik');
  // nem szelídített mob messziről eltűnik, a szelídített nem
  const far = { players: [{ x: 300, y: top, z: 0.5, target: true, hurt: () => {} }], day: true, onDie: () => {} };
  const z = mm.spawn('zombie', 0.5, top, 0.5);
  mm.update(1 / 60, far);
  ok(mm.mobs.includes(wolf) && !mm.mobs.includes(z), 'a szelídített mob messziről sem tűnik el');
}

// ---- szelídített farkas véd ----
{
  const w = new World(1);
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) w.ensureChunk(cx, cz);
  for (let x = -12; x <= 48; x++) for (let z = -12; z <= 12; z++) { w.setBlock(x, 200, z, B.STONE); for (let y = 201; y < 212; y++) w.setBlock(x, y, z, 0); }
  const top = 201;
  const mm = new MobManager(w);
  const wolf = mm.spawn('wolf', 0.5, top, 0.5); wolf.tamed = true; wolf.persistent = true; wolf.owner = 0;
  const pl = { id: 0, x: 0.5, y: top, z: 2.5, target: true, hurt: () => {} };
  const died: string[] = [];
  const ctx = { players: [pl], day: false, onDie: (m: { kind: string }) => { died.push(m.kind); } };
  const zom = mm.spawn('zombie', 8.5, top, 0.5);
  for (let i = 0; i < 60 * 30 && !died.includes('zombie'); i++) mm.update(1 / 60, ctx);
  ok(died.includes('zombie') && zom.hp <= 0, 'a szelídített farkas elintézi a gazdát fenyegető zombit');
  // ülő farkas nem véd
  const mm2 = new MobManager(w);
  const w2 = mm2.spawn('wolf', 0.5, top, 0.5); w2.tamed = true; w2.persistent = true; w2.owner = 0; mm2.interact(w2, null, 0); // leül
  const z2 = mm2.spawn('zombie', 6.5, top, 0.5);
  const hp0 = z2.hp;
  const pl2 = { id: 0, x: 40.5, y: top, z: 8.5, target: true, hurt: () => {} };
  for (let i = 0; i < 60 * 6; i++) mm2.update(1 / 60, { players: [pl2], day: false, onDie: () => {} });
  ok(w2.sitting && z2.hp === hp0, 'az ülő farkas nem támad');
  // a gazdától messzi szörnyet nem üldözi
  const mm3 = new MobManager(w);
  const w3 = mm3.spawn('wolf', 0.5, top, 0.5); w3.tamed = true; w3.persistent = true; w3.owner = 0;
  const z3 = mm3.spawn('zombie', 11.5, top, 8.5);
  const pl3 = { id: 0, x: -10.5, y: top, z: -9.5, target: true, hurt: () => {} };
  for (let i = 0; i < 60; i++) mm3.update(1 / 60, { players: [pl3], day: false, onDie: () => {} });
  ok(w3.guard === null, 'a gazdától távoli szörnyre nem indul támadásra');
}

// ---- istálló ----
{
  const w = new World(1);
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) w.ensureChunk(cx, cz);
  for (let x = -12; x <= 48; x++) for (let z = -12; z <= 12; z++) { w.setBlock(x, 200, z, B.STONE); for (let y = 201; y < 212; y++) w.setBlock(x, y, z, 0); }
  const top = 201;
  const mm = new MobManager(w);
  const tame = (k: any, x: number) => { const m = mm.spawn(k, x, top, 0.5); m.tamed = true; m.persistent = true; m.owner = 0; return m; };
  ok(mm.stow(0) === 'none', 'kísérő nélkül nincs mit eltenni');
  const wolf = tame('wolf', 1.5); wolf.hp = 7; wolf.variant = 2;
  ok(mm.stow(0) === 'ok' && !mm.mobs.includes(wolf) && mm.stable.length === 1 && !mm.petOf(0), 'az aktív kísérő az istállóba kerül, a világból eltűnik');
  ok(mm.stable[0].k === 'wolf' && mm.stable[0].hp === 7 && mm.stable[0].v === 2 && mm.stable[0].t === 1, 'az istálló megőrzi a fajt, életerőt, változatot');
  const cat = tame('cat', 3.5);
  ok(mm.callPet(0, 0, 5.5, top, 0.5) === 'hasPet' && mm.stable.length === 1, 'aktív kísérővel nem hívható elő másik');
  ok(mm.stow(0) === 'ok' && mm.stable.length === 2, 'a második kísérő is eltehető');
  ok(mm.callPet(0, 0, 5.5, top, 0.5) === 'ok', 'az istállóból előhívható');
  const back = mm.petOf(0)!;
  ok(back.kind === 'wolf' && back.hp === 7 && back.variant === 2 && back.tamed && back.persistent && back.owner === 0 && mm.stable.length === 1 && Math.hypot(back.x - 5.5, back.z - 0.5) < 2, 'az előhívott kísérő a játékos mellett áll, a régi állapotában');
  ok(mm.callPet(0, 5, 0, top, 0) === 'hasPet' || mm.callPet(0, 5, 0, top, 0) === 'none', 'hibás sorszám nem hív elő semmit');
  // megtelt istálló
  const m2 = new MobManager(w);
  for (let i = 0; i < 6; i++) { const m = m2.spawn('cat', i + 0.5, top, 0.5); m.tamed = true; m.persistent = true; m.owner = 0; const r = m2.stow(0); if (i < 5) ok(r === 'ok', `eltevés ${i + 1}`); else ok(r === 'full' && m2.mobs.includes(m), 'tele istállóba nem tehető több (a kísérő marad)'); }
  ok(m2.release(0) && m2.stable.length === 4 && !m2.release(9), 'az elengedés kiveszi az istállóból');
  // mentés
  const mm3 = new MobManager(w);
  mm3.importPersistent([], [], [...mm.stable, { k: 'nincs_ilyen', x: 0, y: 0, z: 0, yaw: 0, hp: 1, v: 0 }]);
  ok(mm3.stable.length === mm.stable.length && mm3.stable.every((e) => e.k === 'cat'), 'az istálló mentésből visszatöltődik (ismeretlen fajt kihagy)');
  ok(mm3.callPet(0, 0, 2.5, top, 0.5) === 'ok' && mm3.petOf(0)?.kind === 'cat', 'betöltés után is előhívható');
}

// ---- kísérő-fejlődés ----
{
  const w = new World(1);
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) w.ensureChunk(cx, cz);
  for (let x = -12; x <= 48; x++) for (let z = -12; z <= 12; z++) { w.setBlock(x, 200, z, B.STONE); for (let y = 201; y < 212; y++) w.setBlock(x, y, z, 0); }
  const top = 201;
  const mm = new MobManager(w);
  const tame = (k: any, x: number) => { const m = mm.spawn(k, x, top, 0.5); m.tamed = true; m.persistent = true; m.owner = 0; return m; };
  const wolf = tame('wolf', 1.5);
  ok(wolf.lvl === 1 && wolf.maxHp === wolf.def.hp && mm.spawn('wolf', 9.5, top, 0.5).maxHp === wolf.def.hp, 'az 1. szintű kísérő és a vad mob életereje a fajé');
  gainXp(wolf, 19);
  ok(wolf.lvl === 1, 'a szinthez 20 XP kell');
  wolf.hp = 3; gainXp(wolf, 1);
  ok(wolf.lvl === 2 && wolf.maxHp > wolf.def.hp && wolf.hp === wolf.maxHp && wolf.xp === 0, 'szintlépéskor nő a max életerő, és teljesen meggyógyul');
  gainXp(wolf, 100000);
  ok(wolf.lvl === PET_MAX_LVL && wolf.xp === 0, 'a szint 10-nél megáll');
  const wild = mm.spawn('wolf', 20.5, top, 0.5); gainXp(wild, 1000);
  ok(wild.lvl === 1, 'vad mob nem szerez tapasztalatot');

  // etetés: XP-t ad, percenként egyszer; gyógyít
  const pig = tame('cat', 3.5); // macska hallal
  pig.hp = 2;
  ok(mm.interact(pig, 'cod', 0) === 'fed' && pig.hp === 2 + 3 + 1 && pig.xp === 5 && pig.feedT > 50, 'etetés: gyógyít és 5 XP-t ad');
  pig.hp = pig.maxHp;
  ok(mm.interact(pig, 'cod', 0) === 'sit', 'a hűtés alatt teli életerővel az etetés helyett ül');
  pig.sitting = false; pig.hp = 1;
  ok(mm.interact(pig, 'cod', 0) === 'fed' && pig.xp === 5, 'hűtés alatt is gyógyít, de nem ad újabb XP-t');

  // képességek: szinttel nő a sebzés
  const dmgOf = (kind: any, lvl: number, hits: number) => {
    const m2 = new MobManager(w);
    const pet = m2.spawn(kind, 0.5, top, 0.5); pet.tamed = true; pet.persistent = true; pet.owner = 0; pet.lvl = lvl;
    const z = m2.spawn('zombie', 1.5, top, 0.5); z.hp = 999; pet.guard = z;
    const log: number[] = [];
    const orig = z.hurt.bind(z); (z as any).hurt = (d: number, x: number, zz: number) => { log.push(d); return orig(d, x, zz); };
    const pl = { id: 0, x: 0.5, y: top, z: 3.5, target: true, hurt: () => {} };
    for (let i = 0; i < 60 * 1.3 * hits + 30; i++) { z.x = 1.5; z.z = 0.5; m2.update(1 / 60, { players: [pl], day: false, onDie: () => {} }); }
    return log;
  };
  const w1 = dmgOf('wolf', 1, 3), w5 = dmgOf('wolf', 5, 3);
  ok(w1.length >= 3 && w5[0] > w1[0], `a szint növeli a sebzést (1. szint ${w1[0]}, 5. szint ${w5[0]})`);
  ok(w5[2] >= w5[0] * 1.8, `a farkas 3. harapása dupla (${w5.slice(0, 3).join(', ')})`);
  ok(w1[2] <= w1[0] * 1.1, 'a harapás-képesség csak a 3. szinttől él');
  const c3 = dmgOf('cat', 3, 2);
  ok(c3.length >= 2 && c3[0] >= c3[1] * 2, `a macska első ugrása 2,5× (${c3.slice(0, 2).join(', ')})`);

  // XP gyilkosságból
  const mk = new MobManager(w);
  const kw = mk.spawn('wolf', 0.5, top, 0.5); kw.tamed = true; kw.persistent = true; kw.owner = 0;
  const kz = mk.spawn('zombie', 1.4, top, 0.5); kz.hp = 1; kw.guard = kz;
  const died: string[] = [];
  const pl2 = { id: 0, x: 0.5, y: top, z: 3.5, target: true, hurt: () => {} };
  for (let i = 0; i < 120; i++) mk.update(1 / 60, { players: [pl2], day: false, onDie: (m: any) => died.push(m.kind) });
  ok(died.includes('zombie') && (kw.xp >= 10 || kw.lvl > 1), 'a kísérő a megölt szörnyért XP-t kap');

  // mentés (aktív és istálló)
  const lv = tame('wolf', 5.5); lv.lvl = 4; lv.xp = 33.4; lv.hp = 12;
  const saved = JSON.parse(JSON.stringify(mm.exportPersistent()));
  const m3 = new MobManager(w); m3.importPersistent(saved);
  const back = m3.mobs.find((m) => m.kind === 'wolf' && m.lvl === 4);
  ok(!!back && back.xp === 33 && back.hp === 12, 'a szint és az XP mentésből visszatöltődik');
  mm.mobs = mm.mobs.filter((m) => m === lv);
  ok(mm.stow(0) === 'ok' && mm.stable[0].l === 4, 'az istálló megőrzi a szintet');
  ok(mm.callPet(0, 0, 2.5, top, 0.5) === 'ok' && mm.petOf(0)!.lvl === 4 && mm.petOf(0)!.hp === 12, 'előhívás után a szint megvan');
}
