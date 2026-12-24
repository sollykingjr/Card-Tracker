// Keyboard Maestro: "Execute a JavaScript For Automation" action (hot key F3).
// Select the front AND back scans in Finder, with the names on the clipboard, one per line
// (card app → card → Copy to Name List, then Card Collection → Copy names).
// Files are taken in name order: first half = fronts, second half = backs, same card order.
// Nothing is renamed unless every check passes and you press Rename.
ObjC.import('AppKit');

function run() {
  const me = Application.currentApplication();
  me.includeStandardAdditions = true;
  const stop = msg => {
    me.activate();
    me.displayAlert('Nothing renamed', { message: msg });
  };

  const clip = ObjC.unwrap($.NSPasteboard.generalPasteboard.stringForType($.NSPasteboardTypeString)) || '';
  const names = clip.split(/[\r\n]+/).map(s => s.replace(/[\/:]/g, '').trim()).filter(Boolean);
  const paths = Application('Finder').selection().map(f => ObjC.unwrap($.NSURL.URLWithString(f.url()).path));

  if (!names.length) return stop('The clipboard has no names.');
  if (paths.length !== names.length * 2) {
    return stop(`${names.length} name(s) on the clipboard need ${names.length * 2} selected files, but ${paths.length} are selected.`);
  }

  const base = p => p.slice(p.lastIndexOf('/') + 1);
  paths.sort((a, b) => base(a).localeCompare(base(b), undefined, { numeric: true }));

  const fm = $.NSFileManager.defaultManager;
  const jobs = paths.map((from, i) => {
    const back = i >= names.length;
    const ext = (base(from).match(/\.[A-Za-z0-9]+$/) || [''])[0];
    const file = names[i % names.length] + (back ? ' Back' : '') + ext;
    return { from, file, to: from.slice(0, from.lastIndexOf('/') + 1) + file };
  });

  const seen = {};
  for (const j of jobs) {
    if (seen[j.to.toLowerCase()]) return stop(`Two files would get the same name:\n${j.file}`);
    seen[j.to.toLowerCase()] = true;
    if (j.from !== j.to && fm.fileExistsAtPath(j.to)) return stop(`A file with this name already exists:\n${j.file}`);
  }

  me.activate();
  try {
    me.displayDialog(jobs.map(j => `${base(j.from)}  →  ${j.file}`).join('\n\n'), {
      withTitle: `Rename ${jobs.length} files?`,
      buttons: ['Cancel', 'Rename'], defaultButton: 'Rename', cancelButton: 'Cancel'
    });
  } catch (e) { return; } // Cancel

  const failed = jobs.filter(j => j.from !== j.to && !fm.moveItemAtPathToPathError(j.from, j.to, $()));
  if (failed.length) {
    me.displayAlert(`${failed.length} file(s) could not be renamed`, { message: failed.map(j => base(j.from)).join('\n') });
  }
}
