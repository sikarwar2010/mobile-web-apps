export const LANGUAGES = ["en", "hi"] as const
export type Language = (typeof LANGUAGES)[number]

export const messages: Record<Language, Record<string, string>> = {
  en: {
    "Tenant / Renter": "Tenant / Renter",
    "Tenant Name": "Tenant Name",
    "Monthly Rent": "Monthly Rent",
    "Rented Property": "Rented Property",
    "Rental Details": "Rental Details",
    "Occupancy status": "Occupancy status",
    "Not recorded": "Not recorded",
    "Owner occupied / Not rented": "Owner occupied / Not rented",
    "Fully rented": "Fully rented",
    "Partially rented": "Partially rented",
    "Not disclosed": "Not disclosed",
    "Add tenant": "Add tenant",
    "Save tenant": "Save tenant",
    "No tenant records.": "No tenant records.",
    "Tenant details stay hidden until the property is fully or partially rented.":
      "Tenant details stay hidden until the property is fully or partially rented.",
    "Tenant name is required": "Tenant name is required",
    "Tenant name must be 200 characters or fewer": "Tenant name must be 200 characters or fewer",
    "Monthly rent cannot be negative": "Monthly rent cannot be negative",
    "Monthly rent must be a non-negative amount with at most two decimal places":
      "Monthly rent must be a non-negative amount with at most two decimal places",
    "Optional. Tenant records can be added after the draft is created. This does not change the legal owner.":
      "Optional. Tenant records can be added after the draft is created. This does not change the legal owner.",
    "Audit History": "Audit History",
    Notifications: "Notifications",
    "Mark all as read": "Mark all as read",
    "Mark as read": "Mark as read",
    Unread: "Unread",
    Read: "Read",
    All: "All",
    "No recent activity": "No recent activity",
    Language: "Language",
  },
  hi: {
    "Tenant / Renter": "किराएदार",
    "Tenant Name": "किराएदार का नाम",
    "Monthly Rent": "मासिक किराया",
    "Rented Property": "किराए पर दी गई संपत्ति",
    "Rental Details": "किराए का विवरण",
    "Occupancy status": "अधिभोग स्थिति",
    "Not recorded": "दर्ज नहीं",
    "Owner occupied / Not rented": "स्वामी निवास / किराए पर नहीं",
    "Fully rented": "पूरी तरह किराए पर",
    "Partially rented": "आंशिक रूप से किराए पर",
    "Not disclosed": "नहीं बताया गया",
    "Add tenant": "किराएदार जोड़ें",
    "Save tenant": "किराएदार सहेजें",
    "No tenant records.": "कोई किराएदार रिकॉर्ड नहीं।",
    "Tenant details stay hidden until the property is fully or partially rented.":
      "संपत्ति पूरी या आंशिक रूप से किराए पर होने तक किराएदार विवरण छिपे रहते हैं।",
    "Tenant name is required": "किराएदार का नाम ज़रूरी है",
    "Tenant name must be 200 characters or fewer": "किराएदार का नाम 200 अक्षरों से कम होना चाहिए",
    "Monthly rent cannot be negative": "मासिक किराया ऋणात्मक नहीं हो सकता",
    "Monthly rent must be a non-negative amount with at most two decimal places":
      "मासिक किराया शून्य या उससे अधिक होना चाहिए और अधिकतम दो दशमलव स्थान रख सकता है",
    "Optional. Tenant records can be added after the draft is created. This does not change the legal owner.":
      "वैकल्पिक। ड्राफ्ट बनने के बाद किराएदार रिकॉर्ड जोड़े जा सकते हैं। इससे कानूनी स्वामी नहीं बदलता।",
    "Audit History": "ऑडिट इतिहास",
    Notifications: "सूचनाएँ",
    "Mark all as read": "सभी को पढ़ा हुआ चिह्नित करें",
    "Mark as read": "पढ़ा हुआ चिह्नित करें",
    Unread: "अपठित",
    Read: "पठित",
    All: "सभी",
    "No recent activity": "कोई हाल की गतिविधि नहीं",
    Language: "भाषा",
    "Property survey administration for municipal teams": "नगर निकाय टीमों के लिए संपत्ति सर्वे प्रबंधन",
    "An administrator approves your role before you can open surveys.":
      "सर्वे खोलने से पहले प्रशासक आपकी भूमिका को मंज़ूरी देता है।",
    "Requested role": "माँगी गई भूमिका",
    "Choose the role you need": "अपनी ज़रूरत की भूमिका चुनें",
    "Change to": "बदलें:",
    Surveyor: "सर्वेयर",
    Supervisor: "पर्यवेक्षक",
    "Open in Google Maps": "Google Maps में खोलें",
    "Survey location map": "सर्वे स्थान का मैप",
    "Loading map…": "मैप लोड हो रहा है…",
    "GPS coordinates were not captured for this survey.": "इस सर्वे के लिए GPS निर्देशांक दर्ज नहीं किए गए।",
    "The saved coordinates are not valid, so they cannot be shown on a map.":
      "सहेजे गए निर्देशांक मान्य नहीं हैं, इसलिए मैप पर नहीं दिखाए जा सकते।",
    "The map is not set up for this website. You can still open the location in Google Maps.":
      "इस वेबसाइट के लिए मैप सेट नहीं है। आप स्थान को Google Maps में खोल सकते हैं।",
    "Google Maps refused this website. Ask an administrator to check the web map key.":
      "Google Maps ने इस वेबसाइट को अस्वीकार किया। प्रशासक से वेब मैप कुंजी जाँचने को कहें।",
    "The map could not load. Check your connection and reload the page.":
      "मैप लोड नहीं हो सका। अपना कनेक्शन जाँचें और पेज फिर से लोड करें।",
  },
}

export function translate(language: Language, key: string): string {
  return messages[language][key] ?? messages.en[key] ?? key
}
