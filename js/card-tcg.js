// ── TCGplayer price on owned Pokemon / One Piece / Yu-Gi-Oh / Lorcana cards ─────
// Home banner for cards waiting to be connected, a screen to connect them, and a block in the card modal.
let cardTcg = null;            // {linked, todo, loading}
let cardTcgAt = 0, cardTcgPending = null;

async function cardTcgApi(path, body) {
  const r = await fetch(`${CARD_DB_URL}/card-tcg${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-App-Key': APP_KEY },
    body: body ? JSON.stringify(body) : undefined
  });
  const d = await r.json();
  if (!r.ok || d.error) throw new Error(d.error || r.status);
  return d;
}

// One request covers every card; reused for 10 minutes
function cardTcgLoad(force) {
  if (!CARD_DB_URL) return Promise.resolve();
  if (cardTcgPending) return cardTcgPending;
  if (!force && cardTcg && Date.now() - cardTcgAt < 600000) return Promise.resolve();
  cardTcgPending = cardTcgApi('')
    .then(d => { cardTcg = d; cardTcgAt = Date.now(); })
    .catch(() => {})
    .finally(() => { cardTcgPending = null; });
  return cardTcgPending;
}

function cardTcgBanner() {
  const box = document.getElementById('tcg-banner');
  if (!box) return;
  const n = (cardTcg?.todo || []).reduce((sum, t) => sum + t.itemIds.length, 0);
  box.innerHTML = n ? `<button class="intake-banner" onclick="cardTcgReview()"><span>${n} card${n === 1 ? ' needs' : 's need'} a price match</span><span class="intake-banner-go">Open ›</span></button>` : '';
}

const cardTcgRows = (versions, key, current) => versions.map(v => `
  <div class="tcg-row">
    <a href="${tcgEsc(v.url)}" target="_blank" rel="noopener"><img src="${tcgEsc(v.img)}" alt="" loading="lazy"></a>
    <span class="tcg-name">${tcgEsc(v.name)}${v.type ? ' · ' + tcgEsc(v.type) : ''}<small>${tcgEsc(v.set)}</small></span>
    <b>${tcgMoney(v.market)}</b>
    <button class="tcg-pick" data-card="${tcgEsc(key)}" data-pick="${tcgEsc(v.id)}"${v.id === current ? ' disabled' : ''}>✓</button>
  </div>`).join('');

// The connect screen, in the card modal's window
function cardTcgReview() {
  ctOpenCardIdx = null;
  const todo = cardTcg?.todo || [];
  document.getElementById('mcontent').innerHTML = `<div class="mname">Match your cards</div>` + (todo.length
    ? todo.map(t => `<div class="tcg-group">
        <div class="tcg-title"><button class="tcg-open" data-open-card="${tcgEsc(t.itemIds[0])}">${tcgEsc(t.title)}</button>${t.itemIds.length > 1 ? ` <b>×${t.itemIds.length}</b>` : ''}</div>
        ${cardTcgRows(t.versions, t.itemIds[0])}
        <button class="tcg-toggle" data-card="${tcgEsc(t.itemIds[0])}" data-pick="none">None of these</button>
      </div>`).join('')
    : '<div class="tcg-line">All matched.</div>');
  document.getElementById('mwrap').classList.add('on');
}

// From the connect screen into a card's modal and back to the same spot
let cardTcgScroll = 0;
function cardTcgOpenCard(itemId) {
  const idx = cards.findIndex(c => c.itemId === itemId);
  if (idx < 0) return;
  const modal = document.querySelector('#mwrap .modal');
  cardTcgScroll = modal.scrollTop;
  ctOpenCard(idx);
  document.getElementById('mcontent').insertAdjacentHTML('afterbegin', '<button class="tcg-toggle tcg-back" data-back>‹ Match your cards</button>');
  modal.scrollTop = 0;
}

// The TCGplayer button under Search Options: the matched card with its price, else a TCGplayer search
function cardTcgSearchButton(c, v) {
  const btn = document.getElementById('ct-tcgbtn');
  if (!btn) return;
  const words = [c.playerDisplay || c.fullCard, c.cardNo].filter(Boolean).join(' ');
  const url = v?.url || `https://www.tcgplayer.com/search/all/product?q=${encodeURIComponent(words)}`;
  btn.textContent = v?.market != null ? `TCG ${tcgMoney(v.market)}` : 'TCGplayer';
  btn.onclick = () => window.open(url, '_blank', 'noopener');
  btn.style.display = '';
}

// Block in the card modal
function cardTcgModal(idx) {
  const c = cards[idx];
  if (!c?.itemId || c.salePrice || !/pok[eé]mon|one ?piece|yu-?gi|lorcana/i.test(c.sport || '')) return;
  const paint = () => {
    const box = document.getElementById('ct-tcg');
    if (!box || ctOpenCardIdx !== idx) return;
    const v = cardTcg?.linked[c.itemId];
    const todo = cardTcg?.todo.find(t => t.itemIds.includes(c.itemId));
    let html = '';
    if (v) {
      const paid = safeNum(c.purchasePrice);
      const diff = v.market != null && paid > 0 ? v.market - paid : null;
      html = `<div class="tcg-card">
        <a href="${tcgEsc(v.url)}" target="_blank" rel="noopener"><img src="${tcgEsc(v.img)}" alt=""></a>
        <div class="tcg-name">
          <div class="tcg-price">TCG ${tcgMoney(v.market)}${diff == null ? '' : ` <span class="${diff >= 0 ? 'up' : 'dn'}">${diff >= 0 ? '+' : '−'}$${Math.abs(diff).toFixed(2)}</span>`}</div>
          ${tcgTrend(v)}
          <small>${tcgEsc(v.name)}${v.type ? ' · ' + tcgEsc(v.type) : ''} · ${tcgEsc(v.set)}${c.grade ? ' · raw price, not graded' : ''}</small>
        </div>
        <button class="tcg-toggle" data-change="${idx}">${v.how === 'auto' ? 'Auto · Change' : 'Change'}</button>
      </div>`;
    } else if (todo) {
      html = `<div class="tcg-group"><div class="tcg-title">Which card is this?</div><div class="tcg-list">${cardTcgRows(todo.versions, c.itemId)}</div>
        <button class="tcg-toggle" data-card="${tcgEsc(c.itemId)}" data-pick="none">None of these</button></div>`;
    } else if (cardTcg) {
      html = `<div class="tcg-line">No TCG price match <button class="tcg-toggle" data-change="${idx}">Choose</button></div>`;
    }
    box.innerHTML = html;
    cardTcgSearchButton(c, v);
  };
  paint();
  cardTcgLoad().then(paint);
}

document.addEventListener('click', async e => {
  const change = e.target.closest('button[data-change]');
  if (change) {
    const c = cards[change.dataset.change];
    change.disabled = true;
    try {
      const d = await cardTcgApi(`?item_id=${encodeURIComponent(c.itemId)}`);
      const box = document.getElementById('ct-tcg');
      if (box) box.innerHTML = `<div class="tcg-group">${d.versions.length
        ? cardTcgRows(d.versions, c.itemId, d.current) + `<button class="tcg-toggle" data-card="${tcgEsc(c.itemId)}" data-pick="none">None of these</button>`
        : `<div class="tcg-line">${d.loading ? 'Prices are still loading. Try again later.' : 'Nothing found on TCGplayer for this number.'}</div>`}</div>`;
    } catch (err) {
      change.disabled = false;
      alert('Could not load the choices. Try again.');
    }
    return;
  }
  const open = e.target.closest('button[data-open-card]');
  if (open) return cardTcgOpenCard(open.dataset.openCard);
  if (e.target.closest('button[data-back]')) {
    cardTcgReview();
    document.querySelector('#mwrap .modal').scrollTop = cardTcgScroll;
    return;
  }
  const btn = e.target.closest('button[data-card]');
  if (!btn) return;
  btn.disabled = true;
  try {
    const { updated } = await cardTcgApi('', { itemId: btn.dataset.card, versionId: btn.dataset.pick });
    await cardTcgLoad(true);
    cardTcgBanner();
    if (ctOpenCardIdx == null) {
      const top = document.querySelector('#mwrap .modal').scrollTop;
      cardTcgReview();
      document.querySelector('#mwrap .modal').scrollTop = top;
    } else cardTcgModal(ctOpenCardIdx);
    if (updated.length > 1) alert(`Saved for all ${updated.length} copies.`);
  } catch (err) {
    btn.disabled = false;
    alert('Could not save. Try again.');
  }
});
