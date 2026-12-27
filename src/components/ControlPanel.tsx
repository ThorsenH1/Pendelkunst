'use client';

import { useState, type ReactNode } from 'react';
import {
  ArrowDownToLine, Bookmark, Check, ChevronDown, CircleHelp, Dice5, Download,
  FilePlus2, Images, Link2, Pipette, RotateCcw, RotateCw, Shuffle, Undo2, X,
} from 'lucide-react';
import type { HoleConfig, SimulationSettings, SimulationState } from '@/lib/types';
import { presets, createDefaultSettings, newSeed } from '@/lib/presets';
import { launchInfo, outlet, releaseFromPaper, VOLUME } from '@/lib/physics';
import styles from './ControlPanel.module.css';

interface Props {
  settings: SimulationSettings;
  onSettingsChange: (s: SimulationSettings) => void;
  simState: SimulationState;
  onClose: () => void;
  onExport: () => void;
  onSave: () => void;
  onShowGallery: () => void;
  onRandomize: () => void;
  onNewPainting: () => void;
  onUndo: () => void;
  onShowHelp: () => void;
  onShare: () => void;
  canUndo: boolean;
  saveMsg?: string;
}

const pigments = [
  ['Kullsvart', '#202327'],
  ['Koboltblå', '#173ec1'],
  ['Ftalogrønn', '#008579'],
  ['Oker', '#f4ae32'],
  ['Vermilion', '#e74529'],
  ['Karmin', '#ba2154'],
  ['Fiolett', '#7644b9'],
] as const;

const throws = [
  ['drop', 'Slipp', 'Slipp uten fart', ArrowDownToLine],
  ['throw-ccw', 'Kast', 'Kast mot klokka', RotateCcw],
  ['throw-cw', 'Kast', 'Kast med klokka', RotateCw],
] as const;

const brushNames = {
  bucket: 'Bøtte', 'fine-brush': 'Fin pensel', 'flat-brush': 'Flat pensel',
  marker: 'Tusj', 'drip-stick': 'Dryppepinne', squeeze: 'Klemflaske', spray: 'Spray',
};
const motionNames = {
  still: 'I ro', circular: 'Sirkel', 'linear-x': 'Sideveis', 'linear-y': 'Frem og tilbake', figure8: 'Åttetall',
};
const symmetryNames = {
  none: 'Ingen', 'mirror-x': 'Speil vannrett', 'mirror-y': 'Speil loddrett',
  'mirror-both': 'Speil begge veier', rotational: 'Rotasjon',
};

const decimal = (n: number, digits = 2) => n.toFixed(digits).replace('.', ',');
const percent = (n: number) => Math.round(n * 100) + ' %';

function Slider({ label, value, min, max, step, onChange, readout, disabled }: {
  label: string; value: number; min: number; max: number; step: number;
  onChange: (v: number) => void; readout: string; disabled?: boolean;
}) {
  const progress = Math.min(100, Math.max(0, (value - min) / (max - min) * 100)) + '%';
  return (
    <label className={styles.slider}>
      <span className={styles.row}>{label}<span className={styles.value}>{readout}</span></span>
      <input type="range" aria-label={label} aria-valuetext={readout} value={value}
        min={min} max={max} step={step} disabled={disabled}
        style={{ backgroundImage: `linear-gradient(to right, var(--accent) ${progress}, var(--track) ${progress})` }}
        onChange={(e) => onChange(e.currentTarget.valueAsNumber)} />
    </label>
  );
}

