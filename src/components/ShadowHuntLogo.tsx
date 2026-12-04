import React from 'react';

interface ShadowHuntLogoProps {
  size?: number;
}

/**
 * Geometric ShadowHunt emblem: chamfered violet badge with the Hunter diamond
 * inside the Shadow ring.
 */
export const ShadowHuntLogo: React.FC<ShadowHuntLogoProps> = ({ size = 34 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M7 1H35V29L29 35H1V7L7 1Z"
        fill="#7C4DFF"
        stroke="#E9E2FF"
        strokeWidth="1.5"
      />
      <circle cx="18" cy="18" r="8.5" stroke="#FFFFFF" strokeWidth="2.2" />
      <path d="M18 12.5L23.5 18L18 23.5L12.5 18L18 12.5Z" fill="#0B0914" />
      <circle cx="18" cy="18" r="2" fill="#FFFFFF" />
    </svg>
  );
};
