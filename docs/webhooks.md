# Web Hooks

## Overview

Web hooks in xyOps are outbound HTTP requests that fire in response to job and alert activity. They integrate xyOps with external systems such as Slack, Discord, Pushover, incident and chat systems, or any custom HTTP endpoint you control.

- **Fully customizable request**: URL, method, headers, and body are user-defined and support templating (macros).
- **Action-driven**: Jobs and alerts trigger hooks based on conditions (start, outcomes, tags, suspensions, limits, alert fired/cleared, etc.).
- **Observable**: Each execution records success/failure, timing, request/response, and a performance breakdown.


## When Hooks Fire

Attach a "Web Hook" action to jobs (events/workflows) or alerts. Hooks can fire on:

- **Job start**: `start` (before remote launch).
- **Job completion**: `complete`, or specific outcomes `success`, `error`, `warning`, `critical`, `abort`.
- **Job tag**: `tag:TAGID` (on completion and tag present).
- **Job suspensions**: when a job is suspended for human intervention.
- **Job resource limits**: when limits are exceeded (max memory / max cpu / max elapsed / max output).
- **Alerts**: `alert_new` when an alert is created, and `alert_cleared` when it clears.

Notes:

- Actions are deduplicated by type + target (e.g., same hook ID) across event/category/universal sources.
- For jobs, completion actions only fire if the job was not retried.


## Defining a Web Hook

