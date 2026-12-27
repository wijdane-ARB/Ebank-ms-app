# Secure customer onboarding — Keycloak operator bootstrap

The application never receives a master or realm-admin credential. This optional
feature is disabled by default. The operator configures a confidential client
using Keycloak's supported Fine-Grained Admin Permissions v2 (FGAP).

## Bootstrap (operator only)

Use a private, ACL-restricted env file outside Git with existing operator
credentials and a distinct random secret. The exact same secret is configured in
the Customer-Service environment. Required values:

- `EBANK_ADMIN_USERNAME`, `EBANK_ADMIN_PASSWORD` (operator script only)
- `EBANK_KEYCLOAK_URL` (must exactly match the explicitly selected loopback origin)
- `EBANK_ONBOARDING_CLIENT_ID=ebank-customer-onboarding`
- `EBANK_ONBOARDING_CLIENT_SECRET` (at least 32 random characters)

From the source checkout, run against the explicitly chosen loopback Keycloak:

~~~powershell
python -u keycloak/bootstrap_onboarding.py --base-url http://localhost:28400 --credentials-file 'D:\private\onboarding-qa.env' --apply
~~~

Only disposable QA ports 28400 and 29190 are allowed by default. Port 28090 requires `--allow-official` and separate explicit deployment approval; all other ports (including the obsolete deployment's 18089) are refused. The private configuration must match the selected origin. The script is never invoked automatically when the
application starts. It is safe to run again with the same private values:
existing resources are checked and incompatible configuration is rejected rather
than silently expanded. Existing users are never moved to the group or linked.
Unrelated pre-existing FGAP permissions require an operator review.

Only after successful bootstrap enable the Customer-Service configuration:

~~~text
EBANK_ONBOARDING_ENABLED=true
EBANK_ONBOARDING_ADMIN_URL=http://keycloak:8080
EBANK_ONBOARDING_CLIENT_ID=ebank-customer-onboarding
EBANK_ONBOARDING_CLIENT_SECRET=<same private random secret>
~~~

Do not put the secret into realm JSON, frontend variables, build arguments, or
logs. Keep the existing public issuer configured independently of this internal
server-to-server URL. Existing persisted realms require this explicit bootstrap;
realm imports do not update already persisted client settings. No global default
CLIENT role is introduced.

## Permission model

- Dedicated top-level group `/ebank-onboarding-customers`, operator-assigned
  **CLIENT only**, no subgroup or client/admin role. New disabled users must be
  created with exactly this group in their creation representation.
- Dedicated confidential client: client-secret authentication, service accounts
  enabled, full scope disabled, browser/password grant/implicit flows disabled,
  no redirect URIs or web origins. Only built-in default scopes `kc-admin-api`
  and `roles`; no optional scopes.
- Service account receives just `realm-management/query-users`, explicitly
  included in its own client role scope. This permits filtered queries, not broad
  view/manage-users authorizations.
- FGAP user policy names exactly this service-account user. One permission
  references exactly the onboarding group, scoped to **view, view-members,
  manage-members, manage-membership**. Keycloak 26.8.2 supports creating users
  into a group with these group membership permissions; no all-user manage role
  is needed.
- **No direct user role mapping scope** and no permission to mutate the group or
  realm. CLIENT is inherited. User/group effective-role read endpoints are
  used to verify membership and allowed role set; no need for GET /roles/CLIENT.
- Named single-valued UUID correlation attribute `ebankOnboardingOperation`
  is added to the managed user profile, with admin-only view/edit, no
  self-service editing and no global unmanaged-attributes setting.
- Onboarding tokens carry the built-in Admin API audience and the scoped
  query-users role, not the E-Bank business API audience. Keycloak's 26.8.2
  Admin API audience check is kept enabled.

The group-level manage-members scope inherently allows management (including
credential reset/deletion) of accounts enrolled in this dedicated group; it
does not authorize management of other users. This is Keycloak's supported
group-level boundary, not an operation-specific password-management role.
Restrict the service secret to Customer-Service, rotate it if compromised,
review admin events, and never add privileged users to this group. Bootstrap
fails if an existing member has ADMIN, CONSEILLER or realm-management roles.
The operator must continue to uphold that invariant when administering users.

Primary references:

- [Keycloak 26.8.2 upgrade guide — Admin API audience requirement](https://www.keycloak.org/docs/26.8.2/upgrading/)
- [Keycloak FGAP server administration guide](https://www.keycloak.org/docs/26.7.5/server_admin/index.html)
- [Keycloak 26.8.2 UsersResource group-scoped creation implementation](https://github.com/keycloak/keycloak/blob/26.8.2/services/src/main/java/org/keycloak/services/resources/admin/UsersResource.java)

The proof is performed only on disposable, isolated Keycloak, with separate
volumes, credentials and an alternate loopback port. Never run the operator
bootstrap against the existing official environment without explicit approval.

## Isolated proof (Keycloak 26.8.2)

Observed: bootstrap and repeat bootstrap succeeded; creation into the dedicated
CLIENT group returned 201, admin-only marker survived readback, user/group
role and membership queries returned 200, temporary credential reset and enable
returned 204. The service token lacked the E-Bank API audience. Direct CLIENT,
ADMIN and CONSEILLER mapping, realm-management elevation, group/realm mutation,
creation outside the group and changes to existing unrelated demo identities
returned 403; unrelated exact user searches returned no matches. The first
interactive login reached mandatory UPDATE_PASSWORD, then ordinary mandatory
profile completion (surname). The standalone proof did not capture a completed
OIDC token exchange; full application browser regression must independently
verify it. The proof used fictional identities and separate disposable storage.
