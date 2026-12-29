const ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen",
];

const TENS = [
  "", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
];

const ORDINALS: Record<string, string> = {
  "1st": "first",
  "2nd": "second",
  "3rd": "third",
  "4th": "fourth",
  "5th": "fifth",
  "6th": "sixth",
  "7th": "seventh",
  "8th": "eighth",
  "9th": "ninth",
  "10th": "tenth",
};

export function integerToEnglishWords(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const abs = Math.floor(Math.abs(n));
  if (abs === 0) return "zero";
  const prefix = n < 0 ? "minus " : "";

  const belowThousand = (num: number): string => {
    if (num < 20) return ONES[num];
    if (num < 100) {
      const t = Math.floor(num / 10);
      const r = num % 10;
      return r ? `${TENS[t]} ${ONES[r]}` : TENS[t];
    }
    const h = Math.floor(num / 100);
    const rem = num % 100;
    return rem
      ? `${ONES[h]} hundred ${belowThousand(rem)}`
      : `${ONES[h]} hundred`;
  };

  if (abs < 1000) return prefix + belowThousand(abs);
  if (abs < 1_000_000) {
    const th = Math.floor(abs / 1000);
    const rem = abs % 1000;
    return (
      prefix +
      (rem
        ? `${belowThousand(th)} thousand ${belowThousand(rem)}`
        : `${belowThousand(th)} thousand`)
    );
  }
  return prefix + String(abs);
}

function digitsIndividually(digits: string): string {
  return digits
    .split("")
    .map((d) => ONES[Number(d)] ?? d)
    .join(" ");
}

export function decimalToEnglishWords(numStr: string): string {
  const parts = numStr.split(".");
  const whole = integerToEnglishWords(parseInt(parts[0], 10));
  if (parts.length === 1 || !parts[1]) return whole;
  return `${whole} point ${digitsIndividually(parts[1])}`;
}

/**
 * Converts digits, percentages, currencies, times, period codes, and room numbers
 * into English words so Sarvam Bulbul `te-IN` pronounces all numbers in English
 * rather than converting digits into Telugu number words.
 */
export function formatNumbersInEnglishForTeluguSpeech(text: string): string {
  let out = String(text || "");

  // 1. Currency like ₹120 or ₹115.50
  out = out.replace(/₹\s*(\d+(?:\.\d+)?)/g, (_, num) => {
    return `${decimalToEnglishWords(num)} rupees`;
  });

  // 2. Percentages like 93.73% or 75%
  out = out.replace(/(\d+(?:\.\d+)?)\s*%/g, (_, num) => {
    return `${decimalToEnglishWords(num)} percent`;
  });

  // 3. Fractions like 658/702
  out = out.replace(/\b(\d+)\s*\/\s*(\d+)\b/g, (_, a, b) => {
    return `${integerToEnglishWords(parseInt(a, 10))} out of ${integerToEnglishWords(parseInt(b, 10))}`;
  });

  // 4. Time HH:MM like 09:50 or 10:05 or 10:50
  out = out.replace(/\b([0-2]?\d):([0-5]\d)\b/g, (_, hStr, mStr) => {
    const h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10);
    const hWords = integerToEnglishWords(h);
    if (m === 0) return hWords;
    if (m < 10) return `${hWords} oh ${ONES[m]}`;
    return `${hWords} ${integerToEnglishWords(m)}`;
  });

  // 5. Room codes like A-23, AB-04, EF-03, G-02, B-21(A), D-34
  out = out.replace(/\b([A-Za-z]{1,4})-(\d{1,4})(?:\(([A-Za-z])\))?\b/g, (_, prefix, num, sub) => {
    const letters = prefix.split("").join(" ");
    const spokenNum = num.startsWith("0")
      ? digitsIndividually(num)
      : integerToEnglishWords(parseInt(num, 10));
    return sub ? `${letters} ${spokenNum} ${sub}` : `${letters} ${spokenNum}`;
  });

  // 6. Period tokens like P1..P8
  out = out.replace(/\bP([1-8])\b/g, (_, p) => `P ${ONES[Number(p)]}`);

  // 7. Ordinals like 1st..10th
  out = out.replace(/\b(1st|2nd|3rd|[4-9]th|10th)\b/gi, (m) => {
    return ORDINALS[m.toLowerCase()] || m;
  });

  // 8. Remaining decimals or integers (e.g. 175, 420, 3.5)
  out = out.replace(/\b(\d+(?:\.\d+)?)\b/g, (_, num) => {
    return decimalToEnglishWords(num);
  });

  return out.replace(/\s+/g, " ").trim();
}
