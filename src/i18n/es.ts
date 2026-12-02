/* Fuente de todos los textos de rem (castellano rioplatense). en.ts tiene que tener exactamente las mismas claves. */
import common from './es/common';
import cycle from './es/cycle';
import dates from './es/dates';
import ig from './es/ig';
import kindle from './es/kindle';
import kindleOrg from './es/kindleOrg';
import money from './es/money';
import moneyPeople from './es/moneyPeople';
import notes from './es/notes';
import notify from './es/notify';
import palette from './es/palette';
import plants from './es/plants';
import story from './es/story';
import x from './es/x';
import type { Shape } from './types';

export const es = { common, dates, cycle, money, moneyPeople, kindle, kindleOrg, notes, notify, plants, x, ig, story, palette };

export type Messages = Shape<typeof es>;
