"""Operator-only, idempotent Keycloak 26.8.2 onboarding bootstrap.

Requires a private ACL-protected environment file; never put secrets in Git.
No existing user is assigned a group or altered. The group confers CLIENT only
and the service account has group-scoped FGAP plus the filtered query-users
role. No broad manage-users, view-users, realm-admin or user role mapping.
"""
import argparse
import base64
import json
import pathlib
import re
import time
import urllib.error
import urllib.parse
import urllib.request

GROUP = "ebank-onboarding-customers"
POLICY = "ebank-onboarding-service-policy"
PERMISSION = "ebank-onboarding-group-only"
MARKER = "ebankOnboardingOperation"
REALM = "ebank-realm"
MARKER_RE = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


class API:
    def __init__(self, base, values):
        self.base, self.values = base.rstrip("/"), values
        self.root = "/admin/realms/" + REALM
        self.admin_form = dict(
            client_id="admin-cli", grant_type="password",
            username=values.get("EBANK_ADMIN_USERNAME") or values.get("KC_BOOTSTRAP_ADMIN_USERNAME"),
            password=values.get("EBANK_ADMIN_PASSWORD") or values.get("KC_BOOTSTRAP_ADMIN_PASSWORD"),
        )
        self.refresh_admin()

    def refresh_admin(self):
        self.token = self.token_for("master", self.admin_form)
        self.token_at = time.monotonic()

    def request(self, method, path, *, token=None, body=None, form=None, expected=200):
        headers = {}
        if token:
            headers["Authorization"] = "Bearer " + token
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        elif form is not None:
            data = urllib.parse.urlencode(form).encode("utf-8")
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            data = None
        try:
            req = urllib.request.Request(self.base + path, headers=headers, data=data, method=method)
            with urllib.request.urlopen(req, timeout=30) as r:
                check(r.status == expected, "Unexpected Keycloak success code")
                payload = r.read()
                return json.loads(payload) if payload else None
        except urllib.error.HTTPError as e:
            # Do not log error bodies (which can contain submitted values).
            raise RuntimeError(f"Keycloak operation failed: HTTP {e.code}") from None

    def token_for(self, realm, form):
        check(all(form.values()), "Required private credentials missing")
        payload = self.request("POST", "/realms/" + realm + "/protocol/openid-connect/token", form=form)
        return payload["access_token"]

    def a(self, method, suffix="", body=None, expected=200):
        if time.monotonic() - self.token_at > 45:
            self.refresh_admin()
        try:
            return self.request(method, self.root + suffix, token=self.token, body=body, expected=expected)
        except RuntimeError as exc:
            if str(exc) != "Keycloak operation failed: HTTP 401":
                raise
            self.refresh_admin()
            return self.request(method, self.root + suffix, token=self.token, body=body, expected=expected)

    def service_token(self, client):
        return self.token_for(REALM, dict(
            client_id=client, client_secret=self.values["EBANK_ONBOARDING_CLIENT_SECRET"],
            grant_type="client_credentials"))


def single(items, name, key="name"):
    matches = [x for x in items if x.get(key) == name]
    check(len(matches) <= 1, "Nonunique named Keycloak resource")
    return matches[0] if matches else None


def role_set(values):
    return {r["name"] for r in values}


