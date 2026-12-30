"""Run locally with a downloaded Google desktop OAuth client JSON file."""
import json
import os
from pathlib import Path
import sys
from google_auth_oauthlib.flow import InstalledAppFlow


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python authorize_gmail.py /path/to/client.json")
    output = Path.home() / ".gencvibez-mail.env"
    if output.exists():
        raise SystemExit(f"Move the previous credentials out of {output} before continuing.")
    client = json.loads(Path(sys.argv[1]).read_text())["installed"]
    # Only use Google's endpoints, independent of the downloaded configuration.
    client.update(auth_uri="https://accounts.google.com/o/oauth2/auth",
                  token_uri="https://oauth2.googleapis.com/token")
    flow = InstalledAppFlow.from_client_config(
        {"installed": client}, ["https://www.googleapis.com/auth/gmail.send"],
        autogenerate_code_verifier=True,
    )
    credentials = flow.run_local_server(
        host="127.0.0.1", port=0, prompt="consent",
        login_hint="gencvibez.support@gmail.com", authorization_prompt_message=None,
    )
    if not credentials.refresh_token:
        raise SystemExit("Google did not issue a refresh token.")
    with os.fdopen(os.open(output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as f:
        for key in ("client_id", "client_secret", "refresh_token"):
            print(f"GMAIL_{key.upper()}={getattr(credentials, key)}", file=f)
    print(f"Import {output} into the Render service environment, then remove the local copy.")


if __name__ == "__main__":
    main()
