import type { LanguageStyle, SupportedLanguage } from "@/types/campus";

const TELUGU_SCRIPT_RE = /[\u0C00-\u0C7F]/;

// Common Romanized Telugu words that appear when Saaras classifies Tenglish as en-IN
const ROMAN_TELUGU_CUES = [
  "entha",
  "entha?",
  "ekkada",
  "eppudu",
  "evaru",
  "nenu",
  "naa",
  "na",
  "repu",
  "ellundi",
  "ninna",
  "ivaala",
  "eroju",
  "ee roju",
  "ee vaaram",
  "vaaram",
  "rakapothe",
  "rakunte",
  "vellali",
  "cheyochu",
  "cheyocha",
  "cheyyochu",
  "cheste",
  "chesthe",
  "bunk",
  "ayyanu",
  "ayindi",
  "ayyindi",
  "undi",
  "undhi",
  "untundi",
  "unnanu",
  "daggara",
  "cheppu",
  "cheppandi",
  "enni",
  "inni",
  "kavali",
  "kaavali",
  "tarvata",
  "tharuvaatha",
  "nundi",
  "varaku",
  "khali",
  "kaali",
  "ledhu",
  "ledu",
  "lo ",
  "ki ",
];

export interface DetectedLanguage {
  style: LanguageStyle; // "te" | "en" | "tenglish"
  ttsLanguage: SupportedLanguage; // "te-IN" | "en-IN"
  label: string;
}

export function detectResponseLanguage(
  transcript: string,
  saarasLanguageCode?: string | null
): DetectedLanguage {
  const text = String(transcript || "").trim();
  const lower = text.toLowerCase();
  const hasTeluguScript = TELUGU_SCRIPT_RE.test(text);
  const hasLatinWords = /[a-zA-Z]{2,}/.test(text);
  const hasRomanTelugu = ROMAN_TELUGU_CUES.some((cue) =>
    new RegExp(`(^|\\s)${cue.trim()}(\\s|$|[?,!])`, "i").test(lower)
  );

  // Explicit Telugu script or Saaras detected Telugu
  if (hasTeluguScript || saarasLanguageCode === "te-IN") {
    if (hasTeluguScript && !hasLatinWords) {
      return {
        style: "te",
        ttsLanguage: "te-IN",
        label: "Telugu (te-IN)",
      };
    }
    return {
      style: "tenglish",
      ttsLanguage: "te-IN",
      label: "Tenglish (te-IN)",
    };
  }

  // Check if clearly English (either Saaras returned en-IN, or typed ASCII English query)
  const hasEnglishCue =
    /\b(what|when|where|which|how|who|is|are|my|if|i|the|a|an|can|will|would|did|do|does|many|much|skip|miss|missed|tomorrow|today|next|class|free|period|attendance|overall|from|to|price|cost|menu|biryani|dosa)\b/i.test(
      lower
    );

  if (saarasLanguageCode && saarasLanguageCode.startsWith("en")) {
    if (hasRomanTelugu) {
      return {
        style: "tenglish",
        ttsLanguage: "te-IN",
        label: "Tenglish (te-IN)",
      };
    }
    return {
      style: "en",
      ttsLanguage: "en-IN",
      label: "English (en-IN)",
    };
  }

  if (!saarasLanguageCode && !hasRomanTelugu && hasLatinWords && hasEnglishCue) {
    return {
      style: "en",
      ttsLanguage: "en-IN",
      label: "English (en-IN)",
    };
  }

  // Ambiguous / unknown -> default to Telugu+English mixed per specification
  if (hasRomanTelugu) {
    return {
      style: "tenglish",
      ttsLanguage: "te-IN",
      label: "Tenglish (te-IN)",
    };
  }

  return {
    style: "tenglish",
    ttsLanguage: "te-IN",
    label: "Tenglish Default (te-IN)",
  };
}
