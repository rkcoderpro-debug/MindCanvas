export const landingLabSample = `<!doctype html>
<html lang="vi">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
*{box-sizing:border-box} body{margin:0;background:#f4f8f7;color:#17383d;font:16px/1.5 system-ui;padding:clamp(14px,4vw,36px)}
main{max-width:960px;margin:auto} h2{font-size:clamp(19px,3vw,28px);margin:0 0 12px}
svg{display:block;width:100%;background:white;border-radius:12px;border:1px solid #cadfdb}
.controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-top:12px}
label{display:grid;gap:8px;border:1px solid #cadfdb;border-radius:10px;padding:12px;background:#fff}
input{width:100%;margin:0;accent-color:#087a6d} output{color:#0c645b}
</style>
<main>
<h2>Đồ thị li độ theo thời gian</h2>
<svg viewBox="0 0 640 214" role="img" aria-label="Đồ thị x theo t" data-lab-preview>
<path d="M46 28v154m0-78h558M46 42h558M46 166h558" stroke="#b9cbd1" fill="none"/>
<path id="wave" fill="none" stroke="#087a6d" stroke-width="3.5"/>
<g font-family="sans-serif" font-size="17" fill="#17383d"><text x="12" y="22">x (cm)</text><text x="15" y="47">6</text><text x="15" y="109">0</text><text x="7" y="170">−6</text><text x="40" y="201">0</text><text x="223" y="201">2</text><text x="407" y="201">4</text><text x="583" y="201">6</text><text x="600" y="181">t (s)</text></g>
</svg>
<div class="controls">
<label for="a">Biên độ A <output id="amp"></output><input id="a" type="range" min="1" max="6" value="4" step="0.5"></label>
<label for="t">Chu kì T <output id="period"></output><input id="t" type="range" min="1" max="4" value="2" step="0.25"></label>
</div>
<p>Tần số <output id="freq"></output></p>
</main>
<script>
const a = document.getElementById('a');
const t = document.getElementById('t');
const show = (n) => n.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
function draw() {
  const amplitude = Number(a.value);
  const period = Number(t.value);
  const points = [];
  for (let i = 0; i <= 240; i++) {
    const x = 46 + i * 2.3;
    const y = 104 - amplitude * 10 * Math.cos(2 * Math.PI * (i / 40) / period);
    points.push((i ? 'L' : 'M') + x + ',' + y);
  }
  document.getElementById('wave').setAttribute('d', points.join(' '));
  document.getElementById('amp').value = show(amplitude) + ' cm';
  document.getElementById('period').value = show(period) + ' s';
  document.getElementById('freq').value = show(1 / period) + ' Hz';
}
a.addEventListener('input', draw);
t.addEventListener('input', draw);
draw();
</script>
</html>`;