function Choice<T extends string>({ label, options, value, onChange, disabled }: {
  label: string; options: Record<T, string>; value: T; onChange: (value: T) => void; disabled?: boolean;
}) {
  return (
    <label className={styles.row}>
      {label}
      <span className={styles.choice}>
        <select value={value} onChange={(e) => onChange(e.currentTarget.value as T)} disabled={disabled}>
          {Object.entries<string>(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
        <ChevronDown aria-hidden size={14} />
      </span>
    </label>
  );
}

function Toggle({ label, checked, onChange, disabled }: {
  label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean;
}) {
  return (
    <label className={styles.row}>
      {label}
      <input className={styles.toggle} type="checkbox" checked={checked}
        disabled={disabled} onChange={(e) => onChange(e.currentTarget.checked)} />
    </label>
  );
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className={styles.fold}>
      <summary>{title}<ChevronDown aria-hidden size={17} /></summary>
      <div className={styles.fields}>{children}</div>
    </details>
  );
}

export default function ControlPanel({
  settings, onSettingsChange, simState, onClose, onExport, onSave, onShowGallery,
  onRandomize, onNewPainting, onUndo, onShowHelp, onShare, canUndo, saveMsg,
}: Props) {
  const { paint, pendulum, canvasMotion, symmetry, dropPosition } = settings;
  const canEdit = simState === 'idle' || simState === 'done';
  const canSave = simState === 'paused' || simState === 'done';
  const [holeIndex, setHoleIndex] = useState(0);
  const index = Math.min(holeIndex, paint.holes.length - 1);
  const hole = paint.holes[index];
  const color = hole.color.toLowerCase();
  const custom = !pigments.some(([, hex]) => hex === color);
  const launch = launchInfo(settings);
  // A short string can reach its angular limit well before the paper edge.
  // Use the same bounds as the solver so dragging still moves the bucket.
  const fullReach = launchInfo({ ...settings, dropPosition: { x: 1.1, y: 0 } });
  const maxDistance = releaseFromPaper(fullReach.radius, 0).x;
  const slowThrow = launchInfo({ ...settings, throwSpeed: 0.1 }).speed;
  const maxThrow = slowThrow ? launchInfo({ ...settings, throwSpeed: 1.6 }).speed / (10 * slowThrow) : 1.6;

  function update(partial: Partial<SimulationSettings>) {
    onSettingsChange({ ...settings, ...partial });
  }

  function updatePaint(changes: Partial<SimulationSettings['paint']>) {
    update({ paint: { ...paint, ...changes } });
  }

  function updateHole(changes: Partial<HoleConfig>) {
    updatePaint({ holes: paint.holes.map((h, i) => i === index ? { ...h, ...changes } : h) });
  }

  function setHoleCount(count: number) {
    const holes = Array.from({ length: count }, (_, i) => {
      const angle = 2 * Math.PI * i / count;
      const r = count > 1 ? 0.025 : 0;
      const current = paint.holes[i] ?? { color: pigments[(i + 1) % pigments.length][1], thickness: 1 };
      return { ...current, offsetX: Math.cos(angle) * r, offsetY: Math.sin(angle) * r };
    });
    setHoleIndex(Math.min(index, count - 1));
    updatePaint({ holes });
  }

  function applyPreset(i: number) {
    setHoleIndex(0);
    onSettingsChange({
      ...createDefaultSettings(), ...presets[i].settings,
      speed: settings.speed, showRig: settings.showRig,
      // Keep the same sheet under all layers, including in the exported image.
      ...(simState === 'done' && { backgroundColor: settings.backgroundColor, paperTexture: settings.paperTexture }),
    });
  }

  return (
    <div className={styles.panel}>
      <header className={styles.header}>
        <h2>Oppsett</h2>
        <button className={styles.surprise} onClick={() => { setHoleIndex(0); onRandomize(); }}
          disabled={!canEdit} title="Overrask meg (R)">
          <Shuffle aria-hidden size={15} />Overrask meg
        </button>
        <button className={styles.icon} onClick={onClose} aria-label="Lukk oppsett">
          <X aria-hidden size={19} />
        </button>
      </header>

      <div className={styles.scroll}>
        <section className={styles.section}>
          <h3>Motiv</h3>
          <div className={styles.motifs}>
            {presets.map((p, i) => {
              const s = p.settings;
              const matches = s.pendulum?.stringLength === pendulum.stringLength
                && s.pendulum.frequencyRatio === pendulum.frequencyRatio
                && s.pendulum.damping === pendulum.damping
                && s.dropPosition?.x === dropPosition.x && s.dropPosition.y === dropPosition.y
                && s.throwMode === settings.throwMode && s.throwSpeed === settings.throwSpeed;
              return (
                <button key={p.name} disabled={!canEdit} title={p.description}
                  aria-pressed={matches} onClick={() => applyPreset(i)}>
                  <span className={styles.print}>
                    {p.thumbnail && <img src={p.thumbnail} alt="" width={240} height={240} />}
                    {matches && <Check aria-hidden size={15} strokeWidth={3} />}
                  </span>
                  {p.name}
                </button>
              );
            })}
          </div>
        </section>

        <section className={styles.section}>
          <div className={styles.row}>
            <h3>Maling</h3>
            <span className={styles.choice}>
              <select aria-label="Antall hull" value={paint.holes.length} disabled={!canEdit}
                onChange={(e) => setHoleCount(Number(e.currentTarget.value))}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n} hull</option>)}
              </select>
              <ChevronDown aria-hidden size={14} />
            </span>
          </div>
          {paint.holes.length > 1 && (
            <div className={styles.holes} role="group" aria-label="Velg hull for å endre maling">
              {paint.holes.map((h, i) => (
                <button key={i} aria-label={`Hull ${i + 1}`} aria-pressed={index === i} onClick={() => setHoleIndex(i)}>
                  <span style={{ backgroundColor: h.color }} />{i + 1}
                </button>
              ))}
            </div>
          )}
          <div className={styles.palette} role="group" aria-label={`Maling i hull ${index + 1}`}>
            {pigments.map(([name, hex]) => (
              <button key={hex} style={{ backgroundColor: hex }} aria-label={name}
                aria-pressed={color === hex} title={name} onClick={() => updateHole({ color: hex })}>
                {color === hex && <Check aria-hidden size={15} strokeWidth={3} color={name === 'Oker' ? '#182329' : '#fff'} />}
              </button>
            ))}
            <label className={styles.custom} title="Velg egen farge"
              style={{ borderColor: custom ? color : undefined }}>
              <Pipette aria-hidden size={15} />
              <input type="color" value={color} aria-label={`Farge for hull ${index + 1}`}
                onChange={(e) => updateHole({ color: e.currentTarget.value })} />
            </label>
          </div>
        </section>

        <section className={styles.section}>
          <h3>Pendel</h3>
          <div className={styles.direction} role="group" aria-label="Slipp eller kast">
            {throws.map(([mode, label, name, Icon]) => (
              <button key={mode} aria-label={name} title={name} aria-pressed={settings.throwMode === mode}
                disabled={!canEdit} onClick={() => update({ throwMode: mode })}>
                <Icon aria-hidden size={16} />{label}
              </button>
            ))}
          </div>
          {settings.throwMode !== 'drop' && (
            <Slider label="Kastfart" value={settings.throwSpeed} min={0.1} max={maxThrow} step={0.01}
              readout={decimal(launch.speed) + ' m/s'} disabled={!canEdit || !launch.radius}
              onChange={(throwSpeed) => update({ throwSpeed })} />
          )}
          <Slider label="Snorlengde" value={pendulum.stringLength} min={0.3} max={3} step={0.05}
            readout={decimal(pendulum.stringLength) + ' m'} disabled={!canEdit}
            onChange={(stringLength) => update({ pendulum: { ...pendulum, stringLength } })} />
          <Slider label="Utslag" value={Math.hypot(dropPosition.x, dropPosition.y)} min={0} max={maxDistance} step={0.01}
            readout={Math.round(launch.radius * 100) + ' cm · ' + Math.round(launch.angle) + '°'}
            disabled={!canEdit}
            onChange={(r) => {
              const a = Math.atan2(dropPosition.y, dropPosition.x);
              update({ dropPosition: { x: Math.cos(a) * r, y: Math.sin(a) * r } });
            }} />
        </section>

        <Fold title="Maling og strøk">
          <Choice label="Verktøy" value={paint.brushType} options={brushNames} disabled={!canEdit}
            onChange={(brushType) => updatePaint({ brushType })} />
          <Slider label={paint.holes.length === 1 ? 'Hulldiameter' : 'Tykkelse for alle hull'}
            value={paint.baseThickness} min={0.5} max={8} step={0.1}
            readout={paint.holes.length === 1 ? decimal(outlet(hole, paint.baseThickness).radius * 2000, 1) + ' mm'
              : decimal(paint.baseThickness, 1)}
            onChange={(baseThickness) => updatePaint({ baseThickness })} />
          <Slider label={paint.holes.length === 1 ? 'Finjustering' : `Diameter i hull ${index + 1}`}
            value={hole.thickness} min={0.3} max={2} step={0.05}
            readout={paint.holes.length === 1 ? decimal(hole.thickness) + '×'
              : decimal(outlet(hole, paint.baseThickness).radius * 2000, 1) + ' mm'}
            onChange={(thickness) => updateHole({ thickness })} />
          <Slider label="Mengde maling" value={paint.bucketCapacity} min={10} max={100} step={5}
            readout={decimal(VOLUME * 1000 * paint.bucketCapacity / 100) + ' l'} disabled={!canEdit}
            onChange={(bucketCapacity) => updatePaint({ bucketCapacity })} />
          <Slider label="Fargestyrke" value={paint.opacity} min={0.1} max={1} step={0.05}
            readout={percent(paint.opacity)} onChange={(opacity) => updatePaint({ opacity })} />
          <Slider label="Viskositet" value={paint.viscosity} min={0} max={1} step={0.05}
            readout={paint.viscosity < 0.25 ? 'Vann' : paint.viscosity < 0.5 ? 'Akryl' : paint.viscosity < 0.75 ? 'Olje' : 'Honning'}
            onChange={(viscosity) => updatePaint({ viscosity })} />
          <Toggle label="Malingssprut" checked={paint.splashEnabled}
            onChange={(splashEnabled) => updatePaint({ splashEnabled })} />
          {paint.splashEnabled && (
            <Slider label="Sprutintensitet" value={paint.splashIntensity} min={0.1} max={1} step={0.05}
              readout={percent(paint.splashIntensity)} onChange={(splashIntensity) => updatePaint({ splashIntensity })} />
          )}
          <Toggle label="Bland vått i vått" checked={!!paint.wetBlend} disabled={!canEdit}
            onChange={(wetBlend) => updatePaint({ wetBlend })} />
          <Toggle label="Skygge langs strøkene" checked={!!settings.paintShadow} disabled={!canEdit}
            onChange={(paintShadow) => update({ paintShadow })} />
        </Fold>

        <Fold title="Oppheng og demping">
          <Toggle label="Vis bøtte og snor" checked={settings.showRig !== false}
            onChange={(showRig) => update({ showRig })} />
          <Slider label="Demping" value={pendulum.damping} min={0.0005} max={0.05} step={0.0005}
            readout={decimal(pendulum.damping, 4) + ' s⁻¹'} disabled={!canEdit}
            onChange={(damping) => update({ pendulum: { ...pendulum, damping } })} />
          <Slider label="Frekvensforhold" value={pendulum.frequencyRatio} min={0.5} max={2} step={0.001}
            readout={decimal(pendulum.frequencyRatio, 3)} disabled={!canEdit}
            onChange={(frequencyRatio) => update({ pendulum: { ...pendulum, frequencyRatio } })} />
          <p>Snorlengden måles fra festet til bøttas tyngdepunkt. Frekvensforhold 1,000 gir fri pendelbevegelse. Andre verdier legger til en sidekraft som etterligner et Y-oppheng.</p>
        </Fold>

        <Fold title="Papir og symmetri">
          <label className={styles.row}>
            Papirfarge
            <input type="color" value={settings.backgroundColor} disabled={simState !== 'idle'}
              onChange={(e) => update({ backgroundColor: e.currentTarget.value })} />
          </label>
          <Slider label="Papirtekstur" value={settings.paperTexture ?? 0} min={0} max={1} step={0.05}
            readout={percent(settings.paperTexture ?? 0)} disabled={simState !== 'idle'}
            onChange={(paperTexture) => update({ paperTexture })} />
          <Choice label="Bevegelse" value={canvasMotion.mode} options={motionNames} disabled={!canEdit}
            onChange={(mode) => update({ canvasMotion: { ...canvasMotion, mode } })} />
          {canvasMotion.mode !== 'still' && (
            <>
              <Slider label="Fart" value={canvasMotion.speed} min={0.1} max={5} step={0.1}
                readout={decimal(canvasMotion.speed, 1) + '×'} disabled={!canEdit}
                onChange={(speed) => update({ canvasMotion: { ...canvasMotion, speed } })} />
              <Slider label="Utslag på arket" value={canvasMotion.amplitude} min={0.05} max={1} step={0.05}
                readout={percent(canvasMotion.amplitude)} disabled={!canEdit}
                onChange={(amplitude) => update({ canvasMotion: { ...canvasMotion, amplitude } })} />
              <Slider label="Demping" value={canvasMotion.damping} min={0} max={0.02} step={0.001}
                readout={decimal(canvasMotion.damping, 3) + ' s⁻¹'} disabled={!canEdit}
                onChange={(damping) => update({ canvasMotion: { ...canvasMotion, damping } })} />
            </>
          )}
          <Choice label="Symmetri" value={symmetry.mode} options={symmetryNames} disabled={!canEdit}
            onChange={(mode) => update({ symmetry: { ...symmetry, mode } })} />
          {symmetry.mode === 'rotational' && (
            <Slider label="Antall akser" value={symmetry.rotationalOrder} min={2} max={12} step={1}
              readout={String(symmetry.rotationalOrder)} disabled={!canEdit}
              onChange={(rotationalOrder) => update({ symmetry: { ...symmetry, rotationalOrder } })} />
          )}
        </Fold>

        <Fold title="Frø og snarveier">
          <div className={styles.seed}>
            <label>Frø
              <input type="number" min={1} max={999999} value={settings.seed ?? 1}
                disabled={!canEdit}
                onChange={(e) => update({ seed: Math.max(1, Math.min(999999, Math.round(e.currentTarget.valueAsNumber || 1))) })} />
            </label>
            <button className={styles.icon} aria-label="Nytt tilfeldig frø" title="Nytt tilfeldig frø"
              disabled={!canEdit} onClick={() => update({ seed: newSeed() })}>
              <Dice5 aria-hidden size={18} />
            </button>
          </div>
          <p>Frøet styrer små variasjoner i malingen. Når du deler oppsettet, følger frøet med.</p>
          <p>Mellomrom starter og pauser. R gir et tilfeldig motiv, N gir nytt ark og Ctrl/⌘ + Z angrer siste lag.
            S lagrer, E eksporterer og G åpner galleriet.</p>
        </Fold>
      </div>

      <footer className={styles.footer}>
        {saveMsg && <p role="status">{saveMsg}</p>}
        {simState !== 'idle' && (
          <div className={styles.actions}>
            <button className={styles.icon} title="Nytt maleri (N)" aria-label="Nytt maleri" onClick={onNewPainting}>
              <FilePlus2 aria-hidden size={18} />
            </button>
            <button className={styles.icon} title="Angre siste lag" aria-label="Angre siste lag" onClick={onUndo}
              disabled={!canUndo || !canSave}><Undo2 aria-hidden size={18} /></button>
            <button onClick={onSave} disabled={!canSave} title="Lagre maleri (S)"><Bookmark aria-hidden size={16} />Lagre</button>
            <button className={styles.export} onClick={onExport} disabled={!canSave} title="Eksporter maleri (E)">
              <Download aria-hidden size={16} />Eksporter
            </button>
          </div>
        )}
        <div className={styles.links}>
          <button onClick={onShowGallery} title="Galleri (G)"><Images aria-hidden size={16} />Galleri</button>
          <button onClick={onShare} title="Del eller kopier lenke"><Link2 aria-hidden size={16} />Del oppsett</button>
          <button onClick={onShowHelp} title="Slik gjør du det hjemme (?)"><CircleHelp aria-hidden size={16} />Hjelp</button>
        </div>
      </footer>
    </div>
  );
}
