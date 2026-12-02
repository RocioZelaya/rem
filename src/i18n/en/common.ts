import type es from '../es/common';
import type { Shape } from '../types';

const common: Shape<typeof es> = {
  cancel: 'cancel',
  accept: 'ok',
  save: 'save',
  delete: 'delete',
  Delete: 'Delete',
  done: 'done',
  edit: 'edit',
  retry: 'retry',
  dbError: 'I couldn’t open your data. Try again; if it keeps happening, don’t uninstall the app yet.',
  Close: 'Close',
  Back: 'Back',
  name: 'name',
  amount: 'amount',
  time: 'time',
  day: 'day',
  gallery: 'gallery',
  otherDay: 'another day',
  frequency: 'frequency',
  undo: 'undo',
  today: 'today',
  yesterday: 'yesterday',
  tomorrow: 'tomorrow',
  channelName: 'rem reminders',
  untitledList: 'list',
  recipesFileInvalid: "The file doesn't have a list of recipes",
  /** visor de fotos, posts y reels (DIS-14) */
  viewer: {
    goTo: 'Go to image {n} of {total}',
    position: 'Image {n} of {total}',
  },
};

export default common;
