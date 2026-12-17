/* Tarjeta del QR de acceso (la usan la app y la página qr.html para descargar / imprimir) */
function accQrCanvas(o) {
  var qr = qrcode(0, 'M'); qr.addData(o.t); qr.make();
  var n = qr.getModuleCount(), q = 4, W = 720, cell = Math.floor(520 / (n + 2 * q)), size = cell * (n + 2 * q);
  var H = 135 + size + 270, c = document.createElement('canvas'); c.width = W; c.height = H;
  var g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#be1e37'; g.fillRect(0, 0, W, 112);
  function line(txt, px, bold, color, y) {
    txt = String(txt || ''); if (!txt) return y;
    var f = px; do { g.font = (bold ? 'bold ' : '') + f + 'px Arial, sans-serif'; f -= 2; } while (g.measureText(txt).width > W - 60 && f > 12);
    g.fillStyle = color; g.textAlign = 'center'; g.fillText(txt, W / 2, y); return y + px + 14;
  }
  line('PASE DE ACCESO', 40, true, '#fff', 54); line('PSFV Solem 1 y Solem 2 · Grupo Ortiz', 24, false, '#fff', 92);
  var x0 = Math.round((W - size) / 2), y0 = 130; g.fillStyle = '#000';
  for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect(x0 + (k + q) * cell, y0 + (r + q) * cell, cell, cell);
  var y = y0 + size + 46;
  y = line(o.n, 38, true, '#111', y);
  y = line([o.k, o.d].filter(Boolean).join(' · '), 26, false, '#333', y);
  y = line(o.e, 26, true, '#be1e37', y);
  line('Presenta este código en caseta. El acceso se verifica con la documentación vigente.', 18, false, '#666', H - 22);
  return c;
}
