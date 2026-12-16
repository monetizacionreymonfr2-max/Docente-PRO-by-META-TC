import type { SVGProps } from 'react';

/** Camila: open C, folded book pages and a single learning node. */
export default function CamilaMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M34 9a18 18 0 1 0 0 30" />
      <path d="M13 19c4.5 0 8 1.8 11 5v12c-3-3.2-6.5-5-11-5zM24 24c3-3.2 6.5-5 11-5v12c-4.5 0-8 1.8-11 5" />
      <path d="M24 20v-4l4-4" />
      <circle cx="30" cy="10" r="2.5" fill="currentColor" stroke="none" />
    </svg>
  );
}
