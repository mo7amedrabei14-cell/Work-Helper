import type { ComponentType } from 'react';
import MissionSheetTool from './mission-sheet/MissionSheetTool';
import GlobalEarthquakesTool from './global-earthquakes/GlobalEarthquakesTool';
import EgyptEarthquakesTool from './egypt-earthquakes/EgyptEarthquakesTool';

export interface ToolManifest {
  id: string;
  title: string;
  hint: string;
  icon: ComponentType;
  component: ComponentType;
}

const SheetIcon = () => (
  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M3 9.5h18M9.5 9.5V20" />
  </svg>
);

const EarthquakeIcon = () => (
  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 12h3l2-5 4 10 2-5h2l1.5 3H21" />
    <circle cx="12" cy="12" r="10" opacity=".2" />
  </svg>
);

/**
 * The registry is the only place the shell learns about sections.
 * Adding a section later = one folder under src/tools/ plus one entry here.
 */
export const TOOLS: ToolManifest[] = [
  {
    id: 'mission-sheet',
    title: 'معالجة استمارة المهمة',
    hint: 'شيت الإكسل ← صف لكل نوع خدمة',
    icon: SheetIcon,
    component: MissionSheetTool,
  },
  {
    id: 'global-earthquakes',
    title: 'الزلازل العالمية',
    hint: 'تحويل بيانات الزلازل إلى التنسيق العربي',
    icon: EarthquakeIcon,
    component: GlobalEarthquakesTool,
  },
  {
    id: 'egypt-earthquakes',
    title: 'زلازل مصر',
    hint: 'تحويل تصدير Athena إلى جدول الزلازل المحلي',
    icon: EarthquakeIcon,
    component: EgyptEarthquakesTool,
  },
];
