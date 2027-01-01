import { useEffect, useRef, useState } from 'react';

import { useWatchReporter } from '@/features/morning-feed/use-watch-reporter';
import { CAPTIONS_OFF_VARS, takeCaptionsOff } from '@/features/morning-feed/youtube-iframe-api';

/*
 * The video area of a live card: one YouTube IFrame player (16:9), muted autoplay once the card
 * is on screen, one player at a time (it is rebuilt per card and destroyed on the way out).
 * Nothing is drawn over the player (YouTube policy).
 */

interface YtPlayer {
  loadVideoById(videoId: string): void;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  getPlayerState(): number;
  getCurrentTime(): number;
  playVideo(): void;
  pauseVideo(): void;
  destroy(): void;
  unloadModule?(name: string): void;
}
interface YtApi {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId: string;
      width: string;
      height: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady: (e: { target: YtPlayer }) => void;
        onError: () => void;
        onStateChange: (e: { data: number }) => void;
      };
    }
  ) => YtPlayer;
}
/*
 * The IFrame API lives on window. It is read through these accessors instead of a global Window
 * augmentation: widgets/video-player declares window.YT with a different shape, and two global
 * declarations of the same property must match (TS2687).
 */
interface YtWindow {
  YT?: YtApi;
  onYouTubeIframeAPIReady?: () => void;
}
function ytWindow(): YtWindow {
  return window as unknown as YtWindow;
}
function ytApi(): YtApi | undefined {
  return ytWindow().YT;
}

const API_SRC = 'https://www.youtube.com/iframe_api';
const SOUND_KEY = 'mf_sound_on';
const PLAYING = 1;
const SOUND_START_GRACE_MS = 1500;
const WATCH_MS = 400;

/** Once the person turns the sound on, the next cards start with sound too. */
function soundPreferred(): boolean {
  try {
    return window.localStorage.getItem(SOUND_KEY) === '1';
  } catch {
    return false;
  }
}
function rememberSound(on: boolean): void {
  try {
    window.localStorage.setItem(SOUND_KEY, on ? '1' : '0');
  } catch {
    /* private mode */
  }
}
let apiPromise: Promise<YtApi> | null = null;

function loadYouTubeApi(): Promise<YtApi> {
  const ready = ytApi();
  if (ready && ready.Player) return Promise.resolve(ready);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YtApi>((resolve, reject) => {
    const w = ytWindow();
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prev?.();
      const yt = ytApi();
      if (yt) resolve(yt);
    };
    const s = document.createElement('script');
    s.src = API_SRC;
    s.async = true;
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('youtube api failed to load'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

export interface SoundController {
  toggleSound: () => void;
}

interface YouTubePlayerProps {
  videoId: string;
  /** False while the card is leaving or a sheet covers it: playback is paused. */
  active: boolean;
  /** Set once the player is ready: lets a button outside the video turn the sound on and off. */
  controller?: { current: SoundController | null };
  /** Called whenever the sound state changes (button, or the control inside the player). */
  onSound?: (on: boolean) => void;
  /** Called when playback cannot start. The screen shows its own notice BELOW the video: nothing is ever drawn over the player. */
  onFailed?: (failed: boolean) => void;
}

export function YouTubePlayer({
  videoId,
  active,
  controller,
  onSound,
  onFailed,
}: YouTubePlayerProps) {
  const onSoundRef = useRef(onSound);
  onSoundRef.current = onSound;
  const onFailedRef = useRef(onFailed);
  onFailedRef.current = onFailed;
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YtPlayer | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    onFailedRef.current?.(failed);
  }, [failed]);

  const { reporter, positionRef } = useWatchReporter(videoId);

  const ready = useRef(false);
  const loaded = useRef(videoId);
  const wantSound = useRef(soundPreferred());
  const first = useRef(videoId);

  // One player for the whole screen. A new card calls loadVideoById on it instead of building a
  // new iframe: the sound the person turned on belongs to this player, so it carries over (a
  // fresh iframe per card starts muted again and the browser will not unmute it without a tap).
  useEffect(() => {
    let alive = true;
    let watcher: number | null = null;
    const mount = document.createElement('div');
    host.current?.appendChild(mount);
    loadYouTubeApi()
      .then((yt) => {
        if (!alive) return;
        player.current = new yt.Player(mount, {
          videoId: first.current,
          width: '100%',
          height: '100%',
          playerVars: {
            playsinline: 1,
            rel: 0,
            controls: 1,
            mute: 1,
            autoplay: 1,
            origin: window.location.origin,
            ...CAPTIONS_OFF_VARS,
          },
          events: {
            onReady: (e) => {
              const p = e.target;
              ready.current = true;
              positionRef.current = () => p.getCurrentTime();
              if (controller) {
                controller.current = {
                  toggleSound: () => {
                    try {
                      const turnOn = p.isMuted();
                      if (turnOn) p.unMute();
                      else p.mute();
                      wantSound.current = turnOn;
                      rememberSound(turnOn);
                      onSoundRef.current?.(turnOn);
                    } catch {
                      /* player gone */
                    }
                  },
                };
              }
              if (wantSound.current) {
                // a returning visitor who chose sound: try it, fall back to muted if the browser refuses
                p.unMute();
                p.playVideo();
                window.setTimeout(() => {
                  if (!alive) return;
                  try {
                    if (p.getPlayerState() !== PLAYING) {
                      p.mute();
                      p.playVideo();
                    }
                  } catch {
                    /* player gone */
                  }
                }, SOUND_START_GRACE_MS);
              } else {
                p.mute();
                p.playVideo();
              }
              // the sound button inside the player is the only control: watch it and remember the choice
              watcher = window.setInterval(() => {
                try {
                  if (p.getPlayerState() !== PLAYING) return;
                  const on = !p.isMuted();
                  if (on !== wantSound.current) {
                    wantSound.current = on;
                    rememberSound(on);
                    onSoundRef.current?.(on);
                  }
                } catch {
                  /* player gone */
                }
              }, WATCH_MS);
              // the card may have changed while the player was starting
              if (loaded.current !== first.current) {
                p.loadVideoById(loaded.current);
                if (wantSound.current) p.unMute();
              }
            },
            onError: () => alive && setFailed(true),
            onStateChange: (e) => {
              if (alive) reporter.onState(e.data);
              if (e.data === PLAYING) takeCaptionsOff(player.current);
            },
          },
        });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      ready.current = false;
      if (controller) controller.current = null;
      if (watcher != null) window.clearInterval(watcher);
      try {
        player.current?.destroy();
      } catch {
        /* the iframe may already be gone */
      }
      player.current = null;
      mount.remove();
    };
  }, []);

  useEffect(() => {
    setFailed(false);
    if (videoId === loaded.current) return;
    loaded.current = videoId;
    const p = player.current;
    if (!ready.current || !p) return; // onReady loads it
    try {
      p.loadVideoById(videoId);
      if (wantSound.current) p.unMute();
    } catch {
      setFailed(true);
    }
  }, [videoId]);

  useEffect(() => {
    try {
      if (!active) player.current?.pauseVideo();
    } catch {
      /* not ready yet */
    }
  }, [active]);

  return (
    <div ref={host} style={{ position: 'absolute', inset: 0, background: 'var(--mf-page)' }}></div>
  );
}
