import { useId } from 'react';

export type RobotMood = 'idle' | 'wave' | 'talk' | 'happy';

/**
 * Nex, o robô guia do nexora. SVG puro animado por CSS:
 * flutua, pisca, a antena pulsa, acena e "fala" (a boca mexe).
 */
export function Robot({ mood = 'idle', size = 96, className = '' }: { mood?: RobotMood; size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={`robot robot-${mood} ${className}`} width={size} height={size * 1.15} viewBox="0 0 120 138" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-head`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#dfe5f5" />
        </linearGradient>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4a63ff" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" stopColor="#ffd27a" />
          <stop offset="1" stopColor="#ffb020" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse className="robot-shadow" cx="60" cy="132" rx="26" ry="4.5" fill="#0f1630" opacity="0.18" />

      <g className="robot-float">
        {/* braço esquerdo (parado) */}
        <g className="robot-arm-l">
          <rect x="18" y="78" width="12" height="30" rx="6" fill={`url(#${id}-body)`} />
          <circle cx="24" cy="110" r="6.5" fill="#e6eaf7" />
        </g>
        {/* braço direito (acena) */}
        <g className="robot-arm-r">
          <rect x="90" y="78" width="12" height="30" rx="6" fill={`url(#${id}-body)`} />
          <circle cx="96" cy="110" r="6.5" fill="#e6eaf7" />
        </g>

        {/* corpo com o "gráfico" no peito */}
        <rect x="30" y="72" width="60" height="50" rx="18" fill={`url(#${id}-body)`} />
        <rect x="42" y="84" width="36" height="24" rx="7" fill="#0f1630" opacity="0.9" />
        <g className="robot-chest">
          <rect x="47" y="97" width="5" height="7" rx="1.5" fill="#6ea8ff" />
          <rect x="55" y="91" width="5" height="13" rx="1.5" fill="#6ea8ff" />
          <rect x="63" y="94" width="5" height="10" rx="1.5" fill="#6ea8ff" />
          <rect x="71" y="99" width="3" height="5" rx="1.2" fill="#6ea8ff" />
          <rect x="45" y="94" width="31" height="1.6" rx="0.8" fill="#ffb020" />
        </g>

        {/* pescoço */}
        <rect x="52" y="64" width="16" height="10" rx="4" fill="#c9d1ea" />

        {/* antena */}
        <line x1="60" y1="14" x2="60" y2="26" stroke="#c9d1ea" strokeWidth="3" strokeLinecap="round" />
        <circle className="robot-antenna-glow" cx="60" cy="11" r="10" fill={`url(#${id}-glow)`} />
        <circle className="robot-antenna" cx="60" cy="11" r="4.5" fill="#ffb020" />

        {/* cabeça */}
        <circle cx="21" cy="46" r="6" fill="#8b5cf6" />
        <circle cx="99" cy="46" r="6" fill="#4a63ff" />
        <rect x="22" y="24" width="76" height="44" rx="20" fill={`url(#${id}-head)`} stroke="#cfd6ec" strokeWidth="1.5" />
        <rect x="30" y="31" width="60" height="30" rx="13" fill="#0f1630" />

        {/* olhos e boca */}
        <g className="robot-eyes">
          <rect className="robot-eye" x="42" y="38" width="9" height="12" rx="4.5" fill="#7cf3e0" />
          <rect className="robot-eye" x="69" y="38" width="9" height="12" rx="4.5" fill="#7cf3e0" />
        </g>
        <path className="robot-mouth" d="M53 54 Q60 59 67 54" stroke="#7cf3e0" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <circle cx="37" cy="53" r="3" fill="#ff7aa8" opacity="0.55" />
        <circle cx="83" cy="53" r="3" fill="#ff7aa8" opacity="0.55" />
      </g>
    </svg>
  );
}
