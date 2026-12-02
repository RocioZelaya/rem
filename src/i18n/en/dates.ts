import type es from '../es/dates';
import type { Shape } from '../types';

const dates: Shape<typeof es> = {
  dayLabel: 'EEE, MMM d',
  weekDay: 'd',
  weekDayMonth: 'MMM d',
};

export default dates;
