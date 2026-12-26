// Centering page for the iPhone Shortcut: shows the numbers and lines for the front and back.
const API = 'https://card-app.maxcsolomon.workers.dev';

const { el, picture, measure } = CenteringView;

async function side(id, name, title, holder) {
  const section = el('section', 'margin-bottom:24px');
  const status = el('div', 'color:#666', 'Measuring…');
  section.append(el('h2', 'font-size:17px;margin:0 0 6px', title), status);
  holder.append(section);
  try {
    const res = await fetch(`${API}/centering-img?id=${encodeURIComponent(id)}&side=${name}`);
    if (!res.ok) throw new Error('This photo has expired. Run the shortcut again.');
    const shot = await measure(res);
    const { result, width, height } = shot;
    const notes = [];
    if (!result.ok) notes.push(el('div', 'font-weight:600', `Can't read this one. ${result.reason}.`));
    else if (result.partial) notes.push(el('div', 'color:#666;font-size:13px', 'Read from parts of the border only. Check the lines.'));
    if (Math.min(width, height) < 350 || result.lowRes) notes.push(el('div', 'color:#a15c00;font-size:13px', 'Small photo, so treat this as rough.'));
    status.replaceWith(...notes, picture(shot));
  } catch (e) {
    status.textContent = e.message;
  }
}

const params = new URLSearchParams(location.search);
const main = document.querySelector('main');
const sides = (params.get('sides') || 'front').split(',');
if (!params.get('id')) main.textContent = 'Open this page from the Centering shortcut.';
else {
  side(params.get('id'), 'front', 'Front', main);
  if (sides.includes('back')) side(params.get('id'), 'back', 'Back', main);
}
