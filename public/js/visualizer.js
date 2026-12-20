// Schwarzer Bildschirm mit einer leuchtenden Form, die auf die Stimme der
// anderen Person reagiert. Die eigene Lautstärke wird über onLocalLevel gemeldet.

export class VoiceVisualizer {
  constructor(canvas, { onLocalLevel } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.onLocalLevel = onLocalLevel;
    this.ctx = null;
    this.remote = null;
    this.local = null;
    this.level = 0;
    this.connected = false;
    this.running = false;
    this.buf = new Uint8Array(1024);
    this.frame = this.frame.bind(this);
  }

  ensureContext() {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  analyser(stream) {
    const ctx = this.ensureContext();
    const source = ctx.createMediaStreamSource(stream);
    const node = ctx.createAnalyser();
    node.fftSize = 1024;
    node.smoothingTimeConstant = 0.6;
    source.connect(node);
    return { source, node };
  }

  setLocal(stream) {
    if (this.local) this.local.source.disconnect();
    this.local = stream ? this.analyser(stream) : null;
  }

  setRemote(stream) {
    if (this.remote) this.remote.source.disconnect();
    this.remote = stream ? this.analyser(stream) : null;
  }

  rms(an) {
    if (!an) return 0;
    an.node.getByteTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const v = (this.buf[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / this.buf.length) * 4);
  }

  start() {
    if (this.running) return;
    this.running = true;
    requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
  }

  frame(t) {
    if (!this.running) return;
    requestAnimationFrame(this.frame);

    const target = this.rms(this.remote);
    this.level += (target - this.level) * (target > this.level ? 0.35 : 0.07);
    if (this.onLocalLevel) this.onLocalLevel(this.rms(this.local));

    const c = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(c.clientWidth * dpr);
    const h = Math.round(c.clientHeight * dpr);
    if (!w || !h) return;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }

    const g = this.g;
    const lvl = this.level;
    const cx = w / 2;
    const cy = h * 0.44;
    const base = Math.min(w, h) * 0.2;
    const breathe = 1 + Math.sin(t / 900) * 0.03;
    const r = base * breathe * (1 + lvl * 0.9);
    const alive = this.connected ? 1 : 0.35;

    g.clearRect(0, 0, w, h);

    // Hof
    const halo = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 2.6);
    halo.addColorStop(0, `rgba(255,111,168,${(0.22 + lvl * 0.4) * alive})`);
    halo.addColorStop(0.5, `rgba(180,140,255,${(0.08 + lvl * 0.15) * alive})`);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, w, h);

    // Wabernde Form, drei Schichten
    for (let layer = 0; layer < 3; layer++) {
      const lr = r * (1 - layer * 0.16);
      const amp = 0.035 + lvl * (0.22 - layer * 0.05);
      const speed = 0.0011 + layer * 0.0004;
      g.beginPath();
      const steps = 96;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const wob =
          Math.sin(a * 3 + t * speed + layer) * amp +
          Math.sin(a * 5 - t * speed * 1.3 + layer * 2) * amp * 0.6 +
          Math.sin(a * 2 + t * speed * 0.7) * amp * 0.4;
        const rr = lr * (1 + wob);
        const x = cx + Math.cos(a) * rr;
        const y = cy + Math.sin(a) * rr;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
      const fill = g.createLinearGradient(cx - lr, cy - lr, cx + lr, cy + lr);
      const a1 = (0.55 - layer * 0.12) * alive;
      fill.addColorStop(0, `rgba(255,111,168,${a1})`);
      fill.addColorStop(1, `rgba(180,140,255,${a1})`);
      g.fillStyle = fill;
      g.fill();
    }

    // Glanzpunkt
    const core = g.createRadialGradient(cx - r * 0.25, cy - r * 0.3, 0, cx, cy, r);
    core.addColorStop(0, `rgba(255,255,255,${0.35 * alive})`);
    core.addColorStop(0.4, 'rgba(255,255,255,0)');
    g.fillStyle = core;
    g.beginPath();
    g.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
    g.fill();
  }
}
