/* Textos de rem en castellano rioplatense: namespace 'moneyPeople' (girl math: la sheet "personas", GM-13, y sacar a alguien de un grupo, GM-04) */
const moneyPeople = {
  people: {
    title: 'personas',
    open: 'editar personas',
    hint: 'El ojito muestra u oculta su chip arriba de "gastos". Solo aparecen las que tienen algún gasto o pago.',
    empty: 'Todavía no sumaste a nadie.',
    expenses: { one: '1 gasto', other: '{count} gastos' },
    noExpenses: 'sin gastos',
    payments: { one: '1 pago', other: '{count} pagos' },
    show: 'mostrar a {name} en los chips',
    hide: 'ocultar a {name} de los chips',
    remove: 'borrar a {name}',
    removeTitle: '¿Borrar a {name}?',
    removeEmpty: 'No tiene gastos ni pagos.',
    removeMessage: 'Se borran {list}; cambian las cuentas.',
    parts: { one: 'su parte en 1 gasto', other: 'sus partes en {count} gastos' },
    paid: { one: '1 gasto que pagó', other: '{count} gastos que pagó' },
    paymentsOf: { one: 'su pago', other: 'sus {count} pagos' },
    and: ' y ',
    confirm: 'borrar',
    removed: 'se borró a {name}',
  },
  group: {
    editHint: 'Tocá a alguien para sumarlo o sacarlo. Vos estás siempre.',
    removeTitle: '¿Sacar a {name} del grupo?',
    removeEmpty: 'No tiene gastos ni pagos en este grupo.',
    removeWarn: {
      one: 'Tiene 1 gasto o pago en este grupo: queda, y las cuentas del grupo pueden descuadrar.',
      other: 'Tiene {count} gastos o pagos en este grupo: quedan, y las cuentas del grupo pueden descuadrar.',
    },
    removeConfirm: 'sacar',
    removed: '{name} salió del grupo',
  },
};

export default moneyPeople;
