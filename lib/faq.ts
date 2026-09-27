import { paidPlans } from "@/lib/pricing";

export const featuredFaqItems = [
  {
    question: "Do I need to download this IG Follower Export Tool?",
    answer:
      "No download is needed. This IG Follower Export Tool is web-based, so you can open the website in a modern browser, enter an Instagram username, check the public profile, and choose when to export. There is no desktop software, mobile app, browser add-on, or Instagram account connection to install first. After the profile check shows the follower count and estimated credits, complete the verification step and start the export when you are ready. The server prepares the Instagram followers CSV during that request, and your browser receives the finished file for download.",
  },
  {
    question: "Do you have an IG Follower Export Chrome extension?",
    answer:
      "The IG Follower Export Chrome extension is coming soon. Check back for updates, but please note that there is no published Chrome Web Store listing or release date yet. You do not need to wait for an extension to use the current Instagram follower exporter: the browser-based tool already works directly at igfollowerexporter.com. Open the site in Chrome or another modern browser, run the profile check, review the estimate, and start an export from the web interface. Avoid unofficial extensions that claim to represent this service, especially if they ask for your Instagram password.",
  },
  {
    question: "Can I use this IG Follower Export Tool on my phone?",
    answer:
      "Yes, igfollowerexporter.com works in modern mobile browsers. The responsive interface lets you enter a username, check a public profile, review estimated pages and credits, complete bot verification, and export Instagram followers without installing desktop software. When the export finishes, the Instagram followers CSV is downloaded through your mobile browser, so the exact save location and method depend on your phone, operating system, and browser settings. A desktop spreadsheet may be more convenient for reviewing a large file, but a desktop computer is not required to run the tool or receive the CSV.",
  },
  {
    question: "Can I export followers from a private Instagram account?",
    answer:
      "No. The current IG follower export tool only supports publicly accessible account data. A private profile may still return enough public profile information for the site to show its username, follower count, or other available fields, but Start export is disabled and no private follower pages are requested. Being an approved follower in your personal Instagram account does not grant this website access, because the tool does not ask you to sign in or connect that account. Do not use any Instagram follower exporter to bypass privacy controls or attempt an unauthorized private Instagram followers export.",
  },
  {
    question: "Is it safe to use this IG Follower Export Tool?",
    answer:
      "The tool is designed to minimize account risk, but no online service should claim that every use is 100% risk-free. This safe IG export tool does not ask for your Instagram password, require an Instagram login, or connect to your personal account. It works with publicly accessible information returned by the data provider. SocialCrawl requests run on the server, and the CSV is generated during the export request rather than in your browser. The current architecture has no database and does not persist exported follower rows or CSV files in one. You remain responsible for securing downloaded files and using public data lawfully and in line with applicable platform rules.",
  },
  {
    question: "Is this IG Follower Export Tool free?",
    answer:
      `Yes. The Free plan includes up to 500 follower rows and no payment. The ${paidPlans.starter.name} is ${paidPlans.starter.priceLabel} for up to ${paidPlans.starter.rows.toLocaleString("en-US")} follower rows, the ${paidPlans.scale.name} is ${paidPlans.scale.priceLabel} for up to ${paidPlans.scale.rows.toLocaleString("en-US")} follower rows, and ${paidPlans.scale_pack.name} is ${paidPlans.scale_pack.priceLabel} for up to ${paidPlans.scale_pack.rows.toLocaleString("en-US")} follower rows. These are one-time payments. Scale rows are valid for 12 months from purchase. ${paidPlans.pro_49.name} is a monthly subscription at ${paidPlans.pro_49.priceLabel} with ${paidPlans.pro_49.rows.toLocaleString("en-US")} follower rows per month. Completed CSV files stay available for download for 24 hours. Before follower pages are requested, the site shows an estimated page count and credit cost.`,
  },
] as const;

export const faqItems = [
  ...featuredFaqItems,
  {
    question: "What is an IG follower export tool?",
    answer:
      "An IG follower export tool checks a public Instagram profile and turns follower information made available by the data provider into a downloadable CSV. This tool shows the profile and estimated export cost before any follower pages are requested.",
  },
  {
    question: "How do I export Instagram followers to CSV?",
    answer:
      "Enter an Instagram username, @username, or profile URL. Run the free profile check, review the follower count and estimated credits, then click Start export. When the request finishes, download the CSV from the result panel.",
  },
  {
    question: "Do I need to log in with my Instagram account?",
    answer:
      "No. The current tool does not ask for an Instagram login, user registration, or account connection. You can begin with a public profile check directly from the homepage.",
  },
  {
    question: "What information is included in the CSV?",
    answer:
      "The CSV can include username, full name, follower count, profile URL, avatar URL, and verification status when those fields are present in the SocialCrawl response. Missing fields remain empty and are not invented.",
  },
  {
    question: "Is it legal to export Instagram followers?",
    answer:
      "The tool processes publicly accessible information made available by the data provider. You are responsible for following applicable laws, Instagram policies, and relevant usage rules. Do not use exported data for spam, harassment, or illegal activity.",
  },
  {
    question: "Why do I see an estimated credit cost before export?",
    answer:
      "The profile-first workflow shows the account's follower count before follower pages are requested. That allows the tool to present an estimated page count and credit cost so you can make an informed choice before starting the export.",
  },
  {
    question: "Why might an export stop before all followers are included?",
    answer:
      "Every export follows a server-side page limit and time budget. If either limit is reached while more pages remain, the tool returns a partial CSV and explains why the export stopped instead of making unbounded requests.",
  },
  {
    question: "Why is the exported follower count slightly different from the count shown on Instagram?",
    answer:
      "Instagram's displayed follower count and the follower records currently available for export can occasionally differ slightly due to synchronization delays, recent follower changes, or account availability. IG Follower Exporter does not artificially limit the export — we include all follower records available at the time of your request.",
  },
  {
    question: "How do you remember my purchases without an account?",
    answer:
      "We don't require an account to use IG Follower Exporter.\n\nWhen you purchase export credits, we securely link your purchase to your payment email and browser session.\n\nIf you change devices or browsers, simply sign in with the same email used for your purchase and we can restore your credits.\n\nIf you paid but your credits are not showing, contact support@igfollowerexporter.com and we'll help recover your purchase.",
  },
  {
    question: "I paid but didn't receive my credits. What should I do?",
    answer:
      "If your payment was completed but your export credits are missing, contact support@igfollowerexporter.com with:\n\n- the email address used during payment\n- your payment ID\n- your order details\n\nWe'll help verify your purchase and restore your credits. Never send your full card number or security code.",
  },
] as const;
