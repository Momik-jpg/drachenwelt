// Startseite: lädt das Spiel, zeigt den Fortschritt und startet es. Dazu der Stand der App-Updates.
const api = window.drachenApp, $ = (id) => document.getElementById(id);
const los = $('los'), info = $('info'), balken = $('balken');
const gb = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1e6) + ' MB');

function zeigeSpiel(s) {
  balken.style.visibility = 'hidden';
  if (!s.windows) { info.textContent = 'Das Spiel gibt es nur für Windows.'; return; }
  if (!s.neu && !s.installiert) {
    info.textContent = s.fehler ? 'Keine Verbindung zu GitHub. Prüfe dein Internet und versuch es nochmals.' : 'Keine Spielversion gefunden.';
    los.textContent = 'Nochmals suchen'; los.disabled = false; return;
  }
  const mehr = s.groesse ? `, ${gb(s.groesse)}` : '';
  los.disabled = false; los.textContent = s.aktuell ? 'Spielen' : s.installiert ? 'Aktualisieren und spielen' : 'Laden und spielen';
  info.textContent = s.aktuell ? `Spielversion ${s.installiert}` : s.installiert ? `Neu: Spielversion ${s.neu}${mehr}. Du hast ${s.installiert}.` : `Spielversion ${s.neu}${mehr}`;
}
async function suchen() {
  los.disabled = true; info.textContent = 'Suche die neueste Version …';
  try { zeigeSpiel(await api.unityStand()); } catch (e) { info.textContent = 'Fehler: ' + e.message; los.textContent = 'Nochmals suchen'; los.disabled = false; }
}
function fehler(text) { balken.style.visibility = 'hidden'; info.textContent = 'Fehler: ' + text; los.disabled = false; los.textContent = 'Nochmals versuchen'; }

api.unityFortschritt((f) => {
  if (f.schritt === 'laden') { balken.style.visibility = 'visible'; balken.firstElementChild.style.width = f.prozent + '%'; info.textContent = `Lade das Spiel: ${f.prozent} %, ${gb(f.mb * 1048576)}`; }
  else if (f.schritt === 'entpacken') info.textContent = 'Entpacke das Spiel. Das dauert einige Minuten.';
  else if (f.schritt === 'zusammensetzen') { balken.style.visibility = 'visible'; balken.firstElementChild.style.width = f.prozent + '%'; info.textContent = `Setze die neue Version zusammen: ${f.prozent} %`; }
  else if (f.schritt === 'start') { balken.style.visibility = 'hidden'; info.textContent = 'Das Spiel startet …'; }
  else if (f.schritt === 'beendet') suchen();
  else if (f.schritt === 'fehler') fehler(f.text);
});
los.addEventListener('click', async () => {
  if (los.textContent === 'Nochmals suchen') { suchen(); return; }
  los.disabled = true; const r = await api.unityStarten(); if (!r.ok) fehler(r.fehler);
});

function zeigeApp(s) {
  const t = { suche: ', suche Updates', aktuell: ', aktuell', laedt: `, lädt Update ${s.neu || ''} (${s.prozent || 0} %)`, bereit: `, Update ${s.neu} ist bereit`, fehler: ', Update-Suche fehlgeschlagen' }[s.zustand] || '';
  $('app').textContent = `App ${s.version}${t}`; $('neu').hidden = s.zustand !== 'bereit';
}
$('neu').addEventListener('click', () => api.installieren());
api.beiAenderung(zeigeApp); api.stand().then(zeigeApp);
suchen();
