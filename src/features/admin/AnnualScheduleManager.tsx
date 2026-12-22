import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Clock,
  Download,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { adminFetch } from '../../services/authService';
import type {
  AnnualScheduleRow,
  ScheduleBackupItem,
  ScheduleHistoryItem,
  TimetablePayload,
} from '../../types/timetable';
import {
  getNextTimingChange,
  getScheduleRowStatus,
  resolveAnnualTimingsForDate,
} from '../../utils/annualScheduleData';
import { MONTH_NAMES_EN } from '../../utils/i18n';
import { formatTime24To12Client } from '../../utils/karachiClock';

interface AnnualScheduleManagerProps {
  schedule: AnnualScheduleRow[];
  timetable: TimetablePayload;
  onNotify: (type: 'ok' | 'err', text: string) => void;
  onRefresh: (message: string) => Promise<void>;
}

const MAX_DAYS_BY_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function formatDateLabel(month: number, day: number): string {
  return `${String(day).padStart(2, '0')} ${MONTH_NAMES_EN[month - 1] || `M${month}`}`;
}

export const AnnualScheduleManager: React.FC<AnnualScheduleManagerProps> = ({
  schedule,
  timetable,
  onNotify,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<'table' | 'backups' | 'history'>('table');
  const [monthFilter, setMonthFilter] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewDateIso, setPreviewDateIso] = useState<string>('');

  // Add new date state
  const [newMonth, setNewMonth] = useState<number>(1);
  const [newDay, setNewDay] = useState<number>(1);
  const [newFajr, setNewFajr] = useState('');
  const [newAsr, setNewAsr] = useState('');
  const [newIsha, setNewIsha] = useState('');
  const [savingNew, setSavingNew] = useState(false);

  // Inline edit state
  const [editingRowId, setEditingRowId] = useState<number | null>(null);
  const [editRowData, setEditRowData] = useState<{
    month: number;
    day: number;
    fajr: string;
    asr: string;
    isha: string;
  }>({ month: 1, day: 1, fajr: '', asr: '', isha: '' });
  const [savingEdit, setSavingEdit] = useState(false);

  // Confirm modal state (replaces window.confirm)
  const [confirmState, setConfirmState] = useState<
    | { kind: 'delete'; row: AnnualScheduleRow }
    | { kind: 'restore' }
    | { kind: 'rollback'; backup: ScheduleBackupItem }
    | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Import modal state
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importBusy, setImportBusy] = useState(false);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importSummary, setImportSummary] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Backups & history state
  const [backups, setBackups] = useState<ScheduleBackupItem[]>([]);
  const [backupLabel, setBackupLabel] = useState('');
  const [history, setHistory] = useState<ScheduleHistoryItem[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(false);

  const loadBackups = useCallback(async () => {
    setLoadingMeta(true);
    try {
      const res = await adminFetch('/api/admin/schedule/backups');
      if (res.ok) {
        const json = await res.json();
        setBackups(json.backups || []);
      }
    } finally {
      setLoadingMeta(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setLoadingMeta(true);
    try {
      const res = await adminFetch('/api/admin/schedule/history');
      if (res.ok) {
        const json = await res.json();
        setHistory(json.history || []);
      }
    } finally {
      setLoadingMeta(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'backups') {
      loadBackups();
    } else if (subTab === 'history') {
      loadHistory();
    }
  }, [subTab, loadBackups, loadHistory]);

  // Compute active Karachi timings preview (today or selected date) from current DB rows
  const karachiToday = useMemo(() => {
    const [yStr, mStr, dStr] = (timetable.date.karachiIso || '2026-01-01').split('-');
    return {
      iso: timetable.date.karachiIso || '2026-01-01',
      year: Number(yStr) || 2026,
      month: Number(mStr) || 1,
      day: Number(dStr) || 1,
    };
  }, [timetable.date.karachiIso]);

  const activeTodayResolved = useMemo(
    () => resolveAnnualTimingsForDate(schedule, karachiToday.month, karachiToday.day),
    [schedule, karachiToday.month, karachiToday.day],
  );

  const previewTarget = useMemo(() => {
    const iso = previewDateIso || karachiToday.iso;
    const [yStr, mStr, dStr] = iso.split('-');
    const year = Number(yStr) || karachiToday.year;
    const month = Number(mStr) || karachiToday.month;
    const day = Number(dStr) || karachiToday.day;
    return {
      iso,
      isToday: !previewDateIso || previewDateIso === karachiToday.iso,
      year,
      month,
      day,
      resolved: resolveAnnualTimingsForDate(schedule, month, day),
    };
  }, [previewDateIso, karachiToday, schedule]);

  const nextChange = useMemo(
    () => getNextTimingChange(schedule, karachiToday.year, karachiToday.month, karachiToday.day),
    [schedule, karachiToday.year, karachiToday.month, karachiToday.day],
  );

  const lastUpdatedLabel = useMemo(() => {
    if (timetable.scheduleMeta?.updatedAt) return timetable.scheduleMeta.updatedAt;
    let latest = '';
    for (const row of schedule) {
      if (row.updated_at && row.updated_at > latest) latest = row.updated_at;
    }
    return latest || '-';
  }, [schedule, timetable.scheduleMeta?.updatedAt]);

  const filteredSchedule = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return schedule.filter((row) => {
      if (monthFilter > 0 && row.month !== monthFilter) return false;
      if (!q) return true;
      const dateStr = formatDateLabel(row.month, row.day).toLowerCase();
      const shortDate = `${row.day} ${MONTH_NAMES_EN[row.month - 1].slice(0, 3)}`.toLowerCase();
      const f = row.fajr ? formatTime24To12Client(row.fajr).toLowerCase() : '';
      const a = row.asr ? formatTime24To12Client(row.asr).toLowerCase() : '';
      const i = row.isha ? formatTime24To12Client(row.isha).toLowerCase() : '';
      return (
        dateStr.includes(q) ||
        shortDate.includes(q) ||
        f.includes(q) ||
        a.includes(q) ||
        i.includes(q)
      );
    });
  }, [schedule, monthFilter, searchQuery]);

  const handleAddRow = async (e: React.FormEvent) => {
    e.preventDefault();
    const maxDay = MAX_DAYS_BY_MONTH[newMonth - 1];
    if (newDay < 1 || newDay > maxDay) {
      onNotify('err', `${MONTH_NAMES_EN[newMonth - 1]} has at most ${maxDay} days.`);
      return;
    }
    if (!newFajr && !newAsr && !newIsha) {
      onNotify('err', 'Enter at least one prayer time (Fajr, Asr, or Isha).');
      return;
    }
    setSavingNew(true);
    try {
      const res = await adminFetch('/api/admin/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: newMonth,
          day: newDay,
          fajr: newFajr || null,
          asr: newAsr || null,
          isha: newIsha || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify('err', json.error || 'Failed to add schedule date');
        return;
      }
      setNewFajr('');
      setNewAsr('');
      setNewIsha('');
      await onRefresh(`Added ${formatDateLabel(newMonth, newDay)} to Annual Namaz Schedule`);
      if (subTab === 'history') loadHistory();
    } finally {
      setSavingNew(false);
    }
  };

  const handleSaveEdit = async (id: number) => {
    const maxDay = MAX_DAYS_BY_MONTH[editRowData.month - 1];
    if (editRowData.day < 1 || editRowData.day > maxDay) {
      onNotify('err', `${MONTH_NAMES_EN[editRowData.month - 1]} has at most ${maxDay} days.`);
      return;
    }
    if (!editRowData.fajr && !editRowData.asr && !editRowData.isha) {
      onNotify('err', 'Keep at least one prayer time or delete the row instead.');
      return;
    }
    setSavingEdit(true);
    try {
      const res = await adminFetch(`/api/admin/schedule/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: editRowData.month,
          day: editRowData.day,
          fajr: editRowData.fajr || null,
          asr: editRowData.asr || null,
          isha: editRowData.isha || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify('err', json.error || 'Failed to update schedule entry');
        return;
      }
      setEditingRowId(null);
      await onRefresh(`Updated ${formatDateLabel(editRowData.month, editRowData.day)}`);
      if (subTab === 'history') loadHistory();
    } finally {
      setSavingEdit(false);
    }
  };

  const executeConfirmAction = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      if (confirmState.kind === 'delete') {
        const res = await adminFetch(`/api/admin/schedule/${confirmState.row.id}`, {
          method: 'DELETE',
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          onNotify('err', json.error || 'Failed to delete schedule entry');
          return;
        }
        setConfirmState(null);
        await onRefresh(
          `Deleted ${formatDateLabel(confirmState.row.month, confirmState.row.day)}`,
        );
      } else if (confirmState.kind === 'restore') {
        const res = await adminFetch('/api/admin/schedule/restore-pdf', { method: 'POST' });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          onNotify('err', json.error || 'Failed to restore official PDF schedule');
          return;
        }
        setConfirmState(null);
        await onRefresh(
          `Official PDF schedule restored (${json.rowCount || 50} entries). Previous version backed up.`,
        );
        loadBackups();
      } else if (confirmState.kind === 'rollback') {
        const res = await adminFetch(
          `/api/admin/schedule/backups/${confirmState.backup.id}/rollback`,
          { method: 'POST' },
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          onNotify('err', json.error || 'Rollback failed');
          return;
        }
        setConfirmState(null);
        await onRefresh(
          `Rolled back to backup #${confirmState.backup.id} (${json.rowCount} entries).`,
        );
        loadBackups();
      }
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleCreateManualBackup = async () => {
    const res = await adminFetch('/api/admin/schedule/backups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: backupLabel.trim() || undefined }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      onNotify('err', json.error || 'Failed to create backup');
      return;
    }
    setBackupLabel('');
    onNotify('ok', `Backup snapshot #${json.id} saved.`);
    loadBackups();
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    try {
      const res = await adminFetch(`/api/admin/schedule/export?format=${format}`);
      if (!res.ok) {
        onNotify('err', `Failed to export ${format.toUpperCase()} file`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `masjid-e-bilal-schedule-${timetable.date.karachiIso || 'annual'}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('ok', `Exported annual schedule as ${format.toUpperCase()}.`);
    } catch {
      onNotify('err', 'Export failed. Please try again.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportErrors([]);
    setImportSummary('');
    setImportBusy(true);
    try {
      const ext = file.name.toLowerCase().endsWith('.xlsx') ? 'xlsx' : 'csv';
      let content = '';
      if (ext === 'xlsx') {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        content = btoa(binary);
      } else {
        content = await file.text();
      }

      const res = await adminFetch('/api/admin/schedule/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format: ext,
          content,
          mode: importMode,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setImportErrors(
          Array.isArray(json.details) && json.details.length > 0
            ? json.details
            : [json.error || 'Import failed.'],
        );
        return;
      }
      setImportSummary(
        `Imported ${json.importedCount} dates (${json.mode}). Automatic backup #${json.backupId} created first.`,
      );
      await onRefresh(`Schedule imported (${json.importedCount} entries).`);
      loadBackups();
    } catch {
      setImportErrors(['Unable to read or upload the selected file.']);
    } finally {
      setImportBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const startEditing = (row: AnnualScheduleRow) => {
    setEditingRowId(row.id);
    setEditRowData({
      month: row.month,
      day: row.day,
      fajr: row.fajr || '',
      asr: row.asr || '',
      isha: row.isha || '',
    });
  };

  const maghribDisplay = timetable.prayers.find((p) => p.key === 'maghrib')?.time12 || '-';

  return (
    <div className="space-y-5">
      {/* Header & Live Karachi Active Preview */}
      <section className="rounded-2xl bg-white border border-[#1746B5]/10 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1746B5]">
              Annual Namaz Schedule
            </h2>
            <p className="text-xs text-[#0B1F45]/70 mt-0.5">
              Official date-based Fajr, Asr &amp; Isha timetable ({schedule.length} dates). Dash
              (-) carries forward the previous active time until changed.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[11px] text-[#0B1F45]/65">
              <span className="inline-flex items-center gap-1 font-mono-tabular">
                <Clock className="w-3 h-3 text-[#1746B5]" />
                Last updated: <strong className="text-[#0B1F45]/85">{lastUpdatedLabel}</strong> UTC
              </span>
              {nextChange && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-[#1746B5]" />
                  Next change:{' '}
                  <strong className="text-[#1746B5]">
                    {formatDateLabel(nextChange.month, nextChange.day)}
                  </strong>{' '}
                  (
                  {nextChange.changes
                    .map((c) => `${c.prayer[0].toUpperCase()}${c.prayer.slice(1)} ${formatTime24To12Client(c.time24)}`)
                    .join(', ')}
                  ) · {nextChange.daysUntil === 0 ? 'Today' : `in ${nextChange.daysUntil} day${nextChange.daysUntil === 1 ? '' : 's'}`}
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="min-h-[38px] px-3 rounded-xl border border-[#1746B5]/20 bg-[#F8FBFF] text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              className="min-h-[38px] px-3 rounded-xl border border-[#1746B5]/20 bg-[#F8FBFF] text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              XLSX
            </button>
            <button
              type="button"
              onClick={() => {
                setImportErrors([]);
                setImportSummary('');
                setImportOpen(true);
              }}
              className="min-h-[38px] px-3 rounded-xl border border-[#1746B5]/25 bg-white text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV/XLSX
            </button>
            <button
              type="button"
              onClick={() => setConfirmState({ kind: 'restore' })}
              className="min-h-[38px] px-3.5 rounded-xl border border-[#2563EB] text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Official Schedule
            </button>
          </div>
        </div>

        {/* Date Preview Selector + Active Schedule Summary */}
        <div className="rounded-xl bg-[#F8FBFF] border border-[#1746B5]/12 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#1746B5]">
              {previewTarget.isToday
                ? `Active Today in Karachi (${formatDateLabel(karachiToday.month, karachiToday.day)})`
                : `Schedule Preview for ${formatDateLabel(previewTarget.month, previewTarget.day)}, ${previewTarget.year}`}
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="schedule-preview-date" className="text-[11px] font-medium text-[#0B1F45]/70">
                Preview date:
              </label>
              <input
                id="schedule-preview-date"
                type="date"
                value={previewTarget.iso}
                onChange={(e) => setPreviewDateIso(e.target.value)}
                className="min-h-[34px] rounded-lg border border-[#1746B5]/20 bg-white px-2.5 text-xs font-mono-tabular text-[#0B1F45]"
              />
              {!previewTarget.isToday && (
                <button
                  type="button"
                  onClick={() => setPreviewDateIso('')}
                  className="min-h-[34px] px-2.5 rounded-lg border border-[#1746B5]/20 bg-white text-[11px] font-semibold text-[#1746B5] hover:bg-[#DBEAFE] cursor-pointer"
                >
                  Today
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
            <div className="rounded-lg bg-white border border-[#1746B5]/10 p-2">
              <div className="text-[10px] font-semibold uppercase text-[#1746B5]/70">
                Fajr {previewTarget.isToday ? '(Active)' : '(Preview)'}
              </div>
              <div className="font-mono-tabular text-sm font-bold text-[#1746B5]">
                {formatTime24To12Client(previewTarget.resolved.fajr)}
              </div>
              <div className="text-[10px] text-[#0B1F45]/60">
                from {formatDateLabel(previewTarget.resolved.effectiveFrom.fajr.month, previewTarget.resolved.effectiveFrom.fajr.day)}
              </div>
            </div>
            <div className="rounded-lg bg-[#DBEAFE]/60 border border-[#1746B5]/15 p-2">
              <div className="text-[10px] font-semibold uppercase text-[#1746B5]/70">Zuhr (Fixed)</div>
              <div className="font-mono-tabular text-sm font-bold text-[#103A8C]">1:30 PM</div>
              <div className="text-[10px] text-[#0B1F45]/60">Year-round rule</div>
            </div>
            <div className="rounded-lg bg-white border border-[#1746B5]/10 p-2">
              <div className="text-[10px] font-semibold uppercase text-[#1746B5]/70">
                Asr {previewTarget.isToday ? '(Active)' : '(Preview)'}
              </div>
              <div className="font-mono-tabular text-sm font-bold text-[#1746B5]">
                {formatTime24To12Client(previewTarget.resolved.asr)}
              </div>
              <div className="text-[10px] text-[#0B1F45]/60">
                from {formatDateLabel(previewTarget.resolved.effectiveFrom.asr.month, previewTarget.resolved.effectiveFrom.asr.day)}
              </div>
            </div>
            <div className="rounded-lg bg-[#DBEAFE]/60 border border-[#1746B5]/15 p-2">
              <div className="text-[10px] font-semibold uppercase text-[#1746B5]/70">Maghrib (API)</div>
              <div className="font-mono-tabular text-sm font-bold text-[#103A8C]">
                {maghribDisplay}
              </div>
              <div className="text-[10px] text-[#0B1F45]/60">Karachi sunset</div>
            </div>
            <div className="rounded-lg bg-white border border-[#1746B5]/10 p-2 col-span-2 sm:col-span-1">
              <div className="text-[10px] font-semibold uppercase text-[#1746B5]/70">
                Isha {previewTarget.isToday ? '(Active)' : '(Preview)'}
              </div>
              <div className="font-mono-tabular text-sm font-bold text-[#1746B5]">
                {formatTime24To12Client(previewTarget.resolved.isha)}
              </div>
              <div className="text-[10px] text-[#0B1F45]/60">
                from {formatDateLabel(previewTarget.resolved.effectiveFrom.isha.month, previewTarget.resolved.effectiveFrom.isha.day)}
              </div>
            </div>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-2 border-t border-[#1746B5]/10 pt-3">
          <button
            type="button"
            onClick={() => setSubTab('table')}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === 'table'
                ? 'bg-[#1746B5] text-white'
                : 'bg-[#F8FBFF] text-[#1746B5] border border-[#1746B5]/15 hover:bg-[#DBEAFE]'
            }`}
          >
            Schedule Table ({schedule.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('backups')}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === 'backups'
                ? 'bg-[#1746B5] text-white'
                : 'bg-[#F8FBFF] text-[#1746B5] border border-[#1746B5]/15 hover:bg-[#DBEAFE]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Backups &amp; Rollback
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === 'history'
                ? 'bg-[#1746B5] text-white'
                : 'bg-[#F8FBFF] text-[#1746B5] border border-[#1746B5]/15 hover:bg-[#DBEAFE]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Change History
          </button>
        </div>
      </section>

      {subTab === 'table' && (
        <>
          {/* Add New Date Form */}
          <section className="rounded-2xl bg-white border border-[#1746B5]/10 p-5 space-y-3">
            <div>
              <h3 className="font-semibold text-[#1746B5]">Add New Schedule Date</h3>
              <p className="text-xs text-[#0B1F45]/65">
                Leave any prayer blank to keep the previous active time (shown as -).
              </p>
            </div>
            <form
              onSubmit={handleAddRow}
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end"
            >
              <div>
                <label htmlFor="sched-new-month" className="block text-xs font-semibold text-[#0B1F45] mb-1">
                  Month
                </label>
                <select
                  id="sched-new-month"
                  value={newMonth}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    setNewMonth(m);
                    if (newDay > MAX_DAYS_BY_MONTH[m - 1]) setNewDay(MAX_DAYS_BY_MONTH[m - 1]);
                  }}
                  className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-2.5 text-sm text-[#0B1F45]"
                >
                  {MONTH_NAMES_EN.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="sched-new-day" className="block text-xs font-semibold text-[#0B1F45] mb-1">
                  Day
                </label>
                <input
                  id="sched-new-day"
                  type="number"
                  min={1}
                  max={MAX_DAYS_BY_MONTH[newMonth - 1]}
                  value={newDay}
                  onChange={(e) => setNewDay(Number(e.target.value))}
                  className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
                />
              </div>
              <div>
                <label htmlFor="sched-new-fajr" className="block text-xs font-semibold text-[#0B1F45] mb-1">
                  Fajr
                </label>
                <input
                  id="sched-new-fajr"
                  type="time"
                  value={newFajr}
                  onChange={(e) => setNewFajr(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-2.5 text-sm font-mono-tabular text-[#0B1F45]"
                />
              </div>
              <div>
                <label htmlFor="sched-new-asr" className="block text-xs font-semibold text-[#0B1F45] mb-1">
                  Asr
                </label>
                <input
                  id="sched-new-asr"
                  type="time"
                  value={newAsr}
                  onChange={(e) => setNewAsr(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-2.5 text-sm font-mono-tabular text-[#0B1F45]"
                />
              </div>
              <div>
                <label htmlFor="sched-new-isha" className="block text-xs font-semibold text-[#0B1F45] mb-1">
                  Isha
                </label>
                <input
                  id="sched-new-isha"
                  type="time"
                  value={newIsha}
                  onChange={(e) => setNewIsha(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-2.5 text-sm font-mono-tabular text-[#0B1F45]"
                />
              </div>
              <button
                type="submit"
                disabled={savingNew}
                className="min-h-[42px] px-4 rounded-xl bg-[#1746B5] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#103A8C] cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                <span>{savingNew ? 'Saving...' : 'Add Date'}</span>
              </button>
            </form>
          </section>

          {/* Filter & Responsive Table / Cards */}
          <section className="rounded-2xl bg-white border border-[#1746B5]/10 overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-[#1746B5]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-sm font-semibold text-[#1746B5]">
                Showing {filteredSchedule.length} of {schedule.length} dates
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-initial min-w-[170px]">
                  <Search className="w-3.5 h-3.5 text-[#1746B5]/60 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search date or time..."
                    aria-label="Search annual schedule"
                    className="w-full min-h-[38px] pl-8 pr-3 rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] text-xs text-[#0B1F45]"
                  />
                </div>
                <select
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(Number(e.target.value))}
                  aria-label="Filter by month"
                  className="min-h-[38px] px-3 rounded-xl border border-[#1746B5]/20 bg-[#F8FBFF] text-xs font-medium text-[#1746B5]"
                >
                  <option value={0}>All Months</option>
                  {MONTH_NAMES_EN.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredSchedule.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#0B1F45]/60">
                No schedule dates match your filter.
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[#F8FBFF] border-b border-[#1746B5]/10 text-xs font-semibold text-[#1746B5]">
                      <tr>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Fajr</th>
                        <th className="py-3 px-4">Asr</th>
                        <th className="py-3 px-4">Isha</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1746B5]/8">
                      {filteredSchedule.map((row) => {
                        const isEditing = editingRowId === row.id;
                        const status = getScheduleRowStatus(
                          row,
                          activeTodayResolved,
                          nextChange,
                          karachiToday.month,
                          karachiToday.day,
                        );
                        return (
                          <tr key={row.id} className={isEditing ? 'bg-[#DBEAFE]/35' : status.kind === 'active' ? 'bg-emerald-50/45 hover:bg-emerald-50/70' : 'hover:bg-[#F8FBFF]/70'}>
                            <td className="py-2.5 px-4 font-medium text-[#0B1F45]">
                              {isEditing ? (
                                <div className="flex items-center gap-1.5">
                                  <select
                                    value={editRowData.month}
                                    onChange={(e) => {
                                      const m = Number(e.target.value);
                                      setEditRowData((d) => ({
                                        ...d,
                                        month: m,
                                        day: Math.min(d.day, MAX_DAYS_BY_MONTH[m - 1]),
                                      }));
                                    }}
                                    className="rounded-lg border border-[#1746B5]/25 bg-white px-2 py-1 text-xs text-[#0B1F45]"
                                  >
                                    {MONTH_NAMES_EN.map((m, i) => (
                                      <option key={m} value={i + 1}>
                                        {m.slice(0, 3)}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="number"
                                    min={1}
                                    max={MAX_DAYS_BY_MONTH[editRowData.month - 1]}
                                    value={editRowData.day}
                                    onChange={(e) =>
                                      setEditRowData((d) => ({ ...d, day: Number(e.target.value) }))
                                    }
                                    className="w-14 rounded-lg border border-[#1746B5]/25 bg-white px-2 py-1 text-xs text-[#0B1F45]"
                                  />
                                </div>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <span className="tabular-nums">{formatDateLabel(row.month, row.day)}</span>
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                      row.is_default_pdf
                                        ? 'bg-[#DBEAFE] text-[#1746B5]'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {row.is_default_pdf ? 'PDF' : 'Edited'}
                                  </span>
                                </div>
                              )}
                            </td>
                            {(['fajr', 'asr', 'isha'] as const).map((field) => (
                              <td key={field} className="py-2.5 px-4 font-mono-tabular">
                                {isEditing ? (
                                  <div className="inline-flex items-center gap-1">
                                    <input
                                      type="time"
                                      value={editRowData[field]}
                                      onChange={(e) =>
                                        setEditRowData((d) => ({ ...d, [field]: e.target.value }))
                                      }
                                      className="rounded-lg border border-[#1746B5]/25 bg-white px-2 py-1 text-xs text-[#0B1F45]"
                                    />
                                    {editRowData[field] && (
                                      <button
                                        type="button"
                                        title={`Clear ${field} (use - carry-forward)`}
                                        onClick={() =>
                                          setEditRowData((d) => ({ ...d, [field]: '' }))
                                        }
                                        className="p-1 text-[#0B1F45]/50 hover:text-red-600 cursor-pointer"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                ) : row[field] ? (
                                  <span className="text-[#1746B5] font-semibold">
                                    {formatTime24To12Client(row[field]!)}
                                  </span>
                                ) : (
                                  <span className="text-[#0B1F45]/40">-</span>
                                )}
                              </td>
                            ))}
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              {status.kind === 'active' ? (
                                <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                                  Active ({status.activePrayers.map((p) => p[0].toUpperCase() + p.slice(1)).join(', ')})
                                </span>
                              ) : status.isNext ? (
                                <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold bg-blue-100 text-[#1746B5]">
                                  Next Change
                                </span>
                              ) : status.kind === 'upcoming' ? (
                                <span className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-medium bg-[#DBEAFE]/60 text-[#1746B5]">
                                  Upcoming
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-600">
                                  Past
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={savingEdit}
                                    onClick={() => handleSaveEdit(row.id)}
                                    className="px-3 py-1.5 rounded-lg bg-[#1746B5] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <Save className="w-3.5 h-3.5" />
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingRowId(null)}
                                    className="px-3 py-1.5 rounded-lg border border-[#1746B5]/25 bg-white text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEditing(row)}
                                    className="px-3 py-1.5 rounded-lg border border-[#1746B5]/20 text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmState({ kind: 'delete', row })}
                                    aria-label={`Delete ${formatDateLabel(row.month, row.day)}`}
                                    className="p-1.5 rounded-lg text-red-700 hover:bg-red-50 inline-flex items-center cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards (no zoom needed) */}
                <div className="md:hidden divide-y divide-[#1746B5]/10">
                  {filteredSchedule.map((row) => {
                    const isEditing = editingRowId === row.id;
                    const status = getScheduleRowStatus(
                      row,
                      activeTodayResolved,
                      nextChange,
                      karachiToday.month,
                      karachiToday.day,
                    );
                    return (
                      <div key={row.id} className={`p-4 space-y-3 ${isEditing ? 'bg-[#DBEAFE]/30' : status.kind === 'active' ? 'bg-emerald-50/45' : ''}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[#0B1F45] text-sm">
                              {formatDateLabel(row.month, row.day)}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                row.is_default_pdf
                                  ? 'bg-[#DBEAFE] text-[#1746B5]'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {row.is_default_pdf ? 'Official' : 'Edited'}
                            </span>
                            {status.kind === 'active' && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-emerald-100 text-emerald-800">
                                Active
                              </span>
                            )}
                            {status.kind !== 'active' && status.isNext && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-blue-100 text-[#1746B5]">
                                Next Change
                              </span>
                            )}
                            {status.kind === 'upcoming' && !status.isNext && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-[#DBEAFE]/60 text-[#1746B5]">
                                Upcoming
                              </span>
                            )}
                          </div>
                          {!isEditing && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => startEditing(row)}
                                className="min-h-[34px] px-3 rounded-lg border border-[#1746B5]/20 text-xs font-semibold text-[#1746B5] cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmState({ kind: 'delete', row })}
                                aria-label={`Delete ${formatDateLabel(row.month, row.day)}`}
                                className="min-h-[34px] min-w-[34px] rounded-lg text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>

                        {isEditing ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-2 gap-2">
                              <select
                                value={editRowData.month}
                                onChange={(e) => {
                                  const m = Number(e.target.value);
                                  setEditRowData((d) => ({
                                    ...d,
                                    month: m,
                                    day: Math.min(d.day, MAX_DAYS_BY_MONTH[m - 1]),
                                  }));
                                }}
                                className="min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2 text-xs text-[#0B1F45]"
                              >
                                {MONTH_NAMES_EN.map((m, i) => (
                                  <option key={m} value={i + 1}>
                                    {m}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                min={1}
                                max={MAX_DAYS_BY_MONTH[editRowData.month - 1]}
                                value={editRowData.day}
                                onChange={(e) =>
                                  setEditRowData((d) => ({ ...d, day: Number(e.target.value) }))
                                }
                                className="min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2.5 text-xs text-[#0B1F45]"
                              />
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              {(['fajr', 'asr', 'isha'] as const).map((field) => (
                                <div key={field}>
                                  <label className="block text-[10px] font-semibold uppercase text-[#1746B5] mb-0.5">
                                    {field}
                                  </label>
                                  <input
                                    type="time"
                                    value={editRowData[field]}
                                    onChange={(e) =>
                                      setEditRowData((d) => ({ ...d, [field]: e.target.value }))
                                    }
                                    className="w-full min-h-[38px] rounded-lg border border-[#1746B5]/25 bg-white px-1.5 text-xs font-mono-tabular text-[#0B1F45]"
                                  />
                                </div>
                              ))}
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={savingEdit}
                                onClick={() => handleSaveEdit(row.id)}
                                className="flex-1 min-h-[40px] rounded-lg bg-[#1746B5] text-white text-xs font-semibold cursor-pointer"
                              >
                                Save Changes
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingRowId(null)}
                                className="flex-1 min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-3 gap-2 text-center">
                            {(['fajr', 'asr', 'isha'] as const).map((field) => (
                              <div key={field} className="rounded-lg bg-[#F8FBFF] border border-[#1746B5]/10 py-2 px-1">
                                <div className="text-[10px] uppercase font-semibold text-[#1746B5]/70">
                                  {field}
                                </div>
                                <div className="font-mono-tabular text-xs font-bold text-[#1746B5] mt-0.5">
                                  {row[field] ? formatTime24To12Client(row[field]!) : '-'}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </>
      )}

      {subTab === 'backups' && (
        <section className="rounded-2xl bg-white border border-[#1746B5]/10 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-[#1746B5]">Schedule Backups &amp; Rollback</h3>
              <p className="text-xs text-[#0B1F45]/65">
                Backups are created automatically before every import, PDF restore, or rollback.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={backupLabel}
                onChange={(e) => setBackupLabel(e.target.value)}
                placeholder="Snapshot label (optional)"
                className="min-h-[40px] px-3 rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] text-xs text-[#0B1F45]"
              />
              <button
                type="button"
                onClick={handleCreateManualBackup}
                className="min-h-[40px] px-4 rounded-xl bg-[#1746B5] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Create Backup
              </button>
            </div>
          </div>

          {loadingMeta ? (
            <div className="py-8 text-center text-sm text-[#0B1F45]/60">Loading backups...</div>
          ) : backups.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#0B1F45]/60">
              No saved backups yet. Create a manual snapshot or make a bulk update to generate one.
            </div>
          ) : (
            <div className="divide-y divide-[#1746B5]/10 border border-[#1746B5]/10 rounded-xl overflow-hidden">
              {backups.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-[#F8FBFF]"
                >
                  <div>
                    <div className="text-sm font-semibold text-[#0B1F45]">
                      #{b.id} - {b.label}
                    </div>
                    <div className="text-xs text-[#0B1F45]/65 font-mono-tabular">
                      {b.created_at} · {b.row_count} dates · by {b.created_by}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmState({ kind: 'rollback', backup: b })}
                    className="min-h-[36px] px-3.5 rounded-lg border border-[#2563EB] text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] cursor-pointer"
                  >
                    Rollback
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {subTab === 'history' && (
        <section className="rounded-2xl bg-white border border-[#1746B5]/10 overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1746B5]/10">
            <h3 className="font-semibold text-[#1746B5]">
              Schedule Modification History ({history.length})
            </h3>
            <p className="text-xs text-[#0B1F45]/65">
              Every add, edit, delete, import, restore, and rollback with old and new values.
            </p>
          </div>
          {loadingMeta ? (
            <div className="py-8 text-center text-sm text-[#0B1F45]/60">Loading history...</div>
          ) : history.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#0B1F45]/60">
              No schedule modifications recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#F8FBFF] border-b border-[#1746B5]/10 font-semibold text-[#1746B5]">
                  <tr>
                    <th className="py-2.5 px-4">Timestamp</th>
                    <th className="py-2.5 px-4">Admin</th>
                    <th className="py-2.5 px-4">Effective Date</th>
                    <th className="py-2.5 px-4">Prayer</th>
                    <th className="py-2.5 px-4">Old Value</th>
                    <th className="py-2.5 px-4">New Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1746B5]/8">
                  {history.map((h) => (
                    <tr key={h.id} className="hover:bg-[#F8FBFF]/60">
                      <td className="py-2.5 px-4 font-mono-tabular whitespace-nowrap text-[#0B1F45]">{h.created_at}</td>
                      <td className="py-2.5 px-4 text-[#0B1F45]">{h.admin_username}</td>
                      <td className="py-2.5 px-4 font-medium text-[#0B1F45]">{h.effective_date}</td>
                      <td className="py-2.5 px-4 uppercase font-semibold text-[#1746B5]">{h.prayer}</td>
                      <td className="py-2.5 px-4 font-mono-tabular text-[#0B1F45]/70">{h.old_value || '-'}</td>
                      <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#1746B5]">{h.new_value || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Confirmation Dialog (Delete / Restore PDF / Rollback) */}
      {confirmState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !confirmBusy && setConfirmState(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-[#1746B5]/15 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-xl font-bold text-[#1746B5]">
              {confirmState.kind === 'delete' && 'Confirm Delete'}
              {confirmState.kind === 'restore' && 'Restore Official PDF Schedule?'}
              {confirmState.kind === 'rollback' && `Rollback to Backup #${confirmState.backup.id}?`}
            </h3>
            <p className="text-sm text-[#0B1F45]/80">
              {confirmState.kind === 'delete' && (
                <>
                  Delete <strong>{formatDateLabel(confirmState.row.month, confirmState.row.day)}</strong> (Fajr{' '}
                  {confirmState.row.fajr ? formatTime24To12Client(confirmState.row.fajr) : '-'}, Asr{' '}
                  {confirmState.row.asr ? formatTime24To12Client(confirmState.row.asr) : '-'}, Isha{' '}
                  {confirmState.row.isha ? formatTime24To12Client(confirmState.row.isha) : '-'})? Previous timings will
                  carry forward automatically for that date.
                </>
              )}
              {confirmState.kind === 'restore' &&
                'This replaces the current schedule with all 50 official Namaz Timings PDF dates. An automatic backup of your current schedule will be saved first so you can roll back anytime.'}
              {confirmState.kind === 'rollback' &&
                `Restore "${confirmState.backup.label}" (${confirmState.backup.row_count} dates)? Your current schedule will be automatically backed up before rolling back.`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmState(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#1746B5]/25 bg-white text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={executeConfirmAction}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
                  confirmState.kind === 'delete' ? 'bg-red-600 hover:bg-red-700' : 'bg-[#1746B5] hover:bg-[#103A8C]'
                }`}
              >
                {confirmBusy
                  ? 'Processing...'
                  : confirmState.kind === 'delete'
                    ? 'Delete Entry'
                    : confirmState.kind === 'restore'
                      ? 'Restore PDF'
                      : 'Confirm Rollback'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import CSV / XLSX Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !importBusy && setImportOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-[#1746B5]/15 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-bold text-[#1746B5]">
                Import Schedule (CSV / XLSX)
              </h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                aria-label="Close import modal"
                className="p-1.5 rounded-lg hover:bg-[#DBEAFE] text-[#1746B5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#0B1F45]/70">
              Expected columns: <strong>Date, Fajr, Asr, Isha</strong> (e.g.{' '}
              <code>01 January, 6:40 AM, 4:45 PM, 7:45 PM</code>). Use <code>-</code> or blank for
              unchanged prayers. Every row is validated before any database write, and an automatic
              backup is saved first.
            </p>
            <div className="space-y-2 text-[#0B1F45]">
              <label className="flex items-center gap-2 text-xs font-medium text-[#0B1F45] cursor-pointer">
                <input
                  type="radio"
                  name="importMode"
                  checked={importMode === 'merge'}
                  onChange={() => setImportMode('merge')}
                  className="accent-[#1746B5]"
                />
                <span>Merge with existing schedule (updates matching dates, adds new ones)</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-[#0B1F45] cursor-pointer">
                <input
                  type="radio"
                  name="importMode"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                  className="accent-[#1746B5]"
                />
                <span>Replace entire schedule (automatic backup created first)</span>
              </label>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx"
              disabled={importBusy}
              onChange={handleImportFile}
              className="w-full text-xs text-[#0B1F45] file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-[#1746B5] file:text-white file:text-xs file:font-semibold file:cursor-pointer"
            />
            {importBusy && (
              <div className="text-xs text-[#1746B5] font-medium">Validating and importing...</div>
            )}
            {importSummary && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                {importSummary}
              </div>
            )}
            {importErrors.length > 0 && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800 space-y-1 max-h-40 overflow-y-auto">
                <div className="font-semibold">Import aborted: no changes were saved:</div>
                {importErrors.map((err, i) => (
                  <div key={i}>• {err}</div>
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-[#1746B5]/25 bg-white text-xs font-semibold text-[#1746B5] hover:bg-[#DBEAFE] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
