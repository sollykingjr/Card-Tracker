// ── auth.js — sends this device's app key with every Worker request ────────────
// The key is typed once and kept in this browser. It is only asked for when the
// Worker rejects a request with { error: 'unauthorized' }.
(() => {
  const WORKER = 'https://card-app.maxcsolomon.workers.dev/';
  const STORE = 'app_key';
  const real = window.fetch.bind(window);
  let asking = null, dismissed = false;

  const read = () => { try { return localStorage.getItem(STORE) || ''; } catch (e) { return ''; } };
  const save = k => { try { localStorage.setItem(STORE, k); } catch (e) {} };

  const rejected = async res => {
    if (res.status !== 401) return false;
    try { return (await res.clone().json()).error === 'unauthorized'; } catch (e) { return false; }
  };

  // One prompt at a time, however many requests are waiting on it.
  function ask(wrong) {
    return asking || (asking = new Promise(resolve => {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.75)';
      box.innerHTML = `<form style="width:100%;max-width:320px;padding:20px;border-radius:12px;background:var(--surf,#1b1b1f);color:var(--tx,#eee);border:1px solid var(--bdr,#333)">
        <div style="font-weight:600;margin-bottom:12px">${wrong ? 'That key didn’t work. Try again' : 'Enter your app key'}</div>
        <input type="text" autocomplete="username" value="Card-Tracker" readonly tabindex="-1" style="position:absolute;opacity:0;pointer-events:none;width:1px;height:1px">
        <input type="password" autocomplete="current-password" required style="width:100%;box-sizing:border-box;font-size:16px;padding:10px;border-radius:8px;border:1px solid var(--bdr,#333);background:var(--bg,#111);color:inherit">
        <div style="display:flex;gap:8px;margin-top:12px">
          <button type="button" style="flex:1;padding:10px;border-radius:8px;border:1px solid var(--bdr,#333);background:none;color:inherit">Cancel</button>
          <button type="submit" style="flex:1;padding:10px;border-radius:8px;border:0;background:var(--acc,#3b82f6);color:#fff">Save</button>
        </div></form>`;
      const done = ok => { box.remove(); asking = null; resolve(ok); };
      box.querySelector('form').onsubmit = e => {
        e.preventDefault();
        save(box.querySelector('input[type=password]').value.trim());
        done(true);
      };
      box.querySelector('button[type=button]').onclick = () => { dismissed = true; done(false); };
      document.body.appendChild(box);
      box.querySelector('input[type=password]').focus();
    }));
  }

  // Connect eBay button: fetch the one-time sign-in address, then open it.
  window.connectEbay = async e => {
    e.preventDefault();
    const tab = window.open('', '_blank'); // opened on the tap itself, or Safari blocks it
    try {
      const res = await fetch(WORKER + 'auth-url', { headers: typeof APP_KEY === 'undefined' ? {} : { 'X-App-Key': APP_KEY } });
      const { url } = await res.json();
      if (!url) throw new Error('not allowed');
      if (tab) tab.location = url; else location.href = url;
    } catch (err) {
      if (tab) tab.close();
      alert('Could not start the eBay sign-in. Check your app key and try again.');
    }
  };

  window.fetch = async (input, init = {}) => {
    const url = String(input && input.url ? input.url : input);
    if (!url.startsWith(WORKER)) return real(input, init);
    let sent;
    const send = () => {
      const headers = new Headers(init.headers || (input && input.headers) || undefined);
      sent = read();
      if (sent) headers.set('X-App-Key', sent);
      return real(input, { ...init, headers });
    };
    let res = await send();
    let tries = 0;
    while (!dismissed && await rejected(res)) {
      // Another request may already have saved a new key while this one was in flight.
      if (read() === sent && !(await ask(tries > 0 || !!sent))) break;
      tries++;
      res = await send();
    }
    return res;
  };
})();
