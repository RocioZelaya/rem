import type es from '../es/moneyPeople';
import type { Shape } from '../types';

const moneyPeople: Shape<typeof es> = {
  people: {
    title: 'people',
    open: 'edit people',
    hint: 'The eye shows or hides their chip above "expenses". Only people with an expense or payment show up.',
    empty: "You haven't added anyone yet.",
    expenses: { one: '1 expense', other: '{count} expenses' },
    noExpenses: 'no expenses',
    payments: { one: '1 payment', other: '{count} payments' },
    show: 'show {name} in the chips',
    hide: 'hide {name} from the chips',
    remove: 'delete {name}',
    removeTitle: 'Delete {name}?',
    removeEmpty: 'They have no expenses or payments.',
    removeMessage: 'This deletes {list}; balances will change.',
    parts: { one: 'their share in 1 expense', other: 'their shares in {count} expenses' },
    paid: { one: '1 expense they paid', other: '{count} expenses they paid' },
    paymentsOf: { one: 'their payment', other: 'their {count} payments' },
    and: ' and ',
    confirm: 'delete',
    removed: '{name} deleted',
  },
  group: {
    editHint: "Tap someone to add or remove them. You're always in it.",
    removeTitle: 'Remove {name} from the group?',
    removeEmpty: 'They have no expenses or payments in this group.',
    removeWarn: {
      one: 'They have 1 expense or payment in this group: it stays, and the group may no longer add up.',
      other: 'They have {count} expenses or payments in this group: they stay, and the group may no longer add up.',
    },
    removeConfirm: 'remove',
    removed: '{name} left the group',
  },
};

export default moneyPeople;
