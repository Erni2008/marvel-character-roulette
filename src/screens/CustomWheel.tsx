import { ArrowLeft, Check, Pencil, Plus, RotateCw, Shuffle, Sparkles, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion as m, useMotionValue } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, CSSProperties, FormEvent, KeyboardEvent } from 'react';
import { useGame } from '../app/Store';
import { Burst, MetallicButton, RouletteWheel } from '../components/Cinematic';
import {
  buildNameIndex,
  cleanEntryText,
  entryToCharacter,
  loadCustomWheel,
  matchCharacter,
  MAX_ENTRIES,
  MAX_ENTRY_LENGTH,
  MIN_SPIN_ENTRIES,
  newEntryId,
  parseBulk,
  saveCustomWheel,
} from '../domain/customWheel';
import type { CustomEntry, CustomWheelState } from '../domain/customWheel';
import { builtInCharacters, wheelIndexAtPointer, wheelStopAngle } from '../domain/game';
import { asset, identity, monogram } from '../domain/identity';
import { sfx } from '../fx/sound';
import { drawSliceTop, heroBitmapNow, preloadHeroes } from '../graphics/heroBitmaps';
import { wheelSpin } from '../hooks/useSelectionSequence';

const SPIN_MS = 8200;
const storage = typeof window !== 'undefined' ? window.localStorage : undefined;

function fairIndex(n: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % n;
}

