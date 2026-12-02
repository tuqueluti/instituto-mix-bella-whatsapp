import { describe, it, expect } from 'vitest';
import {
  BRAZILIAN_ACCENT_SPECS,
  MACRO_REGIONS_ORDER,
  inferAccentFromUnit,
  listAccentsByMacroRegion,
} from '../src/voice/brazilian-accents.js';
import { textToKokoroPtBrIpa, wordToPtBrIpa, previewRegionalPhonetics } from '../src/voice/ptbr-g2p.js';

// Exact 115-token IPA + punctuation vocabulary accepted by onnx-community/Kokoro-82M-v1.0-ONNX
const KOKORO_ALLOWED_CHARS = new Set([
  '$', ';', ':', ',', '.', '!', '?', '—', '…', '"', '(', ')', '“', '”', ' ',
  '\u0303', 'ʣ', 'ʥ', 'ʦ', 'ʨ', 'ᵝ', 'ꭧ', 'A', 'I', 'O', 'Q', 'S', 'T', 'W', 'Y', 'ᵊ',
  'a', 'b', 'c', 'd', 'e', 'f', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z',
  'ɑ', 'ɐ', 'ɒ', 'æ', 'β', 'ɔ', 'ɕ', 'ç', 'ɖ', 'ð', 'ʤ', 'ə', 'ɚ', 'ɛ', 'ɜ', 'ɟ', 'ɡ', 'ɥ', 'ɨ', 'ɪ', 'ʝ',
  'ɯ', 'ɰ', 'ŋ', 'ɳ', 'ɲ', 'ɴ', 'ø', 'ɸ', 'θ', 'œ', 'ɹ', 'ɾ', 'ɻ', 'ʁ', 'ɽ', 'ʂ', 'ʃ', 'ʈ', 'ʧ', 'ʊ', 'ʋ',
  'ʌ', 'ɣ', 'ɤ', 'χ', 'ʎ', 'ʒ', 'ʔ', 'ˈ', 'ˌ', 'ː', 'ʰ', 'ʲ', '↓', '→', '↗', '↘', 'ᵻ',
]);

describe('Bella Neural Voice Engine · Sotaques Regionais do Brasil e Sandhi Conectado', () => {
  it('cobre todas as 5 macrorregiões do Brasil + padrão nacional e mapeia unidades automaticamente', () => {
    for (const region of MACRO_REGIONS_ORDER) {
      const specs = listAccentsByMacroRegion(region);
      expect(specs.length).toBeGreaterThanOrEqual(1);
    }
    expect(inferAccentFromUnit('bnum-criciuma', 'Criciúma')).toBe('sul_litoral');
    expect(inferAccentFromUnit('unit-passo', 'Passo de Torres')).toBe('sul_litoral');
    expect(inferAccentFromUnit('unit-posse', 'Posse')).toBe('centro_oeste');
    expect(inferAccentFromUnit('unit-ouro-branco', 'Ouro Branco')).toBe('sudeste_mg');
    expect(inferAccentFromUnit('bnum-manaus-centro', 'Manaus')).toBe('norte_manaus');
    expect(inferAccentFromUnit('unit-sp', 'São Paulo')).toBe('sudeste_sp');
    expect(inferAccentFromUnit('unit-rj', 'Rio de Janeiro')).toBe('sudeste_rj');
    expect(inferAccentFromUnit('unit-bh', 'Belo Horizonte')).toBe('sudeste_mg');
    expect(inferAccentFromUnit('unit-rec', 'Recife')).toBe('nordeste_recife');
    expect(inferAccentFromUnit('unit-ssa', 'Salvador')).toBe('nordeste_bahia');
    expect(inferAccentFromUnit('unit-gyn', 'Goiânia')).toBe('centro_oeste');
  });

  it('aplica alofones regionais autênticos (Sul, Sudeste, Nordeste, Norte e Centro-Oeste)', () => {
    // Nordeste Oriental (Recife): pretônicas abertas [ɛ/ɔ], dentais puras [ti/di] e chiado [ʃ]
    expect(wordToPtBrIpa('escola', { accentId: 'nordeste_recife', intensity: 75 })).toBe('ɛʃkˈɔlɐ');
    expect(wordToPtBrIpa('noite', { accentId: 'nordeste_recife', intensity: 75 })).toBe('nˈojti');
    expect(wordToPtBrIpa('melhor', { accentId: 'nordeste_recife', intensity: 75 })).toBe('mɛʎˈɔ');

    // Centro-Oeste (Goiano / Sertanejo): R retroflexo [ɻ] em coda silábica
    expect(wordToPtBrIpa('porta', { accentId: 'centro_oeste', intensity: 75 })).toBe('pˈɔɻtɐ');
    expect(wordToPtBrIpa('curso', { accentId: 'centro_oeste', intensity: 75 })).toBe('kˈuɻsʊ');

    // Sudeste Carioca: chiado [ʃ / ʒ] e coda /R/ velar [x]
    expect(wordToPtBrIpa('festa', { accentId: 'sudeste_rj', intensity: 75 })).toBe('fˈɛʃtɐ');
    expect(wordToPtBrIpa('mesmo', { accentId: 'sudeste_rj', intensity: 75 })).toBe('mˈeʒmʊ');
    expect(wordToPtBrIpa('porta', { accentId: 'sudeste_rj', intensity: 75 })).toBe('pˈɔxtɐ');

    // Sudeste Mineiro: harmonia vocálica pretônica (pedido -> piˈʤidʊ) e coda /R/ glotal [h]
    expect(wordToPtBrIpa('pedido', { accentId: 'sudeste_mg', intensity: 75 })).toBe('piʤˈidʊ');
    expect(wordToPtBrIpa('porta', { accentId: 'sudeste_mg', intensity: 75 })).toBe('pˈɔhtɐ');

    // Sul Gaúcho / Paranaense: vogal final -e firme [e] e bloqueio de epêntese pós-tônica
    expect(wordToPtBrIpa('noite', { accentId: 'sul_gaucho', intensity: 75 })).toBe('nˈojte');
    expect(wordToPtBrIpa('técnico', { accentId: 'sul_gaucho', intensity: 75 })).toBe('tˈɛknikʊ');
    expect(wordToPtBrIpa('técnico', { accentId: 'nacional', intensity: 75 })).toBe('tˈɛkinikʊ');

    // Norte Amazônico: pretônica fechada + chiado suave [ʃ] + coda /R/ glotal [h]
    expect(wordToPtBrIpa('cursos', { accentId: 'norte_manaus', intensity: 75 })).toBe('kˈuhsʊʃ');
  });

  it('aplica sandhi externo entre palavras e gera exclusivamente tokens válidos do Kokoro-82M nos 10 sotaques', () => {
    // Sandhi prevocálico (-s + vogal -> z) e liaison de infinitivo (-r + vogal -> ɾ)
    const rjConnected = textToKokoroPtBrIpa('os horários abertos para fazer inscrição', {
      accentId: 'sudeste_rj',
      intensity: 80,
    });
    expect(rjConnected).toContain('ʊz oɾˈaɾiʊz abˈɛxtʊʃ');
    expect(rjConnected).toContain('fazˈeɾ ĩʃkɾisˈɐ̃w̃');

    for (const spec of Object.values(BRAZILIAN_ACCENT_SPECS)) {
      const preview = previewRegionalPhonetics(spec.showcaseText, {
        accentId: spec.id,
        intensity: 80,
      });
      expect(preview.ipa.length).toBeGreaterThan(25);
      for (const ch of preview.ipa) {
        expect(KOKORO_ALLOWED_CHARS.has(ch)).toBe(true);
      }
    }
  });
});
