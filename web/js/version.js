// One place for the version: bump APP_VERSION with every change that ships.
// The APK build reads it too, so the phone app shows the same number.
export const APP_VERSION = '1.19.1';
export const APP_DATE = '২৩ ডিসেম্বর ২০২৬';
export const APP_CREDIT = 'মুসফিকুর রহমান'; export const APP_COPY = '© ২০২৬ মুসফিকুর রহমান';
const bn = s => String(s).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
export const VERSION_BN = 'v' + bn(APP_VERSION);
