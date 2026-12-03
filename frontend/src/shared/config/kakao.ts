/**
 * Kakao Share (KakaoTalk feed message) for the home's 카톡 button (James 2026-12-03). The
 * JavaScript key ships in the client by design: Kakao checks the page's domain against the
 * app's registered Web platform domains, not the key's secrecy (docs/guides/kakao-share-setup.md).
 * The SDK is loaded from Kakao's CDN only when the button is pressed, pinned by its hash.
 */
/** The "insighta-sdk" JavaScript key (the one with the JS SDK domains, James 2026-12-03). */
export const KAKAO_JS_KEY = '406baa17f16527ec2a0c891de16d9399';
export const KAKAO_SDK_URL = 'https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js';
export const KAKAO_SDK_INTEGRITY =
  'sha384-DKYJZ8NLiK8MN4/C5P2dtSmLQ4KwPaoqAfyA/DfmEc1VDxu4yyC7wy6K1Hs90nka';
/** The message's picture until a brief card image exists (PRD F3): the app's logo. */
export const KAKAO_SHARE_IMAGE_PATH = '/logo-rounded.png';
