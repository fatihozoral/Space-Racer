const MAX_LIVES = 3;

const el = (css, parent = document.body) => {
  const d = document.createElement('div');
  d.style.cssText = css;
  parent.appendChild(d);
  return d;
};

export class Hud {
  constructor() {
    const old = document.getElementById('hud');   // the page's placeholder HUD is not used
    if (old) old.style.display = 'none';

    const box = el('position:fixed;left:14px;top:12px;padding:10px 16px;border-radius:8px;' +
      'background:rgba(0,0,0,.5);color:#fff;font:600 20px/1.45 Menlo,Consolas,monospace;pointer-events:none');
    this.lives = el('', box);
    this.score = el('', box);
    this.distance = el('', box);
    this.speed = el('', box);
    this.info = el('margin-top:4px;color:#999;font-size:12px;font-weight:400', box);
    this.last = {};

    this.overlay = el('position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);display:none;' +
      'padding:28px 40px;border-radius:12px;background:rgba(5,8,20,.78);color:#fff;text-align:center;' +
      'font:16px/1.7 Menlo,Consolas,monospace;box-shadow:0 8px 40px rgba(0,0,0,.6)');

    this.banner = el('position:fixed;left:50%;top:12px;transform:translateX(-50%);display:none;' +
      'padding:6px 14px;border-radius:6px;background:rgba(60,20,90,.75);color:#fff;' +
      'font:13px Menlo,Consolas,monospace;pointer-events:none;white-space:nowrap');

    // aiming reticle: a thin ring with a dot in the middle, 28 × 28 px
    this.reticle = el('position:fixed;left:0;top:0;width:28px;height:28px;box-sizing:border-box;display:none;' +
      'border:1.5px solid rgba(255,255,255,.55);border-radius:50%;pointer-events:none');
    el('position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;' +
      'background:rgba(255,255,255,.7)', this.reticle);
  }

  setReticle(x, y, visible) {
    this.reticle.style.display = visible ? 'block' : 'none';
    if (visible) this.reticle.style.transform = `translate(${x - 14}px, ${y - 14}px)`;
  }

  showBanner(text) {
    this.banner.textContent = text;
    this.banner.style.display = 'block';
  }

  hideBanner() {
    this.banner.style.display = 'none';
  }

  show(title, lines = []) {
    this.overlay.replaceChildren();
    el('font-size:30px;font-weight:700;margin-bottom:12px;letter-spacing:1px', this.overlay).textContent = title;
    for (const line of lines) el('', this.overlay).textContent = line;
    this.overlay.style.display = 'block';
  }

  hide() {
    this.overlay.style.display = 'none';
  }

  update({ lives, score, distance, speed, fps, backend }) {
    const set = (key, node, html) => {           // touch the DOM only when the text changes
      if (this.last[key] !== html) { this.last[key] = html; node.innerHTML = html; }
    };
    const lost = MAX_LIVES - lives;
    set('lives', this.lives, 'LIVES <span style="color:#ff4d5e">' + '♥'.repeat(lives) + '</span>' +
      '<span style="color:rgba(255,255,255,.2)">' + '♥'.repeat(Math.max(0, lost)) + '</span>');
    set('score', this.score, `SCORE ${score}`);
    set('distance', this.distance, `DISTANCE ${Math.max(0, Math.round(distance))}`);
    set('speed', this.speed, `SPEED ${Math.round(speed)}`);
    set('info', this.info, `FPS ${Math.round(fps)} · ${backend}`);
  }
}
