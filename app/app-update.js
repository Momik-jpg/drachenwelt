// Kleine Update-Anzeige unten links: Version, Suche, Download-Fortschritt, "Jetzt neu starten".
(() => {
  const api = window.drachenApp;
  if (!api) return;
  const kasten = document.createElement('div');
  kasten.id = 'app-update';
  kasten.setAttribute('role', 'status');
  kasten.style.cssText = 'position:fixed;left:14px;bottom:12px;z-index:9;font:13px/1.4 Figtree,system-ui,sans-serif;' +
    'color:#f3ead8;background:#000000a0;border:1px solid #ffffff26;border-radius:10px;padding:7px 12px;display:flex;' +
    'gap:10px;align-items:center;pointer-events:auto;transition:opacity .4s';
  const text = document.createElement('span');
  const knopf = document.createElement('button');
  knopf.textContent = 'Jetzt neu starten';
  knopf.style.cssText = 'font:700 13px Figtree,sans-serif;padding:6px 14px;border-radius:999px;border:0;background:#ff6a1a;' +
    'color:#1a0a02;cursor:pointer;margin:0;min-height:30px;display:none';
  knopf.addEventListener('click', () => api.installieren());
  kasten.append(text, knopf);
  document.body.append(kasten);

  const start = document.getElementById('start');
  function zeigen(s) {
    const v = 'Version ' + s.version;
    knopf.style.display = 'none';
    switch (s.zustand) {
      case 'suche': text.textContent = v + ' · suche Updates …'; break;
      case 'aktuell': text.textContent = v + ' · aktuell'; break;
      case 'laedt': text.textContent = v + ' · lade Update ' + (s.neu || '') + ' … ' + (s.prozent || 0) + ' %'; break;
      case 'bereit':
        text.textContent = 'Update ' + s.neu + ' bereit';
        knopf.style.display = 'block';
        break;
      case 'fehler': text.textContent = v + ' · Update-Prüfung fehlgeschlagen'; break;
      case 'entwicklung': text.textContent = v + ' · Entwicklung'; break;
      default: text.textContent = v;
    }
    // Im Spiel nur sichtbar, wenn ein Update bereitliegt; auf dem Startbildschirm immer.
    const imSpiel = start && start.classList.contains('weg');
    kasten.style.opacity = (!imSpiel || s.zustand === 'bereit') ? '1' : '0';
    kasten.style.pointerEvents = kasten.style.opacity === '1' ? 'auto' : 'none';
  }
  let letzter = null;
  api.beiAenderung((s) => { letzter = s; zeigen(s); });
  api.stand().then((s) => { letzter = s; zeigen(s); });
  if (start) new MutationObserver(() => letzter && zeigen(letzter)).observe(start, { attributes: true, attributeFilter: ['class'] });
})();
