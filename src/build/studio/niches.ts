/** Readypin studio: what each kind of local business gets. Copy here makes no claims (no "licensed", "best", years, prices
 * or guarantees). Sample services are shown only until the owner confirms their own, and are labeled as samples. */
export interface Niche {
  key: string; label: string; photos: string; palettes: [string, string][];
  services: string[]; headlines: string[]; subs: string[]; cta: string; icons: string[];
}

const P = {
  build: [["#c2410c", "#fed7aa"], ["#1d4ed8", "#bfdbfe"], ["#0f766e", "#99f6e4"], ["#b45309", "#fde68a"], ["#334155", "#e2e8f0"], ["#15803d", "#bbf7d0"], ["#9a3412", "#fdba74"], ["#1e3a8a", "#fcd34d"]],
  fresh: [["#0891b2", "#cffafe"], ["#059669", "#d1fae5"], ["#2563eb", "#dbeafe"], ["#7c3aed", "#ede9fe"], ["#0d9488", "#ccfbf1"], ["#16a34a", "#fef08a"], ["#0284c7", "#bae6fd"], ["#db2777", "#fce7f3"]],
  green: [["#15803d", "#dcfce7"], ["#3f6212", "#ecfccb"], ["#166534", "#fde68a"], ["#047857", "#a7f3d0"], ["#4d7c0f", "#fef3c7"], ["#065f46", "#fcd34d"], ["#365314", "#d9f99d"], ["#0f766e", "#f0fdf4"]],
  pro: [["#1e40af", "#dbeafe"], ["#b91c1c", "#fee2e2"], ["#0f172a", "#fbbf24"], ["#1d4ed8", "#facc15"], ["#0e7490", "#cffafe"], ["#7c2d12", "#fed7aa"], ["#4338ca", "#e0e7ff"], ["#dc2626", "#fde68a"]],
  beauty: [["#be185d", "#fce7f3"], ["#7e22ce", "#f3e8ff"], ["#9f1239", "#ffe4e6"], ["#a16207", "#fef9c3"], ["#18181b", "#f5d0fe"], ["#c2410c", "#ffedd5"], ["#6d28d9", "#fde68a"], ["#0f766e", "#fae8ff"]],
  calm: [["#3f6f5a", "#e7efe9"], ["#5b5f97", "#e8e8f5"], ["#8a5a44", "#f5ebe4"], ["#2f6f8f", "#e3eff5"], ["#6b7f3a", "#eef2e1"], ["#7c5c8a", "#f1e9f4"], ["#466c72", "#e4eeef"], ["#9c6b3f", "#f6ecdf"]],
  bold: [["#111827", "#f59e0b"], ["#dc2626", "#111827"], ["#2563eb", "#f97316"], ["#16a34a", "#111827"], ["#7c3aed", "#22d3ee"], ["#ea580c", "#1e293b"], ["#0891b2", "#fde047"], ["#e11d48", "#0f172a"]],
  warm: [["#c2410c", "#fef3c7"], ["#9f1239", "#ffe4e6"], ["#166534", "#fef9c3"], ["#1e3a8a", "#fde68a"], ["#a16207", "#fff7ed"], ["#7c2d12", "#fed7aa"], ["#b91c1c", "#fde68a"], ["#365314", "#fef3c7"]],
} as Record<string, [string, string][]>;

const n = (key: string, label: string, photos: string, pal: keyof typeof P, services: string[], headlines: string[], subs: string[], cta: string, icons: string[]): Niche =>
  ({ key, label, photos, palettes: P[pal]!, services, headlines, subs, cta, icons });

