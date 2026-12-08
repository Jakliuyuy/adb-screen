import { useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  FileUp,
  FolderOpen,
  FolderSearch,
  Loader2,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  getPresetDisplayText,
  isPresetModifiedFromBuiltin,
} from '../../data/presets';
import { resolveUiLang, t } from '../../lib/i18n';
import type { Language, Preset, TransferRecord } from '../../types';
import { GlassSheetModal, OptionGroup, OptionRow } from '../ui/Controls';

interface ToolsPresetsViewProps {
  lang: Language;
  pushTarget: string;
  screenshotDir: string;
  defaultScreenshotDir: string;
  presets: Preset[];
  activePresetId: string;
  transfers: TransferRecord[];
  isDraggingFiles: boolean;
  hasTargetDevice: boolean;
  onUpdatePushTarget: (path: string) => void;
  onChooseFiles: () => void;
  onUpdateScreenshotDir: (dir: string) => void;
  onPickScreenshotDir: () => void;
  onOpenScreenshotDir: () => void;
  onTakeScreenshot: () => Promise<void>;
  onApplyPreset: (id: string) => void;
  onResetBuiltinPreset: (id: string) => void;
  onCreatePreset: (name: string, description: string, fromCurrent: boolean) => void;
  onOverwritePreset: (id: string) => void;
  onDuplicatePreset: (id: string) => void;
  onRenamePreset: (id: string, name: string, description: string) => void;
  onDeletePreset: (id: string) => void;
}

function summarizePreset(preset: Preset): string {
  const o = preset.options;
  const parts: string[] = [];
  if (o.newDisplayEnabled) {
    parts.push(o.flexDisplay ? 'Flex Display' : 'Virtual Display');
    if (o.newDisplaySpec) parts.push(o.newDisplaySpec);
  } else {
    parts.push(o.maxSize > 0 ? `${o.maxSize}p` : 'Native');
    parts.push(o.maxFps > 0 ? `${o.maxFps}fps` : 'Max fps');
  }
  parts.push(o.videoCodec.toUpperCase());
  if (o.videoBitRate) parts.push(o.videoBitRate);
  return parts.join(' · ');
}

