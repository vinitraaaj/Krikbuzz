import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Volume2, VolumeX, X } from 'lucide-react';
import type { Ball } from '../../shared/types';
import { Stadium } from './stadium';

export function SoundControls({ ball, active }: { ball: Ball | null; active: boolean }) {
  const engine = useRef<Stadium | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<'off' | 'loading' | 'on' | 'failed'>('off');
  const [crowd, setCrowd] = useState(26);
  const [events, setEvents] = useState(60);
  const enabled = state === 'on' || state === 'loading';
  useEffect(
    () => () => {
      engine.current?.close();
      engine.current = null;
    },
    [],
  );
  useEffect(() => {
    engine.current?.volume(crowd, events);
  }, [crowd, events, state]);
  useEffect(() => {
    function sync() {
      engine.current?.active(state === 'on' && active && !document.hidden);
    }
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [active, state]);
  // Changes to volume, visibility or connection must never replay the last ball.
  const last = useRef(0);
  useEffect(() => {
    if (!ball || ball.seq <= last.current) return;
    last.current = ball.seq;
    engine.current?.play(ball);
  }, [ball]);
  async function toggle() {
    if (engine.current) {
      engine.current.close();
      engine.current = null;
      setState('off');
      return;
    }
    let player: Stadium | undefined;
    try {
      player = new Stadium();
      engine.current = player;
      setState('loading');
      await player.load();
      if (engine.current === player) setState('on');
    } catch {
      if (player && engine.current !== player) return;
      player?.close();
      engine.current = null;
      setState('failed');
    }
  }
  const title = enabled ? 'Mute stadium sounds' : 'Enable stadium sounds';
  return (
    <>
      <button
        className="sound-toggle"
        type="button"
        title={title}
        aria-label={title}
        aria-pressed={enabled}
        aria-busy={state === 'loading'}
        onClick={() => void toggle()}
      >
        {state === 'loading' ? (
          <span className="spinner" />
        ) : enabled ? (
          <Volume2 size={20} />
        ) : (
          <VolumeX size={20} />
        )}
      </button>
      {state === 'failed' && (
        <div className="toast" role="alert">
          Sound unavailable. Tap the speaker to retry.
          <button aria-label="Dismiss sound error" onClick={() => setState('off')}>
            <X />
          </button>
        </div>
      )}
      {state === 'on' && (
        <button
          aria-label="Sound settings"
          title="Sound settings"
          onClick={() => dialog.current?.showModal()}
        >
          <SlidersHorizontal size={18} />
        </button>
      )}
      <dialog ref={dialog} className="auth-dialog sound-mixer" aria-label="Stadium sound settings">
        <div className="auth-dialog-content">
          <button
            className="auth-close"
            aria-label="Close sound settings"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
          <h2>Stadium sound</h2>
          <label>
            Crowd ambience <output>{crowd}%</output>
            <input
              type="range"
              aria-label="Crowd ambience"
              value={crowd}
              onChange={(e) => setCrowd(e.target.valueAsNumber)}
            />
          </label>
          <label>
            Match effects <output>{events}%</output>
            <input
              type="range"
              aria-label="Match effects"
              value={events}
              onChange={(e) => setEvents(e.target.valueAsNumber)}
            />
          </label>
          <p>Sound pauses when you leave the tab or use voice input.</p>
          <button
            className="button"
            onClick={() => {
              dialog.current?.close();
              void toggle();
            }}
          >
            Mute all sounds
          </button>
        </div>
      </dialog>
    </>
  );
}
