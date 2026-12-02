/**
 * Trade-specific wording for the AI texting assistant. Adding a niche = adding an entry here
 * (the engine, rules and setup flow are shared). Unknown niches fall back to GENERIC.
 */
export interface SmsNiche {
  trade: string;                 // "roofing company", used in the assistant's instructions
  busyLine: string;              // first text: why they missed the call
  emergencyQuestion: string;     // setup survey question
  emergencyRule: string;         // what the assistant says for an emergency when the owner offers emergency help
  noEmergencyRule: string;       // what it says otherwise
  priceExample: string;          // placeholder for typical price ranges
  ruleExamples: string[];        // examples for "things it should know"
  tries: string[];               // tap-to-ask questions in the practice chat
  jobWords: string;              // "leak, storm damage, replacement, inspection"
  useCase: string;               // carrier registration: plain description of the messages
}

const GENERIC: SmsNiche = {
  trade: "home services company",
  busyLine: "We're probably out on a job.",
  emergencyQuestion: "Do you offer emergency service?",
  emergencyRule: "For an emergency, tell them the company offers emergency service and that the owner is being alerted now.",
  noEmergencyRule: "For an emergency, say the owner will call as soon as possible.",
  priceExample: "e.g. Service calls usually $99. Most repairs $200–$600.",
  ruleExamples: ["We don't do commercial work", "We're closed Sundays", "Ask them to send a photo of the problem"],
  tries: ["Do you do repairs?", "How much does it cost?", "Are you insured?", "Can you come tomorrow?", "Do you work in my town?"],
  jobWords: "repair, replacement, installation, inspection",
  useCase: "Replies to customers who called the business and missed the call: answers basic questions about the business's services and collects job details so the owner can call back.",
};

export const SMS_NICHES: Record<string, SmsNiche> = {
  roofing: {
    trade: "roofing company",
    busyLine: "We're probably up on a roof.",
    emergencyQuestion: "Do you offer emergency help for active leaks?",
    emergencyRule: "For an active leak or storm damage, tell them the company offers emergency help and that the owner is being alerted now.",
    noEmergencyRule: "For an active leak, suggest a tarp or a bucket for now and say the owner will call as soon as possible.",
    priceExample: "e.g. Repairs usually $300–$900. New roofs usually $9,000–$18,000.",
    ruleExamples: ["We don't do commercial roofs", "We're closed Sundays", "Ask if they have photos of the damage"],
    tries: ["Do you fix leaks?", "How much is a new roof?", "Are you insured?", "Can you come tomorrow?", "Do you work in my town?"],
    jobWords: "leak, storm damage, replacement, inspection",
    useCase: "Replies to homeowners who called the roofing company and missed the call: answers basic questions about the company's roofing services and collects job details so the owner can call back.",
  },
};

export const smsNiche = (niche: string | null | undefined): SmsNiche => SMS_NICHES[niche ?? ""] ?? GENERIC;
