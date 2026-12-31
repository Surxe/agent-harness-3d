// Turns a terminal's visible screen into plain data a canvas can draw. Works on browser and headless terminals.
const BASE = ['#2e3436', '#ff6b6b', '#3ddc84', '#ffb020', '#6cb2ff', '#c792ea', '#56d4dd', '#d6d3cd', '#85817a', '#ff8f8f', '#7ee8a8', '#ffd075', '#9ccbff', '#dcb3f5', '#8ce6ec', '#ffffff'];
const hex = n => '#' + n.toString(16).padStart(6, '0');
function palette(n) {
  if (n < 16) return BASE[n];
  if (n >= 232) return hex((8 + (n - 232) * 10) * 0x010101);
  const v = i => (i ? 55 + i * 40 : 0), c = n - 16;
  return hex((v(Math.floor(c / 36)) << 16) | (v(Math.floor(c / 6) % 6) << 8) | v(c % 6));
}
const color = (rgb, pal, n) => (rgb ? hex(n) : pal ? palette(n) : null);

// Each row is a list of runs: [column, text, text color, background, dim].
export function snapshot(term) {
  const b = term.buffer.active, rows = [];
  for (let y = 0; y < term.rows; y++) {
    const line = b.getLine(b.viewportY + y), runs = []; let last = null;
    for (let x = 0; line && x < term.cols; x++) {
      const c = line.getCell(x); if (!c || c.getWidth() === 0) continue;
      let fg = color(c.isFgRGB(), c.isFgPalette(), c.getFgColor()), bg = color(c.isBgRGB(), c.isBgPalette(), c.getBgColor());
      if (c.isInverse()) [fg, bg] = [bg ?? '#16161a', fg ?? '#d6d3cd'];
      const dim = c.isDim() ? 1 : 0, text = c.getChars() || ' ';
      if (last && last[2] === fg && last[3] === bg && last[4] === dim && c.getWidth() === 1 && !last.wide) last[1] += text;
      else { last = [x, text, fg, bg, dim]; Object.defineProperty(last, 'wide', { value: c.getWidth() > 1 }); runs.push(last); }
    }
    rows.push(runs.filter(r => r[3] || r[1].trim()));
  }
  return { cols: term.cols, rows };
}
