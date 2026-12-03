import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, classification_report
import joblib
import os

print("Task 37-38: Generating Synthetic DLP Dataset...")
# 0 = Benign, 1 = Sensitive (PII/API Key)
data = {
    'text': [
        "Hello, how are you doing today?",
        "Please find the attached report for Q3.",
        "The meeting is scheduled for 3 PM.",
        "Contact me at john.doe@example.com for details.", # PII
        "My API key is sk_test_1234567890abcdef.", # API Key
        "Use this password: SuperSecretPassword123!", # Credential
        "The weather is nice today.",
        "Let's review the project timeline.",
        "Send the invoice to billing@company.com.", # PII
        "Here is the token: ghp_xyz9876543210."
    ],
    'label': [0, 0, 0, 1, 1, 1, 0, 0, 1, 1]
}
df = pd.DataFrame(data)

print("Task 39-40: Building Architecture & Training from scratch...")
X_train, X_test, y_train, y_test = train_test_split(df['text'], df['label'], test_size=0.2, random_state=42)
vectorizer = TfidfVectorizer(ngram_range=(1, 2))
X_train_vec = vectorizer.fit_transform(X_train)
X_test_vec = vectorizer.transform(X_test)

model = LogisticRegression(random_state=42)
model.fit(X_train_vec, y_train)

print("Task 41: Model Evaluation...")
y_pred = model.predict(X_test_vec)
acc = accuracy_score(y_test, y_pred)
print(f"Accuracy: {acc * 100:.2f}%")

# Save Model
os.makedirs("security-engine/dlp/models", exist_ok=True)
joblib.dump(model, "security-engine/dlp/models/dlp_model.pkl")
joblib.dump(vectorizer, "security-engine/dlp/models/dlp_vectorizer.pkl")
print("DLP Model saved successfully.")