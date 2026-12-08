import {
  AppWindow,
  FolderKanban,
  Gamepad2,
  SlidersHorizontal,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { t } from '../lib/i18n';
import type { Language, NavSection } from '../types';

interface SidebarProps {
  lang: Language;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  deviceCount: number;
  runningSessionCount: number;
  targetDeviceLabel: string | null;
  activePresetName: string;
}

export function Sidebar({
  lang,
  activeSection,
  onSelectSection,
  deviceCount,
  runningSessionCount,
  targetDeviceLabel,
  activePresetName,
}: SidebarProps) {
  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: typeof Smartphone;
    badge?: number;
  }> = [
    {
      id: 'devices',
      label: t(lang, 'navDevices'),
      icon: Smartphone,
      badge: deviceCount,
    },
    {
      id: 'media',
      label: t(lang, 'navMedia'),
      icon: SlidersHorizontal,
    },
    {
      id: 'virtual',
      label: t(lang, 'navVirtual'),
      icon: AppWindow,
    },
    {
      id: 'control',
      label: t(lang, 'navControl'),
      icon: Gamepad2,
    },
    {
      id: 'tools',
      label: t(lang, 'navTools'),
      icon: FolderKanban,
    },
    {
      id: 'logs',
      label: t(lang, 'navLogs'),
      icon: Terminal,
      badge: runningSessionCount > 0 ? runningSessionCount : undefined,
    },
  ];

  return (
    <aside className="app-sidebar glass glass-text" data-refract="0.85" data-refract-bezel="14">
      <div className="bg-extend" aria-hidden="true">
        <div className="bg-extend-mesh" />
      </div>

      <nav className="sidebar-nav" aria-label="Primary navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === activeSection;
          return (
            <button
              key={item.id}
              type="button"
              className="side-row"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectSection(item.id)}
            >
              <Icon size={17} strokeWidth={1.85} />
              <span className="side-row-text">{item.label}</span>
              {typeof item.badge === 'number' && (
                <span className="side-badge tnum">{item.badge}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-context-card">
        <div className="sidebar-context-row">
          <span className="sidebar-context-label">
            {t(lang, 'sidebarTargetDevice')}
          </span>
          <span className="sidebar-context-value" title={targetDeviceLabel ?? ''}>
            {targetDeviceLabel || t(lang, 'sidebarNoDevice')}
          </span>
        </div>
        <div className="sidebar-context-divider" />
        <div className="sidebar-context-row">
          <span className="sidebar-context-label">
            {t(lang, 'sidebarActivePreset')}
          </span>
          <span className="sidebar-context-value" title={activePresetName}>
            {activePresetName}
          </span>
        </div>
      </div>
    </aside>
  );
}
