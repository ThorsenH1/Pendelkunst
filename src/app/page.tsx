'use client';

import { useState, useRef, useCallback, useEffect, Component, ReactNode } from 'react';
import PaintCanvas from '@/components/PaintCanvas';
import ControlPanel from '@/components/ControlPanel';
import ExportDialog from '@/components/ExportDialog';
import GalleryPanel from '@/components/GalleryPanel';
import HelpDialog from '@/components/HelpDialog';
import { SimulationSettings, SimulationState, PaintPoint } from '@/lib/types';
import { createDefaultSettings, randomSettings, newSeed } from '@/lib/presets';
import { savePainting } from '@/lib/gallery';
import { readShareFromLocation, buildShareUrl } from '@/lib/share';

// Error boundary — a runtime error should never leave a blank white screen.
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    // eslint-disable-next-line no-console
    console.error('Pendelkunst:', error);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="h-[100dvh] flex flex-col items-center justify-center gap-4 bg-gray-950 text-center p-6">
          <p className="text-2xl">🎨</p>
          <p className="text-gray-300">Beklager — noe gikk galt.</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
          >
            Last siden på nytt
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function HomeInner() {
  const [settings, setSettings] = useState<SimulationSettings>(createDefaultSettings);
  const [simState, setSimState] = useState<SimulationState>('idle');
  const [showExport, setShowExport] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showPanel, setShowPanel] = useState(false);
  const starting = useRef(false);
  const initialized = useRef(false);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 980px)');
    const adapt = () => setShowPanel(desktop.matches);
    adapt();
    desktop.addEventListener('change', adapt);
    return () => desktop.removeEventListener('change', adapt);
  }, []);
  const [saveMsg, setSaveMsg] = useState('');
  const [toast, setToast] = useState('');
  const [loadImage, setLoadImage] = useState<Blob | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const pointsRef = useRef<PaintPoint[]>([]);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const undoStack = useRef<Array<{ image: Blob; pointCount: number }>>([]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSimState = useCallback((s: SimulationState) => setSimState(s), []);
  const handleSettings = useCallback((s: SimulationSettings) => setSettings(s), []);
  const handleImageLoaded = useCallback(() => setLoadImage(null), []);

  const showToast = useCallback((msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(''), 3000);
  }, []);

  // On mount: load a shared setup from the URL fragment if present, otherwise roll
  // a fresh seed. (Runs after mount, not in the initializer — SSR/hydration must match.)
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const shared = readShareFromLocation();
    if (shared) {
      setSettings(shared);
      showToast('Delt oppsett er klart');
      // Strip the fragment so later edits aren't confused with the old link.
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } else {
      setSettings((s) => ({ ...s, seed: newSeed() }));
    }
  }, [showToast]);

  // Share a link that reproduces the current setup (settings + seed) exactly.
  // On mobile the native share sheet is the natural gesture; desktop copies.
  const handleShare = useCallback(async () => {
    const url = buildShareUrl(settings);
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isMobile && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Pendelkunst',
          text: 'Gjenskap pendelmaleriet mitt — alle innstillinger og frøet ligger i lenken.',
          url,
        });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return; // user closed the sheet
        // Share failed for another reason — fall through to clipboard.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('Delingslenke kopiert! 🔗');
    } catch {
      // Clipboard can be blocked (permissions / non-secure context) — show it instead.
      window.prompt('Kopier delingslenken:', url);
    }
  }, [settings, showToast]);

  const handleSave = useCallback(async () => {
    const canvas = offscreenRef.current;
    if (!canvas || loadImage) return;
    setSaveMsg('Lagrer...');
    try {
      await savePainting(canvas, pointsRef.current, settings);
      setSaveMsg('Lagret!');
      setTimeout(() => setSaveMsg(''), 2000);
    } catch {
      setSaveMsg('Feil ved lagring');
      setTimeout(() => setSaveMsg(''), 2000);
    }
  }, [settings, loadImage]);

  // Snapshot the canvas before a new layer so it can be undone.
  const snapshotLayer = useCallback(async () => {
    const c = offscreenRef.current;
    if (!c) return;
    try {
      const blob = await new Promise<Blob | null>((res) => c.toBlob((b) => res(b), 'image/png'));
      if (blob) {
        undoStack.current.push({ image: blob, pointCount: pointsRef.current.length });
        if (undoStack.current.length > 10) undoStack.current.shift();
        setCanUndo(true);
      }
    } catch { /* snapshotting is best-effort */ }
  }, []);

  // Start a fresh run or a new layer (snapshots first so it is undoable).
  const handleStartLayer = useCallback(async () => {
    if (starting.current || loadImage) return;
    starting.current = true;
    await snapshotLayer();
    starting.current = false;
    setSimState('running');
  }, [snapshotLayer, loadImage]);

  const handleUndo = useCallback(() => {
    if (loadImage || starting.current) return;
    const snap = undoStack.current.pop();
    setCanUndo(undoStack.current.length > 0);
    if (!snap) return;
    pointsRef.current = pointsRef.current.slice(0, snap.pointCount);
    if (snap.pointCount > 0) {
      setLoadImage(snap.image);
      setSimState('done');
    } else {
      setSimState('idle');
    }
  }, [loadImage]);

  const handleNewPainting = useCallback(() => {
    setLoadImage(null);
    undoStack.current = [];
    setCanUndo(false);
    setSimState('idle');
  }, []);

  const handleRandomize = useCallback(() => {
    setLoadImage(null);
    undoStack.current = [];
    setCanUndo(false);
    setSimState('idle');
    setSettings(randomSettings());
  }, []);

  const handleLoadFromGallery = useCallback((image: Blob, points: PaintPoint[], savedSettings: SimulationSettings) => {
    undoStack.current = [];
    setCanUndo(false);
    setLoadImage(image);
    pointsRef.current = points;
    // Older saved paintings predate newer settings fields — fill them from defaults.
    setSettings({ ...createDefaultSettings(), ...savedSettings, paint: { wetBlend: false, ...savedSettings.paint } });
    setSimState('done');
    setShowGallery(false);
  }, []);

  // ── Keyboard shortcuts ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.matches('input,textarea,select') || target.isContentEditable)) return;
      if (e.key === ' ' && target?.closest('button,summary')) return;
      if (e.repeat || e.altKey) return;
      if (showExport || showGallery || showHelp) return;

      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
        if (canUndo && simState !== 'running') { e.preventDefault(); handleUndo(); }
        return;
      }
      if (e.metaKey || e.ctrlKey) return;
      if (document.fullscreenElement && ['g', 'e', '?'].includes(e.key.toLowerCase())) {
        void document.exitFullscreen();
      }
      switch (e.key) {
        case 'Escape': if (window.innerWidth < 980) setShowPanel(false); break;
        case ' ':
          e.preventDefault();
          if (simState === 'idle' || simState === 'done') handleStartLayer();
          else if (simState === 'running') setSimState('paused');
          else if (simState === 'paused') setSimState('running');
          break;
        case 'e': case 'E':
          if (simState === 'paused' || simState === 'done') setShowExport(true);
          break;
        case 's': case 'S':
          if (simState === 'paused' || simState === 'done') handleSave();
          break;
        case 'g': case 'G': setShowGallery(true); break;
        case 'r': case 'R':
          if (simState === 'idle' || simState === 'done') handleRandomize();
          break;
        case 'n': case 'N': handleNewPainting(); break;
        case '?': setShowHelp(true); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [simState, showExport, showGallery, showHelp, canUndo, handleStartLayer, handleSave, handleRandomize, handleNewPainting, handleUndo]);

  return (
    <main className="workshop">
      <PaintCanvas settings={settings} onSettingsChange={handleSettings} simState={simState}
        onSimStateChange={handleSimState} pointsRef={pointsRef} offscreenCanvasRef={offscreenRef}
        loadImage={loadImage} onImageLoaded={handleImageLoaded} onStartLayer={handleStartLayer}
        panelOpen={showPanel} onOpenPanel={() => setShowPanel(true)} onExport={() => setShowExport(true)} />

      {showPanel && <div className="panel-backdrop" onClick={() => setShowPanel(false)} />}
      <aside className="setup" hidden={!showPanel} aria-label="Oppsett">
        <ControlPanel settings={settings} onSettingsChange={handleSettings} simState={simState}
          onClose={() => setShowPanel(false)} onExport={() => setShowExport(true)}
          onSave={handleSave} onShowGallery={() => setShowGallery(true)} onRandomize={handleRandomize}
          onNewPainting={handleNewPainting} onUndo={handleUndo} onShowHelp={() => setShowHelp(true)}
          onShare={handleShare} canUndo={canUndo} saveMsg={saveMsg} />
      </aside>
      {toast && <div className="toast" role="status">{toast}</div>}

      {/* Export */}
      {showExport && <ExportDialog pointsRef={pointsRef} settings={settings} onClose={() => setShowExport(false)} />}

      {/* Gallery */}
      {showGallery && <GalleryPanel onClose={() => setShowGallery(false)} onLoad={handleLoadFromGallery} />}

      {/* How-to guide */}
      {showHelp && <HelpDialog onClose={() => setShowHelp(false)} />}
    </main>
  );
}

export default function Home() {
  return (
    <ErrorBoundary>
      <HomeInner />
    </ErrorBoundary>
  );
}
