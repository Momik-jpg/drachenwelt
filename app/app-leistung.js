// Leistung in der App: Grafikkarte anzeigen, Bild-/GPU-Zeit messen, Auflösung automatisch anpassen.
// Taste P blendet die Leistungsanzeige ein/aus. Läuft nur in der App, die Browser-Version bleibt unverändert.
(() => {
  const ZIEL_MS = 1000 / 60;          // Ziel: 60 fps
  const MIN_SKALA = 0.5, MAX_SKALA = 1;

  function gpuName() {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      const n = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl ? gl.getParameter(gl.RENDERER) : 'kein WebGL2');
      gl && gl.getExtension('WEBGL_lose_context')?.loseContext();
      return String(n);
    } catch (_) { return 'unbekannt'; }
  }
  const GPU = gpuName();
  const kurzGpu = GPU.replace(/^ANGLE \(/, '').replace(/\)$/, '').replace(/ Direct3D.*$/, '').replace(/\s+\(0x[0-9A-Fa-f]+\)/g, '');
  const software = /SwiftShader|Basic Render|llvmpipe|Software/i.test(GPU);
  window.drachenApp?.gpuMelden?.(GPU);

  // Anzeige
  const box = document.createElement('div');
  box.id = 'app-leistung';
  box.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:9;font:12px/1.45 Figtree,system-ui,sans-serif;' +
    'color:#f3ead8;background:#000000b0;border:1px solid #ffffff26;border-radius:8px;padding:6px 12px;pointer-events:none;' +
    'white-space:nowrap;display:none;text-align:center';
  document.body.append(box);
  let sichtbar = false;
  addEventListener('keydown', (e) => { if (e.code === 'KeyP' && !e.repeat) { sichtbar = !sichtbar; box.style.display = sichtbar ? 'block' : 'none'; } });

  // Grafikkarte auch auf dem Startbildschirm zeigen
  const status = document.getElementById('status');
  if (status) {
    const z = document.createElement('div');
    z.style.cssText = 'font-size:13px;opacity:.6;margin-top:6px';
    z.textContent = 'Grafikkarte: ' + kurzGpu;
    if (software) { z.style.cssText += ';opacity:1;color:#ffb07a'; z.textContent += ' – Achtung: keine echte Grafikkarte, das Spiel wird sehr langsam.'; }
    status.after(z);
  }

  // Warten, bis das Spiel geladen ist
  const warte = setInterval(() => {
    const s = window.__spiel;
    if (!s || !s.renderer || !s.composer) return;
    clearInterval(warte);
    einrichten(s);
  }, 200);

  function einrichten(s) {
    const { renderer, composer } = s;
    const gl = renderer.getContext();
    const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const offen = [];
    let gpuMs = 0;

    // GPU-Zeit je Bild messen (falls der Treiber es kann)
    const render = composer.render.bind(composer);
    composer.render = (dt) => {
      let q = null;
      if (tq && offen.length < 4) { q = gl.createQuery(); gl.beginQuery(tq.TIME_ELAPSED_EXT, q); }
      render(dt);
      if (q) { gl.endQuery(tq.TIME_ELAPSED_EXT); offen.push(q); }
      while (offen.length && gl.getQueryParameter(offen[0], gl.QUERY_RESULT_AVAILABLE)) {
        const alt = offen.shift();
        if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) gpuMs = gpuMs * 0.8 + (gl.getQueryParameter(alt, gl.QUERY_RESULT) / 1e6) * 0.2;
        gl.deleteQuery(alt);
      }
    };

    let skala = renderer.getPixelRatio();
    function setzeSkala(x) {
      skala = Math.min(MAX_SKALA, Math.max(MIN_SKALA, Math.round(x * 20) / 20));
      renderer.setPixelRatio(skala);
      composer.setPixelRatio(skala);
    }

    let letzte = performance.now(), summe = 0, n = 0, bildMs = 16, pruefZeit = 0;
    function takt(t) {
      const dt = t - letzte; letzte = t;
      if (dt < 1000) { summe += dt; n++; }
      pruefZeit += dt;
      if (pruefZeit > 1500 && n >= 3) {
        bildMs = summe / n; summe = 0; n = 0; pruefZeit = 0;
        const imSpiel = document.getElementById('start')?.classList.contains('weg');
        if (imSpiel) {
          // Die Spiel-Taste Q setzt die Auflösung selbst; danach geht die Automatik von dort weiter.
          if (renderer.getPixelRatio() !== composer._pixelRatio) setzeSkala(renderer.getPixelRatio());
          const gpuGebunden = !tq || gpuMs > bildMs * 0.6;
          if (bildMs > ZIEL_MS * 1.15 && gpuGebunden && skala > MIN_SKALA) setzeSkala(skala * Math.sqrt(ZIEL_MS / bildMs));
          else if (bildMs < ZIEL_MS * 0.8 && skala < MAX_SKALA) setzeSkala(skala + 0.05);
        }
        if (sichtbar) zeigen();
      }
      requestAnimationFrame(takt);
    }
    function zeigen() {
      const b = renderer.domElement;
      box.innerHTML = `<b>${(1000 / bildMs).toFixed(0)} fps</b> · Bild ${bildMs.toFixed(1)} ms` +
        (tq ? ` · GPU ${gpuMs.toFixed(1)} ms` : '') +
        ` · Auflösung ${b.width}×${b.height} (${Math.round(skala * 100)} %)<br>` +
        `<span style="opacity:.7">${kurzGpu} · P blendet aus</span>`;
    }
    requestAnimationFrame(takt);
  }
})();
