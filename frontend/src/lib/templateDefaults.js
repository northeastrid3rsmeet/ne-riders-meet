export const EMAIL_TPL_DEFAULTS = {
  email_tpl_brand: "NORTH EAST RIDERS MEET",
  email_tpl_tagline: "Ride. Connect. Belong.",
  email_tpl_badge: "NERM 2027 · Gangtok, Sikkim",
  email_tpl_accent: "#b3161d",
  email_tpl_subject: "Your NERM registration is confirmed",
  email_tpl_payment_subject: "Payment verified – your NERM pass is ready",
  email_tpl_greeting: "Hi {name},",
  email_tpl_intro: "Open the NERM app and go to My NERM to see your booking and pass.",
  email_tpl_cta_label: "Open My NERM",
  email_tpl_cta_url: "{site_url}/profile",
  email_tpl_footer: "Sent by {from_name}. We never ask for your password by email.",
};

export const CONFIRMED_DEFAULTS = {
  confirmed_eyebrow: "Booking confirmed",
  confirmed_title: "Registration confirmed!",
  confirmed_subtitle: "Payment received{amount}. Your NERM pass is ready.",
  confirmed_steps: "Your rally pass with QR code is in My NERM — show it at the gate.\nCarry a valid photo ID matching your registration.\nWatch your email for updates from the NERM team.",
  confirmed_help_text: "Questions about your registration? Visit Help & FAQs or use the live chat.",
  confirmed_primary_cta: "View my passes",
  confirmed_secondary_cta: "Booking details",
  confirmed_footer: "See you in Gangtok · North East Riders Meet 2027",
};

export const withDefaults = (settings, defaults) => {
  const out = {};
  for (const [k, d] of Object.entries(defaults)) {
    out[k] = String(settings?.[k] ?? "").trim() ? settings[k] : d;
  }
  return out;
};
