import React, { useEffect, useState } from 'react';
import { Check, Download, Trash2 } from 'lucide-react';
import { adminFetch } from '../../services/authService';
import type {
  AuditLogItem,
  ContactMessageItem,
  MosqueEventItem,
  MosqueInfo,
  RamadanDayRow,
  RamadanSettings,
} from '../../types/timetable';

interface AdminPlatformTabsProps {
  activeTab: 'ramadan' | 'community' | 'messages' | 'activity';
  onNotify: (msg: string, isError?: boolean) => void;
  onDataUpdated: () => void;
}

export const AdminPlatformTabs: React.FC<AdminPlatformTabsProps> = ({
  activeTab,
  onNotify,
  onDataUpdated,
}) => {
  // Ramadan
  const [ramadanSettings, setRamadanSettings] = useState<RamadanSettings>({
    is_enabled: 0,
    year_hijri: 1447,
    taraweeh_time: '',
    taraweeh_note_en: '',
    taraweeh_note_ur: '',
    khatam_date: '',
    khatam_note_en: '',
    khatam_note_ur: '',
    laylat_qadr_note_en: '',
    laylat_qadr_note_ur: '',
    eid_note_en: '',
    eid_note_ur: '',
  });
  const [ramadanDays, setRamadanDays] = useState<RamadanDayRow[]>([]);

  // Mosque Info & Events
  const [info, setInfo] = useState<MosqueInfo>({
    about_en: '',
    about_ur: '',
    history_en: '',
    history_ur: '',
    address: '',
    phone: '',
    whatsapp: '',
    email: '',
    maps_url: '',
    imam_name: '',
    imam_bio_en: '',
    imam_bio_ur: '',
    facilities_en: '',
    facilities_ur: '',
  });
  const [events, setEvents] = useState<MosqueEventItem[]>([]);
  const [evTitleEn, setEvTitleEn] = useState('');
  const [evTitleUr, setEvTitleUr] = useState('');
  const [evDescEn, setEvDescEn] = useState('');
  const [evCategory, setEvCategory] = useState('program');
  const [evDate, setEvDate] = useState('');
  const [evStart, setEvStart] = useState('');

  // Messages & Activity
  const [messages, setMessages] = useState<ContactMessageItem[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);

  const loadTab = async () => {
    try {
      if (activeTab === 'ramadan') {
        const res = await adminFetch('/api/admin/ramadan');
        const json = await res.json();
        if (json.settings) setRamadanSettings(json.settings);
        const existing: RamadanDayRow[] = json.calendar || [];
        const map = new Map(existing.map((r) => [r.day_number, r]));
        const full: RamadanDayRow[] = [];
        for (let i = 1; i <= 30; i++) {
          full.push(
            map.get(i) || {
              day_number: i,
              gregorian_date: '',
              sehri_end: '',
              iftar_time: '',
              note_en: '',
              note_ur: '',
            },
          );
        }
        setRamadanDays(full);
      } else if (activeTab === 'community') {
        const res = await adminFetch('/api/admin/mosque-info');
        const json = await res.json();
        if (json.info) setInfo(json.info);
        setEvents(json.events || []);
      } else if (activeTab === 'messages') {
        const res = await adminFetch('/api/admin/contact-messages');
        const json = await res.json();
        setMessages(json.messages || []);
      } else if (activeTab === 'activity') {
        const res = await adminFetch('/api/admin/activity');
        const json = await res.json();
        setLogs(json.logs || []);
      }
    } catch {
      onNotify('Unable to load module data.', true);
    }
  };

  useEffect(() => {
    loadTab();
  }, [activeTab]);

  const handleSaveRamadan = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/ramadan', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isEnabled: Boolean(ramadanSettings.is_enabled),
        yearHijri: ramadanSettings.year_hijri,
        taraweehTime: ramadanSettings.taraweeh_time,
        taraweehNoteEn: ramadanSettings.taraweeh_note_en,
        taraweehNoteUr: ramadanSettings.taraweeh_note_ur,
        khatamDate: ramadanSettings.khatam_date,
        khatamNoteEn: ramadanSettings.khatam_note_en,
        khatamNoteUr: ramadanSettings.khatam_note_ur,
        laylatQadrNoteEn: ramadanSettings.laylat_qadr_note_en,
        laylatQadrNoteUr: ramadanSettings.laylat_qadr_note_ur,
        eidNoteEn: ramadanSettings.eid_note_en,
        eidNoteUr: ramadanSettings.eid_note_ur,
      }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      onNotify(j.error || 'Failed to save Ramadan settings', true);
      return;
    }
    onNotify('Ramadan settings saved.');
    onDataUpdated();
  };

  const handleSaveRamadanCalendar = async () => {
    const filled = ramadanDays.filter((r) => r.gregorian_date || r.sehri_end || r.iftar_time || r.note_en);
    const res = await adminFetch('/api/admin/ramadan/calendar', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ days: filled }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      onNotify(j.error || 'Failed to save Ramadan calendar', true);
      return;
    }
    onNotify('Ramadan calendar saved.');
    onDataUpdated();
  };

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/mosque-info', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        aboutEn: info.about_en,
        aboutUr: info.about_ur,
        historyEn: info.history_en,
        historyUr: info.history_ur,
        address: info.address,
        phone: info.phone,
        whatsapp: info.whatsapp,
        email: info.email,
        mapsUrl: info.maps_url,
        imamName: info.imam_name,
        imamBioEn: info.imam_bio_en,
        imamBioUr: info.imam_bio_ur,
        facilitiesEn: info.facilities_en,
        facilitiesUr: info.facilities_ur,
      }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      onNotify(j.error || 'Failed to save mosque info', true);
      return;
    }
    onNotify('Mosque information saved.');
    onDataUpdated();
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titleEn: evTitleEn,
        titleUr: evTitleUr,
        descriptionEn: evDescEn,
        category: evCategory,
        eventDate: evDate,
        startTime: evStart,
      }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      onNotify(j.error || 'Failed to create event', true);
      return;
    }
    setEvTitleEn('');
    setEvTitleUr('');
    setEvDescEn('');
    setEvDate('');
    setEvStart('');
    onNotify('Event published.');
    onDataUpdated();
    loadTab();
  };

  const handleExportBackup = async () => {
    try {
      const res = await adminFetch('/api/admin/export');
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `masjid-e-bilal-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Backup exported successfully.');
    } catch {
      onNotify('Unable to export backup.', true);
    }
  };

  if (activeTab === 'ramadan') {
    return (
      <div className="space-y-5">
        <form
          onSubmit={handleSaveRamadan}
          className="rounded-2xl bg-white border border-[#1746B5]/10 p-5 space-y-4"
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="font-display text-xl font-bold text-[#1746B5]">Ramadan Settings</h2>
            <label className="flex items-center gap-2 text-sm font-semibold text-[#0B1F45] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(ramadanSettings.is_enabled)}
                onChange={(e) =>
                  setRamadanSettings((s) => ({ ...s, is_enabled: e.target.checked ? 1 : 0 }))
                }
                className="accent-[#1746B5]"
              />
              <span>Highlight Ramadan Banner on Public Site</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F45] mb-1">Hijri Year</label>
              <input
                type="number"
                value={ramadanSettings.year_hijri}
                onChange={(e) =>
                  setRamadanSettings((s) => ({ ...s, year_hijri: Number(e.target.value) || 1447 }))
                }
                className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F45] mb-1">Taraweeh Time (24h)</label>
              <input
                type="time"
                value={ramadanSettings.taraweeh_time}
                onChange={(e) =>
                  setRamadanSettings((s) => ({ ...s, taraweeh_time: e.target.value }))
                }
                className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm font-mono-tabular text-[#0B1F45]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F45] mb-1">Khatam-ul-Quran Date</label>
              <input
                type="text"
                value={ramadanSettings.khatam_date}
                onChange={(e) =>
                  setRamadanSettings((s) => ({ ...s, khatam_date: e.target.value }))
                }
                placeholder="e.g. 27th Night"
                className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={ramadanSettings.taraweeh_note_en}
              onChange={(e) =>
                setRamadanSettings((s) => ({ ...s, taraweeh_note_en: e.target.value }))
              }
              placeholder="Taraweeh Note (English)"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
            <input
              type="text"
              value={ramadanSettings.khatam_note_en}
              onChange={(e) =>
                setRamadanSettings((s) => ({ ...s, khatam_note_en: e.target.value }))
              }
              placeholder="Khatam Note (English)"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
            <input
              type="text"
              value={ramadanSettings.laylat_qadr_note_en}
              onChange={(e) =>
                setRamadanSettings((s) => ({ ...s, laylat_qadr_note_en: e.target.value }))
              }
              placeholder="Laylat-ul-Qadr Info (English)"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
            <input
              type="text"
              value={ramadanSettings.eid_note_en}
              onChange={(e) =>
                setRamadanSettings((s) => ({ ...s, eid_note_en: e.target.value }))
              }
              placeholder="Eid-ul-Fitr Announcement (English)"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
          </div>
          <button
            type="submit"
            className="min-h-[42px] px-5 rounded-xl bg-[#1746B5] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            Save Ramadan Settings
          </button>
        </form>

        <div className="rounded-2xl bg-white border border-[#1746B5]/10 overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1746B5]/10 flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-[#1746B5]">
              30-Day Local Sehri & Iftar Calendar
            </h3>
            <button
              type="button"
              onClick={handleSaveRamadanCalendar}
              className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
            >
              Save Calendar
            </button>
          </div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#DBEAFE] text-[#1746B5]">
                <tr>
                  <th className="p-2.5">Day</th>
                  <th className="p-2.5">Date (YYYY-MM-DD)</th>
                  <th className="p-2.5">Sehri End</th>
                  <th className="p-2.5">Iftar</th>
                  <th className="p-2.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1746B5]/10">
                {ramadanDays.map((row, idx) => (
                  <tr key={row.day_number}>
                    <td className="p-2 font-bold text-[#1746B5]">{row.day_number}</td>
                    <td className="p-2">
                      <input
                        type="date"
                        value={row.gregorian_date}
                        onChange={(e) => {
                          const next = [...ramadanDays];
                          next[idx] = { ...row, gregorian_date: e.target.value };
                          setRamadanDays(next);
                        }}
                        className="rounded-lg border border-[#1746B5]/25 bg-[#F8FBFF] px-2 py-1 text-[#0B1F45]"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="time"
                        value={row.sehri_end}
                        onChange={(e) => {
                          const next = [...ramadanDays];
                          next[idx] = { ...row, sehri_end: e.target.value };
                          setRamadanDays(next);
                        }}
                        className="rounded-lg border border-[#1746B5]/25 bg-[#F8FBFF] px-2 py-1 font-mono-tabular text-[#0B1F45]"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="time"
                        value={row.iftar_time}
                        onChange={(e) => {
                          const next = [...ramadanDays];
                          next[idx] = { ...row, iftar_time: e.target.value };
                          setRamadanDays(next);
                        }}
                        className="rounded-lg border border-[#1746B5]/25 bg-[#F8FBFF] px-2 py-1 font-mono-tabular text-[#0B1F45]"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={row.note_en}
                        onChange={(e) => {
                          const next = [...ramadanDays];
                          next[idx] = { ...row, note_en: e.target.value };
                          setRamadanDays(next);
                        }}
                        placeholder="Optional note"
                        className="w-full rounded-lg border border-[#1746B5]/25 bg-[#F8FBFF] px-2 py-1 text-[#0B1F45]"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === 'community') {
    return (
      <div className="space-y-5">
        <form
          onSubmit={handleSaveInfo}
          className="rounded-2xl bg-white border border-[#1746B5]/10 p-5 space-y-3"
        >
          <h2 className="font-display text-xl font-bold text-[#1746B5]">
            Official Mosque Profile & Contact Details
          </h2>
          <textarea
            rows={3}
            value={info.about_en}
            onChange={(e) => setInfo((s) => ({ ...s, about_en: e.target.value }))}
            placeholder="About Masjid-e-Bilal (English)"
            className="w-full rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] p-3 text-sm text-[#0B1F45]"
          />
          <textarea
            rows={2}
            dir="rtl"
            value={info.about_ur}
            onChange={(e) => setInfo((s) => ({ ...s, about_ur: e.target.value }))}
            placeholder="مسجد کا تعارف (اردو)"
            className="w-full rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] p-3 text-sm font-urdu text-[#0B1F45]"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={info.address}
              onChange={(e) => setInfo((s) => ({ ...s, address: e.target.value }))}
              placeholder="Official Address"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
            <input
              type="url"
              value={info.maps_url}
              onChange={(e) => setInfo((s) => ({ ...s, maps_url: e.target.value }))}
              placeholder="Google Maps Directions URL (https://...)"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
            <input
              type="text"
              value={info.phone}
              onChange={(e) => setInfo((s) => ({ ...s, phone: e.target.value }))}
              placeholder="Phone Number"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
            <input
              type="text"
              value={info.whatsapp}
              onChange={(e) => setInfo((s) => ({ ...s, whatsapp: e.target.value }))}
              placeholder="WhatsApp Number (with country code)"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
            <input
              type="email"
              value={info.email}
              onChange={(e) => setInfo((s) => ({ ...s, email: e.target.value }))}
              placeholder="Official Email"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
            <input
              type="text"
              value={info.imam_name}
              onChange={(e) => setInfo((s) => ({ ...s, imam_name: e.target.value }))}
              placeholder="Imam Name (optional)"
              className="min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
          </div>
          <input
            type="text"
            value={info.facilities_en}
            onChange={(e) => setInfo((s) => ({ ...s, facilities_en: e.target.value }))}
            placeholder="Confirmed Facilities (comma-separated, e.g. Wudu Area, AC Hall)"
            className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
          />
          <button
            type="submit"
            className="min-h-[42px] px-5 rounded-xl bg-[#1746B5] text-white text-sm font-semibold cursor-pointer"
          >
            Save Mosque Profile
          </button>
        </form>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleAddEvent}
            className="lg:col-span-5 rounded-2xl bg-white border border-[#1746B5]/10 p-5 space-y-3"
          >
            <h3 className="font-display text-lg font-bold text-[#1746B5]">Add Event / Class</h3>
            <input
              type="text"
              required
              value={evTitleEn}
              onChange={(e) => setEvTitleEn(e.target.value)}
              placeholder="Title (English)"
              className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm text-[#0B1F45]"
            />
            <input
              type="text"
              dir="rtl"
              value={evTitleUr}
              onChange={(e) => setEvTitleUr(e.target.value)}
              placeholder="عنوان (اردو)"
              className="w-full min-h-[42px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-sm font-urdu text-[#0B1F45]"
            />
            <textarea
              rows={2}
              value={evDescEn}
              onChange={(e) => setEvDescEn(e.target.value)}
              placeholder="Details"
              className="w-full rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] p-3 text-sm text-[#0B1F45]"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={evCategory}
                onChange={(e) => setEvCategory(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-2 text-xs text-[#0B1F45]"
              >
                <option value="program">Mosque Program</option>
                <option value="lecture">Islamic Lecture</option>
                <option value="quran_class">Quran Class</option>
                <option value="ramadan">Ramadan</option>
              </select>
              <input
                type="date"
                value={evDate}
                onChange={(e) => setEvDate(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-2 text-xs text-[#0B1F45]"
              />
            </div>
            <input
              type="time"
              value={evStart}
              onChange={(e) => setEvStart(e.target.value)}
              className="w-full min-h-[40px] rounded-xl border border-[#1746B5]/25 bg-[#F8FBFF] px-3 text-xs font-mono-tabular text-[#0B1F45]"
            />
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[#2563EB] text-white text-sm font-semibold cursor-pointer"
            >
              Publish Event
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="rounded-2xl bg-white border border-[#1746B5]/10 p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-bold text-[#0B1F45]">{ev.title_en}</div>
                  <div className="text-xs text-[#1746B5]">
                    {ev.category} {ev.event_date ? `· ${ev.event_date}` : ''} {ev.start_time || ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await adminFetch(`/api/admin/events/${ev.id}`, { method: 'DELETE' });
                      if (!res.ok) {
                        const j = await res.json().catch(() => ({}));
                        onNotify(j.error || 'Failed to delete event.', true);
                        return;
                      }
                      onNotify('Event deleted.');
                      onDataUpdated();
                      loadTab();
                    } catch {
                      onNotify('Unable to delete event.', true);
                    }
                  }}
                  aria-label={`Delete ${ev.title_en}`}
                  className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === 'messages') {
    return (
      <div className="space-y-3">
        <h2 className="font-display text-xl font-bold text-[#1746B5]">Contact Form Messages</h2>
        {messages.length === 0 ? (
          <div className="rounded-2xl bg-white border border-[#1746B5]/10 p-8 text-center text-sm text-[#0B1F45]/60">
            No visitor messages received yet.
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl bg-white border border-[#1746B5]/10 p-4 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-bold text-[#0B1F45]">
                  {m.sender_name} · <span className="text-[#1746B5] font-normal">{m.subject}</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await adminFetch(`/api/admin/contact-messages/${m.id}`, {
                        method: 'DELETE',
                      });
                      if (!res.ok) {
                        const j = await res.json().catch(() => ({}));
                        onNotify(j.error || 'Failed to delete message.', true);
                        return;
                      }
                      onNotify('Message deleted.');
                      loadTab();
                    } catch {
                      onNotify('Unable to delete message.', true);
                    }
                  }}
                  aria-label={`Delete message from ${m.sender_name}`}
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#0B1F45]/80">{m.message}</p>
              <div className="text-xs text-[#0B1F45]/55">
                {[m.sender_email, m.sender_phone, m.created_at].filter(Boolean).join(' · ')}
              </div>
            </div>
          ))
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white border border-[#1746B5]/10 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-[#1746B5]">
            Activity Log & Database Backup
          </h2>
          <p className="text-xs text-[#0B1F45]/65">
            Export a full JSON snapshot of mosque settings, schedules, announcements, events, and content.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportBackup}
          className="min-h-[42px] px-4 rounded-xl bg-[#1746B5] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Export JSON Backup
        </button>
      </div>

      <div className="rounded-2xl bg-white border border-[#1746B5]/10 overflow-hidden">
        <div className="divide-y divide-[#1746B5]/10">
          {logs.length === 0 ? (
            <div className="p-6 text-sm text-[#0B1F45]/60">No recorded admin actions yet.</div>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold text-[#1746B5] uppercase">{l.module}</span>{' '}
                  <span className="text-[#0B1F45] font-semibold">{l.action}</span>{' '}
                  <span className="text-[#0B1F45]/70">{l.details}</span>
                </div>
                <div className="text-[#0B1F45]/70 shrink-0 font-mono-tabular">
                  {l.admin_username} · {l.created_at}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
