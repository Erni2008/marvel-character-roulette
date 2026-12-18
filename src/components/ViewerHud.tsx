import { useEffect, useState } from 'react';
import { gpuInfo, inObs, reportDiag, setViewerLowQuality, viewerLowQuality } from '../app/obs';
import { audioRunning, startAudioNow } from '../fx/sound';

const diag = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fps');
const gpu = typeof document !== 'undefined' ? gpuInfo() : { name: '', software: false };
/** what this browser is: OBS on Windows embeds its own Chromium, older OBS versions an old one */
const engine = (() => {
  if (typeof navigator === 'undefined') return { chrome: 0, modern: true, os: '' };
  const chrome = +(/Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0);
  const supports = (q: string) => typeof CSS !== 'undefined' && CSS.supports(q);
  const modern = supports('color: color-mix(in srgb, red, blue)') && supports('height: 1svh') && supports('width: 1cqw') && supports('selector(:has(a))');
  const os = /Windows/.test(navigator.userAgent) ? 'Windows' : /Mac OS X/.test(navigator.userAgent) ? 'macOS' : /Linux/.test(navigator.userAgent) ? 'Linux' : '';
  return { chrome, modern, os };
})();

/**
 * OBS mirror helpers: keeps the frame rate up (switches to the light graphics if this PC can't hold
 * ~60 fps), unlocks sound in a normal browser (OBS plays it without a click), and with `&fps=1`
 * shows a small performance readout. On the stand-by screen it shows the GPU in use.
 */
export default function ViewerHud({ standby, t }: { standby: boolean; t: (en: string, ru: string) => string }) {
  const [fps, setFps] = useState(0),
    [low, setLow] = useState(viewerLowQuality),
    [sound, setSound] = useState(audioRunning);
  useEffect(() => {
    // drawn by the CPU (OBS or Chrome without hardware acceleration): light graphics from the start
    if (gpu.software && !viewerLowQuality()) {
      setViewerLowQuality();
      setLow(true);
    }
    let raf = 0,
      frames = 0,
      from = performance.now(),
      slow = 0;
    const started = performance.now();
    const loop = (now: number) => {
      frames++;
      if (now - from >= 2000) {
        const f = (frames * 1000) / (now - from);
        setFps(Math.round(f));
        reportDiag({ fps: Math.round(f), gpu: gpu.name, software: gpu.software, lite: viewerLowQuality(), inObs, ...engine });
        // two slow windows in a row (after start-up settles): lighter graphics for the rest
        slow = f < 45 && now - started > 5000 ? slow + 1 : 0;
        if (slow >= 2 && !viewerLowQuality()) {
          setViewerLowQuality();
          setLow(true);
        }
        frames = 0;
        from = now;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const poll = setInterval(() => setSound(audioRunning()), 1000);
    // a browser keeps sound locked until the page is clicked: any click anywhere unlocks it
    const unlock = () => {
      startAudioNow();
      setTimeout(() => setSound(audioRunning()), 200);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(poll);
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
  }, []);
  return (
    <>
      {!inObs && !sound && (
        <button
          className="obs-sound"
          onClick={() => {
            startAudioNow();
            setTimeout(() => setSound(audioRunning()), 200);
          }}
        >
          🔊 {t('Click anywhere to turn the sound on', 'Кликни в любом месте, чтобы включить звук')}
        </button>
      )}
      {(diag || standby) && (
        <div className={`obs-diag ${gpu.software ? 'warn' : ''}`}>
          {fps ? `${fps} FPS · ` : ''}
          {gpu.name}
          {low ? ` · ${t('light graphics', 'облегчённая графика')}` : ''}
          {diag ? ` · ${innerWidth}×${innerHeight} @${devicePixelRatio}x` : ''}
          {gpu.software && (
            <b>
              {inObs
                ? t('OBS draws without the graphics card: Settings → Advanced → enable “Browser source hardware acceleration”, restart OBS.', 'OBS рисует без видеокарты: Настройки → Расширенные → включи «Аппаратное ускорение источника браузера» и перезапусти OBS.')
                : t('The browser draws without the graphics card: Chrome settings → System → enable “Use graphics acceleration”, restart Chrome.', 'Браузер рисует без видеокарты: настройки Chrome → Система → включи «Использовать графическое ускорение» и перезапусти Chrome.')}
            </b>
          )}
        </div>
      )}
    </>
  );
}
