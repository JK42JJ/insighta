import {
  KAKAO_JS_KEY,
  KAKAO_SDK_INTEGRITY,
  KAKAO_SDK_URL,
  KAKAO_SHARE_IMAGE_H,
  KAKAO_SHARE_IMAGE_PATH,
  KAKAO_SHARE_IMAGE_W,
} from '@/shared/config/kakao';

/*
 * A brief sent to KakaoTalk from the home (PRD "카카오톡 공유 (품질 측정용)" F2, James 2026-12-03):
 * a feed message with the headline as its title, "인사이타 아침 브리프 · 분야 · 날짜" under it and
 * one button "브리프 보기" to the brief's own address. The SDK is read once, when first needed.
 */

interface KakaoSdk {
  isInitialized: () => boolean;
  init: (key: string) => void;
  Share: { sendDefault: (payload: unknown) => void };
}

/** The words of the message (PRD F2; no other words are made up here). */
export const KAKAO_BRIEF_LABEL = '인사이타 아침 브리프';
export const KAKAO_BUTTON = '브리프 보기';

export interface KakaoBrief {
  headline: string;
  /** The domain's name as the home shows it. */
  domain: string;
  /** 'YYYY-MM-DD' */
  date: string;
  /** The brief's own address. */
  url: string;
}

/** '2026-12-03' -> '12월 3일'. */
function dayLabel(date: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  return m ? Number(m[1]) + '월 ' + Number(m[2]) + '일' : date;
}

/** The feed message for Kakao.Share.sendDefault. */
export function kakaoFeed(b: KakaoBrief, origin: string): Record<string, unknown> {
  const link = { mobileWebUrl: b.url, webUrl: b.url };
  return {
    objectType: 'feed',
    content: {
      title: b.headline,
      description: [KAKAO_BRIEF_LABEL, b.domain, dayLabel(b.date)].filter(Boolean).join(' · '),
      imageUrl: origin + KAKAO_SHARE_IMAGE_PATH,
      imageWidth: KAKAO_SHARE_IMAGE_W,
      imageHeight: KAKAO_SHARE_IMAGE_H,
      link,
    },
    buttons: [{ title: KAKAO_BUTTON, link }],
  };
}

/** The SDK puts itself on window.Kakao (declared also by LearningShareMenu, so read it here). */
const sdk = (): KakaoSdk | undefined => (window as unknown as { Kakao?: KakaoSdk }).Kakao;

let loading: Promise<KakaoSdk> | null = null;

/** The SDK, read from Kakao's CDN once and set up with the app's key. */
export function loadKakao(): Promise<KakaoSdk> {
  const ready = sdk();
  if (ready) return Promise.resolve(ready);
  if (loading) return loading;
  loading = new Promise<KakaoSdk>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = KAKAO_SDK_URL;
    s.integrity = KAKAO_SDK_INTEGRITY;
    s.crossOrigin = 'anonymous';
    s.async = true;
    s.onload = () => {
      const k = sdk();
      if (k) resolve(k);
      else reject(new Error('kakao sdk'));
    };
    s.onerror = () => reject(new Error('kakao sdk'));
    document.head.appendChild(s);
  }).catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** Opens KakaoTalk's share with the brief; false when the SDK could not be read or set up. */
export async function shareToKakao(b: KakaoBrief): Promise<boolean> {
  try {
    const k = await loadKakao();
    if (!k.isInitialized()) k.init(KAKAO_JS_KEY);
    k.Share.sendDefault(kakaoFeed(b, window.location.origin));
    return true;
  } catch {
    return false;
  }
}
