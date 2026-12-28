/* Lets a customer switch the "you have been away" notification on or off for one card. No name or phone is asked for. */
window.WalaaReminders = (() => {
  const flag = code => 'walaa-reminder:' + code;
  const isOn = code => { try { return localStorage.getItem(flag(code)) === '1'; } catch (e) { return false; } };
  const mark = (code, on) => { try { on ? localStorage.setItem(flag(code), '1') : localStorage.removeItem(flag(code)); } catch (e) {} };
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const iPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));

  async function turnOn(sb, token) {
    // Ask first: browsers only show the question straight after the tap.
    if (await Notification.requestPermission() !== 'granted') throw new Error('الإشعارات مقفلة لهذا الموقع. افتحها من إعدادات المتصفح وحاول مرة ثانية.');
    await navigator.serviceWorker.register('/sw.js');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { data, error } = await sb.functions.invoke('absent-reminders', { body: { action: 'public_key' } });
      if (error || !data?.key) throw new Error('تعذر الاتصال، حاول مرة ثانية');
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(data.key) });
    }
    const j = sub.toJSON();
    const { error } = await sb.rpc('save_push_subscription', { p_card_token: token, p_endpoint: sub.endpoint, p_p256dh: j.keys.p256dh.replace(/=+$/, ''), p_auth: j.keys.auth.replace(/=+$/, '') });
    if (error) throw new Error('ما تفعّل التذكير، حاول مرة ثانية');
  }
  async function turnOff(sb, token) {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    // The browser subscription stays: the customer may have cards from other stores.
    if (sub) { const { error } = await sb.rpc('remove_push_subscription', { p_card_token: token, p_endpoint: sub.endpoint }); if (error) throw new Error('ما توقف التذكير، حاول مرة ثانية'); }
  }
  function mount(box, { sb, code, token }) {
    const p = document.createElement('p'), b = document.createElement('button');
    box.replaceChildren(p); box.hidden = false;
    if (!supported()) {
      if (!iPhone()) { box.hidden = true; return; }
      // The Home Screen copy has its own storage on iPhone, so the address has to carry the card.
      const u = new URL(location.href); u.searchParams.set('code', code); u.searchParams.set('card', token); history.replaceState(null, '', u);
      p.textContent = 'تبي المتجر يذكرك لو طوّلت الغيبة؟ من زر المشاركة في Safari اختر «إضافة إلى الشاشة الرئيسية»، وافتح بطاقتك من الأيقونة وفعّل التذكير.';
      return;
    }
    const draw = note => {
      const on = isOn(code) && Notification.permission === 'granted';
      p.textContent = note || (on ? 'التذكير شغّال. نرسل لك إشعار إذا غبت 30 يوم.' : 'تبي المتجر يذكرك إذا غبت 30 يوم؟ بدون اسم ولا رقم جوال.');
      b.textContent = on ? 'إيقاف التذكير' : 'فعّل التذكير'; b.dataset.on = on ? '1' : '';
    };
    b.type = 'button';
    b.addEventListener('click', async () => {
      b.disabled = true; let note = '';
      try { if (b.dataset.on) { await turnOff(sb, token); mark(code, false); } else { await turnOn(sb, token); mark(code, true); } }
      catch (e) { note = /[\u0600-\u06ff]/.test(e.message) ? e.message : 'ما تفعّل التذكير على هذا المتصفح، حاول مرة ثانية'; }
      b.disabled = false; draw(note);
    });
    box.append(b); draw();
  }
  return { mount };
})();
