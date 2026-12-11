import { useEffect, useState, type CSSProperties } from 'react';

const colours = ['#ffc74b', '#5fe0c2', '#6f9cff', '#ff848e', '#a993ff'];
const pieces = Array.from({ length: 54 }, (_, i) => {
  const angle = i * Math.PI * (3 - Math.sqrt(5));
  const distance = 82 + (i % 11) * 17;
  return {
    '--paper-x': `${Math.cos(angle) * distance}px`,
    '--paper-y': `${Math.sin(angle) * distance}px`,
    '--paper-turn': `${(i % 2 ? 1 : -1) * (120 + i * 23)}deg`,
    animationDelay: `${(i % 10) * 28}ms`,
    backgroundColor: colours[i % colours.length],
    width: i % 3 ? 6 : 9,
    height: i % 2 ? 6 : 4,
  } as CSSProperties;
});

export function RegistrationConfetti() {
  const [visible, setVisible] = useState(() =>
    typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => setVisible(false), 3000);
    return () => window.clearTimeout(timer);
  }, [visible]);

  return visible ? <div className="registration-confetti" aria-hidden="true">
    {pieces.map((style, i) => <i key={i} style={style} />)}
  </div> : null;
}
