export function isEnglishSearch(text) {
    const normalized = text.normalize("NFKC");

    for (const letter of normalized.match(/\p{L}/gu) || []) {
        if (!/[A-Za-z]/.test(letter)) return false;
    }

    const banglish = /\b(?:ami|amra|amar|amader|tumi|tomar|kivabe|kibhabe|kothay|keno|kobe|koto|ache|korbo|korbe|koren|lagbe|hobe|bolo|bolen|pabo|hoise|ra\s+ki)\b/i;

    return !banglish.test(normalized);
}