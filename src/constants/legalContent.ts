export type LegalDocumentType = 'privacy' | 'terms';

export interface LegalDocumentContent {
  titleEn: string;
  titleUr: string;
  descriptionEn: string;
  bodyEn: string;
  bodyUr: string;
  sectionsEn: Array<{ heading: string; text: string }>;
  sectionsUr: Array<{ heading: string; text: string }>;
}

export const LEGAL_CONTENT: Record<LegalDocumentType, LegalDocumentContent> = {
  privacy: {
    titleEn: 'Privacy Policy',
    titleUr: 'رازداری کی پالیسی',
    descriptionEn:
      'Privacy Policy for Masjid-e-Bilal official prayer timetable website, local browser preferences, and optional announcement alerts.',
    bodyEn:
      'Masjid-e-Bilal respects your privacy. This website does not collect personally identifiable information from general visitors.',
    bodyUr:
      'مسجدِ بلال آپ کی رازداری کا احترام کرتی ہے۔ یہ ویب سائٹ عام زائرین کی ذاتی معلومات اکٹھی نہیں کرتی۔',
    sectionsEn: [
      {
        heading: 'Information We Do Not Collect',
        text: 'General visitors can view prayer times, Hijri dates, Jumuah schedules, and mosque announcements without creating an account or submitting personal details.',
      },
      {
        heading: 'Local Browser Preferences',
        text: 'Language selection, text size, reduced motion preference, and cached prayer timetable snapshots are stored locally in your browser using localStorage so the website loads quickly and works offline.',
      },
      {
        heading: 'Optional Browser Notifications',
        text: 'If you choose to enable prayer or announcement alerts, your browser subscription preference is used solely to deliver notices published by Masjid-e-Bilal administration. You may disable alerts at any time from the website footer.',
      },
      {
        heading: 'Contact Form Submissions',
        text: 'Messages voluntarily sent through the Community contact page are stored securely so authorized mosque administrators can review and respond. Contact data is never sold or shared with third-party marketers.',
      },
      {
        heading: 'Administrator Access',
        text: 'Administrative sign-in uses encrypted server-side session cookies protected by HttpOnly and SameSite controls. Administrator activity is logged strictly for security and timetable auditing.',
      },
    ],
    sectionsUr: [
      {
        heading: 'ذاتی معلومات کی عدم وصولی',
        text: 'عام زائرین بغیر کسی اکاؤنٹ یا ذاتی معلومات کے اوقاتِ نماز، ہجری تاریخ، جمعہ کے اوقات اور مسجد کے اعلانات دیکھ سکتے ہیں۔',
      },
      {
        heading: 'براؤزر کی مقامی ترتیبات',
        text: 'زبان، فونٹ سائز، حرکات کم کرنے کی ترتیب اور محفوظ شدہ اوقاتِ نماز صرف آپ کے براؤزر کے لوکل اسٹوریج میں رکھے جاتے ہیں تاکہ ویب سائٹ تیزی سے اور آف لائن بھی کام کر سکے۔',
      },
      {
        heading: 'اختیاری نوٹیفیکیشنز',
        text: 'اگر آپ اعلانات کی اطلاعات فعال کرتے ہیں تو یہ صرف مسجدِ بلال انتظامیہ کے جاری کردہ پیغامات پہنچانے کے لیے استعمال ہوتی ہیں۔ آپ کسی بھی وقت انہیں بند کر سکتے ہیں۔',
      },
      {
        heading: 'رابطہ فارم کے پیغامات',
        text: 'کمیونٹی صفحے کے ذریعے رضاکارانہ طور پر بھیجے گئے پیغامات صرف مسجد انتظامیہ کے جائزے اور جواب کے لیے محفوظ کیے جاتے ہیں۔ آپ کا ڈیٹا کبھی فروخت یا اشتہاری اداروں سے شیئر نہیں کیا جاتا۔',
      },
    ],
  },
  terms: {
    titleEn: 'Terms and Conditions',
    titleUr: 'ضوابط اور شرائط',
    descriptionEn:
      'Terms and Conditions for using the official Masjid-e-Bilal prayer timetable, Islamic date calendar, and community announcements website.',
    bodyEn:
      'Welcome to the official website of Masjid-e-Bilal. By accessing and using this platform, you agree to the following terms.',
    bodyUr:
      'مسجدِ بلال کی آفیشل ویب سائٹ پر خوش آمدید۔ اس ویب سائٹ کے استعمال سے آپ درج ذیل شرائط سے اتفاق کرتے ہیں۔',
    sectionsEn: [
      {
        heading: 'Accuracy of Prayer Timings',
        text: 'Daily prayer timings, Jamaat schedules, and prayer-end indicators are compiled from the official Masjid-e-Bilal annual schedule and AlAdhan astronomical data (Method 1, University of Islamic Sciences, Karachi). Zuhr remains fixed at 1:30 PM year-round unless updated by mosque administration. Always confirm special timing changes with official mosque announcements.',
      },
      {
        heading: 'Islamic (Hijri) Dates',
        text: 'Pakistan dates on this platform and on the TV Display Mode follow the centralized administrator configuration reflecting official Ruet-e-Hilal Committee announcements, with Sunset/Maghrib rollover rules where enabled. Optional country selectors for visitors display reference dates for those regions only.',
      },
      {
        heading: 'Permitted Community Use',
        text: 'All schedules, announcements, Ramadan timings, and mosque branding on this website are provided free of charge for personal, family, and community religious benefit.',
      },
      {
        heading: 'Service Availability',
        text: 'While reasonable effort is made to keep prayer timings synchronized and available offline via PWA caching, temporary network or third-party API interruptions may occur. Cached timetable snapshots are clearly marked when active.',
      },
    ],
    sectionsUr: [
      {
        heading: 'اوقاتِ نماز کی درستگی',
        text: 'روزانہ کے اوقاتِ نماز، جماعت کے اوقات اور اختتامِ وقت کے اشارے مسجدِ بلال کے سالانہ نقشے اور کراچی فلکیاتی حساب (طریقہ 1) کی بنیاد پر دکھائے جاتے ہیں۔ نمازِ ظہر پورے سال 1:30 PM پر مقرر ہے۔ خصوصی تبدیلیوں کے لیے مسجد کے باضابطہ اعلانات سے تصدیق کریں۔',
      },
      {
        heading: 'اسلامی (ہجری) تاریخ',
        text: 'پاکستان اور ٹی وی ڈسپلے کی ہجری تاریخ مرکزی ایڈمن ترتیب کے تحت رویتِ ہلال کمیٹی کے اعلانات کی مطابقت میں دکھائی جاتی ہے، جبکہ دیگر ممالک کا انتخاب صرف زائرین کی سہولت کے لیے ہے۔',
      },
      {
        heading: 'کمیونٹی استعمال',
        text: 'اس ویب سائٹ پر فراہم کردہ تمام اوقات، اعلانات اور رمضان کا نظام الاوقات ذاتی اور کمیونٹی کے دینی فائدے کے لیے بلا معاوضہ ہے۔',
      },
      {
        heading: 'سروس کی دستیابی',
        text: 'ویب سائٹ اور پی ڈبلیو اے کیشنگ کے ذریعے اوقات کو مسلسل دستیاب رکھنے کی پوری کوشش کی جاتی ہے، تاہم نیٹ ورک یا بیرونی سروس کی عارضی بندش کی صورت میں محفوظ شدہ اوقات دکھائے جاتے ہیں۔',
      },
    ],
  },
};
