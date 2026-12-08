// Plantillas de horarios de partida. Son valores habituales de una escuela argentina, no una norma:
// la escuela los ajusta. Los usan la página del timbre y el simulador.
(function (root) {
  'use strict';
  const uid = () => Math.random().toString(36).slice(2, 8);
  const LV = [1, 2, 3, 4, 5];

  const lista = [
    {
      id: 'manana', nombre: 'Turno mañana', detalle: 'Entrada 7:55, dos recreos, salida 12:00',
      eventos: [['07:55', 'Entrada', 'normal'], ['09:30', 'Recreo', 'normal'], ['09:45', 'Fin de recreo', 'normal'],
        ['11:15', 'Recreo', 'normal'], ['11:25', 'Fin de recreo', 'normal'], ['12:00', 'Salida', 'largo']],
    },
    {
      id: 'tarde', nombre: 'Turno tarde', detalle: 'Entrada 12:55, dos recreos, salida 17:00',
      eventos: [['12:55', 'Entrada', 'normal'], ['14:30', 'Recreo', 'normal'], ['14:45', 'Fin de recreo', 'normal'],
        ['16:00', 'Recreo', 'normal'], ['16:10', 'Fin de recreo', 'normal'], ['17:00', 'Salida', 'largo']],
    },
    {
      id: 'completa', nombre: 'Jornada completa (6 h)', detalle: 'De 8:00 a 14:00, con almuerzo',
      eventos: [['07:55', 'Entrada', 'normal'], ['09:30', 'Recreo', 'normal'], ['09:45', 'Fin de recreo', 'normal'],
        ['11:00', 'Recreo', 'normal'], ['11:15', 'Fin de recreo', 'normal'], ['12:15', 'Almuerzo', 'normal'],
        ['13:00', 'Fin de almuerzo', 'normal'], ['14:00', 'Salida', 'largo']],
    },
  ];

  function armar(id) {
    const t = lista.find((x) => x.id === id) || lista[0];
    return t.eventos.map(([hora, etiqueta]) => ({ id: uid(), hora, dias: LV.slice(), etiqueta, activo: true }));
  }

  root.PLANTILLAS = { lista, armar, uid };
})(typeof window !== 'undefined' ? window : globalThis);
