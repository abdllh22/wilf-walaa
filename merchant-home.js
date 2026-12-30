/* Merchant home page: opening hours, first steps, real numbers, busy times and the sign-up code. */
window.WalaaHome = ({ sb, go, toast, origin, esc }) => {
  const $ = id => document.getElementById(id);
  const DAYS = [[6, 'السبت'], [0, 'الأحد'], [1, 'الاثنين'], [2, 'الثلاثاء'], [3, 'الأربعاء'], [4, 'الخميس'], [5, 'الجمعة']];
  const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const clock = h => { h = (h + 24) % 24; return (h % 12 || 12) + (h < 12 ? ' ص' : ' م'); };
  const key = n => 'walaa-' + n + ':' + org.id;
  const icon = d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  let org, program, design = {}, data = null, days = 30, day = null, tab = 'loyalty', asked = false, request = 0;
  const joinUrl = () => origin + '/join.html?code=' + encodeURIComponent(org.join_code || '');

  /* Opening hours */
  const dlg = $('hoursDialog');
  function hourRows() {
    const each = $('hoursEach').checked, all = $('hours24').checked;
    $('hoursEach').disabled = all;
    $('hoursSame').hidden = all || each;
    $('hoursList').hidden = all || !each;
    $('hoursList').querySelectorAll('[data-row]').forEach(r => { r.hidden = !$('hoursDays').querySelector('[data-day="' + r.dataset.row + '"]').classList.contains('on'); });
  }
  function openHours() {
    const h = data?.hours || null, on = d => !h || !!h[d], val = d => h?.[d] || ['09:00', '18:00'];
    const used = h ? Object.values(h) : [], full = v => v[0] === v[1];
    $('hours24').checked = used.length > 0 && used.every(full);
    $('hoursEach').checked = !$('hours24').checked && new Set(used.map(String)).size > 1;
    const first = used.find(v => !full(v)) || ['09:00', '18:00'];
    $('hoursOpen').value = first[0]; $('hoursClose').value = first[1];
    $('hoursDays').innerHTML = DAYS.map(([d, n]) => '<button type="button" data-day="' + d + '" class="' + (on(d) ? 'on' : '') + '" aria-pressed="' + on(d) + '">' + n.replace(/^ال/, '') + '</button>').join('');
    $('hoursList').innerHTML = DAYS.map(([d, n]) => '<div data-row="' + d + '"><b>' + n + '</b><input type="time" value="' + val(d)[0] + '" aria-label="يفتح"><input type="time" value="' + val(d)[1] + '" aria-label="يغلق"></div>').join('');
    $('hoursError').textContent = ''; hourRows();
    if (!dlg.open) dlg.showModal();
  }
  $('hoursDays').addEventListener('click', e => { const b = e.target.closest('[data-day]'); if (!b) return; b.setAttribute('aria-pressed', String(b.classList.toggle('on'))); hourRows(); });
  ['hoursEach', 'hours24'].forEach(k => $(k).addEventListener('change', hourRows));
  $('hoursLater').addEventListener('click', () => dlg.close());
  $('hoursSave').addEventListener('click', async () => {
    const picked = [...$('hoursDays').querySelectorAll('.on')].map(b => b.dataset.day), hours = {};
    for (const d of picked) {
      const row = $('hoursList').querySelector('[data-row="' + d + '"]').querySelectorAll('input');
      hours[d] = $('hours24').checked ? ['00:00', '00:00'] : $('hoursEach').checked ? [row[0].value, row[1].value] : [$('hoursOpen').value, $('hoursClose').value];
    }
    const bad = !picked.length ? 'اختر يوم عمل واحد على الأقل' : Object.values(hours).some(v => !v[0] || !v[1]) ? 'حدد وقت الفتح والإغلاق' : '';
    if (bad) { $('hoursError').textContent = bad; return; }
    const btn = $('hoursSave'); btn.disabled = true;
    const { error } = await sb.rpc('save_opening_hours', { p_org: org.id, p_hours: hours });
    btn.disabled = false;
    if (error) { $('hoursError').textContent = 'ما انحفظت الأوقات، حاول مرة ثانية'; return; }
    dlg.close(); toast('انحفظت أوقات العمل'); await load();
  });
  $('editHours').addEventListener('click', openHours);

  /* Numbers */
  const heat = () => { const m = Array.from({ length: 7 }, () => Array(24).fill(0)); for (const [d, h, c] of data.heat) m[d][h] = c; return m; };
  function openSlots(d) { // hours a day is open; closing after midnight runs into the next day
    const v = data.hours ? data.hours[d] : ['00:00', '00:00']; if (!v) return [];
    const from = Math.floor(mins(v[0]) / 60); let to = Math.ceil(mins(v[1]) / 60); if (mins(v[1]) <= mins(v[0])) to += 24;
    return Array.from({ length: Math.min(24, to - from) }, (_, i) => from + i);
  }
  const at = (m, d, h) => m[(d + Math.floor(h / 24)) % 7][h % 24];
  function renderSteps() {
    const steps = [
      ['البرنامج', !!program, 'جهّز برنامج الأختام', 'حدد كم ختم يجمع الزبون، وش مكافأته.', 'تجهيز البرنامج', () => go('settings')],
      ['البطاقة', data.cards > 0, 'جرّب بطاقتك بنفسك', 'افتح صفحة التسجيل من جوالك وخذ أول بطاقة.', 'فتح صفحة التسجيل', () => window.open(joinUrl(), '_blank', 'noopener')],
      ['أول ختم', data.stamped, 'اختم أول بطاقة', 'امسح باركود البطاقة من جوالك، والختم ينضاف على طول.', 'مسح بطاقة', () => go('scan')],
      ['الباركود', store.get(key('printed')) === '1', 'اطبع الباركود وحطه عند الكاشير', 'زبونك يمسحه بالكاميرا وياخذ بطاقته.', 'عرض الباركود', () => $('codeCard').scrollIntoView({ behavior: 'smooth' })]];
    const done = steps.filter(s => s[1]).length, now = steps.findIndex(s => !s[1]);
    $('firstSteps').hidden = now < 0 || store.get(key('steps-hidden')) === '1';
    if (now < 0) return;
    $('stepsDone').textContent = done + ' من 4';
    $('stepsRow').innerHTML = steps.map((s, i) => '<li class="' + (s[1] ? 'done' : i === now ? 'now' : '') + '"><i>' + (s[1] ? '✓' : i + 1) + '</i><span>' + s[0] + '</span></li>').join('');
    $('stepTitle').textContent = steps[now][2]; $('stepText').textContent = steps[now][3];
    $('stepAction').textContent = steps[now][4]; $('stepAction').onclick = steps[now][5];
  }
  $('stepsHide').addEventListener('click', () => { store.set(key('steps-hidden'), '1'); $('firstSteps').hidden = true; });
  function renderNumbers() {
    const diff = k => { if (!data.prev) return ''; const x = data[k] - data.prev[k]; return x ? '<b dir="ltr">' + (x > 0 ? '+' : '') + x + '</b> <span>عن الفترة السابقة</span>' : '<span>مثل الفترة السابقة</span>'; };
    const box = (label, value, foot, cls, i) => '<div class="num ' + cls + '"><div><span>' + label + '</span>' + icon(i) + '</div><strong>' + value + '</strong><p>' + foot + '</p></div>';
    $('homeNumbers').innerHTML =
      box('عملاء جدد', data.new, diff('new'), '', '<circle cx="9" cy="8" r="3.500"/><path d="M2.800 20c.3-3.600 2.800-5.600 6.200-5.600s5.900 2 6.200 5.600M19 8v6M16 11h6"/>') +
      box('نسبة العودة', data.people ? Math.round(data.back / data.people * 100) + '%' : '—', data.people ? '<b>' + data.back + '</b> <span>رجعوا لك</span>' : '<span>ما فيه زيارات للحين</span>', 'dark', '<path d="M4 11V9.500A3.500 3.500 0 0 1 7.500 6H20M17 3l3 3-3 3M20 13v1.500a3.500 3.500 0 0 1-3.500 3.500H4M7 21l-3-3 3-3"/>') +
      box('الزيارات', data.visits, diff('visits'), '', '<path d="M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>') +
      box('مكافآت انصرفت', data.rewards, diff('rewards'), '', '<path d="M4 11h16v9H4zM3 7.500h18V11H3zM12 7.500V20M12 7.500C9 7.500 7 6.500 7.200 4.800 7.500 2.800 11 3.200 12 7.500zM12 7.500c3 0 5-1 4.800-2.700C16.500 2.800 13 3.200 12 7.500z"/>');
    const top = Math.max(1, data.new);
    $('journey').innerHTML = ['الزيارة الأولى', 'الزيارة الثانية', 'الزيارة الثالثة', 'الزيارة الرابعة'].map((n, i) => '<div class="jr"><span>' + n + '</span><i><u style="width:' + data.steps[i] / top * 100 + '%"></u></i><b>' + data.steps[i] + '</b></div>').join('') + '<div class="jr gift"><span>استلموا مكافأة</span><i></i><b>' + data.rewarded + '</b></div>';
    renderTab();
  }
  function renderTab() {
    const rows = { loyalty: ['عملاء رجعوا لك', data.back, 'ينحسب الزبون هنا من زيارته الثانية', [['زيارات بعد الأولى', data.repeats], ['متوسط الزيارات لكل زبون', data.people ? (data.visits / data.people).toFixed(1) : '—']]],
      rewards: ['مكافآت انصرفت', data.rewards, 'في الفترة اللي اخترتها', [['مكافأتهم جاهزة الحين', data.ready], ['باقي لهم ختم واحد', data.one_left]]],
      customers: ['عملاء نشطين', data.active, 'زاروك خلال آخر 30 يوم', [['كل البطاقات', data.cards], ['غابوا أكثر من 30 يوم', data.away]]] }[tab];
    document.querySelectorAll('[data-hometab]').forEach(b => { const on = b.dataset.hometab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    $('tabBody').innerHTML = '<div class="big"><span>' + rows[0] + '</span><strong>' + rows[1] + '</strong><p>' + rows[2] + '</p></div>' + rows[3].map(r => '<div class="line"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>').join('');
  }
  document.querySelectorAll('[data-hometab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.hometab; if (data) renderTab(); }));
  let drawn = '';
  function renderShop() { // redraw only when a figure changed, so the animation does not replay on every refresh
    const d = { total: data.cards, added: data.new, people: data.people, back: data.back, heat: data.heat }, now = JSON.stringify(d);
    if (now !== drawn) { drawn = now; ShopNumbers.render($('shopNumbers'), d, { plain: true }); }
  }
  function renderTimes() {
    const m = heat(), sum = d => openSlots(d).reduce((a, h) => a + at(m, d, h), 0), totals = DAYS.map(([d]) => sum(d)), top = Math.max(1, ...totals), all = totals.reduce((a, b) => a + b, 0);
    if (day === null) day = all ? DAYS[totals.indexOf(Math.max(...totals))][0] : DAYS[0][0];
    $('timeDays').innerHTML = DAYS.map(([d, n], i) => { const s = totals[i] / top, shut = !openSlots(d).length; return '<button type="button" data-time="' + d + '" class="' + (d === day ? 'on' : '') + '"' + (shut ? ' disabled' : '') + ' style="--s:' + (all ? Math.round(s * 45) : 0) + '%"><span>' + n.replace(/^ال/, '') + '</span><b>' + (shut ? '—' : totals[i]) + '</b></button>'; }).join('');
    const slots = openSlots(day), vals = slots.map(h => at(m, day, h)), max = Math.max(1, ...vals), step = Math.ceil(slots.length / 6);
    $('timeBars').innerHTML = slots.map((h, i) => '<div title="' + vals[i] + '"><i style="height:' + (vals[i] ? 8 + vals[i] / max * 82 : 3) + 'px"></i>' + (i % step === 0 ? '<span>' + clock(h) + '</span>' : '') + '</div>').join('');
    let best = null;
    if (data.hours && all >= 20) for (const [d, n] of DAYS) { const s = openSlots(d); for (let i = 0; i + 3 <= s.length; i++) { const v = at(m, d, s[i]) + at(m, d, s[i] + 1) + at(m, d, s[i] + 2); if (!best || v < best.v) best = { v, n, h: s[i] }; } }
    $('quiet').innerHTML = !data.hours ? '<span>حدد أوقات العمل، ونطلع لك أهدأ وقت عندك.</span>' : best ? '<span>أهدأ 3 ساعات عندك:</span> <b>' + best.n + '</b> <b>' + clock(best.h) + '</b> - <b>' + clock(best.h + 3) + '</b>' : '<span>نطلع لك أهدأ وقت بعد 20 زيارة.</span>';
  }
  $('timeDays').addEventListener('click', e => { const b = e.target.closest('[data-time]'); if (b) { day = Number(b.dataset.time); renderTimes(); } });

  /* Sign-up code and poster */
  const need = () => { if (program) return false; toast('جهّز برنامج الأختام أول، عشان تشتغل بطاقة الزبون'); go('settings'); return true; };
  const code = (el, size) => { el.innerHTML = ''; new QRCode(el, { text: joinUrl(), width: size, height: size, correctLevel: QRCode.CorrectLevel.M }); };
  function poster(el) {
    const n = program?.stamps_required || 6, logo = design.logo_path && design.logo_path.startsWith(org.id + '/') ? sb.storage.from('card-logos').getPublicUrl(design.logo_path).data.publicUrl : '';
    el.innerHTML = '<div class="ptop">' + (logo ? '<img alt="">' : '') + '<h3></h3></div><p class="pdeal"><span>اجمع ' + n + ' أختام</span><b></b></p><div class="pstamps"></div><div class="pqr"></div><p class="phow"><b>امسح الباركود وخذ بطاقتك</b><span>بدون تطبيق ولا تسجيل</span></p><div class="pfoot">ولف ولاء</div>';
    if (logo) el.querySelector('.ptop img').src = logo;
    // The store's own colour; a light one stays in the header and the rest of the sheet uses black.
    const c = /^#[0-9a-f]{6}$/i.test(design.background_color || '') ? design.background_color : '#54258c', t = WalaaCard.textOn(c), accent = t === '#ffffff' ? c : '#17131d';
    el.style.setProperty('--c', c); el.style.setProperty('--t', t); el.style.setProperty('--a', accent);
    const last = Math.min(n, 12) - 1;
    for (let i = 0; i <= last; i++) { const s = document.createElement('i'); s.append(WalaaCard.stamp(design.stamp_shape, accent, i === last, logo)); el.querySelector('.pstamps').append(s); }
    el.querySelector('h3').textContent = design.display_name || org.name;
    el.querySelector('.pdeal b').textContent = program?.reward_description || '';
    code(el.querySelector('.pqr'), 800);
  }
  function renderCode() {
    const logo = design.logo_path && design.logo_path.startsWith(org.id + '/') ? sb.storage.from('card-logos').getPublicUrl(design.logo_path).data.publicUrl : '', pic = document.createElement('img');
    pic.src = logo; pic.alt = ''; $('homeLogo').replaceChildren(logo ? pic : WalaaCard.stamp(design.stamp_shape, '#54258c', true, ''));
    $('homeDesign').textContent = logo ? 'تعديل التصميم' : 'إضافة شعارك';
    code($('homeQr'), 480); poster($('posterView'));
    $('codeStamps').textContent = program?.stamps_required ?? '—'; $('codeReward').textContent = program?.reward_description || '—';
    $('codeOpen').href = joinUrl(); $('codeCard').classList.toggle('off', !program);
  }
  document.querySelectorAll('[data-code]').forEach(b => b.addEventListener('click', () => { document.querySelectorAll('[data-code]').forEach(x => x.classList.toggle('on', x === b)); $('homeQr').hidden = b.dataset.code !== 'qr'; $('posterView').hidden = b.dataset.code === 'qr'; }));
  $('codeCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(joinUrl()); toast('انتسخ الرابط'); } catch (e) { toast('ما قدرنا ننسخ. افتح صفحة التسجيل وانسخ الرابط منها'); } });
  $('codeWhatsapp').addEventListener('click', () => { if (!need()) window.open('https://wa.me/?text=' + encodeURIComponent('انضم لبطاقة ولاء ' + org.name + ': ' + joinUrl()), '_blank', 'noopener'); });
  $('codePrint').addEventListener('click', async () => {
    if (need()) return; poster($('printSheet'));
    await Promise.all([...$('printSheet').querySelectorAll('.ptop img,.pstamps img')].map(img => img.decode().catch(() => img.remove())));
    await new Promise(r => setTimeout(r, 250)); store.set(key('printed'), '1'); window.print(); if (data) renderSteps();
  });
  $('codeSave').addEventListener('click', () => {
    if (need()) return; const box = document.createElement('div'); code(box, 1000); const src = box.querySelector('canvas'); if (!src) { toast('تعذر تجهيز الصورة'); return; }
    const c = document.createElement('canvas'); c.width = c.height = 1120; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 1120, 1120); x.drawImage(src, 60, 60);
    const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = 'walaa-qr.png'; a.click();
  });

  document.querySelectorAll('[data-days]').forEach(b => b.addEventListener('click', () => { days = b.dataset.days ? Number(b.dataset.days) : null; document.querySelectorAll('[data-days]').forEach(x => x.classList.toggle('on', x === b)); load(); }));
  async function load() {
    const mine = ++request, { data: d, error } = await sb.rpc('merchant_home', { p_org: org.id, p_days: days });
    if (mine !== request) return;
    if ((error || !d) && data) return; // a failed refresh keeps the numbers already shown
    if (error || !d) { $('homeNumbers').innerHTML = '<p class="muted">تعذر تحميل الأرقام، حدّث الصفحة</p>'; return; }
    data = d; renderSteps(); renderNumbers(); renderShop(); renderTimes();
    // The question opens by itself once per store, on any device; later it is under "أوقات العمل".
    if (!asked) { asked = true; if (!data.hours_asked) { openHours(); await sb.rpc('save_opening_hours', { p_org: org.id, p_hours: null }); } }
  }
  // The card is taken on another page, so check the steps again whenever the merchant comes back here.
  const refresh = () => { if (data && document.visibilityState === 'visible' && $('home').classList.contains('active')) load(); };
  document.addEventListener('visibilitychange', refresh);
  ['focus', 'pageshow'].forEach(k => window.addEventListener(k, refresh));
  return {
    refresh,
    async show(o, p) { org = o; program = p; const r = await sb.from('card_designs').select('display_name,logo_path,stamp_shape,background_color').eq('organization_id', org.id).maybeSingle(); design = r.data || {}; renderCode(); await load(); }
  };
};
