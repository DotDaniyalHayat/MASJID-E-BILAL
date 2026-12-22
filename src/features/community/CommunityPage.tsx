import React, { useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Send,
  User,
} from 'lucide-react';
import type { Language, MosqueEventItem, MosqueInfo } from '../../types/timetable';
import { formatTime24To12Client } from '../../utils/karachiClock';

interface CommunityPageProps {
  language: Language;
  mosqueInfo: MosqueInfo;
  events: MosqueEventItem[];
  onBackHome: () => void;
}

export const CommunityPage: React.FC<CommunityPageProps> = ({
  language,
  mosqueInfo,
  events,
  onBackHome,
}) => {
  const isUrdu = language === 'ur';
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [senderPhone, setSenderPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitted(false);
    setSubmitting(true);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ senderName, senderEmail, senderPhone, subject, message }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to send message');
      setSubmitted(true);
      setSenderName('');
      setSenderEmail('');
      setSenderPhone('');
      setSubject('');
      setMessage('');
    } catch (err) {
      setFormError((err as Error).message || 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const hasAbout = Boolean(
    mosqueInfo.about_en ||
      mosqueInfo.about_ur ||
      mosqueInfo.history_en ||
      mosqueInfo.facilities_en ||
      mosqueInfo.imam_name,
  );
  const hasContactDetails = Boolean(
    mosqueInfo.address || mosqueInfo.phone || mosqueInfo.whatsapp || mosqueInfo.email || mosqueInfo.maps_url,
  );
  const facilities = (isUrdu ? mosqueInfo.facilities_ur || mosqueInfo.facilities_en : mosqueInfo.facilities_en)
    .split(/\r?\n|,/)
    .map((x) => x.trim())
    .filter(Boolean);

  const safeWhatsappUrl = mosqueInfo.whatsapp
    ? `https://wa.me/${mosqueInfo.whatsapp.replace(/[^\d]/g, '')}`
    : '';

  return (
    <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 pb-16 space-y-6">
      <div className="ios-glass rounded-2xl p-5 sm:p-6 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={onBackHome}
          className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-sm font-medium flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className={`w-4 h-4 ${isUrdu ? 'rotate-180' : ''}`} />
          <span>{isUrdu ? 'واپس' : 'Home'}</span>
        </button>
        <div>
          <h1 className={`text-xl sm:text-2xl font-bold text-white leading-snug ${isUrdu ? 'font-urdu' : 'font-display'}`}>
            {isUrdu ? 'مسجد کا تعارف، پروگرام اور رابطہ' : 'About, Events & Contact'}
          </h1>
          <p className="text-xs sm:text-sm text-[#93C5FD]">Masjid-e-Bilal · Karachi, Pakistan</p>
        </div>
      </div>

      {/* About Mosque */}
      <div className="ios-glass rounded-3xl p-5 sm:p-7 space-y-4">
        <h2 className={`text-lg font-bold text-white ${isUrdu ? 'font-urdu' : 'font-display'}`}>
          {isUrdu ? 'مسجدِ بلال کا تعارف' : 'About Masjid-e-Bilal'}
        </h2>
        {!hasAbout ? (
          <p className="text-sm text-[#BFDBFE]">
            {isUrdu
              ? 'مسجد کا تفصیلی تعارف، سہولیات اور امام صاحب کی معلومات ایڈمن پینل سے شامل کی جا سکتی ہیں۔'
              : 'Official mosque overview, facilities, and Imam details can be added by administrators via the Admin Panel.'}
          </p>
        ) : (
          <div className="space-y-4">
            {(isUrdu ? mosqueInfo.about_ur || mosqueInfo.about_en : mosqueInfo.about_en) && (
              <p className={`text-sm sm:text-base text-[#DBEAFE] leading-relaxed ${isUrdu ? 'font-urdu' : ''}`}>
                {isUrdu ? mosqueInfo.about_ur || mosqueInfo.about_en : mosqueInfo.about_en}
              </p>
            )}
            {(isUrdu ? mosqueInfo.history_ur || mosqueInfo.history_en : mosqueInfo.history_en) && (
              <div className="pt-2 border-t border-white/10 space-y-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#93C5FD]">
                  {isUrdu ? 'تاریخ' : 'History'}
                </h3>
                <p className="text-sm text-[#DBEAFE]">
                  {isUrdu ? mosqueInfo.history_ur || mosqueInfo.history_en : mosqueInfo.history_en}
                </p>
              </div>
            )}
            {facilities.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#93C5FD]">
                  {isUrdu ? 'سہولیات' : 'Confirmed Facilities'}
                </h3>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-white">
                  {facilities.map((f, i) => (
                    <li key={i} className="flex items-center gap-2 rounded-xl bg-white/5 border border-white/10 px-3 py-2">
                      <CheckCircle2 className="w-4 h-4 text-[#60A5FA] shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {mosqueInfo.imam_name && (
              <div className="pt-2 border-t border-white/10 flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#2563EB]/30 border border-[#60A5FA]/40 flex items-center justify-center text-[#93C5FD] shrink-0">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wider text-[#93C5FD] font-semibold">
                    {isUrdu ? 'امام' : 'Imam'}
                  </div>
                  <div className="text-base font-bold text-white">{mosqueInfo.imam_name}</div>
                  {(isUrdu ? mosqueInfo.imam_bio_ur || mosqueInfo.imam_bio_en : mosqueInfo.imam_bio_en) && (
                    <p className="text-sm text-[#DBEAFE] mt-1">
                      {isUrdu ? mosqueInfo.imam_bio_ur || mosqueInfo.imam_bio_en : mosqueInfo.imam_bio_en}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Community Events & Classes */}
      <div className="ios-glass rounded-3xl p-5 sm:p-7 space-y-4">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-5 h-5 text-[#60A5FA]" />
          <h2 className={`text-lg font-bold text-white ${isUrdu ? 'font-urdu' : 'font-display'}`}>
            {isUrdu ? 'پروگرام اور دینی کلاسز' : 'Events & Islamic Classes'}
          </h2>
        </div>
        {events.length === 0 ? (
          <p className="text-sm text-[#BFDBFE]">
            {isUrdu
              ? 'اس وقت کوئی نیا پروگرام شیڈول نہیں ہے۔'
              : 'No upcoming classes or events are scheduled at this time.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {events.map((ev) => (
              <div key={ev.id} className="ios-glass-card rounded-2xl p-4 space-y-1.5">
                <div className="text-xs uppercase tracking-wider font-semibold text-[#93C5FD]">
                  {ev.category} {ev.event_date ? `· ${ev.event_date}` : ''}
                </div>
                <div className="text-base font-bold text-white">
                  {isUrdu ? ev.title_ur || ev.title_en : ev.title_en}
                </div>
                {(ev.start_time || ev.end_time) && (
                  <div className="text-xs font-mono-tabular text-[#DBEAFE]">
                    {ev.start_time ? formatTime24To12Client(ev.start_time) : ''}
                    {ev.end_time ? ` – ${formatTime24To12Client(ev.end_time)}` : ''}
                  </div>
                )}
                {(isUrdu ? ev.description_ur || ev.description_en : ev.description_en) && (
                  <p className="text-xs text-[#BFDBFE]">
                    {isUrdu ? ev.description_ur || ev.description_en : ev.description_en}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Contact Info & Working Form */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="ios-glass rounded-3xl p-5 sm:p-7 space-y-4">
          <h2 className={`text-lg font-bold text-white ${isUrdu ? 'font-urdu' : 'font-display'}`}>
            {isUrdu ? 'رابطہ کی معلومات' : 'Contact Information'}
          </h2>
          {!hasContactDetails ? (
            <p className="text-sm text-[#BFDBFE]">
              {isUrdu
                ? 'پتہ، فون نمبر اور واٹس ایپ نمبر صرف ایڈمن کی تصدیق کے بعد ظاہر ہوں گے۔'
                : 'Official address, phone number, WhatsApp, and Google Maps link will appear here once entered by administration.'}
            </p>
          ) : (
            <div className="space-y-3 text-sm text-[#DBEAFE]">
              {mosqueInfo.address && (
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-[#60A5FA] mt-0.5 shrink-0" />
                  <span>{mosqueInfo.address}</span>
                </div>
              )}
              {mosqueInfo.phone && (
                <div className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-[#60A5FA] shrink-0" />
                  <a href={`tel:${mosqueInfo.phone}`} className="hover:text-white underline-offset-4 hover:underline">
                    {mosqueInfo.phone}
                  </a>
                </div>
              )}
              {mosqueInfo.email && (
                <div className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-[#60A5FA] shrink-0" />
                  <a href={`mailto:${mosqueInfo.email}`} className="hover:text-white underline-offset-4 hover:underline">
                    {mosqueInfo.email}
                  </a>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-2">
                {mosqueInfo.maps_url && (
                  <a
                    href={mosqueInfo.maps_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <MapPin className="w-4 h-4" />
                    Google Maps Directions
                  </a>
                )}
                {safeWhatsappUrl && (
                  <a
                    href={safeWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] px-4 rounded-xl bg-[#103A8C] hover:bg-[#1746B5] border border-[#60A5FA]/40 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    WhatsApp
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="ios-glass rounded-3xl p-5 sm:p-7 space-y-3.5">
          <h2 className={`text-lg font-bold text-white ${isUrdu ? 'font-urdu' : 'font-display'}`}>
            {isUrdu ? 'پیغام بھیجیں' : 'Send a Message'}
          </h2>
          {submitted && (
            <div className="rounded-xl bg-[#2563EB]/25 border border-[#60A5FA]/50 px-4 py-3 text-xs text-white">
              {isUrdu ? 'آپ کا پیغام مسجد انتظامیہ کو موصول ہو گیا ہے۔' : 'Your message has been sent to Masjid-e-Bilal administration.'}
            </div>
          )}
          {formError && (
            <div className="rounded-xl bg-red-500/20 border border-red-400/40 px-4 py-3 text-xs text-red-100">
              {formError}
            </div>
          )}
          <label htmlFor="contact-name" className="sr-only">
            {isUrdu ? 'آپ کا نام' : 'Your Name'}
          </label>
          <input
            id="contact-name"
            type="text"
            required
            autoComplete="name"
            value={senderName}
            onChange={(e) => setSenderName(e.target.value)}
            placeholder={isUrdu ? 'آپ کا نام *' : 'Your Name *'}
            className="w-full min-h-[42px] px-3.5 rounded-xl bg-black/25 border border-white/15 text-sm text-white placeholder:text-blue-200/75"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="contact-email" className="sr-only">
                {isUrdu ? 'ای میل' : 'Email'}
              </label>
              <input
                id="contact-email"
                type="email"
                autoComplete="email"
                value={senderEmail}
                onChange={(e) => setSenderEmail(e.target.value)}
                placeholder={isUrdu ? 'ای میل (اختیاری)' : 'Email (optional)'}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-black/25 border border-white/15 text-sm text-white placeholder:text-blue-200/75"
              />
            </div>
            <div>
              <label htmlFor="contact-phone" className="sr-only">
                {isUrdu ? 'فون' : 'Phone'}
              </label>
              <input
                id="contact-phone"
                type="tel"
                autoComplete="tel"
                value={senderPhone}
                onChange={(e) => setSenderPhone(e.target.value)}
                placeholder={isUrdu ? 'فون (اختیاری)' : 'Phone (optional)'}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-black/25 border border-white/15 text-sm text-white placeholder:text-blue-200/75"
              />
            </div>
          </div>
          <label htmlFor="contact-subject" className="sr-only">
            {isUrdu ? 'موضوع' : 'Subject'}
          </label>
          <input
            id="contact-subject"
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={isUrdu ? 'موضوع' : 'Subject'}
            className="w-full min-h-[42px] px-3.5 rounded-xl bg-black/25 border border-white/15 text-sm text-white placeholder:text-blue-200/75"
          />
          <label htmlFor="contact-message" className="sr-only">
            {isUrdu ? 'پیغام' : 'Message'}
          </label>
          <textarea
            id="contact-message"
            rows={3}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={isUrdu ? 'اپنا پیغام لکھیں *' : 'Write your message *'}
            className="w-full p-3.5 rounded-xl bg-black/25 border border-white/15 text-sm text-white placeholder:text-blue-200/75"
          />
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] w-full rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Sending...' : isUrdu ? 'پیغام ارسال کریں' : 'Send Message'}</span>
          </button>
        </form>
      </div>
    </main>
  );
};
