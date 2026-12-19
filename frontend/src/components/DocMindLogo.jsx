import React from 'react';

const LOGO_SRC = '/docmind-logo.jpeg';

/**
 * Full official DocMind logo for welcome / empty hero screens.
 * Uses mix-blend-lighten so its dark backdrop blends seamlessly into the #212121 canvas.
 */
export function DocMindHeroLogo({ className = '' }) {
  return (
    <div
      className={`mx-auto w-44 sm:w-52 select-none overflow-hidden rounded-2xl mix-blend-lighten ${className}`}
    >
      <img
        src={LOGO_SRC}
        alt="DocMind — LMS AI Assistant"
        draggable={false}
        className="block h-auto w-full object-contain"
      />
    </div>
  );
}

/**
 * Compact cropped DocMind emblem focusing cleanly on the glowing book + neural brain + cap mark.
 */
export function DocMindEmblem({ size = 34, rounded = 'rounded-lg', className = '' }) {
  return (
    <div
      style={{ width: size, height: size }}
      className={`relative shrink-0 overflow-hidden bg-[#171717] select-none ${rounded} ${className}`}
      aria-hidden="true"
    >
      <img
        src={LOGO_SRC}
        alt=""
        draggable={false}
        className="h-full w-full object-cover scale-[2.08] translate-y-[12%] mix-blend-lighten"
      />
    </div>
  );
}

/**
 * Compact circular DocMind brand avatar for assistant chat replies.
 */
export function DocMindAvatar({ className = '' }) {
  return (
    <div
      className={`flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#22D3EE]/25 bg-[#171717] shadow-[0_0_10px_rgba(34,211,238,0.12)] ${className}`}
      aria-label="DocMind"
    >
      <img
        src={LOGO_SRC}
        alt="DocMind"
        draggable={false}
        className="h-full w-full object-cover scale-[2.08] translate-y-[12%] mix-blend-lighten"
      />
    </div>
  );
}

/**
 * Sidebar header brand lockup: crisp cropped emblem + white "Doc" / cyan "Mind" + "LMS AI ASSISTANT".
 */
export function DocMindLogo({ size = 34 }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <DocMindEmblem
        size={size}
        rounded="rounded-lg"
        className="ring-1 ring-[#22D3EE]/20"
      />
      <div className="flex flex-col leading-none">
        <span className="text-[16px] font-semibold tracking-tight">
          <span className="text-white">Doc</span>
          <span className="text-[#22D3EE]">Mind</span>
        </span>
        <span className="mt-0.5 text-[8.5px] font-medium uppercase tracking-[0.16em] text-[#94A3B8]">
          LMS AI Assistant
        </span>
      </div>
    </div>
  );
}
