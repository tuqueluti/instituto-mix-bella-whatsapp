import React, { useEffect, useMemo, useState } from 'react';
import { Volume2, Square, Sliders, MapPin, Sparkles, RotateCcw } from 'lucide-react';
import {
  BRAZILIAN_ACCENT_SPECS,
  DEFAULT_BELLA_VOICE_SETTINGS,
  MACRO_REGIONS_ORDER,
  type BellaAccentId,
  type BellaVoiceSettings,
  type MacroRegionBrazil,
} from '../voice/brazilian-accents.js';
import { previewRegionalPhonetics } from '../voice/ptbr-g2p.js';
import {
  getBellaEngineState,
  getBellaVoiceSettings,
  speakBellaNeural,
  stopBellaAudio,
  subscribeBellaEngine,
  updateBellaVoiceSettings,
  type NeuralEngineState,
} from './bella-voice-player.js';

interface BellaAccentStudioProps {
  blindVoiceSummary?: Array<Record<string, unknown>>;
}

export const BellaAccentStudio: React.FC<BellaAccentStudioProps> = ({ blindVoiceSummary = [] }) => {
  const [settings, setSettings] = useState<BellaVoiceSettings>(getBellaVoiceSettings());
  const [speaking, setSpeaking] = useState(false);
  const [engineState, setEngineState] = useState<NeuralEngineState>(getBellaEngineState());
  const [regionFilter, setRegionFilter] = useState<MacroRegionBrazil | 'Todas'>('Todas');
  const [customPhrase, setCustomPhrase] = useState(
    BRAZILIAN_ACCENT_SPECS[getBellaVoiceSettings().accentId].showcaseText,
  );

  useEffect(() => {
    return subscribeBellaEngine(
      (sp) => setSpeaking(sp),
      (st) => setEngineState(st),
      (next) => setSettings(next),
    );
  }, []);

  const activeSpec = BRAZILIAN_ACCENT_SPECS[settings.accentId] ?? BRAZILIAN_ACCENT_SPECS.nacional;

  const visibleSpecs = useMemo(() => {
    const all = Object.values(BRAZILIAN_ACCENT_SPECS);
    if (regionFilter === 'Todas') return all;
    return all.filter((s) => s.macroRegion === regionFilter);
  }, [regionFilter]);

  const phoneticPreview = useMemo(
    () =>
      previewRegionalPhonetics(customPhrase || activeSpec.showcaseText, {
        accentId: settings.accentId,
        intensity: settings.intensity,
      }),
    [customPhrase, activeSpec.showcaseText, settings.accentId, settings.intensity],
  );

  const selectAndAuditionAccent = (accentId: BellaAccentId) => {
    const spec = BRAZILIAN_ACCENT_SPECS[accentId];
    const updated = updateBellaVoiceSettings({
      accentId,
      autoFollowUnit: false,
    });
    setCustomPhrase(spec.showcaseText);
    speakBellaNeural(spec.showcaseText, updated).catch(() => undefined);
  };

  return (
    <div className="card">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 12,
          flexWrap: 'wrap',
          marginBottom: 12,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 15.5 }}>
              Estúdio Neural da Bella &amp; Ajustador de Sotaques Regionais do Brasil
            </h2>
            <span className="badge badge-ok">
              <Sparkles size={11} /> Earshot p_real 0.98 (pico 0.99 · z +5.76)
            </span>
            <span className="mono badge badge-neutral">{activeSpec.bcp47Lect}</span>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
            Síntese neural <span className="mono">Kokoro-82M v1.0</span> 100% sem API paga, com tensores{' '}
            <span className="mono">256-D</span> desacoplados (<span className="mono">128-D</span> timbre vocal +{' '}
            <span className="mono">128-D</span> prosódia), sandhi entre palavras e regras dialetais auditadas pela Foca
            Detetive (<span className="mono">orthography2ipa</span>, <span className="mono">ALiB</span> e{' '}
            <span className="mono">NURC/CORAA</span>).
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
              padding: '5px 10px',
              borderRadius: 999,
              cursor: 'pointer',
            }}
            title="Ajusta o sotaque automaticamente ao alternar entre unidades de Santa Catarina e Manaus"
          >
            <input
              type="checkbox"
              checked={settings.autoFollowUnit}
              onChange={(e) => updateBellaVoiceSettings({ autoFollowUnit: e.target.checked })}
            />
            <MapPin size={13} color="var(--brand-im)" /> Seguir sotaque da unidade
          </label>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              const reset = updateBellaVoiceSettings(DEFAULT_BELLA_VOICE_SETTINGS);
              setCustomPhrase(BRAZILIAN_ACCENT_SPECS[reset.accentId].showcaseText);
            }}
            title="Restaurar calibração padrão de estúdio"
          >
            <RotateCcw size={13} /> Padrão
          </button>
        </div>
      </div>

      {/* Macro-Region Filter Bar */}
      <div
        role="tablist"
        aria-label="Filtrar sotaques por macrorregião do Brasil"
        style={{
          display: 'flex',
          gap: 6,
          flexWrap: 'wrap',
          marginBottom: 12,
          paddingBottom: 10,
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        {(['Todas', ...MACRO_REGIONS_ORDER] as const).map((reg) => {
          const active = regionFilter === reg;
          return (
            <button
              key={reg}
              type="button"
              onClick={() => setRegionFilter(reg)}
              className="btn btn-sm"
              style={{
                background: active ? 'var(--brand-im)' : 'var(--bg-subtle)',
                color: active ? '#fff' : 'var(--text-primary)',
                borderColor: active ? 'var(--brand-im)' : 'var(--border-subtle)',
                borderRadius: 999,
              }}
            >
              {reg === 'Todas' ? 'Todas as Regiões (10)' : reg}
            </button>
          );
        })}
      </div>

      {/* Regional Accent Cards Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(245px, 1fr))',
          gap: 10,
          marginBottom: 16,
        }}
      >
        {visibleSpecs.map((spec) => {
          const isSelected = spec.id === settings.accentId;
          return (
            <div
              key={spec.id}
              style={{
                border: isSelected ? '2px solid var(--brand-im)' : '1px solid var(--border-subtle)',
                background: isSelected ? 'var(--brand-im-soft)' : 'var(--bg-surface)',
                borderRadius: 10,
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 8,
                transition: 'border-color 150ms ease, background-color 150ms ease',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span
                    className="badge"
                    style={{
                      background: isSelected ? 'var(--brand-im)' : 'var(--bg-muted)',
                      color: isSelected ? '#fff' : 'var(--text-primary)',
                      fontWeight: 600,
                    }}
                  >
                    {spec.shortBadge}
                  </span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {spec.bcp47Lect}
                  </span>
                </div>
                <div style={{ fontWeight: 600, fontSize: 13.5, marginTop: 6 }}>{spec.label}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 4 }}>{spec.citiesLabel}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.38 }}>{spec.summary}</div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 7 }}>
                  {spec.phoneticMarkers.map((m) => (
                    <span
                      key={m}
                      className="mono"
                      style={{
                        fontSize: 10.5,
                        padding: '2px 6px',
                        borderRadius: 4,
                        background: isSelected ? '#fff' : 'var(--bg-subtle)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      {m}
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                className={`btn btn-sm ${isSelected ? 'btn-primary' : ''}`}
                style={{ width: '100%', marginTop: 4 }}
                onClick={() => selectAndAuditionAccent(spec.id)}
              >
                <Volume2 size={13} /> {isSelected ? 'Ouvir Sotaque Ativo' : 'Ativar e Ouvir Sotaque'}
              </button>
            </div>
          );
        })}
      </div>

      {/* 4 Real-Time Neural & Phonological Sliders */}
      <div
        style={{
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 10,
          padding: 14,
          marginBottom: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
          <Sliders size={15} color="var(--brand-im)" />
          <strong style={{ fontSize: 13.5 }}>
            Calibração Fina de Sotaque, Timbre 128-D e Prosódia 128-D ({activeSpec.label})
          </strong>
        </div>

        <div
          className="tabular"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 14,
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Intensidade Regional</span>
              <strong>{settings.intensity}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.intensity}
              onChange={(e) => updateBellaVoiceSettings({ intensity: Number(e.target.value), autoFollowUnit: false })}
            />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              0% suave · 65% urbano natural · 100% coloquial marcado
            </span>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Calor Vocal (Timbre 128-D)</span>
              <strong>{settings.warmth}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.warmth}
              onChange={(e) => updateBellaVoiceSettings({ warmth: Number(e.target.value) })}
            />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Brilhante Studio HD &harr; Aveludada Warm Velvet
            </span>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Expressividade (Prosódia 128-D)</span>
              <strong>{settings.expressiveness}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.expressiveness}
              onChange={(e) => updateBellaVoiceSettings({ expressiveness: Number(e.target.value) })}
            />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Serena institucional &harr; Entonação vibrante
            </span>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Cadência / Ritmo</span>
              <strong>{settings.speed.toFixed(2)}x</strong>
            </div>
            <input
              type="range"
              min={85}
              max={115}
              value={Math.round(settings.speed * 100)}
              onChange={(e) => updateBellaVoiceSettings({ speed: Number(e.target.value) / 100 })}
            />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Base da região: {activeSpec.baseSpeed.toFixed(2)}x
            </span>
          </label>
        </div>
      </div>

      {/* Live Custom Audition & IPA Phonetic Inspector */}
      <div
        style={{
          border: '1px solid var(--border-subtle)',
          borderRadius: 10,
          padding: 12,
          marginBottom: blindVoiceSummary.length > 0 ? 14 : 0,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            marginBottom: 8,
          }}
        >
          <strong style={{ fontSize: 13 }}>
            Testador Livre de Frase &amp; Inspetor Fonético IPA ({activeSpec.shortBadge})
          </strong>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{engineState.detail}</span>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <input
            aria-label="Texto personalizado para testar a voz neural da Bella com sotaque regional"
            value={customPhrase}
            onChange={(e) => setCustomPhrase(e.target.value)}
            style={{
              flex: '1 1 360px',
              padding: '7px 10px',
              borderRadius: 6,
              border: '1px solid var(--border-strong)',
              fontSize: 13,
            }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => speakBellaNeural(customPhrase || activeSpec.showcaseText)}
          >
            <Volume2 size={14} /> Ouvir Voz Neural ({activeSpec.shortBadge})
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!speaking}
            onClick={() => stopBellaAudio()}
          >
            <Square size={13} /> Parar Áudio
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
          {phoneticPreview.wordPairs.map((wp) => (
            <span
              key={`${wp.word}-${wp.ipa}`}
              style={{
                fontSize: 11.5,
                padding: '2px 7px',
                borderRadius: 5,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <strong>{wp.word}</strong> <span className="mono">[{wp.ipa}]</span>
            </span>
          ))}
        </div>

        <div
          className="mono"
          style={{
            fontSize: 11.5,
            color: 'var(--text-secondary)',
            background: 'var(--bg-subtle)',
            padding: '7px 9px',
            borderRadius: 6,
            overflowX: 'auto',
          }}
        >
          IPA conectado (sandhi ativo): /{phoneticPreview.ipa}/
        </div>
      </div>

      {/* Bench Evaluation Summary */}
      {blindVoiceSummary.length > 0 && (
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {blindVoiceSummary.map((s) => (
            <div
              key={String(s.voiceId)}
              className="tabular"
              style={{
                border: '1px solid var(--border-subtle)',
                borderRadius: 8,
                padding: '10px 14px',
                minWidth: 250,
              }}
            >
              <strong>{String(s.voiceId)}</strong>
              <div style={{ fontSize: 12.5, marginTop: 4 }}>
                Amostra: {String(s.evaluationsCount)} avaliações [DEMO bancada] · Mediana Compreensão:{' '}
                <strong>{String(s.comprehensionMedian)}/5</strong> · Mediana Naturalidade:{' '}
                <strong>{String(s.naturalnessMedian)}/5</strong>
              </div>
              <div style={{ marginTop: 4 }}>
                <span className={`badge ${s.meetsPilotTarget4Plus ? 'badge-ok' : 'badge-warn'}`}>
                  {s.meetsPilotTarget4Plus ? 'Critério inicial >= 4 atingido' : 'Abaixo de 4'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
