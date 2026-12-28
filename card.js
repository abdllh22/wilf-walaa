/* Draws a store's stamp card. Shared by the merchant preview and the customer page. */
window.WalaaCard = (() => {
  const color = (v, fallback) => /^#[0-9a-f]{6}$/i.test(v || '') ? v : fallback;
  const textOn = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1f1a28' : '#ffffff';
  };
  const el = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text != null) e.textContent = text; return e; };
  function render(target, d) {
    const bg = color(d.background_color, '#291044'), stamp = color(d.stamp_color, '#ffffff'), ink = textOn(bg);
    const need = Math.max(1, d.stamps_required || 6), shown = Math.min(need, 20), have = Math.min(d.stamp_balance || 0, shown);
    const card = el('div', `background:${bg};color:${ink};border-radius:22px;padding:20px;max-width:340px;margin:auto;text-align:start;${d.show_shadow === false ? '' : 'box-shadow:0 16px 34px rgba(20,4,40,.24)'}`);
    const head = el('div', 'display:flex;align-items:center;gap:12px;margin-bottom:18px;min-height:44px');
    if (d.logo_url) { const img = el('img', 'width:44px;height:44px;border-radius:12px;object-fit:cover;background:#fff'); img.src = d.logo_url; img.alt = ''; head.append(img); }
    head.append(el('strong', 'font-size:18px;overflow-wrap:anywhere', d.store_name || 'متجرك'));
    const grid = el('div', `display:grid;grid-template-columns:repeat(${shown <= 6 ? 3 : 5},1fr);gap:10px`);
    for (let i = 0; i < shown; i++) grid.append(el('span', `aspect-ratio:1;border-radius:50%;box-sizing:border-box;border:2px ${i < have ? 'solid' : 'dashed'} ${stamp};background:${i < have ? stamp : 'transparent'};opacity:${i < have ? 1 : .55}`));
    const foot = el('div', 'display:flex;justify-content:space-between;gap:14px;margin-top:18px;font-size:15px');
    foot.append(el('span', 'overflow-wrap:anywhere', 'المكافأة: ' + (d.reward_description || 'لم تحدد')), el('b', 'white-space:nowrap', (d.stamp_balance || 0) + ' من ' + need));
    card.append(head, grid, foot);
    target.replaceChildren(card);
  }
  return { render };
})();
