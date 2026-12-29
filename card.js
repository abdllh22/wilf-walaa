/* Draws a store's stamp card. Shared by the merchant preview and the customer page. */
window.WalaaCard = (() => {
  const color = (v, fallback) => /^#[0-9a-f]{6}$/i.test(v || '') ? v : fallback;
  const textOn = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1f1a28' : '#ffffff';
  };
  const el = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text != null) e.textContent = text; return e; };
  // One stamp: the Walaa heart, filled once it is earned and grey until then.
  const GREY = '#a09da8';
  const heart = (fill, on) => '<svg viewBox="10.500 11.500 27 25.500" aria-hidden="true" style="display:block;width:100%"><path d="M24 35.200C17 30.100 12 25.900 12 20.300A6.500 6.500 0 0 1 24 17.100 6.500 6.500 0 0 1 36 20.300C36 25.900 31 30.100 24 35.200z" fill="' + fill + '" stroke="' + fill + '" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"' + (on ? '' : ' opacity=".6"') + '/></svg>';
  // shape: heart (default), circle, or logo, which needs the store's logo address.
  function stamp(shape, line, on, logo) {
    if (shape === 'logo' && logo) {
      const box = el('span', `display:block;aspect-ratio:1;border-radius:50%;box-sizing:border-box;overflow:hidden;border:2px solid ${on ? line : GREY};background:${on ? '#fff' : 'transparent'}`);
      const img = el('img', `display:block;width:100%;height:100%;object-fit:cover;${on ? '' : 'opacity:.25;filter:grayscale(1)'}`);
      img.src = logo; img.alt = ''; box.append(img); return box;
    }
    if (shape === 'circle') return el('span', `display:block;aspect-ratio:1;border-radius:50%;box-sizing:border-box;background:${on ? line : GREY};opacity:${on ? 1 : .6}`);
    const box = el('span', 'display:block'); box.innerHTML = heart(on ? line : GREY, on); return box;
  }
  function render(target, d) {
    const bg = color(d.background_color, '#291044'), tint = color(d.stamp_color, '#ffffff'), ink = textOn(bg);
    const need = Math.max(1, d.stamps_required || 6), shown = Math.min(need, 20), have = Math.min(d.stamp_balance || 0, shown);
    const card = el('div', `background:${bg};color:${ink};border-radius:22px;padding:20px;max-width:340px;margin:auto;text-align:start;${d.show_shadow === false ? '' : 'box-shadow:0 16px 34px rgba(20,4,40,.24)'}`);
    const head = el('div', 'display:flex;align-items:center;gap:12px;margin-bottom:18px;min-height:44px');
    if (d.logo_url) { const img = el('img', 'width:44px;height:44px;border-radius:12px;object-fit:cover;background:#fff'); img.src = d.logo_url; img.alt = ''; head.append(img); }
    head.append(el('strong', 'font-size:18px;overflow-wrap:anywhere', d.store_name || 'متجرك'));
    // Stamps keep one modest size however many there are: up to five in a row, six as two rows of three.
    const grid = el('div', `display:grid;grid-template-columns:repeat(${shown === 6 ? 3 : Math.min(shown, 5)},38px);justify-content:center;gap:12px ${shown === 6 ? 30 : 18}px`);
    for (let i = 0; i < shown; i++) grid.append(stamp(d.stamp_shape, tint, i < have, d.logo_url));
    const foot = el('div', 'display:flex;justify-content:space-between;gap:14px;margin-top:18px;font-size:15px');
    foot.append(el('span', 'overflow-wrap:anywhere', 'المكافأة: ' + (d.reward_description || 'لم تحدد')), el('b', 'white-space:nowrap', (d.stamp_balance || 0) + ' من ' + need));
    card.append(head, grid, foot);
    target.replaceChildren(card);
  }
  return { render, stamp, textOn };
})();
