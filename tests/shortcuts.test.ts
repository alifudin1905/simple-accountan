import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveGridKeyCommand, resolveOpnameGridKeyCommand } from '../src/lib/gridNavigation.ts';
import { eventToShortcutString } from '../src/lib/shortcuts.ts';

describe('Shortcut & Keyboard Event Defensive Handling', () => {
  it('eventToShortcutString mengembalikan null bila e.key undefined, kosong, atau key modifier/unidentified', () => {
    assert.equal(eventToShortcutString({ key: undefined }), null);
    assert.equal(eventToShortcutString({ key: '' }), null);
    assert.equal(eventToShortcutString(null), null);
    assert.equal(eventToShortcutString({ key: 'Unidentified' }), null);
    assert.equal(eventToShortcutString({ key: 'Control', ctrlKey: true }), null);
    assert.equal(eventToShortcutString({ key: 'Process' }), null);
  });

  it('eventToShortcutString memformat shortcut valid dengan benar', () => {
    assert.equal(eventToShortcutString({ key: 'f5' }), 'F5');
    assert.equal(eventToShortcutString({ key: 's', ctrlKey: true }), 'Ctrl+S');
    assert.equal(eventToShortcutString({ key: 'F1', altKey: true, shiftKey: true }), 'Alt+Shift+F1');
  });

  it('resolveGridKeyCommand dan resolveOpnameGridKeyCommand aman saat key undefined/kosong', () => {
    const cmd1 = resolveGridKeyCommand({
      key: undefined as unknown as string,
      editing: false,
      autocompleteOpen: false,
      rowCount: 1,
      colCount: 4,
      pos: { row: 0, col: 0 },
    });
    assert.deepEqual(cmd1, { type: 'NONE' });

    const cmd2 = resolveOpnameGridKeyCommand({
      key: '' as string,
      editing: true,
      autocompleteOpen: false,
      rowCount: 2,
      colCount: 4,
      pos: { row: 0, col: 2 },
    });
    assert.deepEqual(cmd2, { type: 'NONE' });
  });
});
