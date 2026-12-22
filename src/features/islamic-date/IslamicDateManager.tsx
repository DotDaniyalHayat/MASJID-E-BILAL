import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Globe,
  History,
  Moon,
  RefreshCw,
  RotateCcw,
  Save,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  HIJRI_MONTHS,
  SUPPORTED_COUNTRIES,
  applyHijriDayOffset,
  getCountryProfile,
  getHijriMonthByNumber,
  type HijriMode,
  type ScheduledChangeType,
  type SupportedCountryCode,
} from '../../config/islamic-date-config';
import { adminFetch } from '../../services/authService';

interface ResolvedHijriPayload {
  day: number;
  monthNumber: number;
  monthEn: string;
  monthAr: string;
  year: number;
  weekdayAr: string;
  source: string;
  adjustmentDays: number;
  manualOverrideEnabled: boolean;
  mode: HijriMode;
  countryCode: SupportedCountryCode;
  countryName: string;
  authorityName: string;
  timezone: string;
  localGregorianDate: string;
  localTime24: string;
  maghribTransitionEnabled: boolean;
  afterMaghrib: boolean;
  maghribTime24: string;
  sunsetTime24: string;
  scheduledChangeActive: boolean;
  scheduledChangeLabel: string;
  configVersion: number;
  lastUpdatedAt: string;
  autoCalculated: {
    day: number;
    monthNumber: number;
    monthEn: string;
    monthAr: string;
    year: number;
  };
}

interface CountryRowWithResolved {
  country_code: SupportedCountryCode;
  country_name: string;
  timezone: string;
  authority_name: string;
  mode: HijriMode;
  adjustment_days: number;
  manual_hijri_day: number | null;
  manual_hijri_month_number: number | null;
  manual_hijri_month_en: string | null;
  manual_hijri_month_ar: string | null;
  manual_hijri_year: number | null;
  maghrib_transition_enabled: number;
  updated_by: string;
  updated_at: string;
  resolved: ResolvedHijriPayload;
}

interface ScheduledChangeRow {
  id: number;
  country_code: string;
  effective_gregorian_date: string;
  end_gregorian_date: string | null;
  change_type: ScheduledChangeType;
  adjustment_days: number;
  hijri_day: number | null;
  hijri_month_number: number | null;
  hijri_month_en: string | null;
  hijri_month_ar: string | null;
  hijri_year: number | null;
  note: string;
  status: 'pending' | 'active' | 'completed' | 'cancelled';
  created_by: string;
  applied_at: string | null;
  created_at: string;
}

interface AuditLogRow {
  id: number;
  country_code: string;
  previous_date: string;
  new_date: string;
  adjustment_applied: number;
  mode: string;
  change_source: string;
  admin_username: string;
  details: string;
  created_at: string;
}

interface HijriAdminOverview {
  selectedCountry: SupportedCountryCode;
  configVersion: number;
  lastSynchronizedAt: string;
  settings: CountryRowWithResolved;
  resolved: ResolvedHijriPayload;
  countries: CountryRowWithResolved[];
  schedules: ScheduledChangeRow[];
  auditLogs: AuditLogRow[];
}

interface IslamicDateManagerProps {
  onNotify: (type: 'ok' | 'err', text: string) => void;
  onDataUpdated: () => void;
}

const COMMON_TIMEZONES = [
  'Asia/Karachi',
  'Asia/Riyadh',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Europe/London',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Kuala_Lumpur',
  'Australia/Sydney',
  'UTC',
];

function broadcastHijriUpdate(configVersion: number, countryCode: string) {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('masjid_hijri_sync');
      ch.postMessage({ type: 'hijri-updated', configVersion, countryCode, ts: Date.now() });
      ch.close();
    }
  } catch {
    // Ignore if BroadcastChannel is unavailable
  }
}

