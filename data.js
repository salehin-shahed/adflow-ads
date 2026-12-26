// AdFlow demo data — every business, channel benchmark and campaign below is
// fictional sample data for demonstration. Replace it with real numbers in the UI.
window.ADFLOW_DATA = {
  presets: [
    {
      id: "dental",
      name: "Bright Smile Dental",
      niche: "Dental clinic",
      city: "Austin, TX",
      accent: "#0e7c86",
      inputs: { budget: 1500, cpc: 4.8, ctr: 5.2, conv: 9, closeRate: 32, ticket: 380, margin: 62, lifetimePurchases: 1.8 },
      targetCustomers: 20
    },
    {
      id: "cleaning",
      name: "SparklePro Cleaning",
      niche: "Home cleaning",
      city: "Denver, CO",
      accent: "#2563eb",
      inputs: { budget: 900, cpc: 2.6, ctr: 4.1, conv: 8, closeRate: 30, ticket: 165, margin: 55, lifetimePurchases: 3 },
      targetCustomers: 40
    },
    {
      id: "salon",
      name: "Glow Studio Salon",
      niche: "Hair & beauty salon",
      city: "Miami, FL",
      accent: "#c0267a",
      inputs: { budget: 700, cpc: 1.4, ctr: 2.8, conv: 6, closeRate: 35, ticket: 95, margin: 68, lifetimePurchases: 3 },
      targetCustomers: 60
    },
    {
      id: "ecommerce",
      name: "UrbanThread Clothing",
      niche: "Online clothing store",
      city: "Online — United States",
      accent: "#7c3aed",
      inputs: { budget: 3000, cpc: 0.9, ctr: 1.6, conv: 3.2, closeRate: 100, ticket: 78, margin: 48, lifetimePurchases: 1.8 },
      targetCustomers: 150
    }
  ],

  // Channel benchmarks are starting assumptions, not promises. cap = the monthly
  // spend level where the local audience starts to saturate (diminishing returns).
  channels: [
    { id: "google", name: "Google Search", intent: "High — people already searching", cpcFactor: 1.35, convFactor: 1.45, cap: 2200 },
    { id: "meta", name: "Meta (Facebook & Instagram)", intent: "Medium — interest & lookalike targeting", cpcFactor: 0.72, convFactor: 0.82, cap: 1600 },
    { id: "tiktok", name: "TikTok", intent: "Discovery — cheap reach, colder clicks", cpcFactor: 0.48, convFactor: 0.55, cap: 1100 },
    { id: "linkedin", name: "LinkedIn", intent: "B2B — expensive, precise job targeting", cpcFactor: 2.6, convFactor: 1.1, cap: 900 }
  ],

  seedCampaigns: [
    { id: "c1", name: "Google — Implants Austin", channel: "Google Search", spend: 640, clicks: 128, leads: 15, customers: 5, revenue: 2650 },
    { id: "c2", name: "Meta — New patient offer", channel: "Meta (Facebook & Instagram)", spend: 420, clicks: 260, leads: 18, customers: 4, revenue: 1480 },
    { id: "c3", name: "Google — Emergency dentist", channel: "Google Search", spend: 380, clicks: 71, leads: 9, customers: 4, revenue: 1290 },
    { id: "c4", name: "TikTok — Smile makeover video", channel: "TikTok", spend: 210, clicks: 430, leads: 7, customers: 1, revenue: 390 },
    { id: "c5", name: "Meta — Retargeting website visitors", channel: "Meta (Facebook & Instagram)", spend: 160, clicks: 145, leads: 16, customers: 6, revenue: 2310 },
    { id: "c6", name: "LinkedIn — Corporate dental plans", channel: "LinkedIn", spend: 300, clicks: 34, leads: 3, customers: 0, revenue: 0 }
  ]
};
