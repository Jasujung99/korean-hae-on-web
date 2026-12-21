// 시안의 단추 그림을 그대로 옮긴 작은 SVG들. 모두 장식이라 aria-hidden이다.

export function PlayIcon({ size = 16 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size + 2} viewBox="0 0 16 18" className="ls-icon">
      <path d="M2 1 L15 9 L2 17 Z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon({ size = 16 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size + 2} viewBox="0 0 16 18" className="ls-icon">
      <path d="M4 2 V16 M12 2 V16" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

export function Spinner({ size = 24 }: { size?: number }) {
  return (
    <svg className="ls-spin" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9" stroke="#bec79e" strokeWidth="2.5" fill="none" />
      <path d="M12 3 A9 9 0 0 1 21 12" stroke="currentColor" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function PrevIcon() {
  return (
    <svg aria-hidden="true" width="16" height="14" viewBox="0 0 16 14">
      <path d="M2 1 V13 M14 1 L5 7 L14 13 Z" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
    </svg>
  );
}

export function NextIcon() {
  return (
    <svg aria-hidden="true" width="16" height="14" viewBox="0 0 16 14">
      <path d="M14 1 V13 M2 1 L11 7 L2 13 Z" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
    </svg>
  );
}

export function DownloadIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" className="ls-icon">
      <path d="M8 2 V10.5 M4.2 7 L8 10.8 L11.8 7 M2.5 14 H13.5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
      <path d="M2 2 L12 12 M12 2 L2 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function BackIcon() {
  return (
    <svg aria-hidden="true" width="9" height="14" viewBox="0 0 9 14">
      <path d="M8 1 L2 7 L8 13" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DownIcon() {
  return (
    <svg aria-hidden="true" width="10" height="6" viewBox="0 0 10 6">
      <path d="M1 1 L5 5 L9 1" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
