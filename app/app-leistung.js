// Leistung in der App: Grafikkarte, Bildrate, GPU-Zeit und Auflösung anzeigen.
// Taste P blendet die Leistungsanzeige ein/aus. Läuft nur in der App, die Browser-Version bleibt unverändert.
(() => {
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

  // Messung und automatische Auflösung stecken im Spiel selbst (js/bild.js), hier wird nur angezeigt.
  function einrichten(s) {
    const c = s.composer;
    setInterval(() => {
      if (!sichtbar) return;
      box.innerHTML = `<b>${(1000 / c.bildMs).toFixed(0)} fps</b> · Bild ${c.bildMs.toFixed(1)} ms` +
        (c.tq ? ` · GPU ${c.gpuMs.toFixed(1)} ms` : '') +
        ` · 3D-Bild ${c.ziel.width}×${c.ziel.height} (${Math.round(c.skala * 100)} %${c.auto ? ', automatisch' : ', fest'})<br>` +
        `<span style="opacity:.7">${kurzGpu} · U schaltet die automatische Auflösung um · P blendet aus</span>`;
    }, 500);
  }
})();
