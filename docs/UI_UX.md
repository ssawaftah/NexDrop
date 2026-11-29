# Interface and behavior

Design: compact modern utility, minimal chrome, clear hierarchy, no large decorative gradients. Arabic RTL and English LTR with locale switch; system light/dark; accessible contrast and keyboard controls. Keep native file picker available on iOS/Android; test install from Safari Add to Home Screen and Android install flow.

## PWA screens
- First run: initialize owner only with setup secret or pair with existing device. QR scan via supported camera or manual paste fallback. Pending verification with expiry and comparison code.
- Home: primary upload action, selected destination device, file count, per-file progress and cancel/retry; tabs Send / Inbox / History / Settings. Text/link send in a simple input with byte limit. Inbound card has filename, size, sender, date and Download/Copy; confirm save after user action when browser cannot verify.
- Settings: paired devices, revoke/rename, locale, storage quota and expiration policy. Show last sync and offline state, never fake online status. Installation instructions platform-specific.

## Chrome extension
Popup around 360–400px wide, adaptable. Inbox first: new count badge, list, Download button and Download all (per-item results). Send tab: drag/drop and picker, target and progress. Options: pairing, device name, opt-in notifications and auto-download, safe default subfolder inside Chrome's configured Downloads location (not arbitrary disk access). Browser may prompt or restrict downloads. Explain background limits and last sync.

## Status copy (examples)
Arabic / English: بانتظار الرفع / Queued; جارٍ الرفع / Uploading; متاح للتنزيل / Ready; جارٍ التنزيل / Downloading; تم الاستلام / Received; انتهت الصلاحية / Expired; تعذر النقل / Transfer failed; بانتظار الاتصال / Offline. Never conflate sent with received. Empty, loading, error, disabled and retry states for every action. Use local time display; server stores UTC. Do not use unread badges as proof of device presence.
