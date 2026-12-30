// Settings for the website. Edit this file on GitHub after the backend is deployed.
window.APP_CONFIG = {
  // Paste your Google Apps Script "Web app" URL here (ends with /exec).
  // Leave it empty to run in DEMO MODE: data is kept only on this device.
  API_URL: "https://script.google.com/macros/s/AKfycbyoYMt2bXrQa3MsaYa2T56QWQ6fIW1a1hcoPVvf6HT6hEjcMnRyYBIxrDD0_ZJV8Ipr/exec",

  // Shown in the header and login screen.
  ESTATE_NAME: "Better Life",

  // Streets the guard can choose. Must match STREETS in backend/Code.gs.
  STREETS: ["8/7", "8/6"],

  // Time zone for dates shown and for the date filters.
  TIMEZONE: "Asia/Kuala_Lumpur",

  // Admin's "How it works" tab. Change false to true to show it.
  SHOW_HOW_IT_WORKS: false,

  // Who to contact about problems (shown on that tab).
  CONTACT: "Jun Wei",
};
