import { useEffect, useState } from 'react';

export type Platform = 'ios' | 'ipad' | 'mac' | 'android' | 'web';

interface NavigatorUAData {
  brands: Array<{ brand: string; version: string }>;
  mobile: boolean;
  platform: string;
}

declare global {
  interface Navigator {
    userAgentData?: NavigatorUAData;
  }
}

export function usePlatform(): Platform {
  const [platform, setPlatform] = useState<Platform>('web');

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const ua = navigator.userAgent;
    const uaData = navigator.userAgentData;

    const isIOS = /iPad|iPhone|iPod/.test(ua) && !('MSStream' in window);
    const isIPad = /iPad/.test(ua) || (uaData?.brands?.some((b) => b.brand === 'iPad') ?? false);
    const isMac = /Macintosh/.test(ua) && !isIOS;
    const isAndroid = /Android/.test(ua);

    if (isIPad) setPlatform('ipad');
    else if (isIOS) setPlatform('ios');
    else if (isMac) setPlatform('mac');
    else if (isAndroid) setPlatform('android');
    else setPlatform('web');
  }, []);

  return platform;
}

export function usePlatformCapabilities() {
  const platform = usePlatform();

  return {
    platform,
    isTouch: platform === 'ios' || platform === 'ipad' || platform === 'android',
    isMobile: platform === 'ios' || platform === 'android',
    isTablet: platform === 'ipad',
    isDesktop: platform === 'mac' || platform === 'web',
    prefersBottomSheet: platform === 'ios' || platform === 'ipad' || platform === 'android',
    prefersSidebar: platform === 'ipad' || platform === 'mac',
    prefersSheetOverModal: platform === 'ios' || platform === 'ipad',
    prefersSegmentedTabs: platform === 'ios' || platform === 'ipad',
    prefersNativeShare:
      platform === 'ios' || platform === 'ipad' || platform === 'mac' || platform === 'android',
  };
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  return reduced;
}
