for (const [id, datei] of [['lizenz', 'LICENSE.md'], ['dritte', 'DRITTANBIETER.md']]) fetch('/' + datei).then((r) => r.text()).then((t) => { document.getElementById(id).textContent = t; });