const G = ["Get a quote", "Call us", "Talk to us"];
export const NICHES: Niche[] = [
  n("contractor", "General contractor", "contractor", "build", ["Remodels and additions", "Repairs and upgrades", "Kitchens and baths", "Decks and outdoor projects", "Project planning", "Finish work"],
    ["Build it right in {town}", "Your next project starts here", "Plans, permits, progress", "From idea to done", "Building better spaces"], ["{name} takes projects from first call to final walk-through.", "Tell us what you're planning and we'll talk it through."], G[0]!, ["hammer", "home", "ruler"]),
  n("remodeling", "Remodeling", "remodeling", "build", ["Kitchen remodels", "Bathroom remodels", "Basements", "Whole-home updates", "Flooring and tile", "Custom storage"],
    ["Love where you live", "Spaces made new", "Remodel without the guesswork", "A home that fits you", "Fresh rooms in {town}"], ["{name} turns the rooms you put up with into rooms you love.", "Kitchens, baths and everything between."], G[0]!, ["home", "ruler", "spark"]),
  n("painting", "Painting", "painting", "fresh", ["Interior painting", "Exterior painting", "Cabinet painting", "Trim and doors", "Deck staining", "Color help"],
    ["Fresh color for {town}", "A fresh coat changes everything", "Clean lines, bright rooms", "Color that makes it home", "Paint, done properly"], ["{name} brings clean, careful painting to homes and businesses.", "Pick the color. We'll handle the rest."], G[0]!, ["brush", "home", "spark"]),
  n("cleaning", "Cleaning", "cleaning", "fresh", ["Regular home cleaning", "Deep cleaning", "Move-in / move-out", "Office cleaning", "Kitchens and baths", "One-time cleans"],
    ["Come home to clean", "A cleaner space, less stress", "Spotless in {town}", "Clean you can feel", "Time back in your week"], ["{name} keeps homes and offices fresh, so you don't have to.", "Book a clean and enjoy the difference."], "Book a cleaning", ["spark", "home", "clock"]),
  n("landscaping", "Landscaping", "landscaping", "green", ["Lawn care", "Garden design", "Planting", "Seasonal cleanup", "Mulch and beds", "Hardscape"],
    ["Yards worth coming home to", "Outdoor spaces, beautifully kept", "Green, neat and growing", "Your yard, transformed", "Landscaping in {town}"], ["{name} designs and cares for outdoor spaces.", "From weekly mowing to full makeovers."], G[0]!, ["leaf", "sun", "home"]),
  n("tree", "Tree service", "tree", "green", ["Tree trimming", "Tree removal", "Stump grinding", "Storm cleanup", "Pruning", "Lot clearing"],
    ["Trees, handled safely", "Healthy trees, safer homes", "Tree care in {town}", "Clear the view", "From trim to removal"], ["{name} trims, removes and cleans up, so your property stays safe.", "Call for trimming, removal or storm cleanup."], G[0]!, ["leaf", "shield", "sun"]),
  n("plumbing", "Plumbing", "plumbing", "pro", ["Leaks and repairs", "Drains", "Water heaters", "Fixtures", "Repiping", "Remodel plumbing"],
    ["Plumbing, sorted", "Fixed right, first time", "Water where it should be", "Plumbing help in {town}", "No more drips"], ["{name} handles repairs, installs and everything that flows.", "Call and tell us what's going on."], "Call a plumber", ["drop", "wrench", "clock"]),
  n("electrical", "Electrical", "electrical", "pro", ["Repairs and troubleshooting", "Lighting", "Panels and upgrades", "Outlets and switches", "EV chargers", "Remodel wiring"],
    ["Power you can count on", "Bright ideas, safe wiring", "Electrical work in {town}", "Lights on, worries off", "Wired for what's next"], ["{name} keeps homes and businesses powered and safe.", "Tell us what you need wired, fixed or upgraded."], "Call an electrician", ["bolt", "shield", "spark"]),
  n("hvac", "Heating & cooling", "hvac", "pro", ["AC repair", "Heating repair", "New systems", "Tune-ups", "Heat pumps", "Air quality"],
    ["Comfort, all year", "Cool summers, warm winters", "Heating and cooling in {town}", "Breathe easier at home", "The right temperature, always"], ["{name} keeps your home comfortable in every season.", "Repairs, tune-ups and new systems."], "Schedule service", ["sun", "drop", "wrench"]),
  n("roofing", "Roofing", "roofing", "build", ["Roof repair", "Roof replacement", "Inspections", "Gutters", "Leak repair", "Storm damage"],
    ["A roof you don't think about", "Solid overhead", "Roofing in {town}", "Keep the weather out", "Built to stay dry"], ["{name} repairs and replaces roofs, keeping homes dry.", "Ask about a repair or a full replacement."], G[0]!, ["home", "shield", "hammer"]),
  n("handyman", "Handyman", "handyman", "build", ["Repairs around the house", "Assembly and mounting", "Drywall patches", "Doors and windows", "Small projects", "Honey-do lists"],
    ["Your to-do list, done", "Small jobs, done well", "Handy help in {town}", "Fix it and forget it", "One call for the little things"], ["{name} takes care of the jobs that keep piling up.", "Send us your list."], "Send your list", ["wrench", "hammer", "check"]),
  n("flooring", "Flooring", "flooring", "warm", ["Hardwood", "Luxury vinyl", "Tile", "Carpet", "Refinishing", "Stairs"],
    ["Floors that make the room", "Step into something new", "Flooring in {town}", "Beautiful underfoot", "Floors you'll love"], ["{name} installs and refinishes floors that last.", "Hardwood, vinyl, tile and more."], G[0]!, ["ruler", "home", "spark"]),
  n("concrete", "Concrete", "concrete", "build", ["Driveways", "Patios", "Walkways", "Foundations", "Repairs", "Decorative concrete"],
    ["Built on solid ground", "Concrete that lasts", "Driveways, patios, more", "Concrete work in {town}", "Set in stone"], ["{name} pours and repairs concrete for homes and businesses.", "Driveways, patios and walkways."], G[0]!, ["ruler", "home", "shield"]),
  n("carpentry", "Carpentry", "carpentry", "warm", ["Trim and finish", "Built-ins", "Cabinets", "Decks", "Doors", "Custom pieces"],
    ["Made by hand, made to fit", "Woodwork with character", "Carpentry in {town}", "Craft you can see", "Details that matter"], ["{name} builds and fits woodwork that suits your home.", "Built-ins, trim, decks and custom work."], G[0]!, ["hammer", "ruler", "home"]),
  n("fencing", "Fencing", "fencing", "green", ["Wood fences", "Vinyl fences", "Gates", "Repairs", "Privacy fences", "Chain link"],
    ["Good fences, good neighbors", "Privacy, style, security", "Fencing in {town}", "Define your space", "Fences built to stand"], ["{name} builds and repairs fences and gates.", "Wood, vinyl, gates and repairs."], G[0]!, ["shield", "home", "ruler"]),
  n("pest", "Pest control", "pest", "pro", ["Inspections", "Ants and spiders", "Rodents", "Wasps and bees", "Prevention plans", "Commercial service"],
    ["Pest-free, worry-free", "Your home, just yours", "Pest control in {town}", "Keep pests out", "Peace of mind at home"], ["{name} gets rid of pests and keeps them away.", "Call about what you're seeing."], "Call us", ["shield", "home", "check"]),
  n("moving", "Moving", "moving", "bold", ["Local moves", "Long-distance moves", "Packing", "Loading help", "Office moves", "Junk removal"],
    ["Moving made easy", "New place, less stress", "Moving in {town}", "We'll carry it from here", "Your move, handled"], ["{name} helps you pack, load and settle in.", "Tell us where you're headed."], "Get a moving quote", ["truck", "home", "clock"]),
  n("pressure", "Pressure washing", "pressure", "fresh", ["House washing", "Driveways", "Decks and patios", "Roof cleaning", "Gutters", "Commercial"],
    ["Like new again", "Clean from curb to roof", "Pressure washing in {town}", "Shine your home up", "Wash away the years"], ["{name} washes away dirt, grime and moss.", "Driveways, siding, decks and more."], G[0]!, ["drop", "spark", "home"]),
  n("auto", "Auto repair", "auto", "bold", ["Diagnostics", "Brakes", "Oil changes", "Engine repair", "Tires", "Maintenance"],
    ["Back on the road", "Car trouble, sorted", "Auto repair in {town}", "Keep it running", "Your car in good hands"], ["{name} diagnoses, repairs and maintains your vehicle.", "Call to book a time."], "Book service", ["wrench", "clock", "check"]),
  n("salon", "Hair salon", "salon", "beauty", ["Cuts", "Color", "Highlights", "Styling", "Treatments", "Blowouts"],
    ["Hair you'll love", "Your best look starts here", "A fresh look in {town}", "Feel like you, only better", "Style, made personal"], ["{name} is where great hair days begin.", "Book your next appointment."], "Book now", ["scissors", "spark", "heart"]),
  n("barber", "Barber", "barber", "bold", ["Haircuts", "Fades", "Beard trims", "Hot towel shaves", "Kids' cuts", "Line-ups"],
    ["Sharp cuts, good company", "Look sharp", "Fresh cuts in {town}", "Clean fades, clean lines", "Your chair is ready"], ["{name} keeps you looking sharp.", "Walk in or book ahead."], "Book a cut", ["scissors", "clock", "spark"]),
  n("nails", "Nail salon", "nails", "beauty", ["Manicures", "Pedicures", "Gel", "Acrylics", "Nail art", "Dip powder"],
    ["Nails you'll show off", "Treat yourself", "Beautiful nails in {town}", "Polish and pamper", "Little luxuries"], ["{name} makes every visit a treat.", "Book your next set."], "Book now", ["spark", "heart", "clock"]),
  n("spa", "Spa & massage", "spa", "calm", ["Massage", "Facials", "Body treatments", "Couples sessions", "Relaxation", "Gift cards"],
    ["Breathe. Relax. Restore.", "Time for you", "Calm in {town}", "Unwind completely", "Feel renewed"], ["{name} is a quiet place to slow down.", "Book a session and leave the day behind."], "Book a session", ["leaf", "heart", "sun"]),
  n("therapy", "Counseling & therapy", "therapy", "calm", ["Individual sessions", "Couples", "Families", "Telehealth", "Anxiety and stress", "Life changes"],
    ["A space to be heard", "Support, at your pace", "Counseling in {town}", "Take the first step", "You don't have to do it alone"], ["{name} offers a warm, confidential place to talk.", "Reach out to ask a question or book a first session."], "Reach out", ["heart", "leaf", "chat"]),
  n("medical", "Health practice", "medical", "calm", ["New patients", "Appointments", "Preventive care", "Follow-ups", "Telehealth", "Questions"],
    ["Care that listens", "Your health, our focus", "Care in {town}", "Here when you need us", "Feel better, together"], ["{name} cares for patients with time and attention.", "Call to book or ask a question."], "Book a visit", ["heart", "shield", "clock"]),
  n("dental", "Dental", "dental", "fresh", ["Checkups and cleanings", "Fillings", "Whitening", "Crowns", "Kids' dentistry", "Emergencies"],
    ["Smiles start here", "Gentle dental care", "Dentistry in {town}", "Brighter smiles", "Comfortable visits"], ["{name} keeps smiles healthy and bright.", "Call to book your visit."], "Book a visit", ["spark", "heart", "shield"]),
  n("pet", "Pet care", "pet", "warm", ["Grooming", "Bathing", "Nail trims", "Daycare", "Walking", "Sitting"],
    ["Happy pets, happy people", "Care they deserve", "Pet care in {town}", "Tails wagging", "Treat them right"], ["{name} treats every pet like family.", "Book a visit for your best friend."], "Book now", ["paw", "heart", "spark"]),
  n("fitness", "Fitness", "fitness", "bold", ["Personal training", "Group classes", "Strength", "Conditioning", "Nutrition guidance", "Intro sessions"],
    ["Stronger every week", "Train with purpose", "Fitness in {town}", "Show up. Level up.", "Your strongest self"], ["{name} helps you get fit and stay there.", "Book a first session."], "Start training", ["bolt", "heart", "clock"]),
  n("photo", "Photography", "photo", "bold", ["Portraits", "Families", "Events", "Weddings", "Headshots", "Brand photos"],
    ["Moments worth keeping", "Your story, beautifully told", "Photography in {town}", "Real moments, real light", "Picture this"], ["{name} captures the moments that matter.", "Ask about a session."], "Book a session", ["camera", "heart", "spark"]),
  n("care", "Care home", "care", "calm", ["Personal care", "Meals", "Medication help", "Companionship", "Respite stays", "Family visits"],
    ["Home, with care", "Comfort and dignity", "Care in {town}", "A warm place to live", "Like family"], ["{name} offers a warm home and caring help every day.", "Call to arrange a visit."], "Schedule a visit", ["heart", "home", "leaf"]),
  n("food", "Restaurant", "food", "warm", ["Dine in", "Takeout", "Catering", "Private events", "Daily specials", "Gift cards"],
    ["Good food, good company", "Come hungry", "A favorite in {town}", "Made to share", "Pull up a chair"], ["{name} serves food worth coming back for.", "Stop by or call ahead."], "Call to order", ["spark", "heart", "clock"]),
  n("shop", "Shop", "shop", "beauty", ["New arrivals", "Gifts", "Local favorites", "Custom orders", "Gift cards", "Pickup"],
    ["Find something you love", "Shop small, shop local", "A {town} favorite", "Curated with care", "Come browse"], ["{name} is a shop worth discovering.", "Visit us or call with a question."], "Visit us", ["bag", "heart", "spark"]),
  n("local", "Local business", "local", "pro", ["Consultations", "Service calls", "Custom work", "Repairs", "Scheduling", "Questions"],
    ["Local service you can count on", "Here for {town}", "Good work, close to home", "Let's get it done", "Your neighbors in business"], ["{name} serves customers around {town}.", "Call or send a message."], "Contact us", ["home", "check", "chat"]),
];

