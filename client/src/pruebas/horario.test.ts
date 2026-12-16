// Horario de atención para retiros y devoluciones (decisión del equipo, 15 dic 2026).
import { describe, expect, it } from 'vitest';
import { esHoraPermitida, HORARIO_EN_TEXTO, horaPermitidaOVacia, HORAS_PERMITIDAS } from '../utils/horario';

describe('utils/horario', () => {
  it('ofrece exactamente las 13 horas, con ambos extremos de cada franja incluidos', () => {
    expect(HORAS_PERMITIDAS).toEqual(['10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00',
      '14:30', '15:00', '15:30', '16:00', '16:30', '17:00']);
  });
  it('fuera del horario: antes, en la pausa, después y entre medias horas', () => {
    for (const h of ['08:30', '09:30', '13:30', '14:00', '17:30', '10:15', '']) {
      expect(esHoraPermitida(h)).toBe(false);
      expect(horaPermitidaOVacia(h)).toBe('');
    }
    expect(horaPermitidaOVacia('14:30')).toBe('14:30');
  });
  it('el texto de ayuda sale de la misma constante', () => {
    expect(HORARIO_EN_TEXTO).toBe('de 10:00 a 13:00 y de 14:30 a 17:00, cada 30 minutos');
  });
});
