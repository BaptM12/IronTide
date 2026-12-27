interface IronTideLogoProps {
  size?: 'sm' | 'lg';
}

export function IronTideLogo({ size = 'lg' }: IronTideLogoProps) {
  const iconDim = size === 'lg' ? 54 : 28;
  return (
    <div className="inline-flex items-center gap-3">
      <svg
        width={iconDim}
        height={iconDim}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 drop-shadow-[0_4px_14px_rgba(228,176,48,0.3)]"
      >
        {/* Outer octagonal steel shield */}
        <path
          d="M20 5H44L59 20V44L44 59H20L5 44V20L20 5Z"
          fill="#0d1729"
          stroke="#d4a64a"
          strokeWidth="3"
        />
        {/* Inner riveted ring */}
        <path
          d="M22.5 11H41.5L53 22.5V41.5L41.5 53H22.5L11 41.5V22.5L22.5 11Z"
          stroke="#475569"
          strokeWidth="1.4"
        />
        {/* Armored tide wave */}
        <path
          d="M12 37C17 31 23 31 28 36C33 41 39 41 44 35C47 31.5 50 31.5 52 33.5V43L42 52H22L12 42V37Z"
          fill="#1d4ed8"
          fillOpacity="0.85"
        />
        <path
          d="M12 37C17 31 23 31 28 36C33 41 39 41 44 35C47 31.5 50 31.5 52 33.5"
          stroke="#38bdf8"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {/* Tactical brass chevron / iron wedge */}
        <path d="M32 14L44 30H37V36H27V30H20L32 14Z" fill="#e7b94f" />
        <path d="M32 19L38 27H26L32 19Z" fill="#0d1729" />
      </svg>

      {size === 'lg' ? (
        <div className="leading-none">
          <div className="font-display text-4xl md:text-5xl font-bold tracking-[0.14em] text-slate-50 drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)]">
            IRON<span className="text-[#e7b94f]">TIDE</span>
          </div>
          <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-200 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
            Grande Stratégie Industrielle
          </div>
        </div>
      ) : (
        <span className="font-display text-base font-bold tracking-[0.12em] text-slate-100">
          IRON<span className="text-[#e7b94f]">TIDE</span>
        </span>
      )}
    </div>
  );
}
