/** Readypin's own Privacy Policy and Terms (served at /privacy and /terms on readypin.co, and /readypin/privacy|terms anywhere). */
export const RP_POSTAL = "Readypin, PO Box 2106, Woodinville, WA 98072";
export const RP_CONTACT = "hello@mail.readypin.co";
export const RP_LEGAL_LINKS = `<a href="/readypin/privacy">Privacy</a> · <a href="/readypin/terms">Terms</a>`;

export function readypinDoc(kind: "privacy" | "terms"): string {
  const body = kind === "privacy" ? `
<h1>Privacy Policy</h1><p>Last updated December 16, 2026. Readypin, ${RP_POSTAL.replace("Readypin, ", "")}.</p>
<h2>What we collect</h2><p>Public business information from Google (such as your business name, address, phone, hours, photos and reviews), information you give us (such as your name, email, phone, business details and answers in our setup steps), and basic usage data when you visit our pages.</p>
<h2>How we use it</h2><p>To run your free Google check, build your website designs, set up and manage your Google Business Profile with your authorization, send you setup and verification messages, provide support, and process payments.</p>
<h2>Your Google profile</h2><p>We act only with the authorization you give in our setup steps. You stay the owner of your Google Business Profile. Readypin is not affiliated with Google.</p>
<h2>Text messages</h2><p><b>We do not sell, rent, or share your mobile number or text messaging consent with third parties or affiliates for their marketing purposes.</b> Mobile information is shared only with providers that help us deliver messages, and only for that purpose. Reply STOP to opt out.</p>
<h2>Service providers</h2><p>We use providers for hosting, email, text messaging, payments (Stripe) and Google data. They process data only to provide those services. We never see or store your full card number.</p>
<h2>How long we keep it</h2><p>Account and billing records are kept while you're a customer and afterward as long as needed for legal, tax and accounting purposes. Free check results for businesses that don't sign up are deleted on request.</p>
<h2>Cookies</h2><p>Only the cookies needed to keep you logged in and run the site. No advertising cookies.</p>
<h2>Your choices</h2><p>Use the unsubscribe link in any email, reply STOP to any text, or ask us to delete your information by emailing <a href="mailto:${RP_CONTACT}">${RP_CONTACT}</a>.</p>
<h2>Contact</h2><p>Email <a href="mailto:${RP_CONTACT}">${RP_CONTACT}</a> or write to ${RP_POSTAL}.</p>` : `
<h1>Terms</h1><p>Last updated December 16, 2026.</p>
<h2>Who we are</h2><p>Readypin, ${RP_POSTAL.replace("Readypin, ", "")}. Contact <a href="mailto:${RP_CONTACT}">${RP_CONTACT}</a>. Readypin is an independent service and is not affiliated with Google.</p>
<h2>The service</h2><p>Readypin sets up and manages your Google Business Profile and gives you a website, for $99 per month.</p>
<h2 id="billing">Billing</h2><ul>
<li><b>$0 to start.</b> You add a card during setup. Nothing is charged until Google confirms your profile is verified.</li>
<li><b>Then $99 every month,</b> charged automatically to your card on the same day each month until you cancel.</li>
<li><b>Cancel anytime</b> by replying to any of our emails or emailing ${RP_CONTACT}. Service continues through the end of the month you've paid for, and no further charges are made.</li>
<li><b>Refunds:</b> partial months aren't refunded. If something went wrong on our side, contact us and we'll make it right.</li>
<li><b>Price changes:</b> we'll email you at least 30 days ahead. You can cancel before then.</li>
<li><b>Failed payments:</b> our payment processor retries and emails you. If payment can't be collected we may pause the service.</li>
<li><b>Taxes:</b> prices don't include sales tax; any tax is shown before you're charged.</li></ul>
<h2>Your profile and site</h2><p>You authorize us to create or manage your Google Business Profile using the details you confirm. You stay the owner. Google decides verification, ranking and what appears on Google; we can't guarantee results or positions. You're responsible for the accuracy of the details you give us.</p>
<h2>Text messages</h2><ul><li><b>Program:</b> Readypin setup and Google verification messages.</li><li><b>Frequency</b> varies. Msg &amp; data rates may apply.</li><li>Reply <b>STOP</b> to opt out, <b>HELP</b> for help.</li><li>Carriers are not liable for delayed or undelivered messages. Consent to texts is not a condition of purchase.</li></ul>
<h2>Liability</h2><p>The service is provided as is. To the extent the law allows, our total liability is limited to the amount you paid us in the 3 months before the claim.</p>
<h2>Changes</h2><p>If we change these terms we'll update the date above and email customers about material changes.</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${kind === "privacy" ? "Privacy Policy" : "Terms"} · Readypin</title><style>body{font:16px/1.6 -apple-system,system-ui,sans-serif;color:#1d1d1f;max-width:720px;margin:0 auto;padding:32px 20px}h1{font-size:32px}h2{font-size:19px;margin-top:28px}a{color:#1e8e3e}.top{font-weight:700;font-size:20px;color:#1d1d1f;text-decoration:none}</style></head>
<body><a class="top" href="/score">Readypin</a>${body}<p style="margin-top:40px;color:#6e6e73;font-size:14px">${RP_LEGAL_LINKS} · Readypin is not affiliated with Google.</p></body></html>`;
}
