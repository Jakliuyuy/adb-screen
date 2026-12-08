import type { ReactNode } from 'react';
import { X } from 'lucide-react';

interface AppleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
}

export function AppleSwitch({
  checked,
  onChange,
  disabled = false,
  label,
}: AppleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="apple-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="apple-switch-thumb" />
    </button>
  );
}

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string | number> {
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div className="segmented" role="tablist" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          role="tab"
          aria-selected={opt.value === value}
          disabled={disabled}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

interface ChipSelectProps<T extends string | number> {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}

export function ChipSelect<T extends string | number>({
  value,
  options,
  onChange,
  disabled = false,
}: ChipSelectProps<T>) {
  return (
    <div className="chip-group">
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          className="choice-chip tnum"
          aria-pressed={opt.value === value}
          disabled={disabled}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

interface OptionGroupProps {
  title?: string;
  trailing?: ReactNode;
  children: ReactNode;
}

export function OptionGroup({ title, trailing, children }: OptionGroupProps) {
  return (
    <section className="section-block">
      {(title || trailing) && (
        <div className="section-header-row">
          {title ? <h2 className="section-title">{title}</h2> : <span />}
          {trailing}
        </div>
      )}
      <div className="list-group">{children}</div>
    </section>
  );
}

interface OptionRowProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  children: ReactNode;
}

export function OptionRow({ title, description, icon, children }: OptionRowProps) {
  return (
    <div className={`list-row${icon ? ' has-icon' : ''}`}>
      <div className="row-leading">
        {icon && <div className="row-icon-badge">{icon}</div>}
        <div className="row-text">
          <div className="row-title">{title}</div>
          {description && <div className="row-desc">{description}</div>}
        </div>
      </div>
      <div className="row-control">{children}</div>
    </div>
  );
}

interface GlassSheetModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}

export function GlassSheetModal({
  open,
  title,
  onClose,
  footer,
  children,
}: GlassSheetModalProps) {
  if (!open) return null;
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-sheet glass glass-text" data-refract="0.9">
        <div className="sheet-header">
          <h3 className="sheet-title">{title}</h3>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.85} />
          </button>
        </div>
        <div className="list-group">{children}</div>
        <div className="sheet-footer">{footer}</div>
      </div>
    </div>
  );
}
