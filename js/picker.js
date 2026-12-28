// ── Phone picker ── a big centered list to pick from, used instead of the small dropdowns on phones.
function isPhone() { return window.matchMedia('(max-width: 767px)').matches; }

// opts: title, options() → all values, selected() → picked values, toggle(value), allowCreate
function openPicker(opts) {
  const wrap = document.createElement('div');
  wrap.className = 'pick-wrap';
  wrap.innerHTML = `
    <div class="pick-box" role="dialog" aria-modal="true">
      <div class="pick-title"></div>
      <input class="pick-search" autocomplete="off" autocapitalize="off" spellcheck="false">
      <div class="pick-list"></div>
      <button type="button" class="pick-done">Done</button>
    </div>`;
  const input = wrap.querySelector('.pick-search');
  const list = wrap.querySelector('.pick-list');
  wrap.querySelector('.pick-title').textContent = opts.title;
  input.placeholder = opts.allowCreate ? 'Search or create…' : 'Search…';

  // Order is fixed while open (picked first), so rows don't jump under your finger.
  const startSelected = opts.selected();
  const order = [...new Set([...startSelected, ...opts.options()])]
    .sort((a, b) => startSelected.includes(b) - startSelected.includes(a));

  const addRow = (label, on, cls, onTap) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'pick-row' + (on ? ' on' : '') + cls;
    row.textContent = label;
    row.onclick = onTap;
    list.appendChild(row);
  };

  const render = () => {
    const raw = input.value.trim();
    const val = foldText(raw);
    const selected = opts.selected();
    const scroll = list.scrollTop;
    list.innerHTML = '';
    const matches = order.filter(v => !val || foldText(String(v)).includes(val));
    matches.forEach(v => addRow(v, selected.includes(v), '', () => { opts.toggle(v); render(); }));
    if (opts.allowCreate && raw && !order.some(v => String(v).toLowerCase() === raw.toLowerCase())) {
      addRow(`+ Create "${raw}"`, false, ' create', () => {
        opts.toggle(raw);
        order.unshift(raw);
        input.value = '';
        render();
      });
    }
    if (!list.children.length) list.innerHTML = '<div class="pick-empty">No matches</div>';
    list.scrollTop = scroll;
  };

  // Follow the visible area so the keyboard doesn't cover the list.
  const vv = window.visualViewport;
  const fit = () => { wrap.style.top = vv.offsetTop + 'px'; wrap.style.height = vv.height + 'px'; };
  const close = () => {
    if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); }
    wrap.remove();
  };
  wrap.onclick = e => { e.stopPropagation(); if (e.target === wrap) close(); };
  wrap.querySelector('.pick-done').onclick = close;
  input.oninput = () => { list.scrollTop = 0; render(); };
  input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };

  document.body.appendChild(wrap);
  if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit(); }
  render();
}
