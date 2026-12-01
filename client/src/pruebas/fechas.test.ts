import { describe, expect, it } from 'vitest';
import { fechaCompleta, fechaCorta, hora, rangoHoras } from '../utils/fechas';

// 2026-11-24 13:30 UTC = martes 24 nov, 08:30 en Ecuador (UTC−5).
const inicio = '2026-11-24T13:30:00Z';
const fin = '2026-11-24T15:00:00Z';

describe('fechas en America/Guayaquil', () => {
  it('las pruebas corren en otra zona (UTC+14), no en la de Ecuador', () => {
    expect(new Date('2026-11-24T13:30:00Z').getHours()).toBe(3);
  });
  it('fecha corta: «mar 24 nov»', () => expect(fechaCorta(inicio)).toBe('mar 24 nov'));
  it('fecha completa: «24 de noviembre de 2026»', () => expect(fechaCompleta(inicio)).toBe('24 de noviembre de 2026'));
  it('hora en 24 h: «08:30»', () => expect(hora(inicio)).toBe('08:30'));
  it('rango: «08:30–10:00»', () => expect(rangoHoras(inicio, fin)).toBe('08:30–10:00'));
  it('la tarde va en 24 h: 21:30 UTC → «16:30»', () => expect(hora('2026-11-24T21:30:00Z')).toBe('16:30'));
  it('cruza la medianoche con la zona de Ecuador, no la del equipo', () => {
    // 03:00 UTC del 25 = 22:00 del 24 en Ecuador.
    expect(fechaCorta('2026-11-25T03:00:00Z')).toBe('mar 24 nov');
    expect(hora('2026-11-25T03:00:00Z')).toBe('22:00');
  });
  it('acepta objetos Date', () => expect(hora(new Date(Date.UTC(2026, 11, 2, 22, 0)))).toBe('17:00'));
});