/** "Своя рулетка": the streamer types any list and spins it on the same wheel as the game. */
export default function CustomWheel() {
  const { t, navigate, motion, settings, characters } = useGame();
  const [state, setState] = useState<CustomWheelState>(() => loadCustomWheel(storage, settings.language));
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [winnerIndex, setWinnerIndex] = useState(-1);
  const [result, setResult] = useState<CustomEntry | null>(null);
  const [rest, setRest] = useState(0);
  const rotation = useMotionValue(0);
  const input = useRef<HTMLInputElement>(null);
  const wheelWrap = useRef<HTMLDivElement>(null);
  const liveCanvas = useRef<HTMLCanvasElement>(null);
  const liveName = useRef<HTMLSpanElement>(null);
  const liveBox = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  useEffect(() => saveCustomWheel(storage, state), [state]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // Every hero the app knows (including ones disabled in the deck); new heroes match automatically.
  const nameIndex = useMemo(() => {
    const all = [...characters, ...builtInCharacters.filter((b) => !characters.some((c) => c.id === b.id))];
    return buildNameIndex(all);
  }, [characters]);
  const slots = useMemo(() => state.entries.map((e) => entryToCharacter(e, nameIndex)), [state.entries, nameIndex]);
  useEffect(() => {
    preloadHeroes(slots.filter((s) => s.imagePath).map((s) => asset(s.imagePath)));
  }, [slots]);

  const count = state.entries.length;
  const canSpin = count >= MIN_SPIN_ENTRIES && !spinning;
  const full = count >= MAX_ENTRIES;

  const patch = (next: Partial<CustomWheelState>) => setState((s) => ({ ...s, ...next }));
  const resetWheelResult = () => {
    setWinnerIndex(-1);
    setResult(null);
  };

  const addTexts = (texts: string[]) => {
    const room = MAX_ENTRIES - state.entries.length;
    const add = texts.slice(0, Math.max(0, room)).map((text) => ({ id: newEntryId(), text }));
    if (!add.length) return;
    resetWheelResult();
    patch({ entries: [...state.entries, ...add] });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = cleanEntryText(draft);
    if (!text) return;
    addTexts([text]);
    setDraft('');
    input.current?.focus();
  };
  // Pasting a list (several lines) adds every line as its own entry.
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!/[\n\r;]/.test(text)) return;
    e.preventDefault();
    addTexts(parseBulk(text));
    setDraft('');
  };
  const remove = (id: string) => {
    resetWheelResult();
    patch({ entries: state.entries.filter((e) => e.id !== id) });
  };
  const startEdit = (entry: CustomEntry) => {
    setEditing(entry.id);
    setEditText(entry.text);
  };
  const commitEdit = () => {
    if (!editing) return;
    const text = cleanEntryText(editText);
    resetWheelResult();
    patch({ entries: text ? state.entries.map((e) => (e.id === editing ? { ...e, text } : e)) : state.entries.filter((e) => e.id !== editing) });
    setEditing(null);
  };
  const editKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') commitEdit();
    if (e.key === 'Escape') {
      e.stopPropagation();
      setEditing(null);
    }
  };
  const shuffle = () => {
    const r = [...state.entries];
    for (let i = r.length - 1; i > 0; i--) {
      const j = fairIndex(i + 1);
      [r[i], r[j]] = [r[j], r[i]];
    }
    resetWheelResult();
    patch({ entries: r });
  };
  const clearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 2500);
      return;
    }
    setConfirmClear(false);
    resetWheelResult();
    patch({ entries: [] });
  };

  // Hub readout: what is under the pointer right now. Direct DOM writes, no re-render per tick.
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const showLive = useCallback((i: number) => {
    const c = slotsRef.current[i];
    if (!c) return;
    const cv = liveCanvas.current;
    if (cv) {
      const size = Math.round((cv.clientWidth || 240) * Math.min(2, window.devicePixelRatio || 1));
      if (cv.width !== size) cv.width = cv.height = size;
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, size, size);
        const bmp = c.imagePath ? heroBitmapNow(asset(c.imagePath)) : null;
        if (bmp) drawSliceTop(ctx, bmp, size * 0.04, size * 0.06, size * 0.92, size * 2.4);
      }
    }
    if (liveName.current) liveName.current.textContent = c.name;
    liveBox.current?.style.setProperty('--live', identity(c).glow);
    liveBox.current?.classList.toggle('has-art', !!c.imagePath);
  }, []);

  // Ratchet: a peg click and a pointer flick each time a slot boundary passes the pointer.
  useEffect(() => {
    let last = -1,
      lastSound = 0,
      lastV = rotation.get(),
      lastT = performance.now(),
      pointerEl: HTMLElement | null = null;
    return rotation.on('change', (v) => {
      const n = slotsRef.current.length;
      if (n < 1) return;
      const now = performance.now(),
        vel = Math.abs(v - lastV) / Math.max(1, now - lastT);
      lastV = v;
      lastT = now;
      const i = wheelIndexAtPointer(v, n);
      if (i === last) return;
      last = i;
      showLive(i);
      if (now - lastSound > (vel > 1 ? 55 : 28)) {
        lastSound = now;
        sfx.tick(Math.min(1, vel / 1.2));
      }
      pointerEl ??= wheelWrap.current?.querySelector<HTMLElement>('.wheel-pointer') ?? null;
      pointerEl?.animate(
        [{ rotate: '0deg' }, { rotate: `${-6 - Math.min(12, vel * 10)}deg`, offset: 0.3 }, { rotate: '0deg' }],
        { duration: 140, easing: 'ease-out' },
      );
    });
  }, [rotation, showLive]);
  useEffect(() => {
    if (slots.length) showLive(wheelIndexAtPointer(rotation.get(), slots.length));
  }, [slots, rotation, showLive]);

  const spin = useCallback(() => {
    if (state.entries.length < MIN_SPIN_ENTRIES || spinning) return;
    // "Remove the winner" takes the previous winner off before the next spin.
    let entries = state.entries;
    if (result && state.removeWinner) {
      entries = entries.filter((e) => e.id !== result.id);
      setState((s) => ({ ...s, entries }));
      if (entries.length < MIN_SPIN_ENTRIES) {
        resetWheelResult();
        return;
      }
    }
    resetWheelResult();
    setEditing(null);
    const n = entries.length,
      index = fairIndex(n),
      start = ((rotation.get() % 360) + 360) % 360,
      end = wheelStopAngle(index, n, motion ? 8 : 2);
    rotation.set(start);
    setRest(end);
    setSpinning(true);
    sfx.whoosh();
    const duration = motion ? SPIN_MS : 900,
      t0 = performance.now();
    const finish = () => {
      rotation.set(end);
      setSpinning(false);
      setWinnerIndex(index);
      setResult(entries[index]);
      sfx.thunk();
      window.setTimeout(() => sfx.reveal(), 120);
    };
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      rotation.set(start + (end - start) * (motion ? wheelSpin(p) : p * (2 - p)));
      if (p < 1) frame.current = requestAnimationFrame(tick);
      else finish();
    };
    frame.current = requestAnimationFrame(tick);
  }, [state.entries, state.removeWinner, spinning, result, rotation, motion]);

  const removeResult = () => {
    if (!result) return;
    patch({ entries: state.entries.filter((e) => e.id !== result.id) });
    resetWheelResult();
  };

  // Enter (outside text fields) spins, like the PLAY shortcut elsewhere in the app.
  useEffect(() => {
    const primary = () => spin();
    window.addEventListener('roulette:primary', primary);
    return () => window.removeEventListener('roulette:primary', primary);
  }, [spin]);

  const resultHero = result ? matchCharacter(result.text, nameIndex) : undefined;
  const resultSlot = result ? entryToCharacter(result, nameIndex) : null;
  const glow = resultSlot ? identity(resultSlot).glow : '#f3c56b';

  return (
    <section className={`utility-screen custom-screen ${spinning ? 'is-spinning' : ''}`} style={{ '--win': glow } as CSSProperties}>
      <header className="utility-header page-head">
        <MetallicButton tone="silver" shape="tile" className="back-control" aria-label={t('Back', 'Назад')} onClick={() => navigate('home')}>
          <ArrowLeft />
        </MetallicButton>
        <div className="page-title">
          <h1 className="metallic-title">{state.title.trim() || t('CUSTOM WHEEL', 'СВОЯ РУЛЕТКА')}</h1>
          <p>{t('Type anything — hero names show their portrait', 'Впишите что угодно — имена героев покажут портрет')}</p>
        </div>
      </header>

      <div className="cw-layout">
        <aside className="cw-editor" aria-label={t('Wheel entries', 'Пункты рулетки')}>
          <label className="cw-title-field">
            <span>{t('Wheel name', 'Название рулетки')}</span>
            <input
              value={state.title}
              maxLength={MAX_ENTRY_LENGTH}
              placeholder={t('e.g. Who plays next?', 'Например: Кто играет следующим?')}
              onChange={(e) => patch({ title: e.target.value })}
              disabled={spinning}
            />
          </label>

          <form className="cw-add" onSubmit={submit}>
            <input
              ref={input}
              value={draft}
              maxLength={MAX_ENTRY_LENGTH}
              placeholder={full ? t('The wheel is full', 'Рулетка заполнена') : t('Add an entry or paste a list…', 'Добавьте пункт или вставьте список…')}
              onChange={(e) => setDraft(e.target.value)}
              onPaste={paste}
              disabled={spinning || full}
              aria-label={t('New entry', 'Новый пункт')}
            />
            <button type="submit" className="cw-add-btn" disabled={spinning || full || !draft.trim()} aria-label={t('Add', 'Добавить')}>
              <Plus size={20} />
            </button>
          </form>

          <div className="cw-meta">
            <span>
              <b>{count}</b> / {MAX_ENTRIES}
            </span>
            <span className="cw-hint">{t('Paste a list: one entry per line', 'Список вставляется целиком: строка = пункт')}</span>
          </div>

          <ol className="cw-list">
            <AnimatePresence initial={false}>
              {state.entries.map((entry, i) => {
                const slot = slots[i],
                  ident = identity(slot),
                  hero = !!slot?.imagePath,
                  win = result?.id === entry.id;
                return (
                  <m.li
                    key={entry.id}
                    layout={motion ? 'position' : false}
                    className={`cw-item ${hero ? 'is-hero' : ''} ${win ? 'is-winner' : ''}`}
                    style={{ '--c': ident.glow, '--ca': ident.a } as CSSProperties}
                    initial={motion ? { opacity: 0, x: -24 } : false}
                    animate={{ opacity: 1, x: 0 }}
                    exit={motion ? { opacity: 0, x: 24, transition: { duration: 0.18 } } : undefined}
                    transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <span className="cw-num">{i + 1}</span>
                    <span className="cw-thumb" aria-hidden="true">
                      {hero ? <img src={asset(slot.imagePath)} alt="" draggable={false} /> : <i>{monogram(entry.text) || '•'}</i>}
                    </span>
                    {editing === entry.id ? (
                      <input
                        className="cw-edit"
                        value={editText}
                        maxLength={MAX_ENTRY_LENGTH}
                        autoFocus
                        onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={editKey}
                        onBlur={commitEdit}
                        aria-label={t('Edit entry', 'Изменить пункт')}
                      />
                    ) : (
                      <button className="cw-text" onClick={() => startEdit(entry)} disabled={spinning} title={t('Edit', 'Изменить')}>
                        <span>{entry.text}</span>
                        {hero && (
                          <em title={t('Hero recognised — portrait added', 'Герой узнан — портрет добавлен')} aria-label={t('hero', 'герой')}>
                            <Sparkles size={11} />
                          </em>
                        )}
                      </button>
                    )}
                    {editing === entry.id ? (
                      <button className="cw-icon" onMouseDown={(e) => e.preventDefault()} onClick={commitEdit} aria-label={t('Save', 'Сохранить')}>
                        <Check size={16} />
                      </button>
                    ) : (
                      <button className="cw-icon cw-pencil" onClick={() => startEdit(entry)} disabled={spinning} aria-label={t('Edit', 'Изменить')}>
                        <Pencil size={14} />
                      </button>
                    )}
                    <button className="cw-icon cw-del" onClick={() => remove(entry.id)} disabled={spinning} aria-label={t('Remove', 'Удалить')}>
                      <X size={16} />
                    </button>
                  </m.li>
                );
              })}
            </AnimatePresence>
            {!count && <li className="cw-empty">{t('No entries yet. Add at least two.', 'Пока пусто. Добавьте хотя бы два пункта.')}</li>}
          </ol>

          <div className="cw-tools">
            <button onClick={shuffle} disabled={spinning || count < 2}>
              <Shuffle size={16} />
              <span>{t('Shuffle', 'Перемешать')}</span>
            </button>
            <button className={confirmClear ? 'is-danger' : ''} onClick={clearAll} disabled={spinning || !count}>
              <Trash2 size={16} />
              <span>{confirmClear ? t('Sure?', 'Точно?') : t('Clear', 'Очистить')}</span>
            </button>
            <label className="cw-toggle">
              <input type="checkbox" checked={state.removeWinner} onChange={(e) => patch({ removeWinner: e.target.checked })} disabled={spinning} />
              <i aria-hidden="true" />
              <span>{t('Remove winner after spin', 'Убирать победителя')}</span>
            </label>
          </div>
        </aside>

        <div className="cw-stage">
          <div className="cw-spot" aria-hidden="true" />
          <div className="cw-wheel-wrap" ref={wheelWrap}>
            <RouletteWheel rotation={rotation} entries={slots.length ? slots : undefined} count={16} restRotation={rest} selectedIndex={winnerIndex} decorative={!slots.length} />
            <div className="wheel-live" ref={liveBox} aria-hidden="true">
              <div className="wheel-live-portrait">
                <canvas ref={liveCanvas} />
              </div>
              <span ref={liveName} className="wheel-live-name" />
            </div>
          </div>
          <MetallicButton className="play-button cw-spin" onClick={spin} disabled={!canSpin}>
            <RotateCw className={spinning ? 'cw-spin-icon' : ''} />
            <span>{spinning ? t('SPINNING…', 'КРУТИМ…') : t('SPIN', 'КРУТИТЬ')}</span>
          </MetallicButton>
          {count < MIN_SPIN_ENTRIES && <p className="cw-need">{t('Add at least two entries to spin', 'Чтобы крутить, нужно минимум два пункта')}</p>}
        </div>
      </div>

      <AnimatePresence>
        {result && resultSlot && (
          <m.div
            className="cw-result-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setResult(null)}
          >
            <m.div
              className={`cw-result ${resultHero ? 'has-hero' : ''}`}
              role="dialog"
              aria-live="assertive"
              aria-label={t('Result', 'Результат')}
              onClick={(e) => e.stopPropagation()}
              initial={motion ? { opacity: 0, scale: 0.6, y: 40 } : false}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={motion ? { type: 'spring', stiffness: 160, damping: 17 } : { duration: 0 }}
            >
              {motion && <Burst color={glow} />}
              <img className="cw-result-rays" src={asset('art/rays.webp')} alt="" aria-hidden="true" />
              <span className="cw-result-kicker">{state.title.trim() || t('THE WHEEL CHOSE', 'РУЛЕТКА ВЫБРАЛА')}</span>
              {resultHero ? (
                <div className="cw-result-portrait">
                  <img src={asset(resultHero.imagePath)} alt="" draggable={false} />
                </div>
              ) : (
                <div className="cw-result-emblem" aria-hidden="true">
                  {monogram(result.text) || '★'}
                </div>
              )}
              <h2 className="cw-result-text">{result.text}</h2>
              <div className="cw-result-actions">
                <MetallicButton className="play-button" onClick={spin}>
                  <RotateCw />
                  <span>{t('SPIN AGAIN', 'ЕЩЁ РАЗ')}</span>
                </MetallicButton>
                {!state.removeWinner && (
                  <button className="cw-ghost" onClick={removeResult}>
                    <Trash2 size={16} />
                    <span>{t('Remove from wheel', 'Убрать из рулетки')}</span>
                  </button>
                )}
                <button className="cw-ghost" onClick={() => setResult(null)}>
                  <X size={16} />
                  <span>{t('Close', 'Закрыть')}</span>
                </button>
              </div>
              {state.removeWinner && <p className="cw-result-note">{t('This entry leaves the wheel on the next spin', 'Этот пункт уйдёт из рулетки при следующем вращении')}</p>}
            </m.div>
          </m.div>
        )}
      </AnimatePresence>
    </section>
  );
}
