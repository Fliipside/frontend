// Two-tone icons for the overview's start cards, drawn here so they match the app's blues.
export function VideoIcon({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <rect x="3" y="11" width="30" height="26" rx="8" fill="#b3c8f7" />
      <path
        d="M33 21.5 42.2 14.6c1.3-1 3.3 0 3.3 1.7v15.4c0 1.7-2 2.7-3.3 1.7L33 26.5Z"
        fill="#3a6fe3"
      />
    </svg>
  );
}
export function MicIcon({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <rect x="16.5" y="4" width="15" height="25" rx="7.5" fill="#3a6fe3" />
      <path
        d="M11 22a13 13 0 0 0 26 0M24 35v7M17.5 42h13"
        fill="none"
        stroke="#3a6fe3"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
