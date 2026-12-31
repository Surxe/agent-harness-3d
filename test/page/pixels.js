// What a monitor really looks like once drawn, read back from a screenshot of the page.
import { until } from './office.js';
export async function monitorPixels(page) {
  const box = await page.locator('#room canvas').boundingBox();
  const png = (await page.screenshot({ clip: { x: box.x + box.width * 0.3, y: box.y + box.height * 0.28, width: box.width * 0.4, height: box.height * 0.34 } })).toString('base64');
  return page.evaluate(async src => {
    const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let bright = 0, black = 0; for (let i = 0; i < d.length; i += 4) { const v = Math.max(d[i], d[i + 1], d[i + 2]); if (v > 90) bright++; if (v < 4) black++; }
    return { bright: bright / (d.length / 4), black: black / (d.length / 4) };
  }, png);
}
export const monitorReads = page => until(async () => { const p = await monitorPixels(page); return p.bright > 0.002 && p.black < 0.5 && p; }, 'text on the monitor', 8000);
