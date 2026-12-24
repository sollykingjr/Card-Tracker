// Keyboard Maestro: "Execute a JavaScript For Automation" action (hot key F3).
//
// In Finder, sorted by Date Created (newest on top), select ONLY the fronts of one scan bed
// (1-8 files), with the names on the clipboard, one per line (card app → Copy names).
// The first name goes to the bottom (oldest) front, working up. The backs are the same number
// of files directly above the fronts, in the same order, and get the same names plus " Back".
// Names used are removed from the clipboard; the rest stay for the next run.
// Nothing is renamed unless every check passes and you press Rename.
ObjC.import('AppKit');

function renameScans() {
  const me = Application.currentApplication();
  me.includeStandardAdditions = true;
  const stop = msg => {
    me.activate();
    me.displayAlert('Nothing renamed', { message: msg });
  };

  const clip = ObjC.unwrap($.NSPasteboard.generalPasteboard.stringForType($.NSPasteboardTypeString)) || '';
  const names = clip.split(/[\r\n]+/).map(s => s.replace(/[\/:]/g, '').trim()).filter(Boolean);
  const selected = Application('Finder').selection()
    .map(f => ObjC.unwrap($.NSURL.URLWithString(f.url()).path).normalize('NFC'));
  const count = selected.length; // cards in this run

  if (!names.length) return stop('The clipboard has no names.');
  if (count < 1 || count > 8) return stop(`Select the fronts only, 1 to 8 files. ${count} selected.`);
  if (count > names.length) return stop(`${count} fronts are selected, but the clipboard only has ${names.length} name(s).`);

  const dirOf = p => p.slice(0, p.lastIndexOf('/') + 1);
  const base = p => p.slice(p.lastIndexOf('/') + 1);
  const dir = dirOf(selected[0]);
  if (selected.some(p => dirOf(p) !== dir)) return stop('The selected files are in different folders.');

  // Every image in the folder, oldest first (bottom to top in the Finder view)
  const quoted = `'${dir.replace(/'/g, `'\\''`)}'`;
  const listing = me.doShellScript(`find ${quoted} -maxdepth 1 -type f ! -name '.*' -print0 | xargs -0 stat -f '%FB%t%N'`);
  const files = listing.split(/[\r\n]+/).filter(Boolean)
    .map(line => {
      const tab = line.indexOf('\t');
      return { time: parseFloat(line.slice(0, tab)), name: base(line.slice(tab + 1)).normalize('NFC') };
    })
    .filter(f => /\.(jpe?g|tiff?|png)$/i.test(f.name))
    .sort((a, b) => a.time - b.time || a.name.localeCompare(b.name, undefined, { numeric: true }));

  const spots = selected.map(p => files.findIndex(f => f.name === base(p))).sort((a, b) => a - b);
  if (spots[0] < 0) return stop('A selected file is not an image.');
  if (spots[count - 1] - spots[0] !== count - 1) {
    return stop('The selected fronts are not next to each other by Date Created.');
  }
  const fronts = files.slice(spots[0], spots[0] + count);
  const backs = files.slice(spots[0] + count, spots[0] + 2 * count);
  if (backs.length < count) return stop(`There are not ${count} files above the fronts to use as backs.`);

  const job = (f, i, suffix) => {
    const ext = (f.name.match(/\.[A-Za-z0-9]+$/) || [''])[0];
    return { from: f.name, to: names[i] + suffix + ext };
  };
  const jobs = [...fronts.map((f, i) => job(f, i, '')), ...backs.map((f, i) => job(f, i, ' Back'))];

  // A new name may belong to another file in this same run (re-running a bad rename), but no other
  const mine = new Set(jobs.map(j => j.from.toLowerCase()));
  const others = new Set(files.map(f => f.name.toLowerCase()).filter(n => !mine.has(n)));
  const seen = new Set();
  for (const j of jobs) {
    const key = j.to.normalize('NFC').toLowerCase();
    if (seen.has(key)) return stop(`Two files would get the same name:\n${j.to}`);
    if (others.has(key)) return stop(`A file with this name already exists:\n${j.to}`);
    seen.add(key);
  }

  const rest = names.slice(count);
  me.activate();
  try {
    me.displayDialog(jobs.slice(0, count).map((j, i) =>
      `${i + 1}. ${names[i]}\n     front: ${j.from}\n     back: ${jobs[count + i].from}`).join('\n'), {
      withTitle: `Rename ${count} card(s)? ${rest.length} name(s) left after this.`,
      buttons: ['Cancel', 'Rename'], defaultButton: 'Rename', cancelButton: 'Cancel'
    });
  } catch (e) { return; } // Cancel

  // Two passes (temporary names first) so files can safely trade names
  const fm = $.NSFileManager.defaultManager;
  const move = (a, b) => fm.moveItemAtPathToPathError(dir + a, dir + b, $());
  const done = [];
  const steps = [
    ...jobs.map((j, i) => [j.from, `renaming-${i}-${j.from}`]),
    ...jobs.map((j, i) => [`renaming-${i}-${j.from}`, j.to])
  ];
  for (const [a, b] of steps) {
    if (!move(a, b)) {
      done.reverse().forEach(([x, y]) => move(y, x)); // put everything back
      return stop(`Could not rename:\n${a}`);
    }
    done.push([a, b]);
  }

  // Drop the names just used; keep the rest for the next run
  const board = $.NSPasteboard.generalPasteboard;
  board.clearContents;
  board.setStringForType($(rest.join('\n')), $.NSPasteboardTypeString);
}

// Called explicitly: Keyboard Maestro's Modern Syntax wraps the script in a function,
// so a function named run() would never be called on its own.
renameScans();
