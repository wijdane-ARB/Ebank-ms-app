"""Prepare a private Keycloak client representation for web port cutover.

Read an authenticated export of the existing final client; change only precise
redirect URIs, web origins and post-logout redirect URI. This is file-only
preparation: no Keycloak connection, role changes, or deployment.
"""
import argparse
import copy
import json
from pathlib import Path

OLD = "http://localhost:14300"
NEW = "http://localhost:4200"


def prepare(client):
    if client.get("clientId") != "ebank-angular" or client.get("publicClient") is not True:
        raise ValueError("Expected exact persisted public Angular client")
    if client.get("redirectUris") != [OLD + "/", OLD + "/silent-check-sso.html"]:
        raise ValueError("Redirect URIs changed; inspect before reviewing")
    if client.get("webOrigins") != [OLD]:
        raise ValueError("Web origins changed; inspect before reviewing")
    if client.get("attributes", {}).get("post.logout.redirect.uris") != OLD + "/":
        raise ValueError("Logout URI changed; inspect before reviewing")
    target = copy.deepcopy(client)
    target["redirectUris"] = [NEW + "/", NEW + "/silent-check-sso.html"]
    target["webOrigins"] = [NEW]
    target["attributes"]["post.logout.redirect.uris"] = NEW + "/"
    return target


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", type=Path, required=True)
    p.add_argument("--destination", type=Path, required=True)
    a = p.parse_args()
    if a.source.resolve() == a.destination.resolve():
        raise ValueError("Do not overwrite original export")
    original = json.loads(a.source.read_text(encoding="utf-8"))
    reviewed = prepare(original)
    # Exclusive destination file creation: keep previous reviewed record.
    with a.destination.open("x", encoding="utf-8") as f:
        json.dump(reviewed, f, indent=2)
    print("Prepared precise client redirects for port 4200 (offline only).")
