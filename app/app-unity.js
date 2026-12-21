// Startbildschirm: Knopf für die Unity-Version (volle Leistung), mit Download-Fortschritt.
(() => {
  const api = window.drachenApp;
  const los = document.getElementById('los');
  if (!api || !api.unityStand || !los) return;
  const box = document.createElement('div');
  box.style.cssText = 'margin:14px auto 0;display:flex;flex-direction:column;align-items:center;gap:6px';
  const knopf = document.createElement('button');
  knopf.textContent = 'Unity-Version (volle Leistung)';
  knopf.style.cssText = 'background:linear-gradient(90deg,#ff6a1a,#ffb14a);margin-top:0';
  knopf.disabled = true;
  const info = document.createElement('div');
  info.style.cssText = 'font-size:13px;opacity:.75;min-height:20px';
  info.textContent = 'Suche Unity-Version …';
  box.append(knopf, info);
  los.before(box);
  los.textContent = 'Web-Version spielen';
  los.style.cssText += ';background:#ffffff22;color:#f3ead8;font-size:15px;padding:10px 26px;min-height:40px';

  const mb = (b) => (b ? Math.round(b / 1048576) : 190) + ' MB';
  function zeigeStand(s) {
    if (!s.windows) { info.textContent = 'Die Unity-Version gibt es nur unter Windows.'; return; }
    if (!s.neu && !s.installiert) { info.textContent = s.fehler ? 'Unity-Version nicht erreichbar: ' + s.fehler : 'Keine Unity-Version gefunden.'; return; }
    knopf.disabled = false;
    if (s.installiert && s.aktuell) info.textContent = 'Version ' + s.installiert + ' installiert';
    else if (s.installiert) info.textContent = 'Update ' + s.neu + ' wird beim Start geladen (' + mb(s.groesse) + ')';
    else info.textContent = 'Wird beim ersten Start geladen: ' + mb(s.groesse);
  }
  api.unityStand().then(zeigeStand).catch(() => { info.textContent = 'Unity-Version nicht erreichbar'; });
  api.unityFortschritt((f) => {
    if (f.schritt === 'laden') info.textContent = 'Lade Unity-Version … ' + f.prozent + ' % (' + f.mb + ' MB)';
    else if (f.schritt === 'entpacken') info.textContent = 'Entpacke …';
    else if (f.schritt === 'start') info.textContent = 'Starte …';
    else if (f.schritt === 'beendet') { knopf.disabled = false; api.unityStand().then(zeigeStand); }
    else if (f.schritt === 'fehler') { knopf.disabled = false; info.textContent = 'Fehler: ' + f.text; }
  });
  knopf.addEventListener('click', async () => {
    knopf.disabled = true;
    const r = await api.unityStarten();
    if (!r.ok) { knopf.disabled = false; info.textContent = 'Fehler: ' + r.fehler; }
  });
})();
