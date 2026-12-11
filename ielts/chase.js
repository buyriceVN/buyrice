/* ===== Đi chợ cho mẹ – game chạy góc nhìn thứ nhất (POV) =====
   Phố Hà Nội mùa thu. Mỗi chướng ngại vật mang một chunk tiếng Anh: đọc to, đúng chunk thì nhảy qua.
   Chần chừ đứng lại thì con chó phía sau đuổi tới gần; bị đuổi kịp thì mất 1 ❤️.
   Bộ Listening: chunk bị che, game đọc to rồi em nhắc lại.
   Dùng THREE (rpg/vendor/three.min.js). Mở bằng window.ChaseGame.open({...}). */
(function () {
  'use strict';
  const SRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const ROAD_W = 7, SIDE_W = 3.2, SEG = 40, NSEG = 6, GAP = 30, EYE = 1.55, G = 16, VY0 = 6.2;
  const ITEMS = ['🥬', '🍅', '🥚', '🧈', '🧅', '🐟', '🍊', '🌶️', '🥕', '🍌', '🥒', '🍗', '🌽', '🍋', '🥔', '🍇'];
  const SPEEDS = { slow: 4.6, normal: 6.4, fast: 8.4 };
  const SFX = (k, vol) => { try { const R = window.TorontoRPG; if (R && R.Sound) { R.Sound.unlock(); R.Sound.play(k, vol == null ? {} : { volume: vol }); } } catch (e) { } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };

  /* ---------- chấm phát âm (giống game Cún con học từ) ---------- */
  const normW = t => String(t || '').toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/'/g, '').trim().split(/\s+/).filter(Boolean);
  function lev(a, b) { const m = a.length, n = b.length; if (!m) return n; if (!n) return m; let prev = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[n]; }
  // khóa “đọc giống nhau”: weather = whether, break = brake, ice = eyes…
  const pkey = w => w.replace(/ph/g, 'f').replace(/gh/g, 'g').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/wh/g, 'w').replace(/th/g, 't').replace(/dg/g, 'j').replace(/(.)\1+/g, '$1').replace(/(.{2,})e$/, '$1').replace(/[aeiouy]+/g, 'a').replace(/h/g, '');
  const stem = w => w.length > 3 ? w.replace(/ies$/, 'y').replace(/(es|s|ed)$/, '') : w;
  const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);
  const close = (h, t) => h === t || stem(h) === stem(t) || (t.length >= 3 && pkey(h) === pkey(t)) || (t.length >= 5 && sim(h, t) >= 0.75) || (t.length >= 5 && pkey(stem(h)) === pkey(stem(t)));
  function saidIt(alts, target) {
    const tw = normW(target); if (!tw.length) return false;
    return alts.some(a => {
      const hw = normW(a); if (!hw.length) return false;
      const hj = hw.join(''), tj = tw.join('');
      if (hj.includes(tj) || (tw.length > 1 && sim(hj, tj) >= 0.8)) return true;
      const hw2 = hw.concat(hw.slice(1).map((h, i) => hw[i] + h));   // “his story” → “history”
      const ct = tw.filter(t => !/^(a|an|the|to|of|in|on|at|for|and|or|is|be|my|your|his|her|their|one|ones|someone|someones|somebody|something|sth|sb|s)$/.test(t)), need = ct.length ? ct : tw;
      const hit = need.filter(t => hw2.some(h => close(h, t))).length;
      return hit / need.length >= (need.length <= 2 ? 1 : 0.67);
    });
  }


  /* ---------- đọc to (TTS) ---------- */
  const TTS = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  let ttsBusyUntil = 0, voice = null;
  const pickVoice = () => { try { const v = speechSynthesis.getVoices().filter(x => /^en[-_]/i.test(x.lang)); voice = v.find(x => /en[-_]US/i.test(x.lang) && /Google|Samantha|Jenny|Aria|Natural/i.test(x.name)) || v.find(x => /en[-_]US/i.test(x.lang)) || v[0] || null; } catch (e) { } };
  if (TTS) { pickVoice(); try { speechSynthesis.addEventListener('voiceschanged', pickVoice); } catch (e) { } }
  function say(text, rate) {
    if (!TTS || !text) return;
    try {
      speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = rate || 0.9; if (voice) u.voice = voice;
      const est = 900 + text.length * 85 / (rate || 0.9); ttsBusyUntil = performance.now() + est; u.onend = u.onerror = () => { ttsBusyUntil = Math.min(ttsBusyUntil, performance.now() + 600); };
      setTimeout(() => { try { speechSynthesis.resume(); speechSynthesis.speak(u); } catch (e) { } }, 80);
    } catch (e) { }
  }
  const ttsBusy = () => performance.now() < ttsBusyUntil;

  /* ---------- vật liệu, hoạ tiết ---------- */
  function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t; }
  function facadeTex(base, trim) {
    return canvasTex(128, 256, (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,.06)'; for (let y = 0; y < h; y += 6) g.fillRect(0, y, w, 1);
      for (let fl = 0; fl < 2; fl++) {
        const y0 = fl * 128;
        g.fillStyle = trim; g.fillRect(0, y0 + 118, w, 10);                                   // gờ tầng
        g.fillStyle = '#3d6b4a'; g.fillRect(22, y0 + 26, 36, 70); g.fillRect(70, y0 + 26, 36, 70);   // cửa chớp xanh
        g.fillStyle = '#2f5539'; for (let i = 0; i < 8; i++) { g.fillRect(22, y0 + 30 + i * 8, 36, 2); g.fillRect(70, y0 + 30 + i * 8, 36, 2); }
        g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(20, y0 + 22, 88, 4);
        g.strokeStyle = '#2b2b2b'; g.lineWidth = 2; g.beginPath(); for (let x = 16; x <= 112; x += 8) { g.moveTo(x, y0 + 96); g.lineTo(x, y0 + 112); } g.moveTo(14, y0 + 96); g.lineTo(114, y0 + 96); g.stroke(); // lan can
      }
    });
  }
  function roadTex() {
    return canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#6f6a66'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) { g.fillStyle = Math.random() < .5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.07)'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      g.fillStyle = '#efe6c8'; g.fillRect(w / 2 - 4, 20, 8, 90); g.fillRect(w / 2 - 4, 148, 8, 90);
    });
  }
  function walkTex() {
    return canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#b9785a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#9c5f45'; g.lineWidth = 3;
      for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke(); }
    });
  }
  function signTex(text, sub, state) {   // state: '' | 'ok' | 'miss' | 'hide'
    const c = document.createElement('canvas'); c.width = 640; c.height = 200; const g = c.getContext('2d');
    const bg = state === 'ok' ? '#e3f4dc' : state === 'miss' ? '#fde4e1' : '#fffaf0', bd = state === 'ok' ? '#3f8f3a' : state === 'miss' ? '#c0392b' : '#3b2f2a';
    g.fillStyle = 'rgba(0,0,0,.18)'; rr(g, 14, 18, 612, 170, 26); g.fill();
    g.fillStyle = bg; rr(g, 8, 8, 612, 170, 26); g.fill(); g.lineWidth = 8; g.strokeStyle = bd; g.stroke();
    g.fillStyle = '#2d2a26'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 64; g.font = '800 ' + fs + 'px system-ui,Segoe UI,Arial'; while (g.measureText(text).width > 570 && fs > 26) { fs -= 3; g.font = '800 ' + fs + 'px system-ui,Segoe UI,Arial'; }
    g.fillText(text, 314, sub ? 78 : 94);
    if (sub) { g.font = '500 30px system-ui,Segoe UI,Arial'; g.fillStyle = '#6b6259'; let s = sub; while (g.measureText(s).width > 570 && s.length > 4) s = s.slice(0, -2); g.fillText(s, 314, 138); }
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  const M = c => new THREE.MeshLambertMaterial({ color: c });

  /* ---------- dựng phố ---------- */
  function buildStreet(scene) {
    const PAL = [['#e2b64c', '#f1d58a'], ['#f0dfa8', '#d9c07a'], ['#d98a5b', '#f0c3a0'], ['#e8e0cf', '#c9b99a'], ['#b9cf9a', '#e6eccf'], ['#e7c46d', '#fff0bf']];
    const facades = PAL.map(([b, t]) => { const tx = facadeTex(b, t); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; return tx; });
    const sideM = PAL.map(p => M(p[0])), roofM = M('#8a4b32'), trunkM = M('#6b4a32'), leafM = [M('#f2b632'), M('#e88a24'), M('#d9c23a'), M('#f6cf4a'), M('#a9b543')], poleM = M('#5d5d5d'), wireM = new THREE.LineBasicMaterial({ color: '#2a2a2a' });
    const segs = [];
    const roadT = roadTex(); roadT.wrapS = roadT.wrapT = THREE.RepeatWrapping; roadT.repeat.set(1, SEG / 8);
    const walkT = walkTex(); walkT.wrapS = walkT.wrapT = THREE.RepeatWrapping; walkT.repeat.set(SIDE_W / 1.2, SEG / 1.2);
    const roadM = new THREE.MeshLambertMaterial({ map: roadT }), walkM = new THREE.MeshLambertMaterial({ map: walkT }), curbM = M('#cfc8bb');
    const leafGeo = new THREE.IcosahedronGeometry(1.6, 0), trunkGeo = new THREE.CylinderGeometry(0.16, 0.22, 3, 6);
    for (let i = 0; i < NSEG; i++) {
      const g = new THREE.Group();
      const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, SEG), roadM); road.rotation.x = -Math.PI / 2; road.position.set(0, 0, -SEG / 2); g.add(road);
      [-1, 1].forEach(sd => {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(SIDE_W, SEG), walkM); w.rotation.x = -Math.PI / 2; w.position.set(sd * (ROAD_W / 2 + SIDE_W / 2), 0.12, -SEG / 2); g.add(w);
        const curb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, SEG), curbM); curb.position.set(sd * (ROAD_W / 2 + 0.05), 0.07, -SEG / 2); g.add(curb);
        // nhà ống
        let z = 0;
        while (z < SEG) {
          const wd = 3 + Math.random() * 2.2, ht = 6 + Math.floor(Math.random() * 3) * 3, dp = 6, k = Math.floor(Math.random() * PAL.length);
          const mat = facades[k].clone(); mat.needsUpdate = true; mat.repeat.set(1, ht / 6);
          const side = sideM[k], mats = [side, side, roofM, roofM, side, side]; mats[sd < 0 ? 0 : 1] = new THREE.MeshLambertMaterial({ map: mat });
          const house = new THREE.Mesh(new THREE.BoxGeometry(dp, ht, wd), mats);
          house.position.set(sd * (ROAD_W / 2 + SIDE_W + dp / 2), ht / 2, -z - wd / 2); g.add(house);
          if (Math.random() < .35) { const sign = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.7, wd * 0.8), M(['#c0392b', '#1f6f8b', '#f39c12', '#2e7d32'][Math.floor(Math.random() * 4)])); sign.position.set(sd * (ROAD_W / 2 + SIDE_W - 0.05), 3.1, -z - wd / 2); g.add(sign); }
          z += wd;
        }
        // cây lá vàng
        for (let tz = 4 + Math.random() * 3; tz < SEG; tz += 7 + Math.random() * 3) {
          const tr = new THREE.Mesh(trunkGeo, trunkM); tr.position.set(sd * (ROAD_W / 2 + 0.9), 1.5, -tz); g.add(tr);
          const lf = new THREE.Mesh(leafGeo, leafM[Math.floor(Math.random() * leafM.length)]); lf.position.set(sd * (ROAD_W / 2 + 0.9), 3.6 + Math.random() * .6, -tz); lf.scale.setScalar(.8 + Math.random() * .5); lf.rotation.y = Math.random() * 3; g.add(lf);
        }
        // cột điện + dây
        if (Math.random() < .7) {
          const pz = 10 + Math.random() * 20, pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 7, 6), poleM); pole.position.set(sd * (ROAD_W / 2 + 2.4), 3.5, -pz); g.add(pole);
          for (let k = 0; k < 4; k++) { const pts = []; for (let s = 0; s <= 8; s++) { const t = s / 8; pts.push(new THREE.Vector3(sd * (ROAD_W / 2 + 2.4) - sd * t * (ROAD_W + 4.8) * 0.5, 6.4 - k * .18 - Math.sin(t * Math.PI) * .6, -pz - t * 6)); } g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireM)); }
        }
      });
      // xe đạp chở hoa (trang trí)
      if (Math.random() < .5) g.add(flowerBike(Math.random() < .5 ? -1 : 1, -10 - Math.random() * 20));
      g.position.z = -i * SEG + SEG / 2; scene.add(g); segs.push(g);
    }
    return segs;
  }
  function flowerBike(sd, z) {
    const g = new THREE.Group(), blk = M('#222'), wheel = new THREE.TorusGeometry(0.33, 0.04, 6, 14);
    [-0.55, 0.55].forEach(dz => { const w = new THREE.Mesh(wheel, blk); w.rotation.y = Math.PI / 2; w.position.set(0, 0.35, dz); g.add(w); });
    const fr = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.1), M('#2c6e8f')); fr.position.set(0, 0.6, 0); g.add(fr);
    const bk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.35, 0.35, 8), M('#b07a3c')); bk.position.set(0, 0.95, 0.35); g.add(bk);
    const fc = ['#ffffff', '#f6d3e4', '#fff4b8', '#ffffff', '#e74c3c'];
    for (let i = 0; i < 14; i++) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), M(fc[i % fc.length])); f.position.set((Math.random() - .5) * .7, 1.15 + Math.random() * .2, 0.35 + (Math.random() - .5) * .7); g.add(f); }
    g.position.set(sd * (ROAD_W / 2 + 1.7), 0.12, z); g.rotation.y = sd * 0.2; return g;
  }

  /* ---------- chướng ngại vật ---------- */
  const OBS = ['stools', 'baskets', 'puddle', 'scooter', 'boxes', 'cones'];
  function obstacleMesh(kind) {
    const g = new THREE.Group(); let depth = 1, h = .6;
    if (kind === 'stools') { const m = M('#d63031'); for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.42, 8), m); s.position.set(-1.6 + i * .8, .21, (i % 2) * .3); g.add(s); } const tb = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, .6), M('#2f80b7')); tb.position.set(0, .55, .1); g.add(tb); const lg = new THREE.Mesh(new THREE.BoxGeometry(1.1, .5, .5), M('#256a99')); lg.position.set(0, .27, .1); g.add(lg); depth = .9; h = .6; }
    if (kind === 'baskets') { const pole = new THREE.Mesh(new THREE.BoxGeometry(2.6, .05, .05), M('#8d6e4a')); pole.position.y = .75; g.add(pole); [-1.1, 1.1].forEach(x => { const b = new THREE.Mesh(new THREE.CylinderGeometry(.42, .32, .4, 10), M('#c49a5a')); b.position.set(x, .22, 0); g.add(b); for (let i = 0; i < 5; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(.12, 6, 5), M(['#3e9b3e', '#e67e22', '#e74c3c', '#f1c40f'][i % 4])); p.position.set(x + (Math.random() - .5) * .4, .46, (Math.random() - .5) * .4); g.add(p); } }); const hat = new THREE.Mesh(new THREE.ConeGeometry(.35, .22, 12), M('#f3e2b3')); hat.position.set(0, .12, .5); g.add(hat); depth = .9; h = .75; }
    if (kind === 'puddle') { const p = new THREE.Mesh(new THREE.CircleGeometry(1.5, 18), new THREE.MeshLambertMaterial({ color: '#7d9fb3', transparent: true, opacity: .85 })); p.rotation.x = -Math.PI / 2; p.scale.set(1.5, .8, 1); p.position.y = .02; g.add(p); for (let i = 0; i < 6; i++) { const l = new THREE.Mesh(new THREE.CircleGeometry(.12, 5), M('#f2b632')); l.rotation.x = -Math.PI / 2; l.position.set((Math.random() - .5) * 3, .03, (Math.random() - .5) * 1.5); g.add(l); } depth = 2.4; h = .05; }
    if (kind === 'scooter') { const red = M(['#c0392b', '#2471a3', '#f5f5f5'][Math.floor(Math.random() * 3)]), blk = M('#222'); const body = new THREE.Mesh(new THREE.BoxGeometry(.5, .45, 1.4), red); body.position.y = .55; g.add(body); const seat = new THREE.Mesh(new THREE.BoxGeometry(.42, .1, .7), blk); seat.position.set(0, .82, .25); g.add(seat); [-0.6, 0.6].forEach(z => { const w = new THREE.Mesh(new THREE.CylinderGeometry(.28, .28, .14, 12), blk); w.rotation.z = Math.PI / 2; w.position.set(0, .28, z); g.add(w); }); const hb = new THREE.Mesh(new THREE.BoxGeometry(.8, .06, .06), blk); hb.position.set(0, 1.05, -.62); g.add(hb); g.rotation.y = Math.PI / 2 + (Math.random() - .5) * .3; depth = .7; h = 1; }
    if (kind === 'boxes') { const w = M('#f4f4f2'); for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.7, .42, .5), w); b.position.set(-1.1 + (i % 3) * .75, .21 + Math.floor(i / 3) * .43, 0); g.add(b); } const tape = new THREE.Mesh(new THREE.BoxGeometry(2.25, .04, .52), M('#c0392b')); tape.position.y = .44; g.add(tape); depth = .6; h = .86; }
    if (kind === 'cones') { for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(.22, .7, 10), M('#f06b22')); c.position.set(-1.5 + i, .35, 0); g.add(c); const st = new THREE.Mesh(new THREE.CylinderGeometry(.16, .17, .1, 10), M('#ffffff')); st.position.set(-1.5 + i, .4, 0); g.add(st); } const bar = new THREE.Mesh(new THREE.BoxGeometry(3.4, .12, .05), M('#ffffff')); bar.position.y = .55; g.add(bar); depth = .5; h = .7; }
    return { g, depth, h };
  }
  function buildDog() {
    const g = new THREE.Group(), fur = M('#a86b3c'), dark = M('#5a3a20'), legs = [];
    const body = new THREE.Mesh(new THREE.BoxGeometry(.42, .38, .95), fur); body.position.y = .62; g.add(body);
    const head = new THREE.Group(); head.position.set(0, .88, -.55); g.add(head);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(.36, .32, .34), fur));
    const sn = new THREE.Mesh(new THREE.BoxGeometry(.2, .16, .2), M('#c99868')); sn.position.set(0, -.05, -.24); head.add(sn);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(.08, .06, .04), M('#111')); nose.position.set(0, -.01, -.35); head.add(nose);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(.14, .04, .1), M('#c0392b')); mouth.position.set(0, -.15, -.24); head.add(mouth);
    [-1, 1].forEach(s => { const ear = new THREE.Mesh(new THREE.BoxGeometry(.08, .18, .1), dark); ear.position.set(s * .14, .2, .04); ear.rotation.z = s * .3; head.add(ear); const eye = new THREE.Mesh(new THREE.BoxGeometry(.05, .05, .02), M('#111')); eye.position.set(s * .09, .06, -.18); head.add(eye); });
    const tail = new THREE.Mesh(new THREE.BoxGeometry(.06, .06, .35), dark); tail.position.set(0, .78, .58); tail.rotation.x = -.7; g.add(tail);
    [[-.14, -.32], [.14, -.32], [-.14, .32], [.14, .32]].forEach(([x, z]) => { const p = new THREE.Group(); p.position.set(x, .5, z); const l = new THREE.Mesh(new THREE.BoxGeometry(.1, .5, .1), fur); l.position.y = -.25; p.add(l); g.add(p); legs.push(p); });
    g.userData = { legs, head, tail, mouth };   // mặt chó hướng về -z: chạy cùng chiều, đuổi theo em
    return g;
  }
  function marketGate() {
    const g = new THREE.Group(), red = M('#b3261e'), gold = M('#e7b416');
    [-1, 1].forEach(s => { const p = new THREE.Mesh(new THREE.BoxGeometry(.5, 5, .5), red); p.position.set(s * 4.2, 2.5, 0); g.add(p); });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(9.6, .6, .6), red); beam.position.y = 5.1; g.add(beam);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.3), new THREE.MeshBasicMaterial({ map: canvasTex(512, 128, (c, w, h) => { c.fillStyle = '#b3261e'; c.fillRect(0, 0, w, h); c.strokeStyle = '#e7b416'; c.lineWidth = 8; c.strokeRect(6, 6, w - 12, h - 12); c.fillStyle = '#ffe27a'; c.font = '900 74px system-ui,Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('CHỢ PHỐ 🏮', w / 2, h / 2 + 4); }) }));
    board.position.set(0, 4.1, .32); g.add(board);
    for (let i = 0; i < 6; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(.22, 8, 6), new THREE.MeshBasicMaterial({ color: i % 2 ? '#ff4d3a' : '#ffb02e' })); l.position.set(-3.5 + i * 1.4, 4.6, .4); g.add(l); }
    const ground = new THREE.Mesh(new THREE.BoxGeometry(9.6, .05, 6), gold); ground.position.set(0, .03, -3); g.add(ground);
    return g;
  }

  /* ---------- giao diện ---------- */
  const CSS = `
.chase{position:fixed;inset:0;box-sizing:border-box;z-index:9999;background:#cfe2ef;overflow:hidden;font-family:system-ui,'Segoe UI',Arial,sans-serif;color:#2d2a26;user-select:none;-webkit-user-select:none;touch-action:manipulation}
html.chase-on,html.chase-on body{overflow:hidden}
.chase [hidden]{display:none!important}
.ch-cv{position:absolute;inset:0;width:100%;height:100%;display:block}
.ch-btns{position:absolute;top:10px;right:10px;display:flex;gap:6px;z-index:5}
.ch-ib{width:40px;height:40px;border-radius:12px;border:0;background:rgba(255,255,255,.88);font-size:17px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.15)}
.ch-top{position:absolute;top:10px;left:10px;right:110px;display:flex;align-items:center;gap:12px;z-index:3;pointer-events:none}
.ch-hearts{font-size:20px;background:rgba(255,255,255,.8);border-radius:12px;padding:4px 8px}
.ch-prog{flex:1;display:flex;align-items:center;gap:6px;max-width:420px;margin:0 auto;font-size:18px}
.ch-bar{flex:1;height:10px;border-radius:6px;background:rgba(255,255,255,.75);position:relative;box-shadow:inset 0 0 0 2px rgba(0,0,0,.12)}
.ch-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:6px;background:#e7a320;transition:width .4s}
.ch-bar b{position:absolute;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:#fff;border:3px solid #c0392b;transition:left .4s}
.ch-basket{background:rgba(255,255,255,.8);border-radius:12px;padding:4px 10px;font-size:17px;white-space:nowrap;max-width:40vw;overflow:hidden}
.ch-basket small{font-size:12px;color:#7b7268}
.ch-mirror{position:absolute;top:58px;right:10px;width:180px;height:100px;border-radius:12px;border:5px solid #3a3a3a;box-shadow:0 3px 10px rgba(0,0,0,.3);z-index:2;pointer-events:none}
.ch-mirror span{position:absolute;bottom:-24px;right:0;font-size:12px;background:rgba(255,255,255,.85);border-radius:8px;padding:1px 6px}
.ch-dog{position:absolute;top:186px;right:10px;width:180px;display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.85);border-radius:10px;padding:4px 8px;z-index:3;font-size:18px}
.ch-dog small{font-size:11px;color:#6b6259;white-space:nowrap}
.ch-woof{position:absolute;top:120px;right:196px;background:#fff;border:3px solid #3a2a1a;border-radius:18px;padding:4px 12px;font-weight:900;font-size:18px;color:#3a2a1a;z-index:4;opacity:0;pointer-events:none;transform-origin:right center}
.ch-woof::after{content:'';position:absolute;right:-12px;top:50%;margin-top:-7px;border:7px solid transparent;border-left:10px solid #3a2a1a}
.ch-woof.big{font-size:24px;color:#c0392b;border-color:#c0392b}.ch-woof.big::after{border-left-color:#c0392b}
.ch-woof.on{animation:chwoof .7s ease-out}
@keyframes chwoof{0%{opacity:0;transform:scale(.5) rotate(-8deg)}20%{opacity:1;transform:scale(1.15) rotate(4deg)}40%{transform:scale(1) rotate(-3deg)}100%{opacity:0;transform:scale(1) rotate(0)}}
.ch-dog.shake{animation:chshake .4s}
@keyframes chshake{0%,100%{transform:translateX(0)}20%{transform:translateX(-5px)}40%{transform:translateX(5px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}
.ch-dbar{flex:1;height:8px;border-radius:5px;background:#e9e2d6;overflow:hidden}.ch-dbar i{display:block;height:100%;transition:width .2s}
.ch-prompt{box-sizing:border-box;position:absolute;left:50%;top:64px;transform:translateX(-50%);background:rgba(255,248,226,.96);border:3px solid #e0a100;border-radius:18px;padding:10px 54px 10px 20px;text-align:center;z-index:3;max-width:min(640px,calc(100vw - 230px));box-shadow:0 6px 20px rgba(0,0,0,.18)}
.ch-p1{font-size:24px;font-weight:600}.ch-p1 b{font-weight:900}
.ch-p2{font-size:15px;color:#6b6259;margin-top:2px}
.ch-p3{font-size:14px;color:#a15c00;font-weight:600;margin-top:6px}
.ch-prompt .ch-say{position:absolute;right:10px;top:50%;transform:translateY(-50%)}
.ch-say{border:0;background:#fff;border-radius:10px;padding:6px 9px;font-size:15px;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.15)}
.ch-heard{position:absolute;left:50%;bottom:70px;transform:translateX(-50%);background:rgba(255,255,255,.9);border-radius:12px;padding:6px 14px;font-size:15px;z-index:3;max-width:90vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ch-heard.ok{background:#2e7d32;color:#fff;font-weight:800;font-size:18px}
.ch-mic{position:absolute;left:10px;bottom:12px;font-size:13px;background:rgba(255,255,255,.85);border-radius:10px;padding:5px 10px;z-index:3;color:#7b7268}
.ch-mic.on{color:#c0392b;font-weight:700}
.ch-pop{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);font-size:30px;font-weight:900;color:#2e7d32;text-shadow:0 2px 0 #fff,0 0 12px #fff;z-index:4;animation:chpop 1.2s ease-out forwards;pointer-events:none}
.ch-pop.bad{color:#c0392b}
@keyframes chpop{0%{opacity:0;transform:translate(-50%,-30%) scale(.7)}15%{opacity:1;transform:translate(-50%,-50%) scale(1.1)}100%{opacity:0;transform:translate(-50%,-120%) scale(1)}}
.ch-flash{position:absolute;inset:0;background:rgba(214,48,49,.35);opacity:0;pointer-events:none;z-index:2}
.ch-flash.on{animation:chfl .5s ease-out}
@keyframes chfl{0%{opacity:1}100%{opacity:0}}
.ch-ov{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(40,28,10,.28);z-index:6;padding:14px;overflow:auto}
.ch-card{background:#fffaf0;border-radius:22px;padding:22px 24px;max-width:520px;width:100%;box-shadow:0 14px 40px rgba(0,0,0,.3);text-align:center;border:3px solid #e9c46a;max-height:calc(100% - 10px);overflow:auto}
.ch-card.sm{max-width:380px}
.ch-card h2{margin:6px 0 6px;font-size:24px}
.ch-card h4{margin:14px 0 6px;text-align:left;font-size:14px;color:#6b6259}
.ch-card p{margin:8px 0;line-height:1.5;font-size:15.5px}
.ch-art{font-size:54px;line-height:1.1}.ch-art.sm{font-size:38px}
.ch-en{font-style:italic;color:#7a4b12;background:#fff1cf;border-radius:12px;padding:8px 12px}
.ch-list{font-size:14px;color:#6b6259;margin:6px 0}
.ch-sub{color:#6b6259;font-size:14px;margin-bottom:10px}
.ch-step{display:flex;gap:6px;justify-content:center;margin:8px 0}.ch-step i{width:8px;height:8px;border-radius:50%;background:#e2d6bd}.ch-step i.on{background:#e0a100;width:22px;border-radius:5px}
.ch-row{display:flex;gap:10px;justify-content:center;margin-top:14px;flex-wrap:wrap}
.ch-btn{border:0;border-radius:14px;background:#c8502a;color:#fff;font-weight:800;font-size:16px;padding:11px 20px;cursor:pointer}
.ch-btn.big{font-size:19px;padding:13px 28px}.ch-btn.ghost{background:#efe6d3;color:#5b4a36}.ch-btn:disabled{opacity:.45;cursor:not-allowed}
.ch-opt{display:flex;align-items:center;gap:6px;justify-content:center;flex-wrap:wrap;margin:8px 0}.ch-opt span{font-size:13px;color:#7b7268;min-width:62px;text-align:right}
.ch-chip{border:1.5px solid #e2d6bd;background:#fff;border-radius:99px;padding:5px 12px;font-size:14px;cursor:pointer}.ch-chip.on{background:#2d6a66;border-color:#2d6a66;color:#fff}
.ch-sel{border:1.5px solid #e2d6bd;border-radius:10px;padding:5px 8px;font-size:14px;background:#fff;max-width:240px}
.ch-warn{background:#fdecea;color:#a93226;border-radius:12px;padding:8px 12px}
.ch-note{font-size:13px!important;color:#7b7268}
.ch-chunks{display:grid;gap:6px;text-align:left}
.ch-chunk{border:1.5px solid #e2d6bd;background:#fff;border-radius:12px;padding:7px 10px;text-align:left;cursor:pointer;font-size:14.5px}
.ch-chunk small{display:block;color:#7b7268;font-size:12.5px}.ch-chunk.miss{border-color:#f1b0a8}.ch-chunk.ok{border-color:#a9d39e}
@media (max-width:640px){
 .ch-top{right:100px;gap:6px}.ch-prog{display:none}.ch-hearts{font-size:16px}.ch-basket{font-size:14px;max-width:34vw}
 .ch-woof{top:96px;right:136px;font-size:15px}.ch-woof.big{font-size:19px}
 .ch-mirror{top:56px;width:120px;height:68px;border-width:4px}.ch-dog{top:150px;width:120px;font-size:14px}.ch-dog small{display:none}
 .ch-prompt{top:auto;bottom:118px;max-width:calc(100vw - 20px);width:calc(100vw - 20px);padding:8px 48px 8px 12px}.ch-p1{font-size:19px}.ch-p2{font-size:13px}
 .ch-heard{bottom:58px;font-size:13px}.ch-card{padding:16px}.ch-card h2{font-size:20px}.ch-art{font-size:42px}
}`;
  if (!document.getElementById('chase-css')) { const st = document.createElement('style'); st.id = 'chase-css'; st.textContent = CSS; document.head.appendChild(st); }

  /* ---------- trò chơi ---------- */
  let cur = null;
  function open(opts) {
    if (cur) cur.close();
    if (!window.THREE) { alert('Chưa tải được đồ hoạ 3D.'); return; }
    const skill = opts.skill || 'speaking', listen = skill === 'listening', owner = opts.owner || 'teacher';
    const pool = (opts.chunks || []).filter(c => c && c.text);
    const root = document.createElement('div'); root.className = 'chase';
    root.innerHTML = `
      <canvas class="ch-cv"></canvas>
      <div class="ch-mirror" hidden><span>🐕 phía sau</span></div>
      <div class="ch-top" hidden>
        <div class="ch-hearts"></div>
        <div class="ch-prog"><span>🏠</span><div class="ch-bar"><i></i><b></b></div><span>🏮</span></div>
        <div class="ch-basket"></div>
      </div>
      <div class="ch-dog" hidden><span>🐕</span><div class="ch-dbar"><i></i></div><small></small></div>
      <div class="ch-woof"></div>
      <div class="ch-prompt" hidden></div>
      <div class="ch-heard" hidden></div>
      <div class="ch-mic" hidden></div>
      <div class="ch-btns"><button type="button" class="ch-ib" data-c="pause" title="Tạm dừng" hidden>⏸</button><button type="button" class="ch-ib" data-c="close" title="Thoát">✕</button></div>
      <div class="ch-flash"></div>
      <div class="ch-ov"></div>`;
    document.body.appendChild(root); document.documentElement.classList.add('chase-on');
    const $ = s => root.querySelector(s), ov = $('.ch-ov');
    const cv = $('.ch-cv');
    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    const scene = new THREE.Scene();
    const sky = canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#7fb2e5'); gr.addColorStop(.55, '#cfe2ef'); gr.addColorStop(1, '#f7dca8'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    scene.background = sky; scene.fog = new THREE.Fog('#efdcb4', 40, 150);
    scene.add(new THREE.HemisphereLight('#fff4dd', '#7a6a55', 1.15));
    const sun = new THREE.DirectionalLight('#ffd9a0', 1.1); sun.position.set(-30, 40, 20); scene.add(sun);
    const cam = new THREE.PerspectiveCamera(72, 1, 0.1, 190), mcam = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 80);
    const segs = buildStreet(scene);
    const dog = buildDog(); scene.add(dog);
    // lá rơi
    const NL = 260, lpos = new Float32Array(NL * 3), lcol = new Float32Array(NL * 3), lvel = [];
    const LC = [[.95, .71, .2], [.91, .54, .14], [.85, .76, .23], [.96, .81, .29]];
    for (let i = 0; i < NL; i++) { lpos[i * 3] = (Math.random() - .5) * 16; lpos[i * 3 + 1] = Math.random() * 9; lpos[i * 3 + 2] = -Math.random() * 60; const c = LC[i % 4]; lcol.set(c, i * 3); lvel.push([(Math.random() - .5) * .6, .6 + Math.random() * .8, Math.random() * 6]); }
    const lgeo = new THREE.BufferGeometry(); lgeo.setAttribute('position', new THREE.BufferAttribute(lpos, 3)); lgeo.setAttribute('color', new THREE.BufferAttribute(lcol, 3));
    const leafTex = canvasTex(32, 32, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(16, 16, 13, 7, .6, 0, Math.PI * 2); g.fill(); });
    const leaves = new THREE.Points(lgeo, new THREE.PointsMaterial({ size: .13, vertexColors: true, map: leafTex, transparent: true, alphaTest: .4, depthWrite: false })); scene.add(leaves);

    const S = { state: 'intro', z: 0, speed: 0, run: SPEEDS[ls('chase-speed') || 'normal'] || SPEEDS.normal, y: 0, vy: 0, t: 0, obs: [], next: 0, total: 0, done: 0, read: [], missed: [], hearts: 3, gap: 8, stuckT: 0, items: [], gate: null, barkT: 0, heard: '', heardAt: 0, ok: '', okAt: 0, deck: [], spd: ls('chase-speed') || 'normal', count: +(ls('chase-count') || 10), group: '' };
    const groups = Array.from(new Set(pool.map(c => c.group).filter(Boolean)));
    let raf = 0, last = 0, rec = null, recOn = false, recWant = false, micDenied = false;

    /* ----- âm thanh ----- */
    function bark(vol) {   // chó sủa: càng gần càng to, mõm há ra, bong bóng “GÂU!” cạnh gương
      SFX('chase_bark', vol == null ? 1 : vol); S.barkAt = performance.now();
      const w = $('.ch-woof'); if (w && S.state === 'play') { w.textContent = S.gap < 2.5 ? 'GÂU GÂU!!' : 'Gâu gâu!'; w.classList.toggle('big', S.gap < 2.5); w.classList.remove('on'); void w.offsetWidth; w.classList.add('on'); }
      const d = $('.ch-dog'); if (d && S.gap < 3) { d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); }
    }

    /* ----- nhận giọng nói ----- */
    function micStart() {
      if (!SRec || recOn || micDenied) return; recWant = true;
      try {
        rec = new SRec(); rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 5;
        rec.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i], alts = []; for (let j = 0; j < r.length; j++) alts.push(r[j].transcript); onHeard(alts); } };
        rec.onaudiostart = () => { if (S.state === 'wait') go(); };
        rec.onstart = () => setTimeout(() => { if (S.state === 'wait') go(); }, 1500);
        rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { micDenied = true; recWant = false; micBlocked(); } };
        rec.onend = () => { recOn = false; if (S.state === 'wait' && !micDenied) { micBlocked(); return; } if (recWant && S.state === 'play') setTimeout(() => { if (recWant && !recOn && S.state === 'play') micStart(); }, 150); };
        rec.start(); recOn = true;
      } catch (e) { recOn = false; }
    }
    function micStop() { recWant = false; try { rec && rec.abort(); } catch (e) { } recOn = false; }
    function onHeard(alts) {
      if (ttsBusy()) return;                       // đang đọc mẫu: bỏ qua để micro không “nghe nhầm” giọng máy
      S.heard = alts[0] || ''; S.heardAt = performance.now();
      if (S.state !== 'play') return;
      const cand = S.obs.filter(o => !o.cleared && !o.passed).sort((a, b) => b.z - a.z).slice(0, 2);
      for (const o of cand) if (o.dist() < 60 && saidIt(alts, o.c.text)) { clear(o, true); break; }
    }
    function clear(o, good) {
      o.cleared = true; o.good = good;
      setSign(o, good ? 'ok' : 'miss');
      if (good) { S.read.push(o.c); S.ok = o.c.text; S.okAt = performance.now(); const it = ITEMS[S.items.length % ITEMS.length]; S.items.push(it); pop('+1 ' + it); SFX('chase_collect'); S.gap = Math.min(9, S.gap + 1.2); }
      else { S.missed.push(o.c); }
      hud();
    }
    function setSign(o, st) { const old = o.sign.material.map; o.sign.material.map = signTex(o.c.text, st === 'ok' || st === 'miss' ? (o.c.meaning || o.c.ipa || '') : listen ? '' : (o.c.ipa || ''), st); o.sign.material.needsUpdate = true; old && old.dispose(); if (listen && !st) { o.sign.material.map.dispose(); o.sign.material.map = signTex('🔊 ? ? ?', 'Nghe rồi nhắc lại', ''); } }

    /* ----- đặt chướng ngại vật ----- */
    function spawn() {
      if (S.next >= S.total) return;
      const c = S.deck[S.next], kind = OBS[(S.next + Math.floor(Math.random() * 3)) % OBS.length], m = obstacleMesh(kind);
      const z = -(S.next + 1) * GAP - 14; m.g.position.set(0, 0, z); scene.add(m.g);
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTex(c.text, listen ? '' : c.ipa || '', '') , depthWrite: false })); sign.scale.set(3.4, 1.06, 1); sign.position.set(0, 2.45, z); scene.add(sign);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 1.9, 5), M('#555')); pole.position.set(0, 1.0, z); if (kind !== 'puddle') scene.add(pole);
      const o = { c, z, depth: m.depth, h: m.h, g: m.g, sign, pole, cleared: false, passed: false, jumped: false, spoken: false, dist: () => S.z - (z + m.depth / 2) };
      if (listen) setSign(o, '');
      S.obs.push(o); S.next++;
      if (S.next === S.total) { S.gate = marketGate(); S.gate.position.set(0, 0, z - GAP); scene.add(S.gate); }
    }
    function reset() {
      S.obs.forEach(o => { scene.remove(o.g); scene.remove(o.sign); scene.remove(o.pole); o.sign.material.map && o.sign.material.map.dispose(); });
      if (S.gate) scene.remove(S.gate);
      let list = pool; if (S.group) list = list.filter(c => c.group === S.group);
      S.deck = shuffle(list); S.total = S.count >= 999 ? S.deck.length : Math.min(S.count, S.deck.length);
      Object.assign(S, { z: 0, speed: 0, y: 0, vy: 0, t: 0, obs: [], next: 0, done: 0, read: [], missed: [], hearts: 3, gap: 8, stuckT: 0, items: [], gate: null, heard: '', ok: '' });
      segs.forEach((g, i) => { g.position.z = -i * SEG + SEG / 2; });
      for (let i = 0; i < 4; i++) spawn();
    }

    /* ----- vòng lặp ----- */
    function step(dt) {
      S.t += dt;
      const a = S.obs.find(o => !o.passed && !o.cleared && o.dist() > -0.5);
      // nghe mẫu (Listening) khi chướng ngại vật tới gần
      if (a && listen && !a.spoken && a.dist() < 46) { a.spoken = true; say(a.c.text, 0.85); }
      // tốc độ: chưa đọc đúng thì chậm dần, đứng trước vật cản
      let target = S.run;
      if (a && a.dist() < 12) target = Math.min(S.run, Math.max(0, (a.dist() - 2.2) * 2.4));
      const stuck = a && a.dist() < 2.6 && S.speed < .4;
      S.speed += Math.max(-14 * dt, Math.min(12 * dt, target - S.speed));
      S.z -= S.speed * dt;
      // nhảy qua vật đã đọc đúng
      for (const o of S.obs) if (o.cleared && !o.jumped && !o.passed && o.dist() < 1.5 + o.depth * .2) { o.jumped = true; if (S.y <= 0.001) { S.vy = VY0; SFX('chase_jump'); } }
      if (S.y > 0 || S.vy > 0) { S.vy -= G * dt; S.y = Math.max(0, S.y + S.vy * dt); if (S.y === 0) S.vy = 0; }
      for (const o of S.obs) if (!o.passed && S.z < o.z - o.depth / 2 - .3) { o.passed = true; S.done++; if (!o.cleared) clear(o, false); }
      // chó đuổi
      if (stuck) { S.stuckT += dt; S.gap -= dt * .75; }
      else { S.stuckT = 0; S.gap = Math.min(9, S.gap + dt * .35); }
      // sủa mỗi khi chó lại gần quá (dưới 5m): càng gần sủa càng dồn dập và càng to
      if (S.gap < 5) {
        if (S.gap < 3 && !S.danger) { S.danger = true; S.barkT = 0; }
        if ((S.barkT -= dt) <= 0) { const k = Math.max(0, Math.min(1, (5 - S.gap) / 4)); bark(.55 + k * .65); S.barkT = 2.2 - k * 1.55; }
      } else { S.barkT = 0; }
      if (S.gap > 4) S.danger = false;
      if (S.gap <= .6 && a) {   // bị đuổi kịp
        S.hearts--; flash(); bark(1.3); pop('GÂU! −1 ❤️', true); clear(a, false); S.gap = 6; S.danger = false;
        if (S.hearts <= 0) return end(false);
      }
      // dọn & thêm
      if (S.obs.filter(o => !o.passed).length < 3) spawn();
      S.obs.filter(o => o.passed && S.z < o.z - 25).forEach(o => { scene.remove(o.g); scene.remove(o.sign); scene.remove(o.pole); o.sign.material.map && o.sign.material.map.dispose(); });
      S.obs = S.obs.filter(o => !(o.passed && S.z < o.z - 25));
      if (S.gate && S.z < S.gate.position.z - 2) return end(true);
    }
    function frame(ts) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(.05, (ts - (last || ts)) / 1000); last = ts;
      if (S.state === 'play' && !S.manual) step(dt);
      else if (S.state !== 'pause') { S.t += dt; S.z -= dt * .8; }   // màn chờ: trôi chậm
      segs.forEach(g => { if (g.position.z - SEG > S.z + 25) g.position.z -= NSEG * SEG; });
      // camera
      const bob = S.y > 0 ? 0 : Math.sin(S.t * 13) * .05 * Math.min(1, S.speed / 5);
      cam.position.set(Math.sin(S.t * 6.5) * .03 * Math.min(1, S.speed / 5), EYE + S.y + bob, S.z);
      cam.lookAt(0, EYE + S.y * .6 - .15, S.z - 12);
      // chó
      const dz = S.z + Math.max(.6, S.gap); dog.position.set(Math.sin(S.t * 2) * .4, 0, dz);
      const run = S.state === 'play' ? 1 : .4; dog.userData.legs.forEach((l, i) => { l.rotation.x = Math.sin(S.t * 16 * run + (i % 2 ? 0 : Math.PI) + (i > 1 ? .6 : 0)) * .7 * run; });
      dog.userData.tail.rotation.y = Math.sin(S.t * 20) * .5;
      const ba = performance.now() - (S.barkAt || 0); dog.userData.mouth.scale.y = ba < 350 ? 1 + 2.5 * Math.sin(ba / 350 * Math.PI * 2) ** 2 : 1; dog.userData.head.rotation.x = ba < 350 ? -.25 * Math.sin(ba / 350 * Math.PI) : 0; dog.position.y = Math.abs(Math.sin(S.t * 8)) * .08 * run;
      for (const o of S.obs) { const d = o.dist(); o.sign.material.opacity = Math.max(.22, Math.min(1, (d - 1) / 4)); o.sign.material.transparent = true; }
      // lá rơi
      const p = lgeo.attributes.position.array;
      for (let i = 0; i < NL; i++) { const v = lvel[i]; p[i * 3] += Math.sin(S.t + v[2]) * dt * .7 + v[0] * dt; p[i * 3 + 1] -= v[1] * dt; if (p[i * 3 + 1] < 0 || p[i * 3 + 2] > S.z + 6) { p[i * 3] = (Math.random() - .5) * 16; p[i * 3 + 1] = 5 + Math.random() * 5; p[i * 3 + 2] = S.z - Math.random() * 55; } }
      lgeo.attributes.position.needsUpdate = true;
      // vẽ
      const W = root.clientWidth, H = root.clientHeight;
      if (cv.width !== Math.floor(W * renderer.getPixelRatio()) || cv.height !== Math.floor(H * renderer.getPixelRatio())) { renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); }
      renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); renderer.render(scene, cam);
      const mr = $('.ch-mirror');
      if (!mr.hidden) {   // gương chiếu hậu: nhìn con chó phía sau
        const r = mr.getBoundingClientRect(), rr0 = root.getBoundingClientRect();
        const x = r.left - rr0.left, y = H - (r.top - rr0.top) - r.height;
        mcam.aspect = r.width / r.height; mcam.updateProjectionMatrix(); mcam.position.set(0, 1.35 + S.y, S.z + .2); mcam.lookAt(dog.position.x * .5, .55, dog.position.z);
        renderer.setScissorTest(true); renderer.setScissor(x, y, r.width, r.height); renderer.setViewport(x, y, r.width, r.height); renderer.render(scene, mcam); renderer.setScissorTest(false);
      }
      if (S.state === 'play') hudLive();
    }

    /* ----- HUD ----- */
    function hud() {
      $('.ch-hearts').textContent = '❤️'.repeat(Math.max(0, S.hearts)) + '🤍'.repeat(Math.max(0, 3 - S.hearts));
      $('.ch-basket').innerHTML = '🧺 ' + (S.items.length ? S.items.slice(-8).join('') : '<small>chưa mua gì</small>');
      const pct = S.total ? Math.min(1, S.done / S.total) : 0; $('.ch-bar b').style.left = (pct * 100) + '%'; $('.ch-bar i').style.width = (pct * 100) + '%';
    }
    let lastPrompt = '';
    function hudLive() {
      const now = performance.now(), a = S.obs.find(o => !o.passed && !o.cleared && o.dist() > -0.5 && o.dist() < 50);
      let html = '';
      if (a) {
        const stuck = a.dist() < 2.8 && S.speed < .5;
        const key = a.z + (stuck ? 's' : '') + (S.stuckT > 4 ? 'l' : '');
        if (key !== lastPrompt) {
          lastPrompt = key;
          html = listen
            ? '<div class="ch-p1">🔊 Nghe rồi nhắc lại</div><div class="ch-p2">' + esc(a.c.text.replace(/[A-Za-z]/g, '•')) + '</div><button type="button" class="ch-say" data-c="say">🔊 Nghe lại</button>'
            : '<div class="ch-p1">🎤 Đọc: <b>' + esc(a.c.text) + '</b></div><div class="ch-p2">' + esc([a.c.ipa, a.c.meaning].filter(Boolean).join('  ·  ')) + '</div><button type="button" class="ch-say" data-c="say" title="Nghe mẫu">🔊</button>';
          if (stuck) html += '<div class="ch-p3">' + (S.stuckT > 4 ? '🐕 Chó tới gần rồi! Đọc thật rõ nhé…' : 'Đọc đúng chunk để nhảy qua!') + '</div>';
          $('.ch-prompt').innerHTML = html; $('.ch-prompt').hidden = false; $('.ch-prompt').dataset.z = a.z;
        }
      } else if (lastPrompt) { lastPrompt = ''; $('.ch-prompt').hidden = true; }
      const hd = $('.ch-heard');
      if (S.ok && now - S.okAt < 1500) { hd.hidden = false; hd.className = 'ch-heard ok'; hd.textContent = '✓ Chuẩn rồi! ' + S.ok; }
      else if (S.heard && now - S.heardAt < 3000) { hd.hidden = false; hd.className = 'ch-heard'; hd.textContent = 'Nghe được: “' + S.heard.trim().slice(0, 70) + '”'; }
      else hd.hidden = true;
      $('.ch-mic').textContent = recOn ? '● Đang nghe…' : '🎤 Micro tắt – chạm màn hình để bật';
      $('.ch-mic').classList.toggle('on', recOn);
      const gp = Math.max(0, Math.min(1, S.gap / 9)); $('.ch-dbar i').style.width = (gp * 100) + '%'; $('.ch-dbar i').style.background = gp < .35 ? '#e74c3c' : gp < .6 ? '#f39c12' : '#2e9e5b';
      $('.ch-dog small').textContent = 'cách em ' + Math.max(0, S.gap).toFixed(0) + 'm';
    }
    function pop(t, bad) { const e = document.createElement('div'); e.className = 'ch-pop' + (bad ? ' bad' : ''); e.textContent = t; root.appendChild(e); setTimeout(() => e.remove(), 1200); }
    function flash() { const f = $('.ch-flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
    const showPlayUI = on => { ['.ch-top', '.ch-dog', '.ch-mic', '.ch-mirror', '[data-c=pause]'].forEach(s => { $(s).hidden = !on; }); if (!on) { $('.ch-prompt').hidden = true; $('.ch-heard').hidden = true; lastPrompt = ''; } };

    /* ----- màn hình ----- */
    const skillName = { speaking: 'Speaking', writing: 'Writing', listening: 'Listening', debate: 'Debate' }[skill] || skill;
    const INTRO = [
      { art: '🏠👩‍🍳🍂', h: 'Chiều thu Hà Nội', p: 'Mẹ gọi với ra từ bếp:', en: 'Sweetie, could you pop to the market and grab a few things for dinner?', list: true },
      { art: '🏃‍♂️💨 🐕', h: 'GÂU GÂU!', p: 'Em vừa ra khỏi ngõ thì một chú chó to tướng lao ra đuổi theo. Chạy mau!', en: 'Run! Don\'t look back!' },
      { art: listen ? '🔊 👂 🗣️' : '🪧 🎤 🦘', h: 'Cách chạy thoát', p: listen ? 'Mỗi chướng ngại vật mang một chunk bị che. Game đọc chunk đó, em <b>nghe rồi nhắc lại thật đúng</b> để nhảy qua.' : 'Mỗi chướng ngại vật mang một chunk tiếng Anh. Em <b>đọc to, đúng chunk</b> đó là nhảy qua.', p2: 'Chần chừ đứng lại thì chó đuổi tới gần. Bị đuổi kịp là mất 1 ❤️. Mỗi chunk đọc đúng = mua được 1 món cho mẹ 🧺. Chạy tới <b>CHỢ</b> là thắng!' },
    ];
    function intro(i) {
      S.state = 'intro'; showPlayUI(false); const it = INTRO[i];
      ov.innerHTML = '<div class="ch-card ch-intro"><div class="ch-art">' + it.art + '</div><div class="ch-step">' + INTRO.map((_, k) => '<i class="' + (k === i ? 'on' : '') + '"></i>').join('') + '</div><h2>' + it.h + '</h2><p>' + it.p + '</p>' +
        (it.en ? '<p class="ch-en">“' + esc(it.en) + '” <button type="button" class="ch-say" data-c="sayen">🔊</button></p>' : '') + (it.list ? '<div class="ch-list">🥬 rau muống · 🧈 đậu phụ · 🍅 cà chua · 🥚 trứng · 🧅 hành lá…</div>' : '') + (it.p2 ? '<p>' + it.p2 + '</p>' : '') +
        '<div class="ch-row"><button type="button" class="ch-btn ghost" data-c="skipintro">Bỏ qua</button><button type="button" class="ch-btn" data-c="' + (i < INTRO.length - 1 ? 'intro' : 'menu') + '" data-i="' + (i + 1) + '">' + (i < INTRO.length - 1 ? 'Tiếp ›' : 'Bắt đầu ›') + '</button></div></div>';
      ov.hidden = false; ov.dataset.en = it.en || '';
      if (it.en) say(it.en, .95);
      if (i === 1) { bark(1); setTimeout(() => bark(1), 700); }
    }
    function menu() {
      S.state = 'menu'; showPlayUI(false); ls('chase-intro', '1');
      const chips = (name, list, curv) => '<div class="ch-opt"><span>' + name + '</span>' + list.map(([v, l]) => '<button type="button" class="ch-chip' + (String(curv) === String(v) ? ' on' : '') + '" data-c="set" data-k="' + name + '" data-v="' + v + '">' + l + '</button>').join('') + '</div>';
      const n = S.group ? pool.filter(c => c.group === S.group).length : pool.length;
      ov.innerHTML = '<div class="ch-card"><div class="ch-art sm">🏃‍♂️🍂🐕</div><h2>Đi chợ cho mẹ</h2><div class="ch-sub">' + esc(opts.title || ('IELTS ' + skillName + ' chunks')) + ' · ' + n + ' chunk</div>' +
        (!SRec ? '<p class="ch-warn">Trình duyệt này chưa nghe được giọng nói. Em mở trang bằng <b>Chrome</b> (máy tính/Android) hoặc <b>Safari</b> (iPhone) để chơi nhé.</p>'
          : !pool.length ? '<p class="ch-warn">Bộ chunk này chưa có chunk nào. Giáo viên thêm chunk xong là chơi được.</p>' : '') +
        chips('Tốc độ', [['slow', '🐢 Chậm'], ['normal', '🏃 Vừa'], ['fast', '⚡ Nhanh']], S.spd) +
        chips('Số chunk', [[6, '6'], [10, '10'], [15, '15'], [999, 'Tất cả']], S.count) +
        (groups.length > 1 ? '<div class="ch-opt"><span>Nhóm</span><select data-c="group" class="ch-sel"><option value="">Tất cả nhóm</option>' + groups.map(g => '<option' + (g === S.group ? ' selected' : '') + '>' + esc(g) + '</option>').join('') + '</select></div>' : '') +
        '<div class="ch-row"><button type="button" class="ch-btn ghost" data-c="intro" data-i="0">Xem lại intro</button><button type="button" class="ch-btn big" data-c="start"' + (SRec && n ? '' : ' disabled') + '>▶ Chạy thôi!</button></div>' +
        '<p class="ch-note">' + (listen ? '🎧 Nên đeo tai nghe để micro không nghe nhầm tiếng máy đọc.' : '🎤 Trình duyệt sẽ hỏi quyền micro: chọn <b>Cho phép</b>. Đọc rõ ràng, nơi yên tĩnh.') + '</p></div>';
      ov.hidden = false;
    }
    function start() {
      if (!SRec || !pool.length) return;
      reset(); hud(); S.state = 'wait'; micDenied = false;
      ov.innerHTML = '<div class="ch-card sm"><h2>🎤 Đang bật micro…</h2><p>Nếu trình duyệt hỏi, hãy chọn <b>Cho phép</b>.</p></div>'; ov.hidden = false;
      if (TTS) try { const u = new SpeechSynthesisUtterance('.'); u.volume = 0; speechSynthesis.speak(u); } catch (e) { }
      micStart();
    }
    function go() { S.state = 'play'; ov.hidden = true; showPlayUI(true); hud(); last = 0; SFX('chase_start'); }
    function micBlocked() {
      if (S.state !== 'wait' && S.state !== 'play') return; S.state = 'menu'; micStop(); showPlayUI(false);
      ov.innerHTML = '<div class="ch-card sm"><h2>Cần bật micro 🎤</h2><p>Game cần nghe em đọc. Bấm biểu tượng 🔒 cạnh địa chỉ trang → cho phép <b>Micro</b>, rồi thử lại.</p><div class="ch-row"><button type="button" class="ch-btn" data-c="start">Thử lại</button></div></div>'; ov.hidden = false;
    }
    function pause() { if (S.state !== 'play') return; S.state = 'pause'; micStop(); ov.innerHTML = '<div class="ch-card sm"><h2>⏸ Tạm dừng</h2><div class="ch-row"><button type="button" class="ch-btn ghost" data-c="menu">Về menu</button><button type="button" class="ch-btn" data-c="resume">Chạy tiếp</button></div></div>'; ov.hidden = false; }
    function resume() { S.state = 'wait'; ov.innerHTML = '<div class="ch-card sm"><h2>🎤 Đang bật micro…</h2></div>'; micStart(); }
    function end(win) {
      S.state = win ? 'win' : 'lose'; micStop(); showPlayUI(false); SFX(win ? 'chase_win' : 'chase_caught');
      const bestK = 'chase-best-' + owner + '-' + skill, best = +(ls(bestK) || 0); if (S.read.length > best) ls(bestK, String(S.read.length));
      const list = (arr, cls) => arr.map(c => '<button type="button" class="ch-chunk ' + cls + '" data-c="sayc" data-t="' + esc(c.text) + '">🔊 <b>' + esc(c.text) + '</b>' + (c.meaning ? '<small>' + esc(c.meaning) + '</small>' : '') + '</button>').join('');
      ov.innerHTML = '<div class="ch-card"><div class="ch-art sm">' + (win ? '🏮🧺😄' : '🐕💨😵') + '</div><h2>' + (win ? 'Tới chợ rồi! Mẹ khen em giỏi 🎉' : 'Chó đuổi kịp rồi!') + '</h2>' +
        '<div class="ch-sub">Đọc đúng <b>' + S.read.length + '</b>/' + S.total + ' chunk · mua được ' + (S.items.join('') || '…') + (best && S.read.length <= best ? ' · kỷ lục ' + best : S.read.length > best ? ' · 🏆 kỷ lục mới' : '') + '</div>' +
        (S.missed.length ? '<h4>Cần ôn lại</h4><div class="ch-chunks">' + list(S.missed, 'miss') + '</div>' : '') +
        (S.read.length ? '<h4>Đã đọc đúng</h4><div class="ch-chunks">' + list(S.read, 'ok') + '</div>' : '') +
        '<div class="ch-row"><button type="button" class="ch-btn ghost" data-c="close">Thoát</button><button type="button" class="ch-btn" data-c="start">Chơi lại</button></div></div>';
      ov.hidden = false;
      if (opts.onResult) try { opts.onResult({ win, read: S.read.length, total: S.total, missed: S.missed.map(c => c.text) }); } catch (e) { }
    }
    function close() {
      cancelAnimationFrame(raf); micStop(); try { TTS && speechSynthesis.cancel(); } catch (e) { }
      document.removeEventListener('keydown', onKey, true); document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('resize', onResize);
      renderer.dispose(); root.remove(); document.documentElement.classList.remove('chase-on'); cur = null; opts.onClose && opts.onClose();
    }

    /* ----- điều khiển ----- */
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-c]');
      if (!b) { if (S.state === 'play' && !recOn) { micDenied = false; micStart(); } return; }
      const c = b.dataset.c;
      if (c === 'close') close();
      else if (c === 'pause') pause();
      else if (c === 'resume') resume();
      else if (c === 'menu') menu();
      else if (c === 'skipintro') menu();
      else if (c === 'intro') intro(+b.dataset.i || 0);
      else if (c === 'start') start();
      else if (c === 'sayen') say(ov.dataset.en, .95);
      else if (c === 'sayc') say(b.dataset.t, .9);
      else if (c === 'say') { const a = S.obs.find(o => String(o.z) === $('.ch-prompt').dataset.z); if (a) say(a.c.text, .85); }
      else if (c === 'set') { const k = b.dataset.k, v = b.dataset.v; if (k === 'Tốc độ') { S.spd = v; S.run = SPEEDS[v]; ls('chase-speed', v); } else { S.count = +v; ls('chase-count', v); } menu(); }
    });
    root.addEventListener('change', e => { if (e.target.dataset.c === 'group') { S.group = e.target.value; menu(); } });
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); if (S.state === 'play') pause(); else if (S.state === 'pause') resume(); else close(); } };
    const onVis = () => { if (document.hidden) { if (S.state === 'play') pause(); else if (S.state === 'wait') { micStop(); menu(); } } };
    const onResize = () => { };
    document.addEventListener('keydown', onKey, true); document.addEventListener('visibilitychange', onVis); window.addEventListener('resize', onResize);

    SFX('chase_bark', 0); SFX('chase_jump', 0);   // tải sẵn file tiếng sủa / tiếng nhảy để lần đầu không bị trễ
    reset(); raf = requestAnimationFrame(frame);
    if (ls('chase-intro') && !opts.intro) menu(); else intro(0);
    cur = { close, state: S, _dbg: { clear, S, onHeard, step } };
    return cur;
  }
  window.ChaseGame = { open, get current() { return cur; } };
})();
