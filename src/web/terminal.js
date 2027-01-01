import { Terminal } from '@xterm/xterm';
import { ClipboardAddon } from '@xterm/addon-clipboard';
import { FitAddon } from '@xterm/addon-fit';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';

const HOLD_MS = 5000;
const isList = text => /^\s*\S*\s*Claude Code v[\d.]+\s*\n.*New sessions: /.test(text) || /\n─+\s*\n❯ describe a task for a new session\s*\n─+\s*\n[^\n]*enter to return[^\n]*\s*$/.test(text);

// One terminal in the page, joined to one `claude attach` on the server.
export class Pane {
  constructor(parent, url, { onShortcut, onClosed }) {
    this.el = parent.appendChild(Object.assign(document.createElement('div'), { className: 'pane', hidden: true }));
    this.url = url; this.onClosed = onClosed;
    // Without this, xterm asks before opening every link that has a label. Hovering shows where it really goes instead.
    // xterm only passes on http and https addresses.
    const linkHandler = { activate: (_, to) => window.open(to, '_blank', 'noopener,noreferrer'), hover: (_, to) => { this.el.title = to; }, leave: () => { this.el.title = ''; } };
    const t = (this.term = new Terminal({ allowProposedApi: true, linkHandler, fontFamily: '"DejaVu Sans Mono", "Liberation Mono", monospace', fontSize: 14, scrollback: 2000, theme: { background: '#16161a', foreground: '#d6d3cd' } }));
    this.fitter = new FitAddon();
    for (const a of [this.fitter, new ClipboardAddon(), new WebLinksAddon(), new Unicode11Addon()]) t.loadAddon(a);
    t.unicode.activeVersion = '11';
    t.attachCustomKeyEventHandler(e => {
      if (e.ctrlKey && e.shiftKey && e.key.startsWith('Arrow')) { if (e.type === 'keydown') { e.preventDefault(); onShortcut(e.key); } return false; }
      // Browsers send Shift+Enter as plain Enter. Claude reads Escape then Enter as a new line.
      if (e.key === 'Enter' && e.shiftKey) { if (e.type === 'keydown') { e.preventDefault(); this.send({ d: '\x1b\r' }); } return false; }
      return true;
    });
    // Left on an empty prompt, /exit and double Ctrl+C or Ctrl+D leave the worker for Claude's own session list,
    // and no setting turns that off here. Rejoin when the list appears. Its header
    // scrolls away when the list is longer than the terminal, so look at the prompt below it as well.
    this.rejoined = 0; this.waiting = [];
    t.onWriteParsed(() => { this.changed = true; if (this.ws && isList(this.text())) { this.rejoined++; this.connect(); } });
    t.onData(d => this.type(d)); t.onResize(({ cols, rows }) => this.send({ cols, rows }));
    this.watch = new ResizeObserver(() => { if (!this.el.hidden) this.fitter.fit(); });
  }
  // Keys typed while the office restarts are held for a moment, then given to the same worker. After that they are
  // dropped: an answer must not arrive long after its question. Mouse and focus reports are never held.
  type(d) {
    if (this.ready) return this.send({ d });
    if (!/^\x1b\[([<MIO?]|\d+;\d+R)/.test(d)) this.waiting.push({ d, at: Date.now() });
  }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  text(rows = this.term.rows) { const b = this.term.buffer.active; return Array.from({ length: rows }, (_, i) => b.getLine(b.viewportY + i)?.translateToString(true) ?? '').join('\n'); }
  show() {
    this.el.hidden = false;
    if (!this.opened) { this.opened = true; this.term.open(this.el); this.watch.observe(this.el); }
    this.fitter.fit(); this.term.focus(); if (!this.ws) this.connect();
  }
  hide() { this.el.hidden = true; }
  // `keep` leaves the old picture up until the new one arrives.
  connect({ keep = false } = {}) {
    const old = this.ws; this.ready = false; if (!keep) this.term.reset();
    const ws = (this.ws = new WebSocket(`ws://${location.host}${this.url}${this.url.includes('?') ? '&' : '?'}cols=${this.term.cols}&rows=${this.term.rows}`)); ws.binaryType = 'arraybuffer';
    ws.onopen = () => this.send({ cols: this.term.cols, rows: this.term.rows });
    ws.onmessage = e => {
      if (this.ws !== ws) return;
      if (!this.ready) { this.ready = true; this.term.reset(); for (const { d, at } of this.waiting.splice(0)) if (Date.now() - at < HOLD_MS) this.send({ d }); }
      this.term.write(typeof e.data === 'string' ? e.data : new Uint8Array(e.data));
    };
    old?.close();
    ws.onclose = e => { if (this.ws !== ws) return; this.ws = null; this.ready = false; if (!this.dead) this.onClosed(e.code); };
  }
  dispose() { this.dead = true; this.watch.disconnect(); this.ws?.close(); this.term.dispose(); this.el.remove(); }
}
