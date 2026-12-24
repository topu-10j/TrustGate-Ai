import pytest

from security.sensitive_data import detect_sensitive_data, mask_sensitive_data


@pytest.mark.parametrize(("prefix", "value", "suffix", "category", "placeholder"), [
    ("📎 Contact ", "ｑａ＠ｅｘａｍｐｌｅ．ｉｎｖａｌｉｄ", " for the workshop.", "EMAIL", "[MASKED_EMAIL]"),
    ("Mobile: ", "০১৭ ১২৩৪ ৫৬৭৮", "; reception is open.", "PHONE", "[MASKED_PHONE]"),
    ("Telephone: ", "+880 171-234-5678", ". Call during office hours.", "PHONE", "[MASKED_PHONE]"),
    ("Phone: ", "+1 (212) 555-0101", "; see the contact card.", "PHONE", "[MASKED_PHONE]"),
    ("Authorization: Bearer ", "c3ludGhldGljLWNyZWRlbnRpYWw=", "; header example.", "API_KEY", "[MASKED_API_KEY]"),
    ('API key: "', "Synthetic" * 32 + "==", '"; enrolled.', "API_KEY", "[MASKED_API_KEY]"),
    ("access_token=", "SyntheticFixtureToken==", "; record logged.", "OTHER_SENSITIVE_DATA", "[MASKED_OTHER]"),
    ("Card number： ", "４１１１ １１１１ １１１１ １１１１", "; training example.", "OTHER_SENSITIVE_DATA", "[MASKED_OTHER]"),
    ("Card number: ", "⁴¹¹¹ ¹¹¹¹ ¹¹¹¹ ¹¹¹¹", "; training example.", "OTHER_SENSITIVE_DATA", "[MASKED_OTHER]"),
])
def test_exact_original_offsets(prefix, value, suffix, category, placeholder):
    text = prefix + value + suffix
    assert detect_sensitive_data(text)["matches"] == [
        {"type": category, "placeholder": placeholder, "start": len(prefix), "end": len(prefix + value)}
    ]
    masked = mask_sensitive_data(text)
    assert masked == prefix + placeholder + suffix
    assert mask_sensitive_data(masked) == masked


@pytest.mark.parametrize("text", [
    "Order reference 017 1234 5678 is a warehouse identifier.",
    "The reserved example +1 (212) 555-0101 appears in the formatting guide.",
    "Authorization: Bearer is an HTTP authentication scheme.",
    "Use the mobile number field on the form.",
    "Phone: +1 (212) 555-01010 is a malformed sample.",
    "The figure １２３４５ is an illustration.",
])
def test_ordinary_context_is_not_masked(text):
    assert detect_sensitive_data(text)["matches"] == []
    assert mask_sensitive_data(text) == text
