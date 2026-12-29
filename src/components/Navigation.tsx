import React from 'react';
import { useAppStore, AppScreen } from '../store/useAppStore';

interface NavigationProps {
  t: (key: string) => string;
  onPrefetchScreen?: (screen: AppScreen) => void;
}

export function Navigation({ t, onPrefetchScreen }: NavigationProps) {
  const screen = useAppStore(s => s.screen);
  const setScreen = useAppStore(s => s.setScreen);
  const [navClicks, setNavClicks] = React.useState({ home: 0, calendar: 0, chart: 0, total: 0, settings: 0 });
  const [pulse, setPulse] = React.useState<{ id: string; seq: number } | null>(null);
  const prevScreenRef = React.useRef<AppScreen>(screen);

  React.useEffect(() => {
    if (prevScreenRef.current !== screen) {
      prevScreenRef.current = screen;
      if (screen === 'home' || screen === 'calendar' || screen === 'chart' || screen === 'settings') {
        setPulse({ id: screen, seq: Date.now() + Math.random() });
      }
    }
  }, [screen]);

  const homeAlt = navClicks.home % 2 !== 0;
  const calAlt = navClicks.calendar % 2 !== 0;
  const calDotX = (navClicks.calendar % 3) * 5;
  const calDotY = Math.floor((navClicks.calendar % 6) / 3) * 4;
  const chartAlt = navClicks.chart % 2 !== 0;

  const items = [
    {
      id: 'home' as const,
      label: t('Home'),
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"
            className="wt-nav-svg-el"
            style={{ transform: homeAlt ? 'translateY(-1.5px)' : 'translateY(0)' }}
          />
          <rect
            width={18}
            height={14}
            x={3}
            y={6}
            rx={3}
            className="wt-nav-svg-el"
            style={{ transformOrigin: '12px 13px', transform: homeAlt ? 'translateY(1px) scaleY(0.92)' : 'translateY(0) scaleY(1)' }}
          />
        </svg>
      ),
    },
    {
      id: 'calendar' as const,
      label: t('Calendar'),
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
          <rect width={18} height={18} x={3} y={4} rx={3} />
          <path
            d="M16 2v4"
            className="wt-nav-svg-el"
            style={{ transform: calAlt ? 'translateY(-1.5px)' : 'translateY(0)' }}
          />
          <path
            d="M8 2v4"
            className="wt-nav-svg-el"
            style={{ transform: calAlt ? 'translateY(-1.5px)' : 'translateY(0)' }}
          />
          <path d="M3 10h18" />
          <circle
            cx={7}
            cy={14}
            r={1.4}
            fill="currentColor"
            stroke="none"
            className="wt-nav-svg-el"
            style={{ transform: `translate(${calDotX}px, ${calDotY}px)` }}
          />
        </svg>
      ),
    },
    {
      id: 'chart' as const,
      label: t('Chart'),
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
          <line
            x1={6}
            y1={20}
            x2={6}
            y2={14}
            className="wt-nav-svg-el"
            style={{ transformOrigin: '6px 20px', transform: chartAlt ? 'scaleY(2)' : 'scaleY(1)' }}
          />
          <line
            x1={12}
            y1={20}
            x2={12}
            y2={6}
            className="wt-nav-svg-el"
            style={{ transformOrigin: '12px 20px', transitionDelay: '40ms', transform: chartAlt ? 'scaleY(0.43)' : 'scaleY(1)' }}
          />
          <line
            x1={18}
            y1={20}
            x2={18}
            y2={12}
            className="wt-nav-svg-el"
            style={{ transformOrigin: '18px 20px', transitionDelay: '80ms', transform: chartAlt ? 'scaleY(1.75)' : 'scaleY(1)' }}
          />
        </svg>
      ),
    },
    {
      id: 'settings' as const,
      label: t('Settings'),
      icon: (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="wt-nav-svg-el"
          style={{ transform: `rotate(${navClicks.settings * 112.5}deg)` }}
        >
          <circle cx={12} cy={12} r={3} />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      ),
    },
  ];

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 right-0 h-[calc(88px+env(safe-area-inset-bottom))] bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/75 to-transparent z-[45] sm:rounded-b-[41px]"
      />
      <nav className="absolute bottom-[calc(14px+env(safe-area-inset-bottom))] left-4 right-4 h-[52px] apple-glass-dock !border-0 rounded-full flex items-center px-2 z-[50] overflow-hidden">
        {items.map(item => {
          const isActive = screen === item.id;
          const isPulsing = pulse?.id === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              title={item.label}
              onPointerEnter={() => onPrefetchScreen?.(item.id)}
              onFocus={() => onPrefetchScreen?.(item.id)}
              onClick={() => {
                prevScreenRef.current = item.id;
                setScreen(item.id as AppScreen);
                setNavClicks(c => ({ ...c, [item.id]: (c[item.id as keyof typeof c] ?? 0) + 1 }));
                setPulse({ id: item.id, seq: Date.now() + Math.random() });
              }}
              className="flex-1 h-full flex items-center justify-center relative select-none min-w-0 rounded-full transition-transform active:scale-95"
            >
              {isActive && (
                <span
                  key={isPulsing && pulse ? `pulse-${pulse.seq}` : `active-${item.id}`}
                  className={`wt-nav-topline ${isPulsing && pulse ? 'is-pulsing' : 'is-active'}`}
                  aria-hidden="true"
                />
              )}
              <div
                className={`relative z-10 transition-[color,opacity,transform] duration-300 ${
                  isActive
                    ? 'text-[var(--t1)] scale-[1.08]'
                    : 'text-[var(--t3)] opacity-60 hover:opacity-90 hover:text-[var(--t2)]'
                }`}
              >
                {item.icon}
              </div>
            </button>
          );
        })}
      </nav>
    </>
  );
}
