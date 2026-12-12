import { describe, expect, it } from 'vitest';
import { fechaCompleta, fechaCorta, fechaHoraEnvio, hora, rangoHoras } from '../utils/fechas';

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

describe('CA-7.2: fecha y hora de envío en America/Guayaquil', () => {
  it('«12 dic 2026, 14:35» (19:35 UTC)', () => expect(fechaHoraEnvio('2026-12-12T19:35:00Z')).toBe('12 dic 2026, 14:35'));
  it('24 h y cambio de día con la zona de Ecuador: 04:05 UTC del 3 ene → «2 ene 2026, 23:05»', () =>
    expect(fechaHoraEnvio('2026-01-03T04:05:00Z')).toBe('2 ene 2026, 23:05'));
  it('medianoche en Ecuador: «1 sept 2026, 00:00» o «1 sep 2026, 00:00»', () =>
    expect(fechaHoraEnvio('2026-09-01T05:00:00Z')).toMatch(/^1 sept? 2026, 00:00$/));
});