export const IslamicDateManager: React.FC<IslamicDateManagerProps> = ({
  onNotify,
  onDataUpdated,
}) => {
  const [selectedCountry, setSelectedCountry] = useState<SupportedCountryCode>('PK');
  const [overview, setOverview] = useState<HijriAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Editable form state for the selected country
  const [mode, setMode] = useState<HijriMode>('auto');
  const [adjustmentDays, setAdjustmentDays] = useState<number>(0);
  const [customAdjInput, setCustomAdjInput] = useState<string>('0');
  const [manualDay, setManualDay] = useState<string>('1');
  const [manualMonthNumber, setManualMonthNumber] = useState<number>(7);
  const [manualMonthAr, setManualMonthAr] = useState<string>(HIJRI_MONTHS[6].ar);
  const [manualYear, setManualYear] = useState<string>('1448');
  const [authorityName, setAuthorityName] = useState<string>('');
  const [customAuthority, setCustomAuthority] = useState<string>('');
  const [timezone, setTimezone] = useState<string>('Asia/Karachi');
  const [maghribTransition, setMaghribTransition] = useState<boolean>(true);

  const [previewResult, setPreviewResult] = useState<ResolvedHijriPayload | null>(null);
  const [confirmManualOpen, setConfirmManualOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Scheduled change form state
  const [editingScheduleId, setEditingScheduleId] = useState<number | null>(null);
  const [schedCountry, setSchedCountry] = useState<SupportedCountryCode>('PK');
  const [schedEffectiveDate, setSchedEffectiveDate] = useState<string>('');
  const [schedEndDate, setSchedEndDate] = useState<string>('');
  const [schedType, setSchedType] = useState<ScheduledChangeType>('manual_date');
  const [schedAdj, setSchedAdj] = useState<string>('1');
  const [schedDay, setSchedDay] = useState<string>('1');
  const [schedMonth, setSchedMonth] = useState<number>(7);
  const [schedYear, setSchedYear] = useState<string>('1448');
  const [schedNote, setSchedNote] = useState<string>('');
  const [schedSaving, setSchedSaving] = useState(false);

  const countryProfile = useMemo(() => getCountryProfile(selectedCountry), [selectedCountry]);

  const hydrateFormFromRow = useCallback((row: CountryRowWithResolved) => {
    const profile = getCountryProfile(row.country_code);
    const activeMode: HijriMode = ['auto', 'adjustment', 'manual'].includes(row.mode)
      ? row.mode
      : 'auto';
    setMode(activeMode);
    const adj = Number(row.adjustment_days || 0);
    setAdjustmentDays(adj);
    setCustomAdjInput(String(adj));

    const auto = row.resolved?.autoCalculated;
    const mNum =
      Number(row.manual_hijri_month_number || 0) || auto?.monthNumber || 7;
    const mInfo = getHijriMonthByNumber(mNum);
    setManualDay(String(row.manual_hijri_day || auto?.day || 1));
    setManualMonthNumber(mInfo.number);
    setManualMonthAr(row.manual_hijri_month_ar || mInfo.ar);
    setManualYear(String(row.manual_hijri_year || auto?.year || 1448));

    const auth = row.authority_name || profile.defaultAuthority;
    if (profile.authorities.includes(auth)) {
      setAuthorityName(auth);
      setCustomAuthority('');
    } else {
      setAuthorityName('__custom__');
      setCustomAuthority(auth);
    }
    setTimezone(row.timezone || profile.timezone);
    setMaghribTransition(Number(row.maghrib_transition_enabled) === 1);
    setPreviewResult(null);
  }, []);

  const loadOverview = useCallback(
    async (country: SupportedCountryCode = selectedCountry) => {
      setLoading(true);
      try {
        const res = await adminFetch(`/api/admin/hijri/overview?country=${country}`);
        if (!res.ok) {
          throw new Error('Failed to load Islamic date configuration');
        }
        const data = (await res.json()) as HijriAdminOverview;
        setOverview(data);
        const target =
          data.countries.find((c) => c.country_code === country) || data.countries[0];
        if (target) {
          hydrateFormFromRow(target);
          setSchedEffectiveDate((prev) => prev || target.resolved.localGregorianDate);
          setSchedCountry(country);
          if (target.resolved.autoCalculated?.year) {
            setSchedYear((prev) => prev || String(target.resolved.autoCalculated.year));
          }
        }
      } catch (err) {
        onNotify('err', (err as Error).message || 'Unable to load Islamic Date settings');
      } finally {
        setLoading(false);
      }
    },
    [selectedCountry, hydrateFormFromRow, onNotify],
  );

  useEffect(() => {
    loadOverview(selectedCountry);
  }, [selectedCountry, loadOverview]);

  const effectiveAuthority =
    authorityName === '__custom__'
      ? customAuthority.trim() || countryProfile.defaultAuthority
      : authorityName || countryProfile.defaultAuthority;

  const selectedMonthInfo = getHijriMonthByNumber(manualMonthNumber);

  const buildPayload = (resetToApi = false) => ({
    countryCode: selectedCountry,
    mode,
    adjustmentDays: mode === 'manual' ? 0 : adjustmentDays,
    manualOverrideEnabled: mode === 'manual',
    manualHijriDay: mode === 'manual' ? Number(manualDay) : null,
    manualHijriMonthNumber: mode === 'manual' ? selectedMonthInfo.number : null,
    manualHijriMonthEn: mode === 'manual' ? selectedMonthInfo.en : null,
    manualHijriMonthAr: mode === 'manual' ? manualMonthAr.trim() || selectedMonthInfo.ar : null,
    manualHijriYear: mode === 'manual' ? Number(manualYear) : null,
    authorityName: effectiveAuthority,
    timezone,
    maghribTransitionEnabled: maghribTransition,
    resetToApi,
  });

  const handlePreview = async () => {
    setStatusBanner(null);
    try {
      const res = await adminFetch('/api/admin/hijri/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload(false)),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || 'Preview failed';
        setStatusBanner({ type: 'err', text: msg });
        return onNotify('err', msg);
      }
      setPreviewResult(json.preview as ResolvedHijriPayload);
      setStatusBanner({ type: 'ok', text: 'Preview updated: click Save Changes to publish live.' });
    } catch (err) {
      const msg = (err as Error).message || 'Preview failed';
      setStatusBanner({ type: 'err', text: msg });
      onNotify('err', msg);
    }
  };

  const commitSave = async (resetToApi = false) => {
    setSaving(true);
    setConfirmManualOpen(false);
    setStatusBanner(null);
    try {
      const res = await adminFetch('/api/admin/hijri', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload(resetToApi)),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || 'Failed to Save';
        setStatusBanner({ type: 'err', text: msg });
        return onNotify('err', msg);
      }
      const nextVersion = Number(json.configVersion || 1);
      broadcastHijriUpdate(nextVersion, selectedCountry);
      const successMsg = resetToApi
        ? `Saved Successfully: ${countryProfile.nameEn} reset to Automatic Mode`
        : mode === 'manual'
          ? `Saved Successfully: Manual Date Active for ${countryProfile.nameEn}`
          : mode === 'adjustment' || adjustmentDays !== 0
            ? `Saved Successfully: Adjustment Applied (${adjustmentDays > 0 ? `+${adjustmentDays}` : adjustmentDays}d)`
            : `Saved Successfully: Automatic Mode Active for ${countryProfile.nameEn}`;
      setStatusBanner({ type: 'ok', text: successMsg });
      onNotify('ok', successMsg);
      await loadOverview(selectedCountry);
      onDataUpdated();
    } catch (err) {
      const msg = (err as Error).message || 'Failed to Save';
      setStatusBanner({ type: 'err', text: msg });
      onNotify('err', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = () => {
    if (mode === 'manual') {
      const d = Number(manualDay);
      const y = Number(manualYear);
      if (!Number.isInteger(d) || d < 1 || d > 30 || !Number.isInteger(y) || y < 1300 || y > 1600) {
        const msg = 'Enter a valid Hijri Day (1–30) and Year (1300–1600).';
        setStatusBanner({ type: 'err', text: msg });
        return onNotify('err', msg);
      }
      setConfirmManualOpen(true);
      return;
    }
    void commitSave(false);
  };

  const handleCancelChanges = () => {
    if (overview?.settings) {
      hydrateFormFromRow(overview.settings);
      setStatusBanner({ type: 'ok', text: 'Unsaved edits discarded.' });
    }
  };

  const handleQuickAdjustment = (val: number) => {
    setAdjustmentDays(val);
    setCustomAdjInput(String(val));
    setMode(val === 0 ? 'auto' : 'adjustment');
    setPreviewResult(null);
  };

  const handleCustomAdjChange = (raw: string) => {
    setCustomAdjInput(raw);
    if (raw === '' || raw === '-') return;
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= -30 && parsed <= 30) {
      setAdjustmentDays(parsed);
      setMode(parsed === 0 ? 'auto' : 'adjustment');
      setPreviewResult(null);
    }
  };

  const resetScheduleForm = () => {
    setEditingScheduleId(null);
    setSchedCountry(selectedCountry);
    setSchedEffectiveDate(overview?.resolved.localGregorianDate || '');
    setSchedEndDate('');
    setSchedType('manual_date');
    setSchedAdj('1');
    setSchedDay('1');
    setSchedMonth(7);
    setSchedYear(String(overview?.resolved.autoCalculated.year || 1448));
    setSchedNote('');
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSchedSaving(true);
    try {
      const endpoint = editingScheduleId
        ? `/api/admin/hijri/schedules/${editingScheduleId}`
        : '/api/admin/hijri/schedules';
      const method = editingScheduleId ? 'PUT' : 'POST';
      const res = await adminFetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: schedCountry,
          effectiveGregorianDate: schedEffectiveDate,
          endGregorianDate: schedEndDate || null,
          changeType: schedType,
          adjustmentDays: schedType === 'adjustment' ? Number(schedAdj) : 0,
          hijriDay: schedType === 'manual_date' ? Number(schedDay) : null,
          hijriMonthNumber: schedType === 'manual_date' ? schedMonth : null,
          hijriYear: schedType === 'manual_date' ? Number(schedYear) : null,
          note: schedNote,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        return onNotify('err', json.error || 'Failed to save scheduled change');
      }
      onNotify(
        'ok',
        editingScheduleId ? 'Scheduled change updated' : 'Scheduled change saved',
      );
      resetScheduleForm();
      broadcastHijriUpdate((overview?.configVersion || 1) + 1, schedCountry);
      await loadOverview(selectedCountry);
      onDataUpdated();
    } catch (err) {
      onNotify('err', (err as Error).message || 'Failed to save schedule');
    } finally {
      setSchedSaving(false);
    }
  };

  const handleEditSchedule = (s: ScheduledChangeRow) => {
    setEditingScheduleId(s.id);
    setSchedCountry((s.country_code as SupportedCountryCode) || 'PK');
    setSchedEffectiveDate(s.effective_gregorian_date);
    setSchedEndDate(s.end_gregorian_date || '');
    setSchedType(s.change_type);
    setSchedAdj(String(s.adjustment_days || 0));
    setSchedDay(String(s.hijri_day || 1));
    setSchedMonth(Number(s.hijri_month_number || 7));
    setSchedYear(String(s.hijri_year || 1448));
    setSchedNote(s.note || '');
  };

  const handleDeleteSchedule = async (id: number) => {
    const res = await adminFetch(`/api/admin/hijri/schedules/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok) return onNotify('err', json.error || 'Failed to delete schedule');
    onNotify('ok', 'Scheduled change deleted');
    await loadOverview(selectedCountry);
    onDataUpdated();
  };

  const handleRunSchedulerNow = async () => {
    const res = await adminFetch('/api/admin/hijri/schedules/run', { method: 'POST' });
    const json = await res.json();
    if (!res.ok) return onNotify('err', json.error || 'Scheduler execution failed');
    onNotify(
      'ok',
      `Scheduler checked (${json.appliedCount || 0} applied, ${json.completedCount || 0} completed)`,
    );
    broadcastHijriUpdate((overview?.configVersion || 1) + 1, selectedCountry);
    await loadOverview(selectedCountry);
    onDataUpdated();
  };

  if (loading && !overview) {
    return (
      <div className="rounded-2xl bg-white border border-[#1746B5]/15 p-8 text-center text-sm text-[#0B1F45]/70">
        Loading centralized Islamic Date Management...
      </div>
    );
  }

  const current = overview?.resolved;
  const activeDisplay = previewResult || current;
  const activeModeBadge =
    current?.mode === 'manual'
      ? { label: 'Manual Mode Active', cls: 'bg-amber-100 text-amber-900 border-amber-300' }
      : current?.mode === 'adjustment' || (current?.adjustmentDays ?? 0) !== 0
        ? {
            label: `Adjustment Applied (${(current?.adjustmentDays ?? 0) > 0 ? `+${current?.adjustmentDays}` : current?.adjustmentDays}d)`,
            cls: 'bg-blue-100 text-[#103A8C] border-[#2563EB]/30',
          }
        : { label: 'Automatic Mode Active', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' };

  return (
    <div className="space-y-5">
      {/* Header & Global Sync Status */}
      <section className="rounded-2xl bg-gradient-to-br from-[#0B1F45] via-[#103A8C] to-[#1746B5] text-white p-5 sm:p-6 shadow-lg border border-[#93C5FD]/25">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#93C5FD]">
              <Moon className="w-4 h-4" />
              Centralized Islamic Date Management
            </div>
            <h2 className="font-display text-2xl font-bold text-white">
              {countryProfile.nameEn} Hijri Calendar Control
            </h2>
            <p className="text-xs text-[#DBEAFE]/85 max-w-2xl">
              Changes saved here persist in the central database and automatically synchronize across
              the homepage, header, prayer timetable, TV Display Mode, mobile/desktop layouts, and
              installed PWA. TV Display remains locked to Pakistan (Asia/Karachi).
            </p>
          </div>
          <div className="flex flex-col items-start sm:items-end gap-2">
            <span className={`px-3 py-1 rounded-md text-xs font-bold border ${activeModeBadge.cls}`}>
              {activeModeBadge.label}
            </span>
            {current?.scheduledChangeActive && (
              <span className="px-3 py-1 rounded-md text-xs font-semibold bg-indigo-200 text-indigo-950">
                Scheduled Change Active
              </span>
            )}
            <div className="text-[11px] text-[#BFDBFE] flex items-center gap-1.5">
              <RefreshCw className="w-3 h-3" />
              Last Synchronized:{' '}
              {overview?.lastSynchronizedAt
                ? new Date(overview.lastSynchronizedAt).toLocaleString()
                : 'Just now'}
              {' · '}v{overview?.configVersion ?? 1}
            </div>
          </div>
        </div>
      </section>

      {statusBanner && (
        <div
          className={`rounded-xl px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 border ${
            statusBanner.type === 'ok'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-red-50 text-red-900 border-red-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {statusBanner.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            {statusBanner.text}
          </span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-xs underline opacity-75 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Country Selector Strip */}
      <section className="rounded-2xl bg-white border border-[#1746B5]/12 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1746B5]">
          <Globe className="w-4 h-4" />
          Country / Region Configuration (Independent Settings Per Country)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {SUPPORTED_COUNTRIES.map((c) => {
            const cRow = overview?.countries.find((item) => item.country_code === c.code);
            const isSelected = selectedCountry === c.code;
            return (
              <button
                key={c.code}
                type="button"
                onClick={() => setSelectedCountry(c.code)}
                className={`rounded-xl px-3 py-2.5 text-left border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#1746B5] text-white border-[#1746B5] shadow-md'
                    : 'bg-[#F8FBFF] text-[#0B1F45] border-[#1746B5]/15 hover:border-[#2563EB]/45'
                }`}
              >
                <div className="text-xs font-bold flex items-center justify-between gap-1">
                  <span>{c.code === 'PK' ? 'PK ★' : c.code}</span>
                  {cRow && cRow.mode !== 'auto' && (
                    <span
                      className={`text-[9px] px-1.5 py-0.5 rounded font-semibold uppercase ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-[#DBEAFE] text-[#103A8C]'
                      }`}
                    >
                      {cRow.mode === 'manual' ? 'Manual' : `${cRow.adjustment_days > 0 ? `+${cRow.adjustment_days}` : cRow.adjustment_days}d`}
                    </span>
                  )}
                </div>
                <div className={`text-[11px] truncate ${isSelected ? 'text-[#DBEAFE]' : 'text-[#0B1F45]/75'}`}>
                  {c.nameEn}
                </div>
                {cRow?.resolved?.day ? (
                  <div className={`text-[10px] mt-0.5 truncate font-medium ${isSelected ? 'text-[#93C5FD]' : 'text-[#1746B5]'}`}>
                    {cRow.resolved.day} {cRow.resolved.monthEn}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      </section>

      {/* Preview Cards: Currently Displayed vs Automatically Calculated */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-[#1746B5]/15 p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#1746B5] flex items-center gap-1.5">
              <Calendar className="w-4 h-4" />
              {previewResult ? 'Previewing Proposed Date' : 'Currently Displayed Hijri Date'}
            </span>
            {previewResult && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">
                Unsaved Preview
              </span>
            )}
          </div>
          <div className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F45]">
            {activeDisplay?.day} {activeDisplay?.monthEn} {activeDisplay?.year} AH
          </div>
          <div className="font-arabic text-xl text-[#1746B5]" dir="rtl" lang="ar">
            {activeDisplay?.day} {activeDisplay?.monthAr} {activeDisplay?.year} هـ
          </div>
          <div className="text-xs text-[#0B1F45]/70 space-y-0.5 pt-2 border-t border-[#1746B5]/10">
            <div>
              <strong>Gregorian ({activeDisplay?.timezone}):</strong>{' '}
              {activeDisplay?.localGregorianDate} · Local Time {activeDisplay?.localTime24}
            </div>
            <div>
              <strong>Authority:</strong> {activeDisplay?.authorityName}
            </div>
            <div className="flex items-center gap-1.5">
              {activeDisplay?.afterMaghrib ? (
                <Moon className="w-3.5 h-3.5 text-indigo-600" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-amber-600" />
              )}
              <span>
                {activeDisplay?.mode === 'manual'
                  ? 'Manual date locked: stays exact until disabled or replaced by a schedule'
                  : activeDisplay?.maghribTransitionEnabled
                    ? activeDisplay?.afterMaghrib
                      ? `After Maghrib (${activeDisplay.maghribTime24}): rolled over to next Islamic day`
                      : `Before Maghrib (${activeDisplay.maghribTime24}): current Islamic day active`
                    : 'Maghrib rollover disabled (follows Gregorian date boundary)'}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-[#F8FBFF] border border-[#1746B5]/12 p-5 space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-[#0B1F45]/70 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#1746B5]" />
            Automatic Calculated Date (Unadjusted)
          </div>
          <div className="font-display text-2xl font-bold text-[#0B1F45]">
            {current?.autoCalculated.day} {current?.autoCalculated.monthEn}{' '}
            {current?.autoCalculated.year} AH
          </div>
          <div className="font-arabic text-lg text-[#103A8C]" dir="rtl" lang="ar">
            {current?.autoCalculated.day} {current?.autoCalculated.monthAr}{' '}
            {current?.autoCalculated.year} هـ
          </div>
          <div className="text-xs text-[#0B1F45]/70 space-y-0.5 pt-2 border-t border-[#1746B5]/10">
            <div>
              <strong>Region:</strong> {countryProfile.nameEn} ({countryProfile.defaultCity})
            </div>
            <div>
              <strong>Sunset / Maghrib Time:</strong> {current?.sunsetTime24 || '-'} /{' '}
              {current?.maghribTime24 || '-'} ({current?.timezone})
            </div>
            <div>
              <strong>Last Updated:</strong>{' '}
              {current?.lastUpdatedAt ? new Date(current.lastUpdatedAt).toLocaleString() : '-'}
            </div>
          </div>
        </div>
      </div>

      {/* Main Date Configuration Form */}
      <section className="rounded-2xl bg-white border border-[#1746B5]/15 p-5 sm:p-6 space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#0B1F45] mb-1.5">
              Selected Date Authority
            </label>
            <select
              value={authorityName}
              onChange={(e) => setAuthorityName(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            >
              {countryProfile.authorities.map((auth) => (
                <option key={auth} value={auth}>
                  {auth}
                </option>
              ))}
              <option value="__custom__">Custom Committee / Authority...</option>
            </select>
            {authorityName === '__custom__' && (
              <input
                type="text"
                value={customAuthority}
                onChange={(e) => setCustomAuthority(e.target.value)}
                placeholder="Enter official moon-sighting authority name"
                className="mt-2 w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F45] mb-1.5">
                Timezone ({selectedCountry === 'PK' ? 'TV Display Locked' : 'Country Local'})
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                disabled={selectedCountry === 'PK'}
                className="w-full min-h-[44px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45] disabled:opacity-65"
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <label className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#1746B5]/20 bg-[#F8FBFF] flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={maghribTransition}
                  onChange={(e) => {
                    setMaghribTransition(e.target.checked);
                    setPreviewResult(null);
                  }}
                  className="w-4 h-4 accent-[#1746B5]"
                />
                <span className="text-xs font-semibold text-[#0B1F45]">
                  Change date at Maghrib / Sunset
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* Mode Selector */}
        <div className="space-y-2 pt-3 border-t border-[#1746B5]/10">
          <div className="text-xs font-bold uppercase tracking-wider text-[#0B1F45]/75">
            Date Management Mode
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  id: 'auto' as HijriMode,
                  title: '1. Automatic Mode',
                  desc: 'Uses selected authority date & auto-updates at local Islamic day.',
                },
                {
                  id: 'adjustment' as HijriMode,
                  title: '2. Manual Adjustment Mode',
                  desc: 'Keeps automatic source and applies a day offset (-30 to +30).',
                },
                {
                  id: 'manual' as HijriMode,
                  title: '3. Manual Date Mode',
                  desc: 'Displays exact Hijri date selected below; never overwritten by API.',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setMode(opt.id);
                  if (opt.id === 'auto') {
                    setAdjustmentDays(0);
                    setCustomAdjInput('0');
                  }
                  setPreviewResult(null);
                }}
                className={`rounded-xl p-3.5 text-left border transition-all cursor-pointer ${
                  mode === opt.id
                    ? 'bg-[#1746B5] text-white border-[#1746B5] shadow-md'
                    : 'bg-[#F8FBFF] text-[#0B1F45] border-[#1746B5]/15 hover:border-[#2563EB]/45'
                }`}
              >
                <div className="text-sm font-bold">{opt.title}</div>
                <div
                  className={`text-[11px] mt-0.5 ${mode === opt.id ? 'text-[#DBEAFE]' : 'text-[#0B1F45]/65'}`}
                >
                  {opt.desc}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Date Adjustment Controls (shown for auto/adjustment modes) */}
        {mode !== 'manual' && (
          <div className="space-y-4 pt-3 border-t border-[#1746B5]/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-[#0B1F45]/80">
                Date Adjustment Controls (-30 to +30 Days)
              </div>
              <div className="text-xs text-[#1746B5] font-semibold">
                Current Applied Offset: {adjustmentDays > 0 ? `+${adjustmentDays}` : adjustmentDays} day(s)
              </div>
            </div>

            {/* Quick action buttons matching exact prompt specifications */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {[
                { val: -1, label: 'Previous Day (-1)' },
                { val: 1, label: 'Next Day (+1)' },
                { val: -2, label: 'Backward 2 Days (-2)' },
                { val: 2, label: 'Forward 2 Days (+2)' },
                { val: -3, label: 'Backward 3 Days (-3)' },
                { val: 3, label: 'Forward 3 Days (+3)' },
                { val: 0, label: 'Reset to Auto (0)' },
              ].map(({ val, label }) => {
                const isSelected = adjustmentDays === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleQuickAdjustment(val)}
                    className={`min-h-[46px] px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-all flex flex-col items-center justify-center text-center ${
                      isSelected
                        ? 'bg-[#1746B5] text-white border-[#1746B5] shadow-md ring-2 ring-[#93C5FD]/40'
                        : 'bg-[#F8FBFF] text-[#0B1F45] border-[#1746B5]/20 hover:bg-[#DBEAFE]/70 hover:border-[#2563EB]/40'
                    }`}
                  >
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Custom Adjustment with Stepper & Dynamic Calculation Preview */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F8FBFF] border border-[#1746B5]/15">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#0B1F45]">Custom Adjustment:</span>
                <div className="inline-flex items-center rounded-xl border border-[#1746B5]/30 bg-white overflow-hidden shadow-inner">
                  <button
                    type="button"
                    onClick={() => handleQuickAdjustment(Math.max(-30, adjustmentDays - 1))}
                    disabled={adjustmentDays <= -30}
                    className="w-10 h-10 flex items-center justify-center font-bold text-[#1746B5] hover:bg-[#DBEAFE] disabled:opacity-40 cursor-pointer text-base"
                    title="Subtract 1 day"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={-30}
                    max={30}
                    value={customAdjInput}
                    onChange={(e) => handleCustomAdjChange(e.target.value)}
                    className="w-16 h-10 text-center font-mono-tabular font-bold text-sm text-[#0B1F45] focus:outline-none border-x border-[#1746B5]/20"
                  />
                  <button
                    type="button"
                    onClick={() => handleQuickAdjustment(Math.min(30, adjustmentDays + 1))}
                    disabled={adjustmentDays >= 30}
                    className="w-10 h-10 flex items-center justify-center font-bold text-[#1746B5] hover:bg-[#DBEAFE] disabled:opacity-40 cursor-pointer text-base"
                    title="Add 1 day"
                  >
                    +
                  </button>
                </div>
                <span className="text-xs text-[#0B1F45]/60">days</span>
              </div>

              {/* Dynamic live calculation result */}
              {current?.autoCalculated && (
                <div className="text-xs text-[#0B1F45]/85 bg-white px-3.5 py-2 rounded-lg border border-[#1746B5]/15 flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold text-[#1746B5]">Live Calculation:</span>
                  <span>
                    Auto <strong>{current.autoCalculated.day} {current.autoCalculated.monthEn}</strong>
                    {adjustmentDays !== 0 ? (
                      <>
                        {' '}+ ({adjustmentDays > 0 ? `+${adjustmentDays}` : adjustmentDays}d) →{' '}
                        <strong className="text-[#103A8C]">
                          {applyHijriDayOffset(current.autoCalculated, adjustmentDays).day}{' '}
                          {applyHijriDayOffset(current.autoCalculated, adjustmentDays).monthEn}{' '}
                          {applyHijriDayOffset(current.autoCalculated, adjustmentDays).year} AH
                        </strong>
                      </>
                    ) : (
                      ' (No offset applied)'
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="text-[11px] text-[#0B1F45]/70 bg-blue-50/70 border border-blue-100 rounded-lg p-2.5 space-y-1">
              <div>
                <strong>Adjustment Rule:</strong> The configured day adjustment applies consistently wherever {countryProfile.nameEn}&apos;s Hijri date is displayed across the website.
              </div>
              <div>
                Example: If the automatically calculated date is <strong>10 Rajab</strong>, setting adjustment to <strong>-1</strong> displays <strong>9 Rajab</strong>; setting <strong>+1</strong> displays <strong>11 Rajab</strong>; setting <strong>+2</strong> displays <strong>12 Rajab</strong>.
              </div>
            </div>
          </div>
        )}

        {/* Manual Date Configuration */}
        {mode === 'manual' && (
          <div className="space-y-3 pt-3 border-t border-[#1746B5]/10">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-800">
              Manual Hijri Date Override
            </div>
            <p className="text-[11px] text-amber-900/85 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              While Manual Date Mode is active, the exact date below remains displayed across all
              connected devices and is not overwritten by automatic API refreshes or Maghrib
              rollover until you switch back to Automatic Mode or a scheduled change executes.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0B1F45] mb-1">
                  Hijri Day (1–30)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={manualDay}
                  onChange={(e) => {
                    setManualDay(e.target.value);
                    setPreviewResult(null);
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B1F45] mb-1">
                  Hijri Month
                </label>
                <select
                  value={manualMonthNumber}
                  onChange={(e) => {
                    const m = getHijriMonthByNumber(Number(e.target.value));
                    setManualMonthNumber(m.number);
                    setManualMonthAr(m.ar);
                    setPreviewResult(null);
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
                >
                  {HIJRI_MONTHS.map((m) => (
                    <option key={m.number} value={m.number}>
                      {m.number}. {m.en} ({m.ur})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B1F45] mb-1">
                  Arabic Month Label
                </label>
                <input
                  type="text"
                  dir="rtl"
                  lang="ar"
                  value={manualMonthAr}
                  onChange={(e) => {
                    setManualMonthAr(e.target.value);
                    setPreviewResult(null);
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm font-arabic text-[#0B1F45]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B1F45] mb-1">
                  Hijri Year
                </label>
                <input
                  type="number"
                  min={1300}
                  max={1600}
                  value={manualYear}
                  onChange={(e) => {
                    setManualYear(e.target.value);
                    setPreviewResult(null);
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
                />
              </div>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[#1746B5]/10">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveClick}
            className="min-h-[44px] px-5 rounded-xl bg-[#1746B5] text-white text-sm font-semibold hover:bg-[#103A8C] disabled:opacity-60 inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handlePreview}
            className="min-h-[44px] px-4 rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] text-[#1746B5] text-sm font-semibold hover:bg-[#DBEAFE] inline-flex items-center gap-2 cursor-pointer"
          >
            <Eye className="w-4 h-4" />
            Preview Changes
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleCancelChanges}
            className="min-h-[44px] px-4 rounded-xl border border-[#0B1F45]/15 text-[#0B1F45]/80 text-sm font-medium hover:bg-slate-100 inline-flex items-center gap-2 cursor-pointer"
          >
            <X className="w-4 h-4" />
            Cancel
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => commitSave(true)}
            className="min-h-[44px] px-4 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-900 text-sm font-semibold hover:bg-emerald-100 inline-flex items-center gap-2 cursor-pointer ml-auto"
          >
            <RotateCcw className="w-4 h-4" />
            Reset to Automatic
          </button>
        </div>
      </section>

      {/* Manual Override Confirmation Dialog */}
      {confirmManualOpen && (
        <div
          className="fixed inset-0 z-[10100] bg-[#040E22]/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setConfirmManualOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-[#1746B5]/20 p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-[#0B1F45]">
                  Publish Manual Hijri Date?
                </h3>
                <p className="text-xs text-[#0B1F45]/75 mt-1">
                  This will immediately display{' '}
                  <strong>
                    {manualDay} {selectedMonthInfo.en} {manualYear} AH
                  </strong>{' '}
                  for <strong>{countryProfile.nameEn}</strong> across all connected devices and
                  prevent automatic API refreshes from overwriting it until you switch back to
                  Automatic Mode.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmManualOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[#0B1F45]/20 text-sm font-medium text-[#0B1F45] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => commitSave(false)}
                className="min-h-[40px] px-5 rounded-xl bg-[#1746B5] text-white text-sm font-semibold hover:bg-[#103A8C] cursor-pointer"
              >
                Confirm & Publish
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scheduled Date Changes */}
      <section className="rounded-2xl bg-white border border-[#1746B5]/15 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-bold text-[#1746B5] flex items-center gap-2">
              <CalendarClock className="w-5 h-5" />
              Scheduled Date Changes
            </h3>
            <p className="text-xs text-[#0B1F45]/65">
              Schedule future Hijri dates or temporary adjustments. Rules execute automatically via
              server cron & request evaluation even when the Admin Panel is closed.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunSchedulerNow}
            className="min-h-[38px] px-3.5 rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] text-[#1746B5] text-xs font-semibold hover:bg-[#DBEAFE] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Run Scheduler Now
          </button>
        </div>

        <form onSubmit={handleSaveSchedule} className="rounded-xl bg-[#F8FBFF] border border-[#1746B5]/12 p-4 space-y-3">
          <div className="text-xs font-bold text-[#0B1F45]">
            {editingScheduleId ? `Edit Scheduled Change #${editingScheduleId}` : 'Add Scheduled Change'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#0B1F45] mb-1">Country</label>
              <select
                value={schedCountry}
                onChange={(e) => setSchedCountry(e.target.value as SupportedCountryCode)}
                className="w-full min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2.5 text-xs text-[#0B1F45]"
              >
                {SUPPORTED_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0B1F45] mb-1">
                Effective Gregorian Date
              </label>
              <input
                type="date"
                required
                value={schedEffectiveDate}
                onChange={(e) => setSchedEffectiveDate(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2.5 text-xs text-[#0B1F45]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0B1F45] mb-1">
                End Date (Optional / Temporary)
              </label>
              <input
                type="date"
                value={schedEndDate}
                onChange={(e) => setSchedEndDate(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2.5 text-xs text-[#0B1F45]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0B1F45] mb-1">Action Type</label>
              <select
                value={schedType}
                onChange={(e) => setSchedType(e.target.value as ScheduledChangeType)}
                className="w-full min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2.5 text-xs text-[#0B1F45]"
              >
                <option value="manual_date">Set Specific Hijri Date</option>
                <option value="adjustment">Apply Day Adjustment</option>
                <option value="reset_auto">Reset to Automatic</option>
              </select>
            </div>
          </div>

          {schedType === 'manual_date' && (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#0B1F45] mb-1">Hijri Day</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  required
                  value={schedDay}
                  onChange={(e) => setSchedDay(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2.5 text-xs text-[#0B1F45]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#0B1F45] mb-1">Hijri Month</label>
                <select
                  value={schedMonth}
                  onChange={(e) => setSchedMonth(Number(e.target.value))}
                  className="w-full min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2.5 text-xs text-[#0B1F45]"
                >
                  {HIJRI_MONTHS.map((m) => (
                    <option key={m.number} value={m.number}>
                      {m.number}. {m.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#0B1F45] mb-1">Hijri Year</label>
                <input
                  type="number"
                  min={1300}
                  max={1600}
                  required
                  value={schedYear}
                  onChange={(e) => setSchedYear(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2.5 text-xs text-[#0B1F45]"
                />
              </div>
            </div>
          )}

          {schedType === 'adjustment' && (
            <div className="max-w-xs">
              <label className="block text-[11px] font-semibold text-[#0B1F45] mb-1">
                Adjustment Days (-30 to +30)
              </label>
              <input
                type="number"
                min={-30}
                max={30}
                required
                value={schedAdj}
                onChange={(e) => setSchedAdj(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-2.5 text-xs text-[#0B1F45]"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={schedNote}
              onChange={(e) => setSchedNote(e.target.value)}
              placeholder="Optional note (e.g., 1 Rajab moon sighting announcement)"
              className="flex-1 min-w-[200px] min-h-[40px] rounded-lg border border-[#1746B5]/25 bg-white px-3 text-xs text-[#0B1F45]"
            />
            <button
              type="submit"
              disabled={schedSaving}
              className="min-h-[40px] px-4 rounded-lg bg-[#1746B5] text-white text-xs font-semibold hover:bg-[#103A8C] cursor-pointer"
            >
              {schedSaving
                ? 'Saving...'
                : editingScheduleId
                  ? 'Update Schedule'
                  : 'Schedule Change'}
            </button>
            {editingScheduleId && (
              <button
                type="button"
                onClick={resetScheduleForm}
                className="min-h-[40px] px-3 rounded-lg border border-[#0B1F45]/20 text-xs text-[#0B1F45] cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-[#1746B5]/15 text-[#0B1F45]/70">
                <th className="py-2 px-2">Country</th>
                <th className="py-2 px-2">Effective Date</th>
                <th className="py-2 px-2">End Date</th>
                <th className="py-2 px-2">Action</th>
                <th className="py-2 px-2">Status</th>
                <th className="py-2 px-2">Note</th>
                <th className="py-2 px-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1746B5]/10">
              {(overview?.schedules || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#0B1F45]/55">
                    No scheduled date changes yet.
                  </td>
                </tr>
              ) : (
                overview!.schedules.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F8FBFF]">
                    <td className="py-2.5 px-2 font-semibold text-[#0B1F45]">{s.country_code}</td>
                    <td className="py-2.5 px-2 font-mono-tabular text-[#0B1F45]">
                      {s.effective_gregorian_date}
                    </td>
                    <td className="py-2.5 px-2 font-mono-tabular text-[#0B1F45]/70">
                      {s.end_gregorian_date || '-'}
                    </td>
                    <td className="py-2.5 px-2 text-[#0B1F45]">
                      {s.change_type === 'manual_date'
                        ? `${s.hijri_day} ${s.hijri_month_en} ${s.hijri_year} AH`
                        : s.change_type === 'adjustment'
                          ? `${s.adjustment_days > 0 ? `+${s.adjustment_days}` : s.adjustment_days} day(s)`
                          : 'Reset to Automatic'}
                    </td>
                    <td className="py-2.5 px-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                          s.status === 'active'
                            ? 'bg-emerald-100 text-emerald-900'
                            : s.status === 'pending'
                              ? 'bg-blue-100 text-[#103A8C]'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-[#0B1F45]/70 max-w-[180px] truncate">
                      {s.note || '-'}
                    </td>
                    <td className="py-2.5 px-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleEditSchedule(s)}
                        className="p-1.5 rounded-lg text-[#1746B5] hover:bg-[#DBEAFE] cursor-pointer"
                        title="Edit schedule"
                        aria-label={`Edit schedule for ${s.country_code} on ${s.effective_gregorian_date}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSchedule(s.id)}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer ml-1"
                        title="Delete schedule"
                        aria-label={`Delete schedule for ${s.country_code} on ${s.effective_gregorian_date}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Audit History */}
      <section className="rounded-2xl bg-white border border-[#1746B5]/15 p-5 sm:p-6 space-y-4">
        <h3 className="font-display text-xl font-bold text-[#1746B5] flex items-center gap-2">
          <History className="w-5 h-5" />
          Islamic Date Audit History
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-[#1746B5]/15 text-[#0B1F45]/70">
                <th className="py-2 px-2">Date / Time</th>
                <th className="py-2 px-2">Country</th>
                <th className="py-2 px-2">Previous Date</th>
                <th className="py-2 px-2">New Date</th>
                <th className="py-2 px-2">Adj.</th>
                <th className="py-2 px-2">Source</th>
                <th className="py-2 px-2">Administrator</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1746B5]/10">
              {(overview?.auditLogs || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#0B1F45]/55">
                    No Islamic date changes recorded yet.
                  </td>
                </tr>
              ) : (
                overview!.auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F8FBFF]">
                    <td className="py-2.5 px-2 font-mono-tabular text-[#0B1F45]/75 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2 font-semibold text-[#0B1F45]">{log.country_code}</td>
                    <td className="py-2.5 px-2 text-[#0B1F45]/80">{log.previous_date || '-'}</td>
                    <td className="py-2.5 px-2 font-semibold text-[#103A8C]">{log.new_date}</td>
                    <td className="py-2.5 px-2 font-mono-tabular text-[#0B1F45]">
                      {log.adjustment_applied > 0
                        ? `+${log.adjustment_applied}`
                        : log.adjustment_applied}
                    </td>
                    <td className="py-2.5 px-2">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-[#DBEAFE] text-[#103A8C]">
                        {log.change_source}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-[#0B1F45]">{log.admin_username}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
