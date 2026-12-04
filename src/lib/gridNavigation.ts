export type FormSection = 'HEADER' | 'GRID' | 'PEMBAYARAN';

export interface CellPos {
  row: number;
  col: number;
}

export interface GridKeyInput {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  editing: boolean;
  autocompleteOpen: boolean;
  caretAtStart?: boolean;
  caretAtEnd?: boolean;
  rowCount: number;
  colCount: number;
  pos: CellPos;
}

export type GridKeyCommand =
  | { type: 'NONE' }
  | { type: 'FOCUS_SECTION'; section: 'HEADER' | 'PEMBAYARAN' }
  | { type: 'SELECT_AUTOCOMPLETE_STAY' }
  | { type: 'MOVE_AUTOCOMPLETE'; direction: 'up' | 'down' }
  | { type: 'MOVE_CELL'; pos: CellPos }
  | { type: 'ENTER_EDIT' }
  | { type: 'COMMIT_AND_NEXT'; nextPos: CellPos }
  | { type: 'CANCEL_EDIT' }
  | { type: 'INSERT_ROW_BELOW'; insertAt: number }
  | { type: 'DELETE_ROW'; deleteAt: number; nextFocusRow: number }
  | { type: 'UNDO' }
  | { type: 'TOGGLE_SEARCH_MODE' }
  | { type: 'SAVE' }
  | { type: 'SAVE_AND_NEW' };

/**
 * Pure state-transition resolver for Excel-like transaction grid keyboard navigation.
 */
export function resolveGridKeyCommand(input: GridKeyInput): GridKeyCommand {
  const {
    key,
    shiftKey = false,
    ctrlKey = false,
    metaKey = false,
    altKey = false,
    editing,
    autocompleteOpen,
    caretAtStart = true,
    caretAtEnd = true,
    rowCount,
    colCount,
    pos,
  } = input;

  if (typeof key !== 'string' || !key) {
    return { type: 'NONE' };
  }

  const mod = ctrlKey || metaKey;
  const lowerKey = key.toLowerCase();

  if (mod && lowerKey === 's') {
    return { type: 'SAVE' };
  }
  if (mod && key === 'Enter') {
    return { type: 'SAVE_AND_NEW' };
  }
  if (mod && lowerKey === 'z' && !editing) {
    return { type: 'UNDO' };
  }
  if (altKey) {
    return { type: 'NONE' };
  }

  // Tab moves strictly between form sections, NEVER between grid columns.
  // Exception: when autocomplete popup is open, Tab confirms selection and stays in the row.
  if (key === 'Tab') {
    if (autocompleteOpen) {
      return { type: 'SELECT_AUTOCOMPLETE_STAY' };
    }
    if (shiftKey) {
      return { type: 'FOCUS_SECTION', section: 'HEADER' };
    }
    return { type: 'FOCUS_SECTION', section: 'PEMBAYARAN' };
  }

  if (key === 'Insert') {
    const insertAt = Math.min(Math.max(0, pos.row + 1), rowCount);
    return { type: 'INSERT_ROW_BELOW', insertAt };
  }

  if (key === 'Delete') {
    if (editing) {
      return { type: 'NONE' };
    }
    if (rowCount <= 0) return { type: 'NONE' };
    const deleteAt = Math.min(Math.max(0, pos.row), rowCount - 1);
    const nextFocusRow = deleteAt > 0 ? deleteAt - 1 : 0;
    return { type: 'DELETE_ROW', deleteAt, nextFocusRow };
  }

  if (key === 'F2') {
    return { type: 'ENTER_EDIT' };
  }

  if (key === 'F4') {
    return { type: 'TOGGLE_SEARCH_MODE' };
  }

  if (key === 'Escape') {
    if (editing || autocompleteOpen) {
      return { type: 'CANCEL_EDIT' };
    }
    return { type: 'NONE' };
  }

  if (key === 'ArrowUp') {
    if (autocompleteOpen) {
      return { type: 'MOVE_AUTOCOMPLETE', direction: 'up' };
    }
    const nextRow = Math.max(0, pos.row - 1);
    return { type: 'MOVE_CELL', pos: { row: nextRow, col: pos.col } };
  }

  if (key === 'ArrowDown') {
    if (autocompleteOpen) {
      return { type: 'MOVE_AUTOCOMPLETE', direction: 'down' };
    }
    const nextRow = Math.min(Math.max(0, rowCount - 1), pos.row + 1);
    return { type: 'MOVE_CELL', pos: { row: nextRow, col: pos.col } };
  }

  if (key === 'ArrowLeft') {
    if (editing && !caretAtStart) {
      return { type: 'NONE' };
    }
    const nextCol = Math.max(0, pos.col - 1);
    return { type: 'MOVE_CELL', pos: { row: pos.row, col: nextCol } };
  }

  if (key === 'ArrowRight') {
    if (editing && !caretAtEnd) {
      return { type: 'NONE' };
    }
    const nextCol = Math.min(Math.max(0, colCount - 1), pos.col + 1);
    return { type: 'MOVE_CELL', pos: { row: pos.row, col: nextCol } };
  }

  if (key === 'Enter') {
    if (autocompleteOpen) {
      return { type: 'SELECT_AUTOCOMPLETE_STAY' };
    }
    if (!editing) {
      return { type: 'ENTER_EDIT' };
    }
    if (pos.col < colCount - 1) {
      return {
        type: 'COMMIT_AND_NEXT',
        nextPos: { row: pos.row, col: pos.col + 1 },
      };
    }
    if (pos.row < rowCount - 1) {
      return {
        type: 'COMMIT_AND_NEXT',
        nextPos: { row: pos.row + 1, col: 0 },
      };
    }
    return {
      type: 'COMMIT_AND_NEXT',
      nextPos: { row: pos.row, col: pos.col },
    };
  }

  return { type: 'NONE' };
}