A web hook definition is reusable and referenced by actions. Core properties (see full schema in [WebHook](docs/data.md#webhook)):

- `id`: Unique alphanumeric ID (auto-generated).
- `title`: Display title.
- `enabled`: Enable/disable without deleting.
- `icon`: Optional [Material Design Icons](https://pictogrammers.com/library/mdi/) id for display.
- `url`: Fully-qualified `http://` or `https://` endpoint. Templating supported; placeholders are URL-encoded automatically.
- `method`: HTTP verb (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`).
- `headers`: Array of `{ name, value }`. Values support templating.
- `body`: Optional request body as a string. Templating supported. Sent for non-GET/HEAD when non-empty.
- `timeout`: Seconds to wait for first byte and idle socket (TTFB + idle).
- `retries`: Number of automatic retries on transport errors.
- `follow`: Auto-follow redirects (numeric cap internally; off when false).
- `ssl_cert_bypass`: If true, disables TLS verification (`rejectUnauthorized: false`).
- `max_per_day`: Daily cap on executions for anti-flooding (0 = unlimited).
- `notes`: Free-form notes.

Create, update, list, delete and test are available via the UI and the [Web Hooks API](docs/api.md#web-hooks).


## Request Templating

Web hook `url`, `headers[].value`, and `body` support templating using `{{ ... }}` expressions evaluated in [xyOps Expression Format](xyexp.md) with access to the current job/alert context. Examples:

```
POST https://hooks.example.com/ingest/{{event.id}}?server={{nice_hostname}}
Authorization: Bearer {{ secrets.API_TOKEN }}
Content-Type: application/json

{
  "message": "{{text}}",
  "job": { "id": {{job.id}}, "event": "{{event.title}}", "code": {{job.code}} },
  "server": "{{nice_server}}",
  "links": {{ stringify(links) }}
}
```

Key behavior:

- URL placeholders are URL-encoded automatically.
- Secrets are available as `{{ secrets.VAR_NAME }}` when the secret is assigned to the hook (see "Secrets" below).
- Helpers include `float()`, `integer()`, `bytes()`, `number()`, `pct()`, `encode()`, `stringify()`, `count()`, `min()`, `max()`, `round()`, `ceil()`, `floor()`, `clamp()`. See [xyOps Expression Format](xyexp.md) for the full helper list.
- To use a job parameter, including a user field value from the event, use `{{ job.params.PARAM_NAME }}`.
- To use a workflow launch parameter from a child job in a workflow, use `{{ job.workflow.params.PARAM_NAME }}`.
- To use the output data from a job, use `{{ job.data.PROP_NAME }}`.
- Job context: [JobHookData](data.md#jobhookdata) including `text`, `event`, `job`, `server`, `display` (CPU/mem summaries), `links`, etc.
- Alert context: [AlertHookData](data.md#alerthookdata) including `text`, `def`, `alert`, `server`, `links`, and other niceties.

Tip: Prefer JSON for bodies where possible; for form-encoded APIs, set `Content-Type: application/x-www-form-urlencoded` and compose the body accordingly.


### Job and Workflow Parameters

When a web hook fires for a job, its macros are evaluated against [JobHookData](data.md#jobhookdata).  The full job object is available as `job`, so event parameters and user fields can be read from `job.params`.

For example, if your event has user fields named `TARGET` and `REGION`, you can use them in the hook URL, headers, body, or the action's "Custom Text" field:

```
{{ job.params.TARGET }}
{{ job.params.REGION }}
```

A JSON body might look like this:

```json
{
	"message": "User selected {{ job.params.TARGET }}",
	"target": "{{ job.params.TARGET }}",
	"region": "{{ job.params.REGION }}",
	"job_id": "{{ job.id }}"
}
```

For jobs launched inside a workflow, there are two different parameter scopes:

- `job.params`: Parameters on the current job or event node.
- `job.workflow.params`: Parameters supplied when the outer workflow was launched.

For example, if the workflow launch form has a `TARGET` field, and a child event also has its own `TARGET` field, you can address them separately:

```
Current job target: {{ job.params.TARGET }}
Workflow target: {{ job.workflow.params.TARGET }}
```

This is different from shell plugin environment variables, where workflow parameters are exposed with a `workflow_` prefix such as `${workflow_TARGET}`.  In web hook templates, use object paths instead: `{{ job.workflow.params.TARGET }}`.


## Secrets

Web hooks can use encrypted secrets via templating:

- Syntax: `{{ secrets.VAR_NAME }}` anywhere in `url`, `headers`, or `body`.
- Assignment: Administrators must grant a secret to the hook in the secret editor. Without assignment, `secrets.*` resolves empty.
- Access: Standard default users cannot edit web hooks. A full administrator must grant [edit_web_hooks](privileges.md#edit_web_hooks), directly or through a Role. Anyone with this privilege can redirect a saved hook's requests and send assigned secrets to a destination they control.
- Security: Avoid placing secrets in the URL (they may end up in logs at the destination and xyOps records the composed request). Prefer headers or body.

See [Secrets](secrets.md) for model, assignment and auditing details.


### HTTPS Certificates

You can assign a secret to a saved web hook to configure its HTTPS connection. Add any of these variable names to the secret. Their values are passed to Node.js through the request library for that hook only, without placing them in the URL, headers, or body.

| Secret variable | Value | Purpose |
| --- | --- | --- |
| `XY_TLS_CA` | One or more PEM CA certificates | Trust a private CA or self-signed server certificate. |
| `XY_TLS_CERT` | PEM client certificate and any intermediate certificates | Present a client certificate when the server requests one. Use with `XY_TLS_KEY`. |
| `XY_TLS_KEY` | Matching PEM private key | Prove the client's identity. Use with `XY_TLS_CERT`. |
| `XY_TLS_PFX` | Base64-encoded PFX/PKCS#12 bundle | Alternative to `XY_TLS_CERT` and `XY_TLS_KEY` for a client certificate and key. |
| `XY_TLS_PASSPHRASE` | Passphrase | Decrypt an encrypted private key or PFX bundle. |

Store the PEM text itself in the secret value, including its `BEGIN` and `END` lines and line breaks. For `XY_TLS_CA`, you can concatenate multiple PEM certificates in one value. Store the Base64 text of the binary bundle in `XY_TLS_PFX`. These values are certificate contents, not filesystem paths.

`XY_TLS_CA` lets a hook verify a server that uses a private CA while leaving certificate validation enabled. Node.js **replaces** its default trusted CA list when this option is set. If the same hook also calls public HTTPS destinations through redirects, include the necessary public CA certificates in the value, or turn off redirects. To add a CA to Node.js's default list for the whole xyOps process instead, set [`NODE_EXTRA_CA_CERTS`](https://nodejs.org/api/cli.html#node_extra_ca_certsfile) to a PEM file before starting the conductor. Setting that environment variable after startup has no effect.

If the hook's "SSL Cert Bypass" option is enabled, server certificate validation remains disabled even when `XY_TLS_CA` is set. Turn the bypass off to verify the server against the supplied CA. If the hook presents a client certificate, consider turning off "Follow Redirects" so that the client identity is not also offered to a redirected HTTPS destination.


## Default Text Templates

When a hook is used by an action, xyOps generates a context-aware `{{text}}` value from configurable templates ([hook_text_templates](config.md#hook_text_templates)). You can append your own text in the action's "Custom Text" field.

Default templates include:

```json
{
  "job_start": "Job started on {{nice_server}}: {{event.title}}: {{links.job_details}}",
  "job_success": "Job completed successfully on {{nice_server}}: {{event.title}}: {{links.job_details}}",
  "job_error": "Job failed on {{nice_server}}: {{event.title}}: Error ({{job.code}}): {{job.description}}: {{links.job_details}}",
  "job_progress": "Job is in progress on {{nice_server}} ({{event.title}}): {{links.job_details}}",
  "job_suspended": "Job is suspended and requires human intervention: {{event.title}}: {{links.job_details}}&resume=1",
  "job_limited": "{{action.msg}}: {{links.job_details}}",
  "alert_new": "Alert: {{nice_server}}: {{def.title}}: {{alert.message}}: {{links.alert_url}}",
  "alert_cleared": "Alert Cleared: {{nice_server}}: {{def.title}}"
}
```

These provide broad compatibility with common services (Slack uses `text`; Discord maps `content`; Pushover uses `message`). You can also map `content`/`message` in your body to the same value as `text` if needed.


## Execution and Observability

Every web hook execution records rich diagnostics and surfaces them in the UI (job Activity or alert action log):

- **Status**: Success with HTTP status line or an error code.
- **Timing**: Total elapsed and a performance breakdown of network lifecycle phases (dns, connect, send, wait, receive, compress, decompress).
- **Request**: Final method, URL (with templates expanded and URL-encoded), headers, and body.
- **Response**: Raw headers and body returned by the endpoint.

These details are also returned by the test API for ad-hoc verification.


## Tips and Examples

These recipes show common integrations. Replace IDs and secrets with your own.

### Slack Incoming Webhook

- Create a Slack Incoming Webhook URL.
- Hook settings:
  - method: `POST`
  - url: `https://hooks.slack.com/services/XXX/YYY/ZZZ`
  - headers: `Content-Type: application/json`
  - body:

```json
{
  "text": "{{text}}"
}
```

If you use Slack's newer Bot Token + chat.postMessage, set `Authorization: Bearer {{ secrets.SLACK_TOKEN }}` and include `channel` in the body.

### Discord Webhook

- Hook settings:
  - method: `POST`
  - url: `https://discord.com/api/webhooks/ID/TOKEN`
  - headers: `Content-Type: application/json`
  - body:

```json
{
  "content": "{{text}}"
}
```

### Pushover

- Create a Pushover application and collect `PUSHOVER_API_KEY` and `PUSHOVER_APP_KEY`.
- Use `encode` macro function to URI-encode the values for x-www-form-urlencoded.
- Hook settings:
  - method: `POST`
  - url: `https://api.pushover.net/1/messages.json`
  - headers: `Content-Type: application/x-www-form-urlencoded`
  - body:

```
token={{ encode(secrets.PUSHOVER_APP_KEY) }}&user={{ encode(secrets.PUSHOVER_API_KEY) }}&message={{ encode(text) }}
```

### ntfy.sh

- Choose a private topic name. On `ntfy.sh`, topic names are public and guessable topic names may be discovered by others.
- Optional but recommended for protected topics: create an access token and store it as a secret like `NTFY_TOKEN`.
- Hook settings:
  - method: `POST`
  - url: `https://ntfy.sh/YOUR_TOPIC`
  - headers: 
  	- `Content-Type: text/plain; charset=utf-8`, 
	- `Title: xyOps: {{event.title}}`, 
	- `Priority: high`, 
	- `Tags: warning`, 
	- `Authorization: Bearer {{ secrets.NTFY_TOKEN }}`
  - body:

```
{{text}}
```

If your topic allows anonymous writes, omit the `Authorization` header. For self-hosted ntfy, replace `https://ntfy.sh` with your server URL.

### Generic Bearer API

- Hook settings:
  - method: `POST`
  - url: `https://api.example.com/v1/event`
  - headers: `Authorization: Bearer {{ secrets.API_TOKEN }}`, `Content-Type: application/json`
  - body:

```json
{
  "source": "xyops",
  "summary": "{{text}}",
  "job": { "id": "{{job.id}}", "event": "{{event.title}}", "code": "{{job.code}}" },
  "server": "{{nice_server}}"
}
```


## Troubleshooting

- Hook not firing: Confirm the action condition matches and the hook is enabled. For jobs, ensure the run wasn't retried; completion actions skip retried runs.
- Daily cap: If `max_per_day` is set and reached, xyOps skips execution and records a failure (visible on job details page).
- Templating errors: Invalid `{{ ... }}` expressions in the body are rejected on save/update. For URL/headers/body, use the Test feature to validate expansions.
- TLS issues: For development endpoints with self-signed certificates, enable "SSL Cert Bypass". Prefer valid certificates in production.
- Secrets not expanding: Ensure the secret is assigned to the hook and variable names match. Avoid using secrets in the URL when possible.


## API Reference

Programmatic management and live testing:

- [get_web_hooks](api.md#get_web_hooks) -- list hooks
- [get_web_hook](api.md#get_web_hook) -- fetch one
- [create_web_hook](api.md#create_web_hook) -- create hook
- [update_web_hook](api.md#update_web_hook) -- update, shallow merge
- [delete_web_hook](api.md#delete_web_hook) -- delete hook
- [test_web_hook](api.md#test_web_hook) -- live test, returns markdown report

See [Web Hook APIs](api.md#web-hooks) for full request/response examples.


## See Also

- [Actions](actions.md)
- [WebHook Object](data.md#webhook)
- [Web Hook API](api.md#web-hooks)
- [Secrets](secrets.md)
- [hook_text_templates](config.md#hook_text_templates)