def bootstrap(api, values):
    cid = values["EBANK_ONBOARDING_CLIENT_ID"]
    check(cid == "ebank-customer-onboarding", "Unexpected dedicated client ID")
    secret = values["EBANK_ONBOARDING_CLIENT_SECRET"]
    check(len(secret) >= 32, "Dedicated random client secret must be at least 32 characters")
    realm = api.a("GET")
    check(realm["realm"] == REALM and realm["enabled"], "Unexpected realm")
    if not realm.get("adminPermissionsEnabled"):
        api.a("PUT", body={"adminPermissionsEnabled": True}, expected=204)
    check(api.a("GET").get("adminPermissionsEnabled"), "FGAP not enabled")
    adminp = single(api.a("GET", "/clients?clientId=admin-permissions"), "admin-permissions", "clientId")
    check(adminp, "FGAP V2 resource client unavailable")
    authz = "/clients/" + adminp["id"] + "/authz/resource-server"
    # This bootstrap is intentionally narrow. Existing unrelated delegated
    # policies require explicit operator review, not automatic rewrites.
    existing_permissions = api.a("GET", authz + "/permission/scope")
    check(not any(x.get("name") != PERMISSION for x in existing_permissions),
          "Unrelated delegated permissions exist; operator review required")
    # Add the managed correlation attribute only; leave all other settings intact.
    profile = api.a("GET", "/users/profile")
    marker = {"name": MARKER, "displayName": "E-Bank onboarding operation",
              "multivalued": False, "permissions": {"view": ["admin"], "edit": ["admin"]},
              "validations": {"pattern": {"pattern": MARKER_RE}}}
    attr = single(profile["attributes"], MARKER)
    if attr is None:
        profile["attributes"].append(marker)
        api.a("PUT", "/users/profile", profile)
    after = single(api.a("GET", "/users/profile")["attributes"], MARKER)
    check(after and after.get("permissions") == marker["permissions"] and
          after.get("multivalued", False) is False and
          after.get("validations", {}).get("pattern", {}).get("pattern") == MARKER_RE,
          "Correlation marker policy is not admin-only/exact")
    print("PASS admin-only correlation marker configured", flush=True)
    # Create or verify the dedicated group, never change any user membership.
    grp = single(api.a("GET", "/groups?search=" + GROUP + "&exact=true"), GROUP)
    created_group = grp is None
    if created_group:
        api.a("POST", "/groups", {"name": GROUP}, 201)
        grp = single(api.a("GET", "/groups?search=" + GROUP + "&exact=true"), GROUP)
    check(grp and grp.get("path") == "/" + GROUP, "Onboarding group is not exact top-level group")
    gid = grp["id"]
    check(not api.a("GET", "/groups/" + gid + "/children"), "Onboarding group has subgroups")
    role = api.a("GET", "/roles/CLIENT")
    check(not role.get("composite"), "CLIENT role must not be composite")
    if created_group:
        api.a("POST", "/groups/" + gid + "/role-mappings/realm", [role], 204)
    mappings = api.a("GET", "/groups/" + gid + "/role-mappings")
    check(role_set(mappings.get("realmMappings", [])) == {"CLIENT"} and
          not mappings.get("clientMappings"), "Onboarding group grants other privileges")
    defaults = api.a("GET", "/roles/default-roles-" + REALM + "/composites")
    # Global defaults also apply to newly created users. Walk nested composites
    # and allow only standard realm roles and roles belonging to Keycloak's
    # self-service account client; reject delegated or administrative roles.
    acct = single(api.a("GET", "/clients?clientId=account"), "account", "clientId")
    check(acct, "Built-in account client unavailable")
    pending, visited = list(defaults), set()
    while pending:
        item = pending.pop()
        rid = item["id"]
        if rid in visited:
            continue
        visited.add(rid)
        check((item.get("clientRole") is True and item.get("containerId") == acct["id"]) or
              (item.get("clientRole") is False and item.get("name") in {"offline_access", "uma_authorization"}),
              "Unexpected inherited role in global defaults")
        if item.get("composite"):
            pending.extend(api.a("GET", "/roles-by-id/" + rid + "/composites"))
    # An operator could previously have inserted a privileged member. Fail
    # closed rather than exposing that identity to the group-scoped credential.
    rm = single(api.a("GET", "/clients?clientId=realm-management"), "realm-management", "clientId")
    offset = 0
    while True:
        members = api.a("GET", f"/groups/{gid}/members?first={offset}&max=100")
        for member in members:
            member_roles = api.a("GET", "/users/" + member["id"] + "/role-mappings/realm/composite")
            check(not role_set(member_roles) & {"ADMIN", "CONSEILLER"},
                  "Privileged business identity already belongs to onboarding group")
            member_admin = api.a("GET", "/users/" + member["id"] +
                                 "/role-mappings/clients/" + rm["id"] + "/composite")
            check(not member_admin, "Management identity already belongs to onboarding group")
        if len(members) < 100:
            break
        offset += len(members)
    print("PASS exact onboarding group role and global defaults verified", flush=True)
    # Dedicated noninteractive, confidential client. Secret is never printed.
    client = single(api.a("GET", "/clients?clientId=" + cid), cid, "clientId")
    wanted = dict(clientId=cid, enabled=True, protocol="openid-connect",
                  clientAuthenticatorType="client-secret", publicClient=False,
                  fullScopeAllowed=False, serviceAccountsEnabled=True,
                  standardFlowEnabled=False, directAccessGrantsEnabled=False,
                  implicitFlowEnabled=False, redirectUris=[], webOrigins=[])
    if client is None:
        api.a("POST", "/clients", dict(wanted, secret=secret), 201)
        client = single(api.a("GET", "/clients?clientId=" + cid), cid, "clientId")
    check(all(client.get(k) == v for k, v in wanted.items()), "Existing confidential client configuration differs")
    client_uuid = client["id"]
    check(api.a("GET", "/clients/" + client_uuid + "/client-secret")["value"] == secret,
          "Configured client secret differs (no automatic rotation)")
    # Only required admin audience scope + role mapping (query-users).
    scopes = api.a("GET", "/client-scopes")
    admin_scope = single(scopes, "kc-admin-api")
    roles_scope = single(scopes, "roles")
    check(admin_scope and roles_scope, "Required built-in client scopes missing")
    required_scopes = {admin_scope["id"], roles_scope["id"]}
    defaults_path = "/clients/" + client_uuid + "/default-client-scopes"
    optional_path = "/clients/" + client_uuid + "/optional-client-scopes"
    existing = {s["id"] for s in api.a("GET", defaults_path)}
    for sid in required_scopes - existing:
        api.a("PUT", defaults_path + "/" + sid, expected=204)
    for sid in existing - required_scopes:
        api.a("DELETE", defaults_path + "/" + sid, expected=204)
    for scope in api.a("GET", optional_path):
        api.a("DELETE", optional_path + "/" + scope["id"], expected=204)
    sa = api.a("GET", "/clients/" + client_uuid + "/service-account-user")
    sid = sa["id"]
    query_users = api.a("GET", "/clients/" + rm["id"] + "/roles/query-users")
    sa_map = "/users/" + sid + "/role-mappings"
    client_map = "/clients/" + client_uuid + "/scope-mappings"
    def check_role_mappings(path):
        mappings = api.a("GET", path)
        check(not role_set(mappings.get("realmMappings", [])) - {"default-roles-" + REALM},
              "Unexpected service realm roles")
        clients = mappings.get("clientMappings", {})
        check(not set(clients) - {"realm-management"}, "Unexpected service client roles")
        roles = role_set(clients.get("realm-management", {}).get("mappings", []))
        check(not roles - {"query-users"}, "Unexpected elevated management role")
        return roles
    if "query-users" not in check_role_mappings(sa_map):
        api.a("POST", sa_map + "/clients/" + rm["id"], [query_users], 204)
    if "query-users" not in check_role_mappings(client_map):
        api.a("POST", client_map + "/clients/" + rm["id"], [query_users], 204)
    check(check_role_mappings(sa_map) == check_role_mappings(client_map) == {"query-users"},
          "Service query role not exact")
    print("PASS confidential client and scope-limited query role verified", flush=True)
    # User policy tied to the single service-account user ID.
    policy = single(api.a("GET", authz + "/policy/user"), POLICY)
    if policy is None:
        api.a("POST", authz + "/policy/user", dict(name=POLICY, logic="POSITIVE", users=[sid]), 201)
        policy = single(api.a("GET", authz + "/policy/user"), POLICY)
    check(policy, "Service policy unavailable")
    pp = api.a("GET", authz + "/policy/user/" + policy["id"])
    users = pp.get("users")
    if users is None:
        users = json.loads(pp.get("config", {}).get("users", "[]"))
    check(pp.get("logic") == "POSITIVE" and set(users) == {sid}, "Unexpected actor policy")
    scopes = {"view", "view-members", "manage-members", "manage-membership"}
    perm = single(api.a("GET", authz + "/permission/scope"), PERMISSION)
    if perm is None:
        api.a("POST", authz + "/permission/scope", dict(name=PERMISSION, resourceType="Groups",
              scopes=sorted(scopes), resources=[gid], policies=[POLICY], logic="POSITIVE", decisionStrategy="UNANIMOUS"), 201)
        perm = single(api.a("GET", authz + "/permission/scope"), PERMISSION)
    check(perm, "Group permission unavailable")
    full = api.a("GET", authz + "/permission/scope/" + perm["id"])
    check(full.get("logic") == "POSITIVE" and full.get("decisionStrategy") == "UNANIMOUS", "Unexpected FGAP permission polarity")
    # The FGAP REST API exposes assigned scopes/resources and policies through
    # these separate read endpoints; verify exact scope names and exact resource
    # group ID (the policy resource name is that group's UUID).
    policy_base = authz + "/policy/" + perm["id"]
    assigned_scopes = api.a("GET", policy_base + "/scopes")
    assigned_resources = api.a("GET", policy_base + "/resources")
    assigned_policies = api.a("GET", policy_base + "/associatedPolicies")
    check({s["name"] for s in assigned_scopes} == scopes, "Unexpected FGAP scope")
    check(len(assigned_resources) == 1 and assigned_resources[0].get("name") == gid,
          "FGAP target is not exact group")
    check({x["id"] for x in assigned_policies} == {policy["id"]}, "Unexpected FGAP actor")
    # Ensure service token is only for Keycloak Admin API, not E-Bank business API.
    tok = api.service_token(cid)
    payload = tok.split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    aud = claims.get("aud", [])
    if isinstance(aud, str): aud = [aud]
    check(api.base + "/admin/realms/" + REALM in aud and "ebank-api" not in aud,
          "Service token audience mismatch")
    check(claims.get("resource_access", {}).get("realm-management", {}).get("roles") == ["query-users"],
          "Service token management roles mismatch")
    check("kc-admin-api" in claims.get("scope", "").split(), "Missing Admin API scope")
    print("PASS operator bootstrap: scoped group CLIENT only, precise FGAP, admin-only marker, query-users only, Admin API audience; no existing user changed.")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--base-url", required=True)
    p.add_argument("--credentials-file", required=True, type=pathlib.Path)
    p.add_argument("--apply", action="store_true", required=True)
    p.add_argument("--allow-official", action="store_true", help="Only after separately approved official cutover")
    args = p.parse_args()
    url = urllib.parse.urlparse(args.base_url)
    check(url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1"} and url.port
          and not url.username and not url.path.rstrip("/") and not url.params and not url.query and not url.fragment,
          "Operator bootstrap must target an explicit local loopback Keycloak port")
    check((url.port in {28400, 28500, 29190} and not args.allow_official) or (url.port == 28090 and args.allow_official),
          "Only dedicated QA ports, or separately approved official port 28090, are allowed")
    values = dict(line.split("=", 1) for line in args.credentials_file.read_text(encoding="utf-8-sig").splitlines()
                  if "=" in line and not line.startswith("#"))
    check(values.get("EBANK_KEYCLOAK_URL", "").rstrip("/") == args.base_url.rstrip("/"),
          "Private configuration does not match the explicitly selected Keycloak origin")
    bootstrap(API(args.base_url, values), values)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        # Controlled RuntimeError messages only; never traceback/response bodies.
        print("Bootstrap refused:", str(e) if isinstance(e, RuntimeError) else type(e).__name__)
        raise SystemExit(1)
