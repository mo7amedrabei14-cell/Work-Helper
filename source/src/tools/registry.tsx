import type { ComponentType } from 'react';
import MissionSheetTool from './mission-sheet/MissionSheetTool';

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
];
