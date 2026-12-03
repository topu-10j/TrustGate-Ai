import logging, os, threading, hmac
from pathlib import Path
import joblib
try:
    from .dlp_spans import analyze
except ImportError:
    from dlp_spans import analyze

log = logging.getLogger("trustgate.dlp")
DEFAULT_MODEL = Path(__file__).parent / "models" / "dlp_model.joblib"
MAX_CHARS = 20000
_lock = threading.Lock()
_state = {"model": None, "error": "not loaded"}

class DlpUnavailable(RuntimeError): pass

def load_model(path=None):
    model_path = Path(path or os.environ.get("TRUSTGATE_DLP_MODEL") or DEFAULT_MODEL)
    with _lock:
        try:
            model = joblib.load(model_path)
            if not (hasattr(model, "predict_proba") and hasattr(model, "classes_")): raise TypeError()
            analyze("health check", model)
            _state.update(model=model, error=None)
        except Exception as exc:
            _state.update(model=None, error=type(exc).__name__)
    return is_ready()

def is_ready(): return _state["model"] is not None
def status(): return {"ready": is_ready(), "error": _state["error"]}

def predict(text):
    model = _state["model"]
    if model is None: raise DlpUnavailable()
    if not isinstance(text, str) or not text.strip(): raise ValueError("Empty input")
    if len(text) > MAX_CHARS: raise ValueError("Input too large")
    try: 
        return analyze(text, model)
    except Exception as exc: 
        raise DlpUnavailable() from exc
