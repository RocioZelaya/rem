import type es from '../es/kindleOrg';
import type { Shape } from '../types';

const kindleOrg: Shape<typeof es> = {
  move: {
    button: 'move to another folder',
    title: 'move to…',
    youAreIn: 'you are in',
    count: { one: 'moving 1 book', other: 'moving {count} books' },
    pick: 'move here',
    confirmTitle: { one: 'Move 1 book to {folder}?', other: 'Move {count} books to {folder}?' },
    confirmMessage: 'It moves along with its KOReader progress and highlights.',
    confirm: 'move',
    moving: { one: 'moving 1 book…', other: 'moving {count} books…' },
    done: { one: '1 moved', other: '{count} moved' },
    doneSkipped: { one: '{moved} moved, 1 skipped', other: '{moved} moved, {count} skipped' },
    offline: 'Connect the Kindle over Wi-Fi to move books',
    outside: 'Pick a folder inside your book folders',
    noPath: "I don't know where this book is on the Kindle yet: sync and try again",
    failed: "Couldn't move: {message}",
  },
};

export default kindleOrg;
