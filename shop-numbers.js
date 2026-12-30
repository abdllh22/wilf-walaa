/* "Your store in numbers": one panel, used on the home page with sample figures and in the merchant dashboard with real ones.
   data = { total, added, people, back, heat: [[weekday 0-6, hour 0-23, visits], ...] } */
window.ShopNumbers = (() => {
  const DAYS = [[6, 'السبت', 'س'], [0, 'الأحد', 'ح'], [1, 'الاثنين', 'ن'], [2, 'الثلاثاء', 'ث'], [3, 'الأربعاء', 'ر'], [4, 'الخميس', 'خ'], [5, 'الجمعة', 'ج']];
  const HOURS = [['12–4', 'ص'], ['4–8', 'ص'], ['8–12', 'ص'], ['12–4', 'م'], ['4–8', 'م'], ['8–12', 'م']];
  const RING = 2 * Math.PI * 26;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const css = '.sn{--ink:#291044;--mid:#9b78c9;--soft:#ddd0ec;--rail:#f1edf5;display:grid;grid-template-columns:1fr 1fr;gap:10px;text-align:start}.sn.plain{--ink:#17131d;--mid:#8d8896;--soft:#d9d7de;--rail:#f1f0f3}' +
    '.sn>div{background:#fff;border:1px solid #e9e4ee;border-radius:16px;padding:13px;min-width:0}.sn h4{margin:0 0 10px;font-size:14px;line-height:1.5;font-weight:700;color:var(--ink)}.sn p{margin:8px 0 0!important;padding:0!important;font-size:13px;line-height:1.5;color:#625b6b}.sn .up{color:#1f7a4d}' +
    '.sn .sum{font-size:30px;line-height:64px;font-weight:800;color:var(--ink)}.sn .ring{position:relative;width:64px;height:64px}.sn .ring svg{display:block;transform:rotate(-90deg)}.sn .ring circle{fill:none;stroke-width:8;stroke:var(--rail)}.sn .ring .arc{stroke:var(--ink);transition:stroke-dashoffset 1.1s cubic-bezier(.2,.7,.2,1)}.sn .ring b{position:absolute;inset:0;display:grid;place-items:center;font-size:14px;color:var(--ink)}' +
    '.sn button{font:inherit;color:inherit;border:0;background:none;padding:0;margin:0;cursor:pointer;min-height:0;-webkit-tap-highlight-color:transparent}.sn .days{display:flex;gap:4px;height:132px}.sn .days button{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:flex-end;gap:5px;font-size:12px;color:#625b6b}.sn .days i{display:block;border-radius:5px 5px 0 0;background:var(--soft);height:0;transition:height .8s cubic-bezier(.2,.7,.2,1),background .2s}.sn .days .on i{background:var(--ink)}' +
    '.sn .hours{display:grid;height:132px}.sn .hours button{display:grid;grid-template-columns:48px 1fr;align-items:center;gap:6px;font-size:12px;text-align:start;color:#625b6b}.sn .hours u{display:block;height:7px;border-radius:9px;background:var(--rail);overflow:hidden}.sn .hours i{display:block;height:100%;width:0;border-radius:9px;background:var(--mid);transition:width .8s cubic-bezier(.2,.7,.2,1),background .2s}.sn .hours .on i{background:var(--ink)}.sn .on span{color:var(--ink);font-weight:700}@media(prefers-reduced-motion:reduce){.sn *{transition:none!important}}';
  let styled = false;
  const show = n => Math.round(n).toLocaleString('en-US');
  function count(el, to, end = '') {
    if (calm.matches || !to) { el.textContent = show(to) + end; return; }
    const t0 = performance.now(), step = t => { const k = Math.min(1, (t - t0) / 1100); el.textContent = show(to * (1 - Math.pow(1 - k, 3))) + end; if (k < 1 && el.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  return {
    render(el, data, { plain = false } = {}) {
      if (!styled) { const s = document.createElement('style'); s.textContent = css; document.head.append(s); styled = true; }
      const byDay = DAYS.map(() => 0), byHour = HOURS.map(() => 0);
      for (const [d, h, c] of data.heat) { byDay[DAYS.findIndex(x => x[0] === d)] += c; byHour[Math.floor(h / 4)] += c; }
      const any = byDay.some(Boolean), best = a => any ? a.indexOf(Math.max(...a)) : -1;
      const share = data.people ? data.back / data.people : 0;
      el.className = 'sn' + (plain ? ' plain' : '');
      el.innerHTML = '<div><h4>عملاء عائدون</h4><div class="ring"><svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26"/><circle class="arc" cx="32" cy="32" r="26" stroke-dasharray="' + RING + '" stroke-dashoffset="' + RING + '"/></svg><b>0%</b></div><p>' + (data.people ? '<b>' + show(data.back) + '</b> <span>من</span> <b>' + show(data.people) + '</b> <span>زبون</span>' : 'ما فيه زيارات للحين') + '</p></div>' +
        '<div><h4>إجمالي العملاء</h4><div class="sum">0</div><p' + (data.added ? ' class="up"><b dir="ltr">+' + show(data.added) + '</b> <span>خلال الفترة</span>' : '><span>ما فيه جدد في الفترة</span>') + '</p></div>' +
        '<div><h4>الزيارات بالساعة</h4><div class="hours">' + HOURS.map(([r, x]) => '<button type="button"><span><bdi dir="ltr">' + r + '</bdi> <span>' + x + '</span></span><u><i></i></u></button>').join('') + '</div><p></p></div>' +
        '<div><h4>الزيارات باليوم</h4><div class="days">' + DAYS.map(([, n, c]) => '<button type="button" aria-label="' + n + '"><i></i><span>' + c + '</span></button>').join('') + '</div><p></p></div>';
      const pick = (box, values, name) => {
        const list = [...box.querySelectorAll('button')], foot = box.nextElementSibling;
        const on = i => { list.forEach((b, k) => b.classList.toggle('on', k === i)); foot.innerHTML = i < 0 ? 'تطلع هنا مع أول زيارة' : '<span>' + name(i) + '</span> · <b>' + show(values[i]) + '</b> <span>زيارة</span>'; };
        list.forEach((b, i) => b.addEventListener('click', () => { if (any) on(i); })); on(best(values));
      };
      const hours = el.querySelector('.hours'), days = el.querySelector('.days');
      pick(hours, byHour, i => '<bdi dir="ltr">' + HOURS[i][0] + '</bdi> <span>' + HOURS[i][1] + '</span>'); pick(days, byDay, i => DAYS[i][1]);
      const play = () => {
        el.querySelector('.arc').style.strokeDashoffset = RING * (1 - share); count(el.querySelector('.ring b'), share * 100, '%'); count(el.querySelector('.sum'), data.total);
        const mh = Math.max(1, ...byHour), md = Math.max(1, ...byDay);
        hours.querySelectorAll('i').forEach((x, i) => { x.style.transitionDelay = i * 60 + 'ms'; x.style.width = byHour[i] / mh * 100 + '%'; });
        days.querySelectorAll('i').forEach((x, i) => { x.style.transitionDelay = i * 60 + 'ms'; x.style.height = 3 + byDay[i] / md * 100 + 'px'; });
      };
      if (!('IntersectionObserver' in window)) return play();
      const io = new IntersectionObserver(x => { if (x.some(e => e.isIntersecting)) { io.disconnect(); requestAnimationFrame(play); } }, { threshold: .25 }); io.observe(el);
    }
  };
})();
