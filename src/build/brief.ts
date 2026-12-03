import { z } from "zod";

/**
 * Everything the builder may put on a preview. Every field must come from a
 * verified source (Google listing or the business's own site); nothing is invented.
 */
export const BuildBrief = z.object({
  prospectId: z.number().int(),
  version: z.number().int().min(1),
  businessName: z.string().min(1),
  phone: z.string().nullable(),            // display format, from Google listing
  phoneE164: z.string().nullable(),
  city: z.string().nullable(),             // from listing address
  serviceArea: z.array(z.string()),        // only places verified from listing/site
  services: z.array(z.string()),           // only services found on their own site; may be empty
  hours: z.array(z.string()).nullable(),   // from Google listing
  rating: z.number().nullable(),
  reviewCount: z.number().int().nullable(),
  googleMapsUrl: z.string().url().nullable(),
  placeId: z.string().nullable(),
  license: z.object({ number: z.string(), bonded: z.boolean().nullable(), insured: z.boolean().nullable(), since: z.number().int().nullable().default(null) }).nullable(),
  servicesSource: z.enum(["website", "category"]).nullable(), // category = Google says roofing_contractor
  sources: z.array(z.string()),            // URLs the facts came from
  // From the business's own site, only when it passed quality checks (see build/branding.ts).
  // Stated by the business on its own website (exact quotes verified at audit time).
  facts: z.object({ years: z.number().int().nullable(), founded: z.number().int().nullable(), highlights: z.array(z.string()) }).nullable().default(null),
  // Customer-requested headline (from a dashboard change request); null = picked by design.
  headline: z.string().max(80).nullable().default(null),
  // Customer-uploaded photos and logo (their own files, from the dashboard); used before stock photos.
  customPhotos: z.array(z.string().url()).default([]),
  heroPhoto: z.string().url().nullable().default(null),
  style: z.number().int().min(0).max(9).default(0),
  // One page per service for local search and AI answers (written at build from verified facts only).
  servicePages: z.record(z.string(), z.object({ name: z.string(), intro: z.string(), points: z.array(z.string()), faq: z.array(z.object({ q: z.string(), a: z.string() })) })).default({}),   // the preview style the customer chose at purchase
  // Customer edits from the dashboard: wording by key, hidden/reordered sections, extra FAQs.
  text: z.record(z.string(), z.string()).default({}),
  hidden: z.array(z.string()).default([]),
  order: z.array(z.string()).default([]),
  faqExtra: z.array(z.object({ q: z.string(), a: z.string() })).default([]),   // only when the customer asked for it as the top background
  logoUrl: z.string().url().nullable().default(null),
  // Optional sections the customer added in their dashboard (their own words and photos).
  sections: z.object({
    team: z.array(z.object({ name: z.string(), role: z.string(), photo: z.string().url() })).default([]),
    gallery: z.array(z.object({ photo: z.string().url(), caption: z.string() })).default([]),
    warranty: z.string().nullable().default(null),
    financing: z.string().nullable().default(null),
    certifications: z.array(z.string()).default([]),
    story: z.object({ title: z.string(), text: z.string(), photo: z.string().url().nullable() }).nullable().default(null),
  }).nullable().default(null),
  branding: z.object({ accent: z.string().regex(/^#[0-9a-f]{6}$/i).nullable(), logoDataUri: z.string().startsWith("data:image/").nullable() }).nullable().default(null),
});
export type BuildBrief = z.infer<typeof BuildBrief>;
export type BuildBriefInput = z.input<typeof BuildBrief>;