export function ToolsPresetsView({
  lang,
  pushTarget,
  screenshotDir,
  defaultScreenshotDir,
  presets,
  activePresetId,
  transfers,
  isDraggingFiles,
  hasTargetDevice,
  onUpdatePushTarget,
  onChooseFiles,
  onUpdateScreenshotDir,
  onPickScreenshotDir,
  onOpenScreenshotDir,
  onTakeScreenshot,
  onApplyPreset,
  onResetBuiltinPreset,
  onCreatePreset,
  onOverwritePreset,
  onDuplicatePreset,
  onRenamePreset,
  onDeletePreset,
}: ToolsPresetsViewProps) {
  const uiLang = resolveUiLang(lang);
  const [takingShot, setTakingShot] = useState(false);

  const [modalMode, setModalMode] = useState<'create-blank' | 'create-current' | 'rename' | null>(null);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('');
  const [presetDesc, setPresetDesc] = useState('');

  const openCreateModal = (fromCurrent: boolean) => {
    setModalMode(fromCurrent ? 'create-current' : 'create-blank');
    setEditingPresetId(null);
    setPresetName('');
    setPresetDesc('');
  };

  const openRenameModal = (preset: Preset) => {
    setModalMode('rename');
    setEditingPresetId(preset.id);
    setPresetName(preset.name);
    setPresetDesc(preset.description);
  };

  const submitModal = () => {
    const cleanName = presetName.trim();
    if (!cleanName) return;
    if (modalMode === 'rename' && editingPresetId) {
      onRenamePreset(editingPresetId, cleanName, presetDesc.trim());
    } else if (modalMode === 'create-current') {
      onCreatePreset(cleanName, presetDesc.trim(), true);
    } else if (modalMode === 'create-blank') {
      onCreatePreset(cleanName, presetDesc.trim(), false);
    }
    setModalMode(null);
  };

  const handleScreenshot = async () => {
    setTakingShot(true);
    try {
      await onTakeScreenshot();
    } finally {
      setTakingShot(false);
    }
  };

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1 className="view-title">{t(lang, 'toolsTitle')}</h1>
          <p className="view-subtitle">{t(lang, 'toolsSubtitle')}</p>
        </div>
      </div>

      {/* Drag & Drop APK Install & File Push */}
      <OptionGroup title={t(lang, 'dropZoneTitle')}>
        <div style={{ padding: 12 }}>
          <div className={`drop-zone${isDraggingFiles ? ' is-drag-over' : ''}`}>
            <div className="drop-zone-icon">
              <FileUp size={22} strokeWidth={1.85} />
            </div>
            <div style={{ fontSize: 'var(--t-headline)', fontWeight: 600, color: 'var(--label)' }}>
              {isDraggingFiles ? t(lang, 'dropZoneActive') : t(lang, 'dropZoneTitle')}
            </div>
            <div style={{ fontSize: 'var(--t-caption-1)', color: 'var(--label-2)', maxWidth: 460 }}>
              {t(lang, 'dropZoneDesc')}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!hasTargetDevice}
              onClick={onChooseFiles}
            >
              <Upload size={13} strokeWidth={2} />
              <span>{t(lang, 'chooseFiles')}</span>
            </button>
          </div>
        </div>

        <OptionRow title={t(lang, 'pushTargetLabel')}>
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono"
            style={{ width: 250 }}
            value={pushTarget}
            placeholder="/sdcard/Download/"
            onChange={(e) => onUpdatePushTarget(e.target.value)}
          />
        </OptionRow>

        {transfers.length > 0 && (
          <div style={{ padding: '4px 0' }}>
            <div className="section-title" style={{ paddingTop: 8 }}>
              {t(lang, 'recentTransfers')}
            </div>
            {transfers.slice(0, 6).map((tr) => (
              <div key={tr.id} className="list-row">
                <div className="row-leading">
                  <div className="row-icon-badge">
                    {tr.kind === 'apk' ? (
                      <Package size={15} strokeWidth={1.85} />
                    ) : (
                      <FileUp size={15} strokeWidth={1.85} />
                    )}
                  </div>
                  <div className="row-text">
                    <div className="row-title">{tr.fileName}</div>
                    <div className="row-desc">{tr.message}</div>
                  </div>
                </div>
                <div className="row-control">
                  <span
                    className={`chip ${
                      tr.status === 'ok'
                        ? 'badge-green'
                        : tr.status === 'error'
                          ? 'badge-red'
                          : 'badge-tint'
                    }`}
                  >
                    {tr.status === 'running' ? (
                      <Loader2 size={11} className="spin" />
                    ) : (
                      <span
                        className={`status-dot ${
                          tr.status === 'ok' ? 'green' : 'red'
                        }`}
                        style={{ width: 6, height: 6, boxShadow: 'none' }}
                      />
                    )}
                    {tr.kind === 'apk' ? 'APK' : 'Push'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </OptionGroup>

      {/* Quick Screenshot */}
      <OptionGroup title={t(lang, 'screenshotSection')}>
        <OptionRow title={t(lang, 'screenshotDirLabel')}>
          <input
            type="text"
            className="apple-input apple-input-sm apple-input-mono"
            style={{ width: 240 }}
            value={screenshotDir}
            placeholder={defaultScreenshotDir || './screenshots'}
            onChange={(e) => onUpdateScreenshotDir(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onPickScreenshotDir}
          >
            <FolderSearch size={13} strokeWidth={1.9} />
            <span>{t(lang, 'chooseFolder')}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenScreenshotDir}
          >
            <FolderOpen size={13} strokeWidth={1.9} />
            <span>{t(lang, 'openFolder')}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!hasTargetDevice || takingShot}
            onClick={handleScreenshot}
          >
            {takingShot ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <Camera size={13} strokeWidth={2} />
            )}
            <span>{t(lang, 'takeScreenshot')}</span>
          </button>
        </OptionRow>
      </OptionGroup>

      {/* Preset Management */}
      <OptionGroup
        title={t(lang, 'presetsSection')}
        trailing={
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => openCreateModal(false)}
            >
              <Plus size={13} strokeWidth={2} />
              <span>{t(lang, 'newPreset')}</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => openCreateModal(true)}
            >
              <Save size={13} strokeWidth={1.9} />
              <span>{t(lang, 'saveAsPreset')}</span>
            </button>
          </div>
        }
      >
        {presets.map((preset) => {
          const isActive = preset.id === activePresetId;
          const isModifiedBuiltin = isPresetModifiedFromBuiltin(preset);
          const { name: title, description: desc } = getPresetDisplayText(
            preset,
            uiLang
          );

          return (
            <div key={preset.id} className="list-row interactive">
              <div className="row-leading">
                <div className="row-text">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span className="row-title">{title}</span>
                    <span
                      className={`chip ${
                        preset.builtin ? 'badge-neutral' : 'badge-tint'
                      }`}
                    >
                      {preset.builtin
                        ? t(lang, 'presetBuiltinBadge')
                        : t(lang, 'presetCustomBadge')}
                    </span>
                    {isModifiedBuiltin && (
                      <span className="chip badge-orange">
                        {t(lang, 'presetModifiedBadge')}
                      </span>
                    )}
                    {isActive && (
                      <span className="chip badge-green">
                        <Check size={11} strokeWidth={2.4} />
                        {t(lang, 'presetActiveBadge')}
                      </span>
                    )}
                  </div>
                  <div className="row-desc">
                    {desc ? `${desc} · ` : ''}
                    <span className="tnum" style={{ fontWeight: 500 }}>
                      {summarizePreset(preset)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="row-control">
                {!isActive && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onApplyPreset(preset.id)}
                  >
                    <span>{t(lang, 'presetApply')}</span>
                  </button>
                )}
                {preset.builtin && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={!isModifiedBuiltin}
                    title={t(lang, 'presetResetDefault')}
                    onClick={() => onResetBuiltinPreset(preset.id)}
                  >
                    <RotateCcw size={12} strokeWidth={1.9} />
                    <span>{t(lang, 'presetResetDefault')}</span>
                  </button>
                )}
                {!preset.builtin && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onOverwritePreset(preset.id)}
                  >
                    <Save size={12} strokeWidth={1.9} />
                    <span>{t(lang, 'presetUpdate')}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  title={t(lang, 'presetDuplicate')}
                  onClick={() => onDuplicatePreset(preset.id)}
                >
                  <Copy size={12} strokeWidth={1.9} />
                  <span>{t(lang, 'presetDuplicate')}</span>
                </button>
                {!preset.builtin && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      title={t(lang, 'presetRename')}
                      onClick={() => openRenameModal(preset)}
                    >
                      <Pencil size={12} strokeWidth={1.9} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-destructive btn-sm"
                      title={t(lang, 'presetDelete')}
                      onClick={() => onDeletePreset(preset.id)}
                    >
                      <Trash2 size={12} strokeWidth={1.9} />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </OptionGroup>

      {/* Apple Liquid Glass Sheet Modal for Create / Rename Preset */}
      <GlassSheetModal
        open={modalMode !== null}
        title={
          modalMode === 'rename'
            ? t(lang, 'modalRenamePresetTitle')
            : t(lang, 'modalCreatePresetTitle')
        }
        onClose={() => setModalMode(null)}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setModalMode(null)}
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!presetName.trim()}
              onClick={submitModal}
            >
              {t(lang, 'confirm')}
            </button>
          </>
        }
      >
        <OptionRow title={t(lang, 'modalPresetName')}>
          <input
            type="text"
            className="apple-input apple-input-sm"
            style={{ width: 220 }}
            value={presetName}
            autoFocus
            onChange={(e) => setPresetName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitModal();
            }}
          />
        </OptionRow>
        <OptionRow title={t(lang, 'modalPresetDesc')}>
          <input
            type="text"
            className="apple-input apple-input-sm"
            style={{ width: 220 }}
            value={presetDesc}
            onChange={(e) => setPresetDesc(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitModal();
            }}
          />
        </OptionRow>
      </GlassSheetModal>
    </div>
  );
}
