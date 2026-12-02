import { needsTranslation, parseTranslation } from '../brainrot/x/translate';

describe('traducción de tweets', () => {
  it('solo traduce lo que no está en castellano', () => {
    expect(needsTranslation('en')).toBe(true);
    expect(needsTranslation('ja')).toBe(true);
    for (const l of ['es', 'und', 'zxx', 'qme', 'qht', undefined]) expect(needsTranslation(l)).toBe(false);
  });

  it('no traduce los idiomas que elegiste dejar como están (con o sin región)', () => {
    expect(needsTranslation('en', ['en'])).toBe(false);
    expect(needsTranslation('pt-BR', ['pt'])).toBe(false);
    expect(needsTranslation('ja', ['en'])).toBe(true);
  });

  it('lee la respuesta de X: links completos, sin el t.co de la foto', () => {
    const raw = JSON.stringify({
      translation: 'mirá esto https://t.co/abc &amp; más https://t.co/foto',
      translationState: 'Success',
      sourceLanguage: 'en',
      localizedSourceLanguage: 'inglés',
      entities: { urls: [{ url: 'https://t.co/abc', display_url: 'ejemplo.com/x' }] },
    });
    expect(parseTranslation(raw)).toEqual({ text: 'mirá esto ejemplo.com/x & más', from: 'inglés', lang: 'en' });
  });

  it('ignora lo que ya estaba en castellano o falló', () => {
    expect(parseTranslation(JSON.stringify({ translation: 'hola', translationState: 'Success', sourceLanguage: 'es' }))).toBeNull();
    expect(parseTranslation(JSON.stringify({ translationState: 'Failed' }))).toBeNull();
    expect(parseTranslation('no es json')).toBeNull();
  });
});
