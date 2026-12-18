// One authored icon set: 16px grid, 1.5 stroke, square caps. No emoji, no glyph stand-ins.
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 16): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.5, strokeLinecap: 'square', strokeLinejoin: 'miter', 'aria-hidden': true,
});

export const IconMark = ({ size = 22, ...p }: P) => (
  <svg {...base(size)} viewBox="0 0 24 24" {...p}>
    <path d="M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5Z" />
    <path d="M7.5 12a4.5 4.5 0 0 1 9 0" strokeWidth={1.75} />
    <path d="M12 12v4.5" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
  </svg>
);
export const IconSearch = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><circle cx="7" cy="7" r="4.25" /><path d="m10.25 10.25 3.5 3.5" /></svg>);
export const IconLabels = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M2.5 4.5h7l4 3.5-4 3.5h-7Z" /><path d="M5 8h2" /></svg>);
export const IconMotion = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><circle cx="8" cy="8" r="5.5" strokeDasharray="3 2.2" /><circle cx="8" cy="8" r="1.5" /></svg>);
export const IconFit = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" /></svg>);
export const IconInspect = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><circle cx="8" cy="8" r="4" /><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3" /></svg>);
export const IconPulse = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M1.5 8.5h3l1.75-4 2.5 7.5 1.75-3.5h4" /></svg>);
export const IconFiles = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M1.75 3.25h4.5l1.5 1.5h6.5v8H1.75Z" /></svg>);
export const IconClose = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="m3.5 3.5 9 9M12.5 3.5l-9 9" /></svg>);
export const IconLink = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M6.75 9.25 9.25 6.75" /><path d="M7.5 4.5 9 3a2.5 2.5 0 0 1 3.5 3.5L11 8M8.5 11.5 7 13a2.5 2.5 0 0 1-3.5-3.5L5 8" /></svg>);
export const IconPlus = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M8 3v10M3 8h10" /></svg>);
export const IconEdit = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M10.5 2.75 13.25 5.5 6 12.75H3.25V10Z" /></svg>);
export const IconCheck = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="m3 8.5 3 3 7-7" /></svg>);
export const IconPlay = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M4.5 3v10l8-5Z" /></svg>);
export const IconCopy = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M5.5 5.5h7.75v7.75H5.5Z" /><path d="M10.5 3V2.75H2.75v7.75H3" /></svg>);
export const IconDisk = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M2.5 4h11v8h-11Z" /><path d="M2.5 9h11" /><circle cx="11" cy="10.5" r=".5" fill="currentColor" /></svg>);
export const IconChevron = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="m6 3.5 4.5 4.5L6 12.5" /></svg>);
export const IconDock = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M2 2.75h12v10.5H2Z" /><path d="M10 2.75v10.5" /></svg>);
export const IconWarn = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M8 2 14.25 13.5H1.75Z" /><path d="M8 6.5v3M8 11.25v.25" /></svg>);
// MISSION // TRANSIT
export const IconMission = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><circle cx="8" cy="8" r="5.5" /><path d="M8 1v3.5M8 11.5V15M1 8h3.5M11.5 8H15" /><circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" /></svg>);
export const IconRefresh = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M13 8a5 5 0 1 1-1.5-3.55" /><path d="M12.25 2v3h-3" /></svg>);
export const IconExternal = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><path d="M9 2.75h4.25V7M13 3 7.5 8.5" /><path d="M11.5 9.5v3.75H2.75V4.5H6.5" /></svg>);
export const IconRoute = ({ size, ...p }: P) => (<svg {...base(size)} {...p}><circle cx="3.5" cy="12.5" r="1.5" /><circle cx="12.5" cy="3.5" r="1.5" /><path d="M5 12.5h4.5a2.25 2.25 0 0 0 0-4.5h-3a2.25 2.25 0 0 1 0-4.5H11" /></svg>);
