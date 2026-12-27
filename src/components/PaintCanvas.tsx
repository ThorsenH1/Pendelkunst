'use client';

import { type MutableRefObject, type PointerEvent, useEffect, useRef, useState } from 'react';
import { ChevronDown, CircleStop, Focus, Layers3, Maximize, Minimize, Pause, Play, SlidersHorizontal, Square, Video } from 'lucide-react';
import type { SimulationSettings, SimulationState, PaintPoint } from '@/lib/types';
import { createPlayer } from '@/lib/player';
import type { View } from '@/lib/studio/scene';

interface Props {
  settings: SimulationSettings;
  onSettingsChange: (s: SimulationSettings) => void;
  simState: SimulationState;
  onSimStateChange: (state: SimulationState) => void;
  pointsRef: MutableRefObject<PaintPoint[]>;
  offscreenCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  loadImage: Blob | null;
  onImageLoaded: () => void;
  onStartLayer: () => void;
  panelOpen: boolean;
  onOpenPanel: () => void;
  onExport: () => void;
}

const cameras = [['studio', 'Studio'], ['close', 'Nærbilde'], ['above', 'Ovenfra']] as const;

export default function PaintCanvas({
  settings, onSettingsChange, simState, onSimStateChange, pointsRef, offscreenCanvasRef,
  loadImage, onImageLoaded, onStartLayer, panelOpen, onOpenPanel, onExport,
}: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const flat = useRef<HTMLCanvasElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const player = useRef<ReturnType<typeof createPlayer>>();
  const initial = useRef(settings);
  const drag = useRef<{ id: number; x: number; y: number }>();
  const recorder = useRef<MediaRecorder>();
  const [view, setView] = useState<View>('studio');
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [recording, setRecording] = useState(false);
  const [canRecord, setCanRecord] = useState(false);
  const [notice, setNotice] = useState('');
  const [spills, setSpills] = useState(false);
  const [full, setFull] = useState(false);
  const active = simState === 'running' || simState === 'paused';
  const running = simState === 'running';
  const finished = simState === 'done';
  const camera = webgl === false ? 'above' : view === 'close' && (finished || settings.showRig === false) ? 'studio' : view;

  useEffect(() => {
    const p = createPlayer(canvas.current!, flat.current!, initial.current, pointsRef, clock.current!,
      () => onSimStateChange('done'), setWebgl, setSpills);
    player.current = p;
    offscreenCanvasRef.current = p.sheet;
    setCanRecord(typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype);
    const fullscreenChanged = () => setFull(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', fullscreenChanged);
    return () => {
      document.removeEventListener('fullscreenchange', fullscreenChanged);
      if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
      player.current = undefined;
      offscreenCanvasRef.current = null;
      p.dispose();
    };
  }, [offscreenCanvasRef, onSimStateChange, pointsRef]);

  useEffect(() => {
    const el = stage.current;
    if (!el || !full || !running) return;
    let timer: number;
    const wake = () => {
      el.classList.remove('watching');
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!el.matches(':has(:focus-visible)')) el.classList.add('watching');
      }, 2200);
    };
    wake();
    el.addEventListener('pointermove', wake);
    el.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      el.classList.remove('watching');
      clearTimeout(timer);
      el.removeEventListener('pointermove', wake);
      el.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [full, running]);

  useEffect(() => {
    player.current?.update(settings, simState, camera, !!loadImage);
    if (!active && recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
  }, [settings, simState, camera, active, loadImage]);

  useEffect(() => {
    if (!loadImage) return;
    let current = true;
    player.current?.restore(loadImage)
      .catch(() => { if (current) setNotice('Kunne ikke åpne det lagrede bildet.'); })
      .finally(() => { if (current) onImageLoaded(); });
    return () => { current = false; };
  }, [loadImage, onImageLoaded]);

  function togglePlay() {
    if (active) onSimStateChange(running ? 'paused' : 'running');
    else onStartLayer();
  }

  function record() {
    if (recorder.current) {
      if (recorder.current.state !== 'inactive') recorder.current.stop();
      return;
    }
    let stream: MediaStream | undefined;
    try {
      stream = (webgl ? canvas : flat).current!.captureStream(60);
      const mimeType = ['video/webm;codecs=vp9','video/webm','video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), videoBitsPerSecond: 12_000_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        stream?.getTracks().forEach(t => t.stop());
        recorder.current = undefined;
        setRecording(false);
        if (!chunks.length) { setNotice('Opptaket ble tomt. Prøv igjen mens bøtta svinger.'); return; }
        const url = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'pendelkunst.' + (rec.mimeType.includes('mp4') ? 'mp4' : 'webm');
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      };
      rec.start(500);
      recorder.current = rec;
      setRecording(true);
      setNotice('');
      if (!running) togglePlay();
    } catch {
      stream?.getTracks().forEach(t => t.stop());
      setNotice('Denne nettleseren kunne ikke starte videoopptak.');
    }
  }

  async function fullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (stage.current?.requestFullscreen) {
      try { await stage.current.requestFullscreen(); } catch { setFull(!full); }
    } else setFull(!full);
  }

  function place(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const dropPosition = player.current?.place((e.clientX-rect.left)/rect.width, (e.clientY-rect.top)/rect.height);
    if (dropPosition) onSettingsChange({ ...settings, dropPosition });
  }

  const playLabel = running ? 'Pause' : active ? 'Fortsett' : finished ? 'Nytt lag' : 'Start maleriet';
  const recordLabel = recording ? 'Stopp opptak og last ned' : 'Ta opp video';
  return (
    <div className={'stage' + (full ? ' expanded' : '')} ref={stage} data-state={simState} data-camera={camera}>
      <canvas ref={flat} className="stage-canvas" aria-hidden hidden={webgl === true} />
      <canvas ref={canvas} className="stage-canvas main-view" style={{ opacity: webgl ? 1 : 0 }}
        aria-label="Pendelmaleri. Velg startpunkt på arket før du starter. Dra for å rotere kameraet underveis."
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          if (!active) place(e);
        }}
        onPointerMove={e => {
          const prev = drag.current;
          if (!prev || prev.id !== e.pointerId) return;
          if (!active) place(e);
          else if (camera !== 'above') player.current?.rotate(e.clientX-prev.x, e.clientY-prev.y);
          prev.x = e.clientX;
          prev.y = e.clientY;
        }}
        onLostPointerCapture={() => { drag.current = undefined; player.current?.releasePointer(); }}
      />
      <div className="stage-head">
        <h1 className="wordmark">
          <svg width="35" height="35" viewBox="0 0 36 36" aria-hidden>
            {[0, 36, 72, 108, 144].map(a => <ellipse key={a} cx="18" cy="18" rx="16" ry="7" stroke="currentColor" strokeWidth="1.35" fill="none" transform={`rotate(${a} 18 18)`} />)}
          </svg>
          Pendelkunst
        </h1>
        {webgl !== false && (
          <div className="camera-controls glass" role="group" aria-label="Kamera">
            {cameras.map(([id, title]) => (
              <button key={id} onClick={() => setView(id)} aria-pressed={camera === id}
                disabled={id === 'close' && (finished || settings.showRig === false)}>{title}</button>
            ))}
          </div>
        )}
        {!panelOpen && !full && (
          <button className="glass setup-button" onClick={onOpenPanel}><SlidersHorizontal size={16} />Oppsett</button>
        )}
      </div>
      <div className="stage-foot">
        <div className="caption">
          {notice ? <button onClick={() => setNotice('')}>{notice}</button> : (
            <>
              {webgl === false && <span>2D-visning · WebGL er utilgjengelig</span>}
              {simState === 'idle' && <span>{spills ? 'Noe maling havner utenfor arket. Prøv et mindre utslag.' : 'Forhåndsvisning · Trykk på arket for å velge startpunkt'}</span>}
              {active && <span>{!running ? 'På pause' : camera === 'above' ? 'Maler' : 'Dra for å rotere kameraet'}</span>}
              {finished && <span>Maleriet er ferdig</span>}
            </>
          )}
        </div>
        <div className="transport">
          <div className="readout" hidden={!active}><Focus size={16} /><span ref={clock} /></div>
          <div className="play-controls glass">
            <button className="primary" onClick={togglePlay} disabled={!!loadImage || webgl === null}>
              {running ? <Pause size={16} fill="currentColor" /> : finished ? <Layers3 size={18} /> : <Play size={16} fill="currentColor" />}
              {playLabel}
            </button>
            {active && <button className="tool-button" title="Avslutt laget" aria-label="Avslutt laget" onClick={() => onSimStateChange('done')}><Square size={16} fill="currentColor" /></button>}
            <label className="play-speed" title="Avspillingsfart">
              <select aria-label="Avspillingsfart" value={settings.speed} onChange={e => onSettingsChange({ ...settings, speed: Number(e.target.value) })}>
                {Array.from(new Set([0.25,0.5,1,2,5,10,settings.speed])).sort((a,b) => a-b).map(v => <option key={v} value={v}>{String(v).replace('.',',')}×</option>)}
              </select>
              <ChevronDown size={14} />
            </label>
            {canRecord && !finished && <button title={recordLabel} className="tool-button record" aria-label={recordLabel}
              disabled={webgl === null || !!loadImage} aria-pressed={recording} onClick={record}>
              {recording ? <CircleStop size={20} /> : <Video size={20} />}
            </button>}
            {finished && !full && <button onClick={onExport} className="quick-export">Eksporter</button>}
          </div>
          <button className="tool-button glass expand" aria-label={full ? 'Lukk fullskjerm' : 'Fullskjerm'} onClick={fullscreen}>
            {full ? <Minimize size={19} /> : <Maximize size={19} />}
          </button>
        </div>
      </div>
    </div>
  );
}
