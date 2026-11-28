"""Copy this project's Claude Code transcripts here, with secrets redacted.

    python chat-logs/export.py
    python chat-logs/export.py --cut "some message"   leave out everything from the user message containing it

Writes <session>.jsonl (the full raw transcript) and <session>.md (just the conversation:
user messages, assistant text, and the tool calls made) for every session in this project.
"""
import argparse, json, re
from pathlib import Path

SRC = Path.home() / ".claude" / "projects" / "C--Users-ayush-Desktop-Netr-Assessment"
OUT = Path(__file__).parent
SECRETS = [
    (re.compile(r"gsk_[A-Za-z0-9]{20,}"), "gsk_REDACTED"),                       # Groq keys
    (re.compile(r"sk-ant-[A-Za-z0-9_\-]{20,}"), "sk-ant-REDACTED"),
    (re.compile(r"(aws-waf-token|XSRF-TOKEN|csrfSecret|session_id|device_id|_ga[A-Z0-9_]*|_fbp|_gcl_au)=[^;\"\\\s]+"),
     r"\1=REDACTED"),                                                             # Zepto session cookies
    (re.compile(r"[A-Za-z0-9._%+-]+@gmail\.com"), "REDACTED@gmail.com"),
    (re.compile(r"knandan\w*"), "REDACTED"),
]


def redact(s):
    for pat, rep in SECRETS:
        s = pat.sub(rep, s)
    return s


def text_of(content):
    if isinstance(content, str):
        return content
    out = []
    for b in content or []:
        if b.get("type") == "text":
            out.append(b["text"])
        elif b.get("type") == "tool_use":
            inp = b.get("input", {})
            what = inp.get("description") or inp.get("command") or inp.get("file_path") or inp.get("url") or ""
            out.append(f"`[tool: {b['name']}] {str(what)[:200]}`")
    return "\n\n".join(out)


def is_user_text(e, needle):
    """the user's message, or the app's record of it being queued (logged just before the message)"""
    if e.get("type") == "queue-operation":
        return needle in str(e.get("content", ""))
    msg = e.get("message") or {}
    return e.get("type") == "user" and msg.get("role") == "user" and needle in text_of(msg.get("content"))


args = argparse.ArgumentParser()
args.add_argument("--cut", help="drop each session from the first user message containing this text onward")
args = args.parse_args()

for f in sorted(SRC.glob("*.jsonl")):
    lines = f.read_text(encoding="utf-8").splitlines()
    if args.cut:
        for i, line in enumerate(lines):
            try:
                if is_user_text(json.loads(line), args.cut):
                    print(f"{f.stem}: cut at line {i + 1} of {len(lines)}")
                    lines = lines[:i]
                    break
            except json.JSONDecodeError:
                pass
    raw = redact("\n".join(lines) + "\n")
    (OUT / f.name).write_text(raw, encoding="utf-8")
    md = [f"# Claude Code session {f.stem}\n"]
    for line in raw.splitlines():
        try:
            e = json.loads(line)
        except json.JSONDecodeError:
            continue
        msg = e.get("message") or {}
        role = msg.get("role")
        if e.get("type") not in ("user", "assistant") or role not in ("user", "assistant"):
            continue
        if role == "user" and isinstance(msg.get("content"), list) and all(b.get("type") == "tool_result" for b in msg["content"]):
            continue  # tool output: in the .jsonl, too noisy here
        t = text_of(msg.get("content")).strip()
        if t:
            md.append(f"## {'User' if role == 'user' else 'Claude'}\n\n{t}\n")
    (OUT / f"{f.stem}.md").write_text("\n".join(md), encoding="utf-8")
    print(f"{f.stem}: {len(md) - 1} messages")