/** Pick the niche from Google's category, the license type and the business name. First match wins. Pure, tested. */
export function nicheFor(...hints: (string | null | undefined)[]): Niche {
  const s = hints.filter(Boolean).join(" ").toLowerCase();
  const R: [RegExp, string][] = [
    [/remodel|renovat/, "remodeling"], [/paint|wallcover|drywall finish|stain/, "painting"], [/clean|janitor|maid|housekeep/, "cleaning"],
    [/pressure|power wash|soft wash/, "pressure"], [/tree|arbor|stump/, "tree"], [/landscap|lawn|garden|yard|irrigat|mow/, "landscaping"],
    [/plumb|drain|sewer|water heater/, "plumbing"], [/electric|wiring|limited energy|lighting/, "electrical"], [/hvac|heating|cooling|air.?cond|furnace|refrig|heat pump/, "hvac"],
    [/roof|gutter|siding/, "roofing"], [/handyman|handy|repair service/, "handyman"], [/floor|carpet|tile|counter ?top|hardwood/, "flooring"],
    [/concrete|masonry|paving|asphalt|excavat|grading/, "concrete"], [/carpent|cabinet|millwork|woodwork|finish carpentry|framing/, "carpentry"],
    [/fenc|gate/, "fencing"], [/pest|extermin|termite/, "pest"], [/moving|mover|hauling|junk/, "moving"],
    [/auto|car repair|mechanic|tire|collision|transmission/, "auto"], [/barber/, "barber"], [/nail/, "nails"], [/salon|hair|beauty|stylist|lash|brow/, "salon"],
    [/spa|massage|wellness|esthetic|facial/, "spa"], [/counsel|therap|mental|psycholog|lcsw|lmft|social work/, "therapy"],
    [/dental|dentist|orthodon/, "dental"], [/physician|medical|clinic|doctor|chiro|physical therap|health practition|nurse/, "medical"],
    [/pet|dog|cat|groom|veterin|kennel/, "pet"], [/fitness|gym|personal train|yoga|pilates|crossfit/, "fitness"], [/photo|video/, "photo"],
    [/adult family|care home|assisted|elder|senior|home care|disabilit/, "care"], [/restaurant|cafe|coffee|bakery|food|pizza|grill|kitchen|bar\b/, "food"],
    [/shop|store|boutique|retail/, "shop"], [/contract|construct|builder|general|residential|remodel|addition/, "contractor"],
  ];
  const key = R.find(([r]) => r.test(s))?.[1] ?? "local";
  return NICHES.find((x) => x.key === key)!;
}
