# Single Sign-On

## Overview

Single Sign-On (SSO) is a mechanism for outsourcing the xyOps user authentication to a third party identity provider, such as Microsoft, Google, GitHub, Okta, Auth0, Cognito, etc.  This document outlines the SSO implementation in xyOps, including configuration, usage, and best practices.

Configuring SSO is a complex, highly technical process that requires careful coordination between identity providers, certificates, middleware, and application settings.  It is easy to get things wrong and expose security holes in your system.  While we provide all necessary documentation here, we strongly recommend our [Enterprise Plan](https://xyops.io/pricing). This gives you access to our white-glove onboarding service, where our team will guide you through every step, validate your configuration, and ensure your integration is both secure and reliable.  This also gets you priority ticket support, and live chat support from a xyOps engineer.

xyOps uses the "trusted headers" implementation for SSO, allowing for easy integration with several authentication tools and middlewares.  These include our [xyOps OIDC Plugin](#xyops-oidc-plugin), [OAuth2-Proxy](https://github.com/oauth2-proxy/oauth2-proxy), [Vouch](https://github.com/vouch/vouch-proxy), [Authelia](https://github.com/authelia/authelia), and [Authentik](https://github.com/goauthentik/authentik), among others.  It also supports [Tailscale](tailscale.md) (i.e. [Tailscale Serve](https://tailscale.com/kb/1312/serve)) which forwards headers in the same way.

The trusted header flow works as follows:

1. The authentication tool authenticates the user, either by sitting in front of xyOps or by running as an xyOps SSO command.
2. Once the user is authenticated, the tool forwards the request to xyOps and includes a set of special "trusted headers".
3. xyOps detects the headers and creates/updates a user account as necessary, and logs the user in using its own session system.
	- xyOps can also automatically assign user roles and/or privileges based on groups you define in your identity provider.

Here are the main paths we recommend:

- [xyOps OIDC Plugin](#xyops-oidc-plugin) is usually the simplest OIDC path.  It has fewer moving parts, and is especially nice for non-Docker installs.
- [OAuth2-Proxy](#oauth2-proxy) is a popular and widely tested solution.  It has more deployment pieces, but it is likely to be compatible with more OIDC providers and handle more provider edge cases.
- [Authentik](#authentik), [Authelia](#active-directory), [Tailscale](#tailscale), and other trusted-header systems can also work well, depending on your environment.

SSO normally starts automatically when a user visits xyOps without an existing session.  If you use an SSO Plugin that handles the browser login flow, such as the OIDC Plugin, you can enable [Hybrid Login](#hybrid-login) to offer a choice between local username/password login and SSO.

## MCP Clients

The [MCP Server extension](https://github.com/pixlcore/xyext-mcp) exposes `/mcp` on the conductor's existing URL. MCP clients authenticate with `Authorization: Bearer YOUR_XYOPS_API_KEY`, so external authentication proxies must let this exact path bypass browser login. xyOps still validates the key and enforces its permissions when tools call the API.

Preserve the client's Authorization header unchanged, and allow streaming responses through without buffering or caching. Keep this exemption limited to `/mcp`; browser pages should continue to require SSO. The OAuth2-Proxy, Nginx, and Authentik examples below include the required routing changes.

xyOps's built-in SSO capture applies to its home page, so the native OIDC Plugin and the documented Tailscale Serve setup need no additional path exclusion. Tailnet access controls still apply when using Tailscale.

## Streaming Responses

Both `/mcp` and the [stream_job API](api.md#stream_job) at `/api/app/stream_job/v1` use Server-Sent Events (SSE). Any reverse proxy in front of xyOps must allow these responses to stream without buffering or caching. The existing `/api` login exclusion already covers `stream_job`; no additional SSO exclusion is needed.

The `stream_job` response includes `X-Accel-Buffering: no`, which tells Nginx to forward events immediately. Keep Nginx configured to honor this header. For other proxies, use their equivalent streaming settings. `Cache-Control: no-cache` alone does not disable response buffering. These streaming requirements also apply when using the OIDC Plugin behind a reverse proxy, even though the plugin itself needs no authentication changes.

## Configuration

All the SSO settings for xyOps are contained in the `sso.json` file, which is typically installed to `/opt/xyops/conf/sso.json`, but may be mapped to a different host location if using Docker.  The default configuration looks like this:

```json
{
	"enabled": false,
	"hybrid": false,
	"whitelist": ["127.0.0.1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "::1/128", "fd00::/8", "169.254.0.0/16", "fe80::/10"],
	"header_map": {
		"username": "x-forwarded-email",
		"full_name": "x-forwarded-email",
		"email": "x-forwarded-email",
		"groups": "x-forwarded-groups"
	},
	"cleanup_username": true,
	"cleanup_full_name": true,
	"group_role_map": {},
	"group_privilege_map": {},
	"replace_roles": false,
	"replace_privileges": false,
	"admin_bootstrap": "",
	"logout_url": "",
	"command": "",
	"preset": "",
	"oidc": {}
}
```

Here are descriptions of all the SSO properties:

| Property Name | Type | Description |
|---------------|------|-------------|
| `enabled` | Boolean | Set this to `true` to enable SSO login.  Local username/password login is disabled unless `hybrid` is also enabled. |
| `hybrid` | Boolean | Set this to `true` to offer both local and SSO login (default: `false`).  Requires an SSO Plugin configured via `command`, with no upstream authentication proxy.  See [Hybrid Login](#hybrid-login). |
| `whitelist` | Array or Boolean | This allows you to limit trusted headers to a specific proxy or network range.  Set to `false` when there is no separate trusted proxy, such as with the OIDC Plugin.  See [Live Production](#live-production) for more on this. |
| `header_map` | Object | This allows you to map trusted headers to standard xyOps user properties.  See [Header Map](#header-map) below for details. |
| `cleanup_username` | Boolean | Set this to `true` to cleanup the username received from the trusted headers.  See [Header Map](#header-map) below for details. |
| `cleanup_full_name` | Boolean | Set this to `true` to cleanup the user's full name received from the trusted headers.  See [Header Map](#header-map) below for details. |
| `group_role_map` | Object | Automatically assign roles to users based on groups received from the trusted headers.  See [User Groups](#user-groups) below for details. |
| `group_role_separator` | String | Optional custom character to split up the external group roles (defaults to comma).  See [User Groups](#user-groups) below for details. |
| `group_privilege_map` | Object | Automatically assign privileges to users based on groups received from the trusted headers.  See [User Groups](#user-groups) below for details. |
| `replace_roles` | Boolean | Set this to `true` to replace **all** the user's roles with those mapped via `group_role_map` only.  See [User Groups](#user-groups) below for details. |
| `replace_privileges` | Boolean | Set this to `true` to replace **all** the user's privileges with those mapped via `group_role_map` only.  See [User Groups](#user-groups) below for details. |
| `admin_bootstrap` | String | Temporarily assign full administrator privileges to a given user.  This is used for bootstrapping the system on initial setup.  See [Admin Bootstrap](#admin-bootstrap) for more. |
| `logout_url` | String | Set this to the URL to redirect the user to after xyOps performs its own logout.  In hybrid mode, this applies to SSO sessions; local sessions return to the login screen.  See [Logging Out](#logging-out) below for details. |
| `command` | String | Optional custom shell command to filter all incoming SSO requests and inject headers.  See [Custom Command](#custom-command) below for details. |
| `preset` | String | Optional preset ID which pre-configures SSO for specific providers.  Currently used for [Tailscale](tailscale.md). |

Custom SSO commands may also define their own extra configuration blocks inside `sso.json`.  For example, the [xyOps OIDC Plugin](#xyops-oidc-plugin) uses an `oidc` object.  xyOps passes the full SSO configuration to the command, but only uses the standard properties itself.

### Hybrid Login

Hybrid login lets users choose between a local xyOps account and SSO from the login screen.  It is disabled by default, so typical SSO setups start the authentication flow automatically.

This feature requires an SSO Plugin that handles the browser login flow, such as the [xyOps OIDC Plugin](#xyops-oidc-plugin).  The plugin must be configured using `SSO.command`.  If `SSO.enabled` and `SSO.hybrid` are both `true` without a `command`, xyOps rejects the configuration at startup.

Hybrid login is **not supported** with an authentication proxy in front of xyOps, including the OAuth2-Proxy, Authentik proxy, and Tailscale Serve setups described in this guide.  Those systems establish the user's identity before the browser reaches xyOps.  A reverse proxy used only for TLS termination or load balancing can still be used, provided it allows the browser to reach the xyOps login screen without first requiring SSO.

To enable hybrid login, add `"hybrid": true` to your existing `sso.json` configuration.  For example, these top-level settings enable it for an already configured OIDC Plugin:

```json
{
	"enabled": true,
	"command": "/usr/local/bin/xyplug-sso-oidc",
	"hybrid": true
}
```

Keep your existing `oidc`, `header_map`, `whitelist`, and other SSO settings, then restart xyOps.  The normal plugin configuration and identity validation still apply.

For a browser without an active xyOps session, the login flow is:

1. Visit the xyOps root URL.  The local login form appears with a **Login with SSO...** button.
2. To use a local account, enter its username and password and click **Login**.
3. To use SSO, click **Login with SSO...**.  xyOps reloads the page and launches the plugin's authentication flow.
4. After successful authentication, xyOps creates its session and opens the application.

Browsers with an existing valid xyOps session continue into the application.  If an SSO attempt fails, xyOps displays an error; return to the root URL to choose a login method again.

Hybrid mode enables password login for your local accounts.  Review those accounts and their passwords before enabling it.  SSO account creation does not assign a usable local password.  Local and SSO users share the same username namespace, including any configured [username cleanup](#header-cleanup), so use distinct usernames for accounts you want to keep separate.

See [Logging Out](#logging-out) for how each login method handles logout.  To restore automatic SSO login and disable new local password logins, set `hybrid` back to `false` and restart xyOps.  Existing valid sessions continue to work.

### Header Map

The `header_map` object allows you to define which incoming headers map to which xyOps user properties (username, email, etc.).  The reason we need a map is because all auth middleware tools and identity providers do this a little differently.  Different auth tools use different header names, and some identity providers *only* provide an email address, while some also provide a username, and some also provide groups.  The header map allows for full flexibility in our configuration, so we can support any combination of tools and IdPs.

For example, many SSO tools can send a user header, a name header, an email header, and a groups header.  If you get all four, use a header map setup like this:

```json
"header_map": {
	"username": "x-forwarded-user",
	"full_name": "x-forwarded-name",
	"email": "x-forwarded-email",
	"groups": "x-forwarded-groups"
}
```

If your SSO tool only sends a username and email, use the username for the display name too:

```json
"header_map": {
	"username": "x-forwarded-user",
	"full_name": "x-forwarded-user",
	"email": "x-forwarded-email",
	"groups": "x-forwarded-groups"
}
```

And if your identity provider only sends an email address, use something like this:

```json
"header_map": {
	"username": "x-forwarded-email",
	"full_name": "x-forwarded-email",
	"email": "x-forwarded-email"
}
```

In this case we're using the email address as the username, full name, and email.  Here xyOps can help "clean up" the username and full name fields as it extracts them from the user's email address.  See the following section for details on this.

#### Header Cleanup

To perform header cleanup, set the `cleanup_username` and/or `cleanup_full_name` properties to `true`.  Here is what each does:

- `cleanup_username` extracts a usable username from an email address.  It does this by grabbing everything up to the `@` symbol, stripping all illegal symbols (anything other than alphanumerics, dots, dashes, periods and underscores), and converting it to lower-case.  For example, `John.Smith@example.com` would become `john.smith`.
	- This assumes all of your users have "company email addresses" and all share the same email domain, so the first part of their email addresses is a viable username.
	- If you would rather use the full email address as the username, set `cleanup_username` to `false`.  This will use the full email address but still convert all illegal symbols to underscores, and lower-case the final result.  In this case `John.Smith@example.com` would become `john.smith_example.com`.
- `cleanup_full_name` extracts a usable display name from an email address.  It does this by grabbing everything up to the `@` symbol, converting periods to spaces, and title-casing each word.  For example, `john.smith@example.com` would become `John Smith`.  Obviously this works best for `first.last` email address formats.
	- If you set `cleanup_full_name` to false the user's full email address will be used for their display name.

These complications are why it helps to test your SSO tool before integrating xyOps, especially when using a proxy-based setup.  A passthrough echo server can show you exactly what headers your IdP and auth middleware send, which makes the xyOps `header_map` much easier to configure.

### Default User Privileges

When users are first created via SSO, a default set of privileges is applied, unless `replace_privileges` is set.  This is configured in the main `config.json` file in the [default_user_privileges](config.md#default_user_privileges) property.  The default set is:

```json
"default_user_privileges": {
	"create_events": true,
	"edit_events": true,
	"run_jobs": true,
	"tag_jobs": true,
	"create_tickets": true,
	"edit_tickets": true,
	"create_buckets": true,
	"edit_buckets": true
}
```

This is the same set of default privileges applied to new users created manually in the xyOps Admin UI.  These privileges (along with custom user roles) can be further customized by mapping your IdP groups.  See the next section for details.

### User Groups

With `group_role_map` and `group_privilege_map` you can map your own user groups (as defined in your OIDC/SAML identity provider) to user [roles and privileges](privileges.md) on the xyOps side.  Here is how it works.  Imagine a set of incoming trusted headers like these (GitHub IdP used here as an example):

```json
{
    "x-forwarded-email": "jhuckaby@example.com",
    "x-forwarded-groups": "pixlcore,pixlcore:owners",
    "x-forwarded-user": "jhuckaby"
}
```

In this case user `jhuckaby` is a member of two groups: `pixlcore` and `pixlcore:owners`, using comma-delimited groups.  Assuming you have the `x-forwarded-groups` header mapped to `groups` via the [Header Map](#header-map), here is how you could assign `pixlcore:owners` so users with this group automatically become a full administrator:

```json
"group_privilege_map": {
	"pixlcore:owners": ["admin"]
}
```

And if you have roles defined in xyOps, you can also map user groups to those, by using the Role IDs.  Example, assuming you have two roles with IDs `r12345` and `r67890`:

```json
"group_role_map": {
	"pixlcore": ["r12345", "r67890"]
}
```

This would apply both roles to all users in the `pixlcore` IdP group.

If your IdP specifies group roles delimited with a character other than comma (e.g. pipe), use the [SSO.group_role_separator](config.md#sso-group_role_separator) property to customize it.

Now, by default, these roles and privileges are applied "additively" to user records.  Meaning, they will never *remove* a role or privilege.  This is so you can manually apply your own user roles and permissions using the xyOps Admin UI, and everything plays nice.  However, if you do not want this behavior, and instead want your IdP to be the single source of truth for all user roles and privileges, set `replace_roles` and/or `replace_privileges` to true.  Those will replace **all** the roles and/or privileges with whatever we get from the IdP group map (this includes the default set for new users).  This sync happens on each SSO login that establishes a new xyOps session, replacing any local changes made in xyOps.

Note that not all identity providers send along groups by default.  In many cases you will have to manually enable it in your IdP admin portal.

See [Privileges](privileges.md) for more on xyOps user roles and privileges.

#### Session Behavior and Revoking Access

After a successful SSO login, xyOps maintains its own independent application session.  Resuming that session does not repeat the SSO login flow or reapply group mappings, even if the trusted proxy supplies updated group headers.  xyOps has no independent connection to your directory or identity provider to retrieve subsequent group membership changes.  Removing a user from an external group therefore does not automatically update their stored xyOps roles and privileges or invalidate their existing xyOps sessions.

For security-related role or privilege removals, please use the administrator-level **Logout All Sessions** feature:

1. Remove the external group membership and make sure your authentication proxy or SSO provider supplies the updated groups.  Account for any upstream caching before allowing the user to log in again.
2. Log into xyOps as an administrator.
3. Open **Admin > Users** and edit the affected user to open the **Edit User** screen.
4. Click **Logout...** and confirm logging out all of the user's sessions.

The user's next SSO login will apply the updated group mappings.  Enable `replace_roles` and/or `replace_privileges` for the assignments you manage externally, so the new mappings remove previous assignments.  With the default additive behavior, logging in again does not remove previously granted roles or privileges.

To automate session invalidation after external group membership changes, grant a dedicated API Key only the [revoke_user_sessions](privileges.md#revoke_user_sessions) privilege and call [admin_logout_all](api.md#admin_logout_all) with the affected `username`.  This permits logging out any user, including administrators, without granting full administrator access.  The **Logout...** button on the **Edit User** screen remains an administrator-level feature.

Logging the user out only at the identity provider or authentication proxy does not necessarily invalidate their independent xyOps sessions.  For revocation, make sure to perform the xyOps logout procedure above.  See [Logging Out](#logging-out) for more on the separate logout layers.

SSO login starts when the browser loads the main HTML page without an existing xyOps session.  Refreshing the page with an existing session does not reapply group mappings.  Ordinary API requests authenticate using a xyOps session or an API key and do not trigger the SSO login flow.

### Admin Bootstrap

For the initial setup and configuration phase, it is often useful to promote yourself to a full administrator.  This comes in handy if your IdP doesn't send along groups, or you haven't yet configured that feature.  To force a single user to be admin, add `admin_bootstrap` and set it to your *exact username*:

```json
"admin_bootstrap": "jhuckaby"
```

Note that the username must match exactly here, including any cleanup that may be happening (see `cleanup_username` above).  Also note that xyOps logs a warning in the activity log each time this is applied to a user.  This serves as a reminder to remove `admin_bootstrap` once everything is configured and working with your IdP groups (or manually assigned roles / privileges).

### Logging Out

When a user clicks the "Logout" button in the top-right corner of the xyOps UI, xyOps clears its own local session cookie.  In many SSO setups, there may also be an external auth proxy session and an identity provider session.  If you want to clear or continue through those systems too, configure a `logout_url` in `sso.json`.

With [Hybrid Login](#hybrid-login) enabled, logout follows the method used to create the current session:

- **Local login:** xyOps ends its session and returns to the local login screen, where the SSO button is available again.  It does not follow `logout_url`.
- **SSO login:** xyOps ends its session and redirects to `logout_url`, when configured, so the external logout process can continue.

An empty `logout_url` ends only the xyOps session.  The identity provider may still have an active session, so a later SSO login may complete without asking for credentials again.  Leaving this URL empty does not enable local password login when `hybrid` is `false`.

For the [xyOps OIDC Plugin](#xyops-oidc-plugin) plugin, the plugin does not manage IdP logout directly.  Set `logout_url` to your provider's logout URL, if you have one:

```json
"logout_url": "https://your-idp.example.com/logout"
```

For Authentik, `logout_url` usually points to the Authentik proxy sign-out endpoint.  See [Authentik SSO Configuration](#authentik-sso-configuration) in the Authentik section below.

For OAuth2-Proxy, logout commonly needs to clear these cookies in order:

- The xyOps session cookie.
- The OAuth2-Proxy cookie.
- The external IdP cookie.

xyOps handles the first one using its own API.  To continue through OAuth2-Proxy logout, set `logout_url` like this:

```json
"logout_url": "/oauth2/sign_out?rd=_ENCODED_IDP_LOGOUT_URL_"
```

The `/oauth2/sign_out` is intercepted by OAuth2-Proxy and handles clearing the second cookie, and then finally that redirects to your IdP logout endpoint to close out the process.  The `_ENCODED_IDP_LOGOUT_URL` needs to be set by you, as it is customized per IdP and often specific to your organization (for e.g. your own branded logout page).  Also note that it needs to be properly URL-encoded.  Consult your identity provider documentation to see how to format this URL.

Here is the logout URL to use for GitHub, as an example:

```json
"logout_url": "/oauth2/sign_out?rd=https%3A%2F%2Fgithub.com%2Flogout"
```

**Advanced:** If your IdP passes along an ID Token via `Authorization: Bearer ...` header, and their logout URL accepts an [id_token_hint](https://openid.net/specs/openid-connect-rpinitiated-1_0.html#RPLogout) query parameter, you can include it in your encoded redirect URL by using this special placeholder macro: `[id_token_hint]`.  The expanded token itself will also be URL-encoded.  Example:

```json
"logout_url": "/oauth2/sign_out?rd=https%3A%2F%2F_YOUR_IDP_DOMAIN_%2Flogout%3Fid_token_hint%3D[id_token_hint]"
```

One final important note here.  When using OAuth2-Proxy, you will need to "whitelist" the IdP domain you will be redirecting to for logout.  Use the [whitelist_domains](https://oauth2-proxy.github.io/oauth2-proxy/configuration/overview/) configuration property for this (or the `OAUTH2_PROXY_WHITELIST_DOMAINS` environment variable).  Add the IdP domain *in addition to* your own xyOps domain, comma-separated:

```
OAUTH2_PROXY_WHITELIST_DOMAINS: ".yourcompany.com,.github.com"
```

## xyOps OIDC Plugin

> [!IMPORTANT]
> This feature requires xyOps v1.0.57 or newer.

The [xyplug-sso-oidc](https://github.com/pixlcore/xyplug-sso-oidc) plugin is an xyOps SSO command that performs a direct [OpenID Connect](https://openid.net/developers/how-connect-works/) login flow.  It redirects the browser to your identity provider, handles the callback, validates the OIDC tokens, fetches user profile data, and emits trusted headers back to xyOps.

This keeps the deployment simple: xyOps talks to the plugin, and the plugin talks to your IdP.  You do not need to run a separate OAuth2-Proxy, Authentik, AWS ALB, or reverse proxy just to complete the OIDC browser flow.

The tradeoff is provider coverage.  The plugin is intentionally lightweight and direct, so it may not handle every provider quirk or enterprise edge case.  If your IdP has unusual OIDC behavior, or if you want a front-door proxy with a long history across many providers, [OAuth2-Proxy](#oauth2-proxy) is still an excellent choice.

### How It Works

By default, the plugin runs automatically during the xyOps SSO login flow.  With [Hybrid Login](#hybrid-login) enabled, this flow starts after the user clicks **Login with SSO...**:

1. xyOps receives a browser request for the app root URL.
2. xyOps launches the configured SSO command and sends it request metadata over STDIN.
3. The plugin redirects the browser to your OIDC provider.
4. The provider sends the browser back to your xyOps `base_app_url` with an authorization code.
5. xyOps launches the plugin again for the callback request.
6. The plugin validates state, exchanges the code, validates the ID token, fetches UserInfo when configured, and emits trusted headers.
7. xyOps consumes those trusted headers through the normal SSO login system.

### Requirements

- Node.js 20 or higher on the xyOps conductor.
- An OIDC application/client configured at your identity provider.
- The OIDC redirect/callback URI set to your xyOps [base_app_url](config.md#base_app_url) exactly.

Example redirect URI:

```text
https://xyops.yourcompany.com
```

Do not add `/callback`, `/oauth2/callback`, or any other path to the redirect URL.  xyOps activates this plugin from the root URI, so the IdP callback URL must match your xyOps Base App URL exactly.

### Install

You can run the plugin via `npx`:

```json
"command": "npx -y @pixlcore/xyplug-sso-oidc@1.0.0"
```

For production, we recommend preinstalling the NPM module globally and pointing xyOps at the installed executable:

```bash
npm i -g @pixlcore/xyplug-sso-oidc@1.0.0
```

Then configure `command` like this:

```json
"command": "/usr/local/bin/xyplug-sso-oidc"
```

Note that your NPM CLI may place global executables somewhere other than `/usr/local/bin`.  To find the correct directory on your system, run:

```bash
npm bin -g
```

Then use the full path to `xyplug-sso-oidc` from that directory in your `command` setting.

This avoids invoking `npx` on every user visit, which can add a request to the NPM registry and slow down login.

### Basic Configuration

Here is a complete `sso.json` example utilizing the OIDC Plugin:

```json
{
	"enabled": true,
	"hybrid": false,
	"whitelist": false,
	"header_map": {
		"username": "x-forwarded-user",
		"full_name": "x-forwarded-name",
		"email": "x-forwarded-email",
		"groups": "x-forwarded-groups"
	},
	"cleanup_username": false,
	"cleanup_full_name": false,
	"group_role_map": {},
	"group_privilege_map": {},
	"logout_url": "https://YOUR_IDP_LOGOUT_URL",
	"command": "/usr/local/bin/xyplug-sso-oidc",
	"oidc": {
		"issuer": "https://YOUR_OIDC_ISSUER",
		"client_id": "YOUR_CLIENT_ID",
		"client_secret": "YOUR_CLIENT_SECRET",
		"state_secret": "GENERATE_A_LONG_RANDOM_SECRET",
		"scope": "openid profile email",
		"token_endpoint_auth_method": "client_secret_basic",
		"use_pkce": true,
		"claim_map": {
			"username": ["preferred_username", "email", "sub"],
			"full_name": ["name", "email"],
			"email": "email",
			"groups": ["groups", "roles"]
		}
	}
}
```

A few important notes:

- Set `hybrid` to `true` to offer local username/password login alongside the SSO button.  See [Hybrid Login](#hybrid-login) for requirements and behavior.
- `whitelist` is usually set to `false` for this plugin, because there is no separate trusted proxy IP.  The plugin itself performs the authentication bridge.
- `header_map` should match the headers emitted by the plugin.
- `state_secret`, `client_secret`, and SSO debug logs should be kept private.

Generate a new `state_secret` with:

```bash
openssl rand -base64 48
```

The plugin uses this secret to encrypt and authenticate the OIDC `state` value that travels through the browser and comes back from your IdP.

### Claim Map

The `oidc.claim_map` object tells the plugin which OIDC claims should become xyOps trusted headers.  Each value may be a claim name, a dotted path, or an array of fallback claim names.

For example:

```json
"claim_map": {
	"username": ["preferred_username", "email", "sub"],
	"full_name": ["name", "email"],
	"email": "email",
	"groups": ["groups", "roles"]
}
```

This lets the plugin work with providers that use slightly different claim names.  If your provider puts groups in a custom claim, point `groups` at that exact claim.

### Provider Notes

The [xyOps OIDC Plugin Documentation](https://github.com/pixlcore/xyplug-sso-oidc) includes setup guides for several popular providers:

- [Okta Guide](https://github.com/pixlcore/xyplug-sso-oidc#okta)
- [Auth0 Guide](https://github.com/pixlcore/xyplug-sso-oidc#auth0)
- [Microsoft Entra ID Guide](https://github.com/pixlcore/xyplug-sso-oidc#microsoft-entra-id)
- [Keycloak Guide](https://github.com/pixlcore/xyplug-sso-oidc#keycloak)
- [AWS Cognito Guide](https://github.com/pixlcore/xyplug-sso-oidc#aws-cognito-hosted-ui)
- [SAML via SSOReady](https://github.com/pixlcore/xyplug-sso-oidc#saml-via-ssoready).

Please use those as your main provider-specific reference.

Here are a few universal setup tips:

- Start with the basic `openid profile email` scope.
- Get a simple login working before adding groups or custom claims.
- Make sure your IdP callback URL is exactly the xyOps `base_app_url`, with no extra path.
- If groups are missing, verify that your IdP is actually including them in the ID token or UserInfo response before debugging xyOps group maps.

### Plugin Debugging

For debugging issues on the xyOps side, set the [debug_level](config.md#debug_level) configuration property to `9`, and also enable the global [debug](config.md#debug) flag.  xyOps logs SSO details here:

```text
/opt/xyops/logs/SSO.log
```

For additional plugin debug output, set this environment variable for the xyOps service:

```bash
XYP_SSO_DEBUG=1
```

xyOps logs raw plugin STDOUT and STDERR at SSO debug level 9, so be careful with these logs in production.

## OAuth2-Proxy

[OAuth2-Proxy](https://github.com/oauth2-proxy/oauth2-proxy) is a popular, free, open source authentication proxy.  It sits in front of xyOps, redirects users to your identity provider, creates its own authenticated proxy session, and forwards trusted headers to xyOps.

OAuth2-Proxy is a great choice when provider compatibility is the top priority.  It supports many OIDC providers, has specific provider documentation for common platforms, and has been tested in a wide variety of deployment shapes.  The tradeoff is that you are adding another service to run and configure.

### Local Test with Echo Server

The first step is to get OAuth2-Proxy configured and working before we add xyOps to the mix.  You can follow the [OAuth2-Proxy installation guide](https://oauth2-proxy.github.io/oauth2-proxy/installation), or use the following [Docker Compose](https://docs.docker.com/compose/) configuration with a generic OIDC provider as a starting point:

```yaml
services:
  oauth2-proxy:
    image: quay.io/oauth2-proxy/oauth2-proxy:latest
    ports: ["4180:4180"]
    environment:
      OAUTH2_PROXY_PROVIDER: "oidc"
      OAUTH2_PROXY_OIDC_ISSUER_URL: "https://_YOUR_OIDC_ISSUER_URL_/"
      OAUTH2_PROXY_CLIENT_ID: "_YOUR_CLIENT_ID_"
      OAUTH2_PROXY_CLIENT_SECRET: "_YOUR_CLIENT_SECRET_"
      OAUTH2_PROXY_REDIRECT_URL: "http://localhost:4180/oauth2/callback"
      OAUTH2_PROXY_SCOPE: "openid profile email"
      OAUTH2_PROXY_COOKIE_SECRET: "_YOUR_COOKIE_SECRET_"
      OAUTH2_PROXY_EMAIL_DOMAINS: "*"
      OAUTH2_PROXY_UPSTREAMS: "http://echo-server:80"
      OAUTH2_PROXY_HTTP_ADDRESS: "0.0.0.0:4180"
      OAUTH2_PROXY_COOKIE_SECURE: "false" # for dev testing
      OAUTH2_PROXY_PASS_USER_HEADERS: "true" # sends X-Forwarded-User/Email/etc
      OAUTH2_PROXY_PASS_BASIC_AUTH: "false" # preserve the client's Authorization header
      OAUTH2_PROXY_PASS_AUTHORIZATION_HEADER: "false" # do not replace it with an OIDC token
      OAUTH2_PROXY_PASS_ACCESS_TOKEN: "true" # forward access token if present
      OAUTH2_PROXY_SKIP_PROVIDER_BUTTON: "true" # skip splash screen
      OAUTH2_PROXY_SKIP_AUTH_ROUTES: "^/(api|mcp|files|health|images|js|css|fonts|sounds|codemirror|manifest.webmanifest)(/|$)" # API, MCP, and public paths

  echo-server:
    image: ealen/echo-server
```

Keep `PASS_BASIC_AUTH` and `PASS_AUTHORIZATION_HEADER` disabled in this direct-proxy setup so OAuth2-Proxy does not strip or replace their Bearer API keys. `PASS_USER_HEADERS` remains enabled for browser SSO. Keep the default `SKIP_AUTH_STRIP_HEADERS=true` so untrusted identity headers are still removed. See [OAuth2-Proxy header options](https://oauth2-proxy.github.io/oauth2-proxy/configuration/overview/#header-options).

Notice how this docker compose starts *two* separate containers: OAuth2-Proxy itself, and also [echo-server](https://hub.docker.com/r/ealen/echo-server).  The echo server is a simple passthrough web server for testing, which echoes request metadata back to the browser in JSON format.  This is extremely useful for the initial SSO setup process, because you can test your auth implementation in isolation and see exactly which headers will be passed down to xyOps after authentication.

Check out the [OAuth2-Proxy configuration docs](https://oauth2-proxy.github.io/oauth2-proxy/configuration/overview/) for details on all the environment variables used above.  OAuth2-Proxy also provides a set of [example setup files](https://github.com/oauth2-proxy/oauth2-proxy/tree/master/contrib/local-environment) which are quite useful for specific configurations.

Note that OAuth2-Proxy has [specific instructions for certain providers](https://oauth2-proxy.github.io/oauth2-proxy/configuration/providers/) including GitHub, Google, Microsoft, and others, so if you are using one of those identity providers please read the appropriate section for specific setup steps.

Once you have the docker containers up and running, hit this URL in your browser:

```text
http://localhost:4180/
```

This should first redirect you to log in using your identity provider.  Once you log in successfully, it should forward the authenticated request to the backend `echo-server` container and echo back the request information to the browser in JSON format, including the request headers.  You should see something like this on your screen, pretty-printed here:

```json
{
	"host": {
		"hostname": "localhost",
		"ip": "::ffff:192.168.148.2",
		"ips": []
	},
	"http": {
		"method": "GET",
		"baseUrl": "",
		"originalUrl": "/",
		"protocol": "http"
	},
	"request": {
		"query": {},
		"cookies": {
			"_oauth2_proxy": "2F5DmA84rnYAoZi********pym6VyPzhVj4zU58w="
		},
		"body": {},
		"headers": {
			"host": "localhost:4180",
			"user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ...",
			"accept": "text/html ...",
			"accept-encoding": "gzip, deflate, br, zstd",
			"accept-language": "en-US,en;q=0.9",
			"cookie": "2F5DmA84rnYAoZi********pym6VyPzhVj4zU58w=",
			"x-forwarded-access-token": "gho_C7WF*****3JXT6P",
			"x-forwarded-email": "jhuckaby@example.com",
			"x-forwarded-for": "192.168.148.1",
			"x-forwarded-groups": "pixlcore,pixlcore:owners",
			"x-forwarded-user": "jhuckaby"
		}
	},
	"environment": {}
}
```

The important headers we want to see are these:

```text
"x-forwarded-email": "jhuckaby@example.com"
"x-forwarded-groups": "pixlcore,pixlcore:owners"
"x-forwarded-user": "jhuckaby"
```

These are the trusted headers that xyOps will use to automatically log in the user and create/update their user account if necessary.  If you are seeing these headers in your test request, or at the very least `x-forwarded-email`, then things are working.  Next, configure xyOps using the generic [Configuration](#configuration) section above, and then swap out `echo-server` for the real xyOps service.

### OAuth2-Proxy with TLS

Now you should be ready to integrate xyOps with OAuth2-Proxy.  You have several options for doing this.  If you have a single xyOps conductor server, then the best way is to run OAuth2-Proxy standalone.  That has the fewest moving parts, and OAuth2-Proxy can also terminate TLS for you.  This section covers that configuration.

Going from our docker compose shown above, we're going to swap xyOps in for the echo server, change the backend port number to `5522` (the xyOps default), tweak a few more settings for TLS, and add your certificate files.  Here is the updated docker compose file:

```yaml
services:
  oauth2-proxy:
    image: quay.io/oauth2-proxy/oauth2-proxy:latest
    ports: ["443:4180"] # port 443 on the outside
    environment:
      OAUTH2_PROXY_TLS_CERT_FILE: "/etc/tls.crt" # your cert file
      OAUTH2_PROXY_TLS_KEY_FILE: "/etc/tls.key" # your cert file
      OAUTH2_PROXY_PROVIDER: "oidc"
      OAUTH2_PROXY_OIDC_ISSUER_URL: "https://_YOUR_OIDC_ISSUER_URL_/"
      OAUTH2_PROXY_CLIENT_ID: "_YOUR_CLIENT_ID_"
      OAUTH2_PROXY_CLIENT_SECRET: "_YOUR_CLIENT_SECRET_"
      OAUTH2_PROXY_REDIRECT_URL: "http://localhost:4180/oauth2/callback"
      OAUTH2_PROXY_SCOPE: "openid profile email"
      OAUTH2_PROXY_COOKIE_SECRET: "_YOUR_COOKIE_SECRET_"
      OAUTH2_PROXY_EMAIL_DOMAINS: "_YOUR_EMAIL_DOMAINS_" 
      OAUTH2_PROXY_UPSTREAMS: "http://xyops1:5522" # xyops backend on port 5522
      OAUTH2_PROXY_HTTP_ADDRESS: "0.0.0.0:4180"
      OAUTH2_PROXY_COOKIE_SECURE: "true" # secure cookies now
      OAUTH2_PROXY_PASS_USER_HEADERS: "true"
      OAUTH2_PROXY_SET_AUTHORIZATION_HEADER: "true"
      OAUTH2_PROXY_PASS_ACCESS_TOKEN: "true"
      OAUTH2_PROXY_SKIP_PROVIDER_BUTTON: "true"
      OAUTH2_PROXY_WHITELIST_DOMAINS: ".yourcompany.com" # add your domains
      OAUTH2_PROXY_SKIP_AUTH_ROUTES: "^/(api|health|images|js|css|fonts|sounds|codemirror|manifest.webmanifest)(/|$)"
    volumes:
      - "./tls.crt:/etc/tls.crt:ro"
      - "./tls.key:/etc/tls.key:ro"

  xyops1:
    image: ghcr.io/pixlcore/xyops:latest
    environment:
      XYOPS_hostname: "xyops.yourcompany.com"
      TZ: America/Los_Angeles
    volumes:
      - xy-data:/opt/xyops/data
      - "./xyops-conf:/opt/xyops/conf"
      - "./xyops-logs:/opt/xyops/logs"

volumes:
  xy-data:
```

A few things to note here:

- The external port has been changed to 443.
- We've set `OAUTH2_PROXY_COOKIE_SECURE` to `true`, as we'll be secure from this point onward.
- You'll need to point a domain at the proxy, and add it to `OAUTH2_PROXY_WHITELIST_DOMAINS` (as well as your IdP domain).
- Generate your TLS certificate files, and place them where Docker can find them (see below).

For the xyOps container, it needs several persistent volumes.  The `xy-data` Docker volume stores the xyOps database and file data.  We are also bind mapping local host directories for configuration and logs (`./xyops-conf` and `./xyops-logs`).  Please change those paths to appropriate locations on the host where you want these files stored.  Launch the container once, and it will generate all config files for you.  Then, see the [xyOps Configuration Guide](config.md) for details on how to customize the files.  The TLS cert files also live in this directory.

At the very least, make sure you set the [base_app_url](config.md#base_app_url) property to the domain that routes to the proxy (which sits in front), with a `https://` prefix.  You should also set the `XYOPS_hostname` to the same hostname (without the protocol prefix).  This is what xyOps uses to advertise itself to the server cluster, and generate URLs for new servers to connect.

In this case, since we are only running a single conductor server, we can route *everything* through the proxy, making things simpler.  You don't even need to expose any ports on the xyOps container.  Users hit the root `/` URI path and are authenticated via SSO, and API calls and server connections both hit the `/api` prefix, which is routed directly through to xyOps, and that uses its own authentication layer (API keys, tokens, etc.). The MCP extension uses the separate `/mcp` endpoint, which also bypasses browser login and uses each client's xyOps API key.

**Advanced**: For installations with a large amount of worker servers, it is better to expose the xyOps container under its own internal domain, and have worker servers connect directly to that, instead of going through OAuth2-Proxy.  Change the `XYOPS_hostname` environment variable to point to the dedicated xyOps domain to change how it advertises itself to the cluster.

### Multi-Conductor with OAuth2-Proxy and TLS with Nginx

For a load balanced multi-conductor setup with Nginx w/TLS and OAuth-Proxy for SSO, please read this section.  This is definitely the most complex setup, and requires advanced knowledge of all the components used.  Let me just plug our [Enterprise Plan](https://xyops.io/pricing) one last time, as we can set all this up for you.  Now, the way this configuration works is as follows:

- [Nginx](https://nginx.org/) sits in front, and handles TLS termination, as well as routing requests to various backends.
- [OAuth2-Proxy](https://github.com/oauth2-proxy/oauth2-proxy) handles SSO, and is integrated via Nginx using the [auth_request](https://nginx.org/en/docs/http/ngx_http_auth_request_module.html) directive.
	- Meaning, OAuth2-Proxy sits "on the side" of the request flow, and is consulted for auth, then the request is routed from Nginx to xyOps.
	- When Nginx routes the authenticated request to xyOps, it forwards along the "trusted headers" for automatic user creation / user login.
- Nginx handles xyOps multi-conductor using an embedded [Health Check Daemon](https://github.com/pixlcore/xyops-healthcheck) which runs in the same container.
	- The health check keeps track of which server is conductor, and dynamically reconfigures and hot-reloads Nginx as needed.
	- We maintain our own custom Nginx docker image for this (shown below), or you can [build your own from source](https://github.com/pixlcore/xyops-nginx-sso/blob/main/Dockerfile).

A few prerequisites for this setup:

- For multi-conductor setups, **you must have shared external storage**.  For live production, we recommend a Hybrid storage setup using Redis or Postgres for JSON data, plus S3 or an S3-compatible service for files.  Do not use local Docker data volumes for multi-conductor.  See [Storage Setup](storage.md) for details.
- You will need a custom domain configured and TLS certs created and ready to attach.
- You have your xyOps configuration files customized and ready to go ([config.json](https://github.com/pixlcore/xyops/blob/main/sample_conf/config.json) and [sso.json](https://github.com/pixlcore/xyops/blob/main/sample_conf/sso.json)) (see below for details).
- And of course you should have a pretested SSO configuration for OAuth2-Proxy, so you are confident that piece works before integrating it here.

For the examples below, we'll be using the following domain placeholders:

- `xyops.yourcompany.com` - User-facing domain which should route to Nginx / SSO.
- `xyops01.yourcompany.com` - Internal domain for conductor server #1.
- `xyops02.yourcompany.com` - Internal domain for conductor server #2.

The reason why the conductor servers each need their own unique internal domain name is because of how the multi-conductor system works.  Each conductor server needs to be individually addressable, and reachable by all of your worker servers in your org.  Worker servers don't know or care about Nginx, as they contact conductors directly and have their own auto-failover system.  Also, worker servers use a persistent WebSocket connection, and can send a large amount of traffic, depending on how many worker servers you have and how many jobs you run.  For these reasons, it's better to have worker servers connect the conductors directly, especially at production scale.

That being said, you *can* configure your worker servers to connect through the Nginx front door if you want.  This can be useful if you have worker servers in another network or out in the wild, but it is not recommended for most setups.  To do this, please see [Overriding The Connect URL](hosting.md#overriding-the-connect-url) in our self-hosting guide.

Here is a docker compose file for running Nginx and OAuth2-Proxy in the proper configuration for multi-conductor with TLS and SSO.  xyOps is not included yet, as that will be running separately.

```yaml
services:
  nginx:
    image: ghcr.io/pixlcore/xyops-nginx-sso:latest
    depends_on:
      - oauth2-proxy
    init: true
    environment:
      XYOPS_masters: xyops01.yourcompany.com,xyops02.yourcompany.com
      XYOPS_port: 5522
    volumes:
      - "./tls.crt:/etc/tls.crt:ro"
      - "./tls.key:/etc/tls.key:ro"
    ports:
      - "443:443"

  oauth2-proxy:
    image: quay.io/oauth2-proxy/oauth2-proxy:latest
    environment:
      OAUTH2_PROXY_PROVIDER: "oidc"
      OAUTH2_PROXY_OIDC_ISSUER_URL: "https://_YOUR_OIDC_ISSUER_URL_/"
      OAUTH2_PROXY_CLIENT_ID: "_YOUR_CLIENT_ID_"
      OAUTH2_PROXY_CLIENT_SECRET: "_YOUR_CLIENT_SECRET_"
      OAUTH2_PROXY_REDIRECT_URL: "https://xyops.yourcompany.com/oauth2/callback"
      OAUTH2_PROXY_SCOPE: "openid profile email"
      OAUTH2_PROXY_COOKIE_SECRET: "_YOUR_COOKIE_SECRET_"
      OAUTH2_PROXY_EMAIL_DOMAINS: "_YOUR_EMAIL_DOMAINS_" 
      OAUTH2_PROXY_UPSTREAMS: "static://200" # no-op
      OAUTH2_PROXY_HTTP_ADDRESS: "0.0.0.0:4180"
      OAUTH2_PROXY_REVERSE_PROXY: "true"
      OAUTH2_PROXY_COOKIE_SECURE: "true" # secure cookies now
      OAUTH2_PROXY_PASS_USER_HEADERS: "true"
      OAUTH2_PROXY_SET_AUTHORIZATION_HEADER: "true"
      OAUTH2_PROXY_SET_XAUTHREQUEST: "true"
      OAUTH2_PROXY_PASS_ACCESS_TOKEN: "true"
      OAUTH2_PROXY_SKIP_PROVIDER_BUTTON: "true"
      OAUTH2_PROXY_WHITELIST_DOMAINS: ".yourcompany.com" # add your domains
```

Let's talk about the Nginx setup first.  We are pulling in our own Docker image here ([xyops-nginx-sso](https://github.com/pixlcore/xyops-nginx-sso)).  This is a wrapper around the official Nginx docker image, but it includes our [xyOps Health Check](https://github.com/pixlcore/xyops-healthcheck) daemon.  The health check monitors which conductor server is currently primary, and dynamically reconfigures Nginx on-the-fly as needed (so Nginx always routes to the current primary server only).  The image also comes with a fully preconfigured Nginx, which will call to OAuth2-Proxy via the [auth_request](http://nginx.org/en/docs/http/ngx_http_auth_request_module.html) mechanism.  To use this image you will need to provide:

- Your TLS certificate files, named `tls.crt` and `tls.key`, which are bound to `/etc/tls.crt` and `/etc/tls.key`, respectively.
- The list of xyOps conductor server domain names, as a CSV list in the `XYOPS_masters` environment variable (used by health check).

Next is the OAuth2-Proxy setup (we use the official Docker image here).  Configuration is largely discussed above, but there are a few key things to point out this time:

- `OAUTH2_PROXY_UPSTREAMS` is set to a static response (`static://200`).  This is because with [auth_request](http://nginx.org/en/docs/http/ngx_http_auth_request_module.html) mode OAuth2-Proxy doesn't talk directly to the backend.  Instead, Nginx makes "side requests" to it for auth, and then Nginx itself routes authenticated requests to the real backend.
- `OAUTH2_PROXY_REVERSE_PROXY` is set to `true`.  This is required for running OAuth2-Proxy in auth_request mode.
- `OAUTH2_PROXY_SET_XAUTHREQUEST` is set to `true`.  This returns the set of trusted headers in auth_request mode.
- `OAUTH2_PROXY_SKIP_AUTH_ROUTES` has been removed, as OAuth2-Proxy doesn't actually do any routing in this configuration.

The Nginx image automatically bypasses browser SSO for `/api` and `/mcp`, allowing xyOps to handle their authentication. It also preserves MCP clients’ Bearer tokens and supports streaming responses. If you’re adding the MCP extension to an existing deployment, update your Nginx image or mounted configuration and reload or restart Nginx.

Once you have those two components running, we can fire up the xyOps backend.  This is listed separately as you'll usually want to run these on dedicated servers.  Before starting multiple conductors, configure xyOps to use shared external storage as described in the [Storage Setup Guide](storage.md).  Here is the multi-conductor configuration as a single Docker compose file.  For additional conductor servers you can duplicate this service, change the hostname, and point each conductor at the same shared storage configuration:

```yaml
services:
  xyops1:
    image: ghcr.io/pixlcore/xyops:latest
    hostname: xyops01.yourcompany.com # change this per conductor server
    init: true
    environment:
      XYOPS_masters: xyops01.yourcompany.com,xyops02.yourcompany.com
      TZ: America/Los_Angeles
    volumes:
      - "./xyops-conf:/opt/xyops/conf"
      - "./xyops-logs:/opt/xyops/logs"
    ports:
      - "5522:5522"
      - "5523:5523"
```

A few things to note here:

- We're using our official xyOps Docker image, but you can always [build your own from source](https://github.com/pixlcore/xyops/blob/main/Dockerfile).
- All conductor server hostnames need to be listed in the `XYOPS_masters` environment variable, comma-separated.
- All conductor servers need to be able to route to each other via their hostnames, so they can self-negotiate and hold elections.
- All conductor servers must use the same shared external storage configuration.  Do not mount separate local `/opt/xyops/data` volumes per conductor, as that will create split-brain data.
- The timezone (`TZ`) should be set to your company's main timezone, so things like midnight log rotation and daily stat resets work as expected.

For the xyOps container, we are bind mapping local host directories for configuration and logs (`./xyops-conf` and `./xyops-logs`).  Please change those paths to appropriate locations on the host where you want these files stored.  Launch the container once, and it will generate all the config files for you.  Then configure shared external storage in `./xyops-conf/config.json` before bringing up multiple conductors.  See the [xyOps Configuration Guide](config.md) and [Storage Setup Guide](storage.md) for details.  Specifically though, let's talk about `sso.json` for this configuration.  This file is largely discussed above (see [Configuration](#configuration)), but the [Header Map](#header-map) in particular is going to be different for Nginx + OAuth2-Proxy:

```json
"header_map": {
	"username": "x-auth-request-user",
	"full_name": "x-auth-request-user",
	"email": "x-auth-request-email",
	"groups": "x-auth-request-groups"
}
```

Notice the request header names are different; they all have a `x-auth-request-` prefix.  This is how Nginx forwards along trusted headers with it uses OAuth2-Proxy as a side effect via the [auth_request](http://nginx.org/en/docs/http/ngx_http_auth_request_module.html) mechanism.  So you will have to use this style of header in your `header_map` to properly map the user fields.

**Advanced:** xyOps actually performs its own TLS termination in its embedded web server, and hosts HTTPS on port 5523.  This is used by worker servers who connect to the conductor directly.  By default xyOps is configured with a self-signed certificate, which our satellite software ([xySat](https://github.com/pixlcore/xysat)) is designed to support.  You can change all this, however, and include signed certificates for use on your conductor servers, and also configure the worker servers to reject self-signed certs.  For more information, see [Self-Hosting Guide - TLS](hosting.md#tls).

### Troubleshooting

For troubleshooting OAuth2-Proxy, set these environment variables to enable additional debug logging:

```
OAUTH2_PROXY_STANDARD_LOGGING: "true"
OAUTH2_PROXY_AUTH_LOGGING: "true"
OAUTH2_PROXY_REQUEST_LOGGING: "true"
OAUTH2_PROXY_SHOW_DEBUG_ON_ERROR: "true"
```

For debugging issues on the xyOps side, set the [debug_level](config.md#debug_level) configuration property to `9`, and also enable the global [debug](config.md#debug) flag.  These options can also be set by environment variables:

```
XYOPS_debug_level: 9
XYOPS_debug: true
```

This will allow xyOps to log much more information about the SSO process, including all the incoming request headers.  xyOps actually logs to a dedicated SSO log which you can find here:

```
/opt/xyops/logs/SSO.log
```

## Authentik

[Authentik](https://goauthentik.io/) is another excellent option for xyOps SSO.  It can act as both your identity provider and your front-door authentication proxy.  In this setup, users connect to Authentik first, Authentik authenticates them, then its Proxy Provider forwards the request to xyOps with trusted headers attached.

Authentik also supports advanced authentication features such as MFA / 2FA, TOTP authenticator apps, static recovery tokens, SMS and Duo stages, WebAuthn / FIDO2 / Passkeys, security keys such as YubiKey, platform authenticators such as Touch ID, Face ID and Windows Hello, passwordless login, and passkey autofill in supported browsers.  These features are configured in Authentik's flows and stages, and they all happen before xyOps receives the authenticated request.

**Resource Note:** Authentik is a full identity provider and authentication platform, so it is more resource-heavy than a lightweight auth proxy.  Authentik's official Docker Compose requirements currently recommend at least 2 CPU cores and 2 GB of RAM.  For single-user or very small-team self-hosted xyOps installs, this may be more overhead than you want.  In that case, OAuth2-Proxy, Authelia, Tailscale, or another simpler trusted-header proxy may be a better fit.

This section focuses on the simple single-conductor setup, with Authentik directly in front of xyOps using the embedded proxy outpost.  No Nginx is required for this version.  Authentik has more advanced forward-auth and external outpost modes too, but those are best handled as a separate advanced deployment.

### How It Works

The request flow looks like this:

1. Users browse to your xyOps external URL, such as `https://xyops.yourcompany.com/`.
2. That domain points to the Authentik server container, not directly to xyOps.
3. Authentik's embedded proxy outpost detects that the host belongs to the xyOps application.
4. If the user is not logged in, Authentik redirects them through its login flow.
5. After login, Authentik proxies the request to xyOps (`xyops1:5522` in our example).
6. Authentik injects trusted headers such as `x-authentik-username`, `x-authentik-email`, `x-authentik-name`, and `x-authentik-groups`.
7. xyOps maps those headers to a local user account and starts its own session.

The important thing to understand is that Authentik is the public-facing web server in this setup.  xyOps is only reachable on the private Docker network, and it only trusts the headers coming from Authentik.

You will typically have two browser-reachable hostnames:

- `xyops.yourcompany.com` is the public xyOps application URL.  Users bookmark this URL, and Authentik proxies it to the private xyOps container.
- `auth.yourcompany.com` is Authentik's own URL.  Users are redirected here for login flows, and admins use it to configure Authentik.

This is similar to using a separate external identity provider, such as Okta or Google.  The difference is that you are self-hosting that identity provider too, so it needs its own hostname.  Trying to use only `xyops.yourcompany.com` for both xyOps and the Authentik admin/login UI is possible only with more advanced path-based routing, and that usually means bringing in Nginx or another reverse proxy.  For this simple no-Nginx setup, use two hostnames.

### Docker Compose

Here is a complete Docker Compose example for running Authentik and xyOps together.  This is based on Authentik's official Docker Compose layout, plus one xyOps container.  For production, pin `AUTHENTIK_TAG` to a specific Authentik release instead of using whatever happens to be current when you copy this file.

Create a `.env` file next to your compose file:

```bash
PG_PASS=_GENERATE_A_LONG_RANDOM_PASSWORD_
AUTHENTIK_SECRET_KEY=_GENERATE_A_LONG_RANDOM_SECRET_
AUTHENTIK_TAG=2026.2.2

# Optional: expose Authentik on normal HTTP/HTTPS ports.
# For local testing, you can leave these unset and use 9000/9443 instead.
COMPOSE_PORT_HTTP=80
COMPOSE_PORT_HTTPS=443
```

The `COMPOSE_PORT_HTTP` and `COMPOSE_PORT_HTTPS` names are used by Authentik's official Docker Compose file.  They are Docker Compose substitution variables for the exposed host ports, not Authentik application settings.  Authentik itself still listens inside the container on ports `9000` for HTTP and `9443` for HTTPS unless you separately change its internal configuration.

You can generate the secrets with `openssl`:

```bash
echo "PG_PASS=$(openssl rand -base64 36 | tr -d '\n')" >> .env
echo "AUTHENTIK_SECRET_KEY=$(openssl rand -base64 60 | tr -d '\n')" >> .env
```

Then create `compose.yml`:

```yaml
services:
  postgresql:
    image: docker.io/library/postgres:16-alpine
    restart: unless-stopped
    env_file:
      - .env
    environment:
      POSTGRES_DB: ${PG_DB:-authentik}
      POSTGRES_PASSWORD: ${PG_PASS:?database password required}
      POSTGRES_USER: ${PG_USER:-authentik}
    healthcheck:
      test:
        - CMD-SHELL
        - pg_isready -d $${POSTGRES_DB} -U $${POSTGRES_USER}
      start_period: 20s
      interval: 30s
      retries: 5
      timeout: 5s
    volumes:
      - database:/var/lib/postgresql/data

  authentik:
    image: ghcr.io/goauthentik/server:${AUTHENTIK_TAG:-2026.2.2}
    command: server
    restart: unless-stopped
    depends_on:
      postgresql:
        condition: service_healthy
    env_file:
      - .env
    environment:
      AUTHENTIK_POSTGRESQL__HOST: postgresql
      AUTHENTIK_POSTGRESQL__NAME: ${PG_DB:-authentik}
      AUTHENTIK_POSTGRESQL__PASSWORD: ${PG_PASS}
      AUTHENTIK_POSTGRESQL__USER: ${PG_USER:-authentik}
      AUTHENTIK_SECRET_KEY: ${AUTHENTIK_SECRET_KEY:?secret key required}
    ports:
      # Authentik listens internally on HTTP 9000 and HTTPS 9443.
      # Set COMPOSE_PORT_HTTP=80 and COMPOSE_PORT_HTTPS=443 in .env for production.
      - ${COMPOSE_PORT_HTTP:-9000}:9000
      - ${COMPOSE_PORT_HTTPS:-9443}:9443
    volumes:
      - ./authentik-data:/data
      - ./authentik-custom-templates:/templates

  authentik-worker:
    image: ghcr.io/goauthentik/server:${AUTHENTIK_TAG:-2026.2.2}
    command: worker
    restart: unless-stopped
    depends_on:
      postgresql:
        condition: service_healthy
    env_file:
      - .env
    environment:
      AUTHENTIK_POSTGRESQL__HOST: postgresql
      AUTHENTIK_POSTGRESQL__NAME: ${PG_DB:-authentik}
      AUTHENTIK_POSTGRESQL__PASSWORD: ${PG_PASS}
      AUTHENTIK_POSTGRESQL__USER: ${PG_USER:-authentik}
      AUTHENTIK_SECRET_KEY: ${AUTHENTIK_SECRET_KEY:?secret key required}
    user: root
    volumes:
      # Authentik uses the Docker socket for managed outposts.
      # The embedded outpost used here does not strictly require it,
      # but this keeps the compose file aligned with Authentik's official setup.
      - /var/run/docker.sock:/var/run/docker.sock
      - ./authentik-data:/data
      - ./authentik-certs:/certs
      - ./authentik-custom-templates:/templates

  xyops1:
    image: ghcr.io/pixlcore/xyops:latest
    restart: unless-stopped
    init: true
    environment:
      # This should be the public xyOps hostname users browse to.
      XYOPS_hostname: xyops.yourcompany.com
      TZ: America/Los_Angeles
    volumes:
      - xy-data:/opt/xyops/data
      - ./xyops-conf:/opt/xyops/conf
      - ./xyops-logs:/opt/xyops/logs
    expose:
      # Only expose xyOps to the private Docker network.
      # Authentik will proxy requests to this port.
      - "5522"

volumes:
  xy-data:
  database:
    driver: local
```

Start everything with:

```bash
docker compose pull
docker compose up -d
```

Then open the Authentik initial setup URL:

```
http://auth.yourcompany.com/if/flow/initial-setup/
```

For local testing on the default mapped port, use separate hostnames for Authentik and xyOps, so Authentik can route based on the `Host` header.  You can add something like this to `/etc/hosts`:

```
127.0.0.1 auth.localhost xyops.localhost
```

Then open:

```
http://auth.localhost:9000/if/flow/initial-setup/
```

Create the initial `akadmin` password, then log into the Authentik admin UI.

### Authentik Application Setup

In Authentik, create a new application and proxy provider for xyOps:

1. Go to **Applications**, then **Applications**, then click **Create**.
2. Enter a name such as `xyOps`.
3. Enter a slug such as `xyops`.
4. For **Provider**, choose **Create new Provider**.
5. Select **Proxy Provider**.
6. Set **Name** to `xyOps Proxy`.
7. Set **Mode** to **Proxy**.
8. Set **External host** to your public xyOps URL:

```
https://xyops.yourcompany.com
```

For local HTTP testing, use:

```
http://xyops.localhost:9000
```

9. Set **Internal host** to the Docker network URL for xyOps:

```
http://xyops1:5522
```

10. If your internal host is plain HTTP, leave **Internal host SSL Validation** disabled or irrelevant.
11. In **Unauthenticated Paths**, add the xyOps paths that should bypass Authentik:

```regex
^/mcp$
^/api(/|$)
^/files(/|$)
^/health(/|$)
^/images(/|$)
^/js(/|$)
^/css(/|$)
^/fonts(/|$)
^/sounds(/|$)
^/codemirror(/|$)
^/manifest\.webmanifest$
```

These are the Authentik equivalent of OAuth2-Proxy's `OAUTH2_PROXY_SKIP_AUTH_ROUTES`.  The `/api` path is especially important, because xyOps API keys, worker server tokens, and other non-browser requests are handled by xyOps itself. The exact `/mcp` path allows MCP clients to use their own xyOps API keys without a browser session. Preserve their Authorization header; do not configure an additional header mapping that replaces it with an Authentik token. If another reverse proxy sits in front of Authentik, allow unbuffered [streaming responses](#streaming-responses) for both `/mcp` and `/api/app/stream_job/v1` there as well.

After saving the provider and application, make sure the application is assigned to an outpost:

1. Go to **Applications**, then **Outposts**.
2. Edit **authentik Embedded Outpost**.
3. Under **Applications**, add your `xyOps` application.
4. Check the outpost configuration and make sure `authentik_host` is a full URL for your Authentik install, such as:

```
https://auth.yourcompany.com/
```

For local testing:

```
http://auth.localhost:9000/
```

Save the outpost.  Authentik should now route requests for the provider's external host through the embedded outpost and onward to xyOps.

### Authentik SSO Configuration

Authentik's Proxy Provider sends the trusted headers xyOps needs, but the header names are different from OAuth2-Proxy.  Configure `./xyops-conf/sso.json` like this:

```json
{
	"enabled": true,
	"whitelist": ["172.16.0.0/12"],
	"header_map": {
		"username": "x-authentik-username",
		"full_name": "x-authentik-name",
		"email": "x-authentik-email",
		"groups": "x-authentik-groups"
	},
	"cleanup_username": false,
	"cleanup_full_name": false,
	"group_role_separator": "|",
	"group_role_map": {},
	"group_privilege_map": {},
	"replace_roles": false,
	"replace_privileges": false,
	"admin_bootstrap": "akadmin",
	"logout_url": "/outpost.goauthentik.io/sign_out",
	"command": "",
	"preset": ""
}
```

A few important notes:

- Header names are case-insensitive in HTTP, but xyOps stores them as lower-case internally, so use lower-case names in `header_map`.
- Authentik sends groups separated by pipe characters, such as `engineering|platform|admins`, so set `group_role_separator` to `|`.
- `admin_bootstrap` is optional, but it is handy for the first login.  Set it to your exact Authentik username, log in once, configure roles and privileges, then remove it.
- `logout_url` points to Authentik's proxy sign-out endpoint.  When users click logout in xyOps, they will be sent there so Authentik can clear its proxy session too.
- The `whitelist` above trusts Docker private network addresses.  For production, tighten this to the actual Authentik container or proxy network range if you can.  See [Live Production](#live-production) below for details.

Also make sure `./xyops-conf/config.json` has [base_app_url](config.md#base_app_url) set to the same public URL you used in Authentik's **External host**:

```json
"base_app_url": "https://xyops.yourcompany.com"
```

Restart xyOps after changing `sso.json` or `config.json`:

```bash
docker compose restart xyops1
```

### Testing Authentik

Once Authentik and xyOps are configured, browse to:

```
https://xyops.yourcompany.com/
```

You should be redirected to Authentik, prompted to log in, and then forwarded back into xyOps.  xyOps should create or update your user account from the Authentik headers.

If you have trouble, turn up xyOps SSO debugging:

```
XYOPS_debug_level: 9
```

Then watch:

```
/opt/xyops/logs/SSO.log
```

On the Authentik side, check the `authentik` server container logs.  If you need to inspect exactly what the outpost is doing, set the embedded outpost log level to `trace` temporarily.  Authentik also provides a quick outpost health check endpoint:

```
https://xyops.yourcompany.com/outpost.goauthentik.io/ping
```

A healthy outpost should return an empty `204` success response.

## SAML

If you require [SAML](https://en.wikipedia.org/wiki/Security_Assertion_Markup_Language) for your SSO setup, we highly recommend [SSOReady](https://ssoready.com/), which can easily be integrated with [OAuth2-Proxy](https://github.com/oauth2-proxy/oauth2-proxy).  Basically, SSOReady provides a "SAML-to-OIDC bridge", which OAuth2-Proxy can talk directly with, just like any other OIDC identity provider.  SSOReady is free, [open source](https://github.com/ssoready/ssoready), and [can be self-hosted](https://ssoready.com/docs/self-hosting-ssoready) if you like, but their [hosted version](https://ssoready.com/pricing) is also extremely good.  This guide covers everything you need to get up and running with SAML.

### Prerequisites

- A [SSOReady](https://ssoready.com/) account (or self-host it) and an "Environment".
- An external SAML IdP (e.g., Okta, Entra ID, OneLogin) configured in SSOReady.
- Docker / Docker Compose running locally.

### SSOReady Setup

1. **Create an account / environment**
	- Register / login at `https://app.ssoready.com/`.
	- Create an environment (e.g., "Dev"). All keys you create live inside an environment.
2. **Create your Organization**
	- In the SSOReady portal, create an Organization.
	- Set or note its `organization_external_id` (e.g., `acme`).
	- You'll pass this value on the authorization request so SSOReady knows *which* SAML connection to use.
3. **Create a "SAML OAuth Client"**
	- Go to "API Keys", then "Create SAML OAuth Client".
	- Copy these values:
		- **Client ID**: looks like `saml_oauth_client_...`
		- **Client Secret**: looks like `ssoready_oauth_client_secret_...`
		- These are your OAuth **client credentials** (not the org id).
4. **Add Redirect URL**
	- You can find this on the "Overview" tab.
	- Add `http://localhost:4180/oauth2/callback` for local testing.
	- You must add it to the **OAuth Redirect URI** field specifically, as we're using SAML-over-OAuth.
	- The redirect URL must match what you have set in OAuth2-Proxy **exactly** (scheme, host, port, path).

### OAuth2-Proxy Setup

[OAuth2-Proxy](https://github.com/oauth2-proxy/oauth2-proxy) needs to be configured specifically for SSOReady.  We cannot use OIDC discovery mode, because we need to set custom URLs for all the endpoints.  Luckily, OAuth2-Proxy allows us to customize everything, including skipping discovery and specifying all the OAuth URLs manually.  Here is a list of all the [OAuth2-Proxy Config Options](https://oauth2-proxy.github.io/oauth2-proxy/configuration/overview/#config-options) we need to set:

| Config Property | Type | Description |
|-----------------|------|-------------|
| `provider` | String | Which OIDC provider to use. Set this to `oidc` for generic, which is what we want. |
| `client_id` | String | Your SSOReady OAuth Client ID, which you get from the "SAML OAuth Client" page.  Looks like: `saml_oauth_client_********`. |
| `client_secret` | String | Your SSOReady OAuth Client Secret, which you get from the "SAML OAuth Client" page.  Looks like: `ssoready_oauth_client_secret_********`. |
| `skip_oidc_discovery` | Boolean | Skips the normal OIDC discovery process, as we are specifying all the individual URLs.  Set to `true`. |
| `login_url` | URL | Custom Login URL for SSOReady, with Organization ID in tow.  Set to: `https://auth.ssoready.com/v1/oauth/authorize?organization_external_id=_ORG_`.  See below for details. |
| `redeem_url` | URL | The token redemption endpoint.  Set to: `https://auth.ssoready.com/v1/oauth/token`.  This is custom for SSOReady. |
| `oidc_jwks_url` | URL | The OIDC JWKS URI for token verification.  Set to: `https://auth.ssoready.com/v1/oauth/jwks`.  This is required for SSOReady SAML. |
| `oidc_issuer_url` | URL | The OpenID Connect issuer URL.  For SSOReady this should be `https://auth.ssoready.com/v1/oauth`. |
| `redirect_url` | URL | The OAuth Redirect URL, which needs to match what we set in the SSOReady portal: `http://localhost:4180/oauth2/callback`. |
| `scope` | String | OAuth scope specification.  This list works for SSOReady: `openid profile email`. |
| `oidc_email_claim` | String | Which OIDC claim contains the user's email.  For most SAML IdPs this should be set to `sub`. |
| `email_domains` | String | Lock this down for live production, i.e. limit it to your email domain only, but for testing it can be set to `*`. |
| `pass_user_headers` | Boolean | Pass along the "trusted headers" that xyOps uses to log the user in.  Set to `true`. |
| `set_authorization_header` | Boolean | Sets an Authorization Bearer **response** header. Use `true` for the Nginx `auth_request` setup; leave disabled for direct proxying. This does not preserve client API-key headers. Follow the [OAuth2-Proxy](#oauth2-proxy) header and MCP skip-route settings for direct proxying. |
| `skip_provider_button` | Boolean | Skip the OAuth2-Proxy splash screen, and instead log the user in immediately.  Set to `true`. |
| `cookie_secret` | Base64 | Generate your own [base64-encoded cookie secret](https://oauth2-proxy.github.io/oauth2-proxy/configuration/overview/#generating-a-cookie-secret) for this. |
| `http_address` | IP:Port | Network and port for OAuth2-Proxy to listen on.  Set to: `0.0.0.0:4180`. |
| `upstreams` | URL | Where to pass the requests after authentication.  For testing, we'll use the [echo-server](https://hub.docker.com/r/ealen/echo-server) echoing web server, so set this to: `http://echo-server:80`. |

Note that all of these configuration properties can be specified as environment variables, by converting them to upper-case and adding a `OAUTH2_PROXY_` prefix, e.g. `OAUTH2_PROXY_PROVIDER`.  We'll be doing this below in our Docker Compose setup.

**Why we disable discovery**: OAuth2-Proxy doesn't let us add arbitrary login URL parameters, but we need to include `?organization_external_id=_YOUR_ORG_ID_` for SSOReady. So we are disabling discovery and setting endpoints explicitly, with our Org ID param passed in `login_url`.  Specifically, this is your SSOReady *external* Organization ID, which you get to type in when first creating the org.  Example: `acme`.

**Why we map the email claim:** OAuth2-Proxy needs an email to create a session. If your ID token's email lives in `sub` (common with SAML providers), set `oidc_email_claim=sub` as shown.  However, this may differ for your SAML identity provider.  The default value of this setting in OAuth2-Proxy is `email`, so make sure to test that if `sub` doesn't work for you.

See [Local Test with Echo Server](#local-test-with-echo-server) above to run a local test of OAuth2-Proxy using the [echo-server](https://hub.docker.com/r/ealen/echo-server) echoing web server, to test everything before you integrate xyOps.

Once everything is working, see the [Configuration](#configuration) section above to configure xyOps for SSO.

## Active Directory

If your company does not have an OIDC or SAML provider, but does have an [LDAP](https://en.wikipedia.org/wiki/Lightweight_Directory_Access_Protocol) or [Active Directory](https://en.wikipedia.org/wiki/Active_Directory) server, you can use [Authelia](https://www.authelia.com/) instead of OAuth2-Proxy.  Authelia works in the same way as OAuth2-Proxy, but supports LDAP or AD as an upstream user authentication provider.  It is also free and open source, and can forward trusted headers to xyOps.  See the following guides for assistance in setting this up:

- [Authelia LDAP Setup](https://www.authelia.com/configuration/first-factor/ldap/)
- [Authelia Active Directory Setup](https://www.authelia.com/integration/ldap/activedirectory/)
- [Authelia SSO Trusted Headers](https://www.authelia.com/integration/trusted-header-sso/introduction/)

The xyOps [Header Map](#header-map) should be set as follows:

```json
"header_map": {
	"username": "remote-user",
	"full_name": "remote-name",
	"email": "remote-email",
	"groups": "remote-groups"
}
```

Authelia can also be [integrated with Nginx](https://www.authelia.com/integration/proxies/nginx/) for TLS termination.

## Tailscale

See our dedicated [Tailscale Guide](tailscale.md) to set up xyOps with Tailscale.

## Custom Command

The SSO subsystem can optionally launch a custom shell command to filter and transform incoming requests.  The idea is that command can read the request and construct proper headers to initiate the SSO flow.  The new headers emitted by the command are injected back into the request as it is sent through SSO login.  This is for complex integrations where a simple [header map](#header-map) will not suffice, and additional logic needs to take place.  The command itself should be placed into the [SSO configuration](#configuration) object as a property named `command`.  Example:

```json
"command": "npx -y @pixlcore/xyplug-sso-aws-alb@1.0.0"
```

This example uses the [xyOps AWS ALB SSO Plugin](https://github.com/pixlcore/xyplug-sso-aws-alb).

As with other xyOps Plugin types, communication with the command follows the [xyOps Wire Protocol](xywp.md).  Request metadata is sent to the command process via JSON over STDIN, and the process is expected to emit JSON over STDOUT.  See below for details.

### Command Input

When the SSO custom command is invoked, it is passed a JSON document on STDIN (compressed to a single line).  This should contain everything needed to validate the request and construct the proper headers for SSO login.  The following top-level properties will be present in the object:

| Property Name | Type | Description |
|---------------|------|-------------|
| `xy` | Number | Indicates the [xyOps Wire Protocol](xywp.md) version.  Will be set to `1`. |
| `type` | String | Indicates the type of action, which will be set to `sso`. |
| `config` | Object | The complete [SSO Configuration](#configuration) object is included for the command to use. |
| `base_app_url` | String | The [base_app_url](config.md#base_app_url) from the current xyOps configuration. |
| `method` | String | The request method, which should always be `GET`. |
| `url` | String | The request URI path, which should always be `/`. |
| `headers` | Object | The request headers object (all header names are lower-cased). |
| `cookies` | Object | Any cookies found in the `Cookie` header are parsed and placed into this object. |
| `query` | Object | The URL's query string, parsed into an object. |
| `id` | String | An internal ID for the request, used for logging. |
| `ip` | String | The "public" IP address of the request (best effort guess).  See [args.ip](https://github.com/jhuckaby/pixl-server-web#argsip). |
| `ips` | Array | All the IPs of the request, including forwarded proxy IPs.  See [args.ips](https://github.com/jhuckaby/pixl-server-web#argsips). |

Here is an example JSON document sent to the SSO command's STDIN (pretty-printed for display purposes):

```json
{
	"xy": 1,
	"type": "sso",
	"config": {
		/* Entire sso.json config contents here */
	},
	"base_app_url": "https://local.xyops.io:5523",
	"method": "GET",
	"url": "/",
	"headers": {
		"host": "local.xyops.io:5523",
		"connection": "keep-alive",
		"sec-ch-ua": "\"Chromium\";v=\"146\", \"Not-A.Brand\";v=\"24\", \"Google Chrome\";v=\"146\"",
		"sec-ch-ua-mobile": "?0",
		"sec-ch-ua-platform": "\"macOS\"",
		"upgrade-insecure-requests": "1",
		"user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36",
		"accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
		"sec-fetch-site": "none",
		"sec-fetch-mode": "navigate",
		"sec-fetch-user": "?1",
		"sec-fetch-dest": "document",
		"accept-encoding": "gzip, deflate, br, zstd",
		"accept-language": "en-US,en;q=0.9",
		"x-amzn-oidc-identity": "jhuckaby",
		"x-amzn-oidc-data": "BfAmkJ8BxEIeI4NVu4qpZn6usqkx8J5WKZvSikTS87ImJDhacUsV3wCPmS5RC58n8JDTwrx-90ns_FefwQRCQM",
		"ssl": 1,
		"https": 1
	},
	"cookies": {},
	"query": {},
	"id": "r2",
	"ip": "127.0.0.1",
	"ips": [
		"127.0.0.1"
	]
}
```

### Command Output

After your custom command validates and processes the request, it needs to send output back to xyOps.  This is done by way of a JSON document printed to STDOUT.  It should be compressed onto one line, and contain the following top-level properties:

| Property Name | Type | Description |
|---------------|------|-------------|
| `xy` | Number | Indicates the [xyOps Wire Protocol](xywp.md) version.  This must be set to `1`. |
| `code` | Number | Zero (`0`) indicates success, any other value is an error. |
| `description` | String | Optional error message, will be displayed to the user if `code` is non-zero. |
| `headers` | Object | New headers to inject into the request for SSO login. |
| `redirect` | Boolean | Optionally redirect the user to a URL (should also include `headers.location`). |

Here is an example output (pretty-printed for display purposes):

```json
{
	"xy": 1,
	"code": 0,
	"headers": {
		"x-forwarded-user": "jhuckaby",
		"x-forwarded-name": "Joseph Huckaby",
		"x-forwarded-email": "jhuckaby@example.com",
		"x-forwarded-groups": "pixlcore:owners"
	}
}
```

The idea here is that the command validates and parses the request, using whatever bits of information are required.  In the above example it's these two headers which contain the encoded user information:

```
"x-amzn-oidc-identity": "jhuckaby",
"x-amzn-oidc-data": "BfAmkJ8BxEIeI4NVu4qpZn6usqkx8J5WKZvSikTS87ImJDhacUsV3wCPmS5RC58n8JDTwrx-90ns_FefwQRCQM",
```

After decoding the data, the command then produces properly-formatted trusted headers (which match the [Header Map](#header-map)) to initiate the SSO login process:

```
"x-forwarded-user": "jhuckaby",
"x-forwarded-name": "Joseph Huckaby",
"x-forwarded-email": "jhuckaby@example.com",
"x-forwarded-groups": "pixlcore:owners"
```

If something goes wrong and the request cannot be validated, your command should send back a non-zero `code` along with a `description` which will be logged and displayed to the user.  Example:

```json
{
	"xy": 1,
	"code": 1,
	"description": "Failed to validate request: Missing x-amzn-oidc-identity header"
}
```

If you need to redirect the user to a custom URL, set `redirect` and include a `location` header.  Example:

```json
{
	"xy": 1,
	"code": 0,
	"redirect": true,
	"headers": {
		"location": "https://custom/url/here"
	}
}
```

### Command Debugging

To debug custom commands, set your [debug_level](config.md#debug_level) to `9`, and watch the `logs/SSO.log` log.  It will contain the full command request and response, including raw STDOUT and STDERR.

## Live Production

In a production environment, it is crucial to ensure the security and reliability of the SSO implementation. Here is a checklist:

1. **Use HTTPS Everywhere**: Always use HTTPS to encrypt the communication between the client and the server, as well as between the server and the identity provider.
2. **Monitor and Audit**: Continuously monitor and audit the SSO implementation for any suspicious activity or potential security breaches.
3. **Keep Software Updated**: Regularly update xyOps, including authentication libraries and frameworks, to ensure that any security vulnerabilities are patched.
4. **Protect Secrets**: Keep client secrets, state secrets, cookie secrets, and SSO debug logs private.
5. **Whitelist Trusted IPs**: For proxy-based setups, use an IP whitelist to restrict where trusted headers can come from (see below).
6. **Secure-Only Cookies**: For OAuth2-Proxy, remember to set `OAUTH2_PROXY_COOKIE_SECURE` to `true` for live production.
7. **Restrict Email Domains**: For OAuth2-Proxy, set `OAUTH2_PROXY_EMAIL_DOMAINS` to restrict your login email domain list.
8. **xyOps Base App URL**: Remember to set the [base_app_url](config.md#base_app_url) configuration property for your live production setup.
9. **Use Multiple Availability Zones**: For running multiple xyOps conductor servers, ideally put them in separate AZs.

### IP Whitelist

For proxy-based SSO, it's important to configure xyOps so that it **only** accepts trusted headers from your auth proxy server, and *nowhere else*.  To do this, add an IP `whitelist` property in your xyOps SSO configuration.  This should be an array of IPv4 and/or IPv6 addresses or ranges, including single IPs, partial IPs, and/or [CIDR blocks](https://en.wikipedia.org/wiki/Classless_Inter-Domain_Routing).

For command-based SSO such as the [xyOps OIDC Plugin](#xyops-oidc-plugin), there is no separate trusted proxy IP, so `whitelist` is usually set to `false`.

Our sample [sso.json](https://github.com/pixlcore/xyops/sample_conf/sso.json) file comes with a default whitelist consisting of all the [IPv4](https://en.wikipedia.org/wiki/Private_network#Private_IPv4_addresses) and [IPv6](https://en.wikipedia.org/wiki/Private_network#Private_IPv6_addresses) private address ranges, including the [localhost loopback](https://en.wikipedia.org/wiki/Localhost#Loopback) addresses (both IPv4 and IPv6 versions), and [link-local addresses](https://en.wikipedia.org/wiki/Link-local_address) (both IPv4 and IPv6 versions).  It uses the following set of [CIDR blocks](https://en.wikipedia.org/wiki/Classless_Inter-Domain_Routing):

```json
"whitelist": ["127.0.0.1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "::1/128", "fd00::/8", "169.254.0.0/16", "fe80::/10"]
```

This should work for most cases, but you can lock it down even further, to **only** accept trusted headers from your specific auth proxy server.  For example, if you are running xyOps and the auth proxy on the same server, you can lock it all the way down to only accept trusted headers from localhost:

```json
"whitelist": ["127.0.0.1", "::1/128"]
```