/**
 * Opname-specific keyboard command resolver built on resolveGridKeyCommand:
 * Pressing Enter while editing Stok Fisik moves focus straight down to Stok Fisik on the next row.
 */
export function resolveOpnameGridKeyCommand(
  input: GridKeyInput & { stokFisikCol?: number }
): GridKeyCommand {
  const { stokFisikCol = 2, key, editing, autocompleteOpen, ctrlKey = false, metaKey = false, altKey = false, pos, rowCount } = input;
  if (typeof key !== 'string' || !key) {
    return { type: 'NONE' };
  }
  const mod = ctrlKey || metaKey;

  if (!mod && !altKey && !autocompleteOpen && editing && key === 'Enter' && pos.col === stokFisikCol) {
    const nextRow = pos.row < rowCount - 1 ? pos.row + 1 : pos.row;
    return {
      type: 'COMMIT_AND_NEXT',
      nextPos: { row: nextRow, col: stokFisikCol },
    };
  }

  return resolveGridKeyCommand(input);
}

/**
 * Computes next active row index and target column after inserting or deleting rows.
 */
export function applyRowInsert<T>(rows: T[], insertAt: number, emptyRow: T): T[] {
  const next = [...rows];
  const idx = Math.min(Math.max(0, insertAt), next.length);
  next.splice(idx, 0, emptyRow);
  return next;
}

export function applyRowDelete<T>(
  rows: T[],
  deleteAt: number,
  createFallbackEmpty: () => T
): { rows: T[]; removed: T | null; nextFocusRow: number } {
  if (rows.length === 0 || deleteAt < 0 || deleteAt >= rows.length) {
    return { rows, removed: null, nextFocusRow: 0 };
  }
  const removed = rows[deleteAt];
  const next = rows.filter((_, idx) => idx !== deleteAt);
  if (next.length === 0) {
    return {
      rows: [createFallbackEmpty()],
      removed,
      nextFocusRow: 0,
    };
  }
  const nextFocusRow = deleteAt > 0 ? deleteAt - 1 : 0;
  return {
    rows: next,
    removed,
    nextFocusRow,
  };
}
