# Privileges

## Overview

xyOps uses a simple, flexible privilege system to control access to features. Privileges can be assigned directly to Users and API Keys, and Roles can bundle sets of privileges that are then attached to Users and API Keys. The effective permission set is the union of all directly assigned privileges plus those granted by any roles. The special `admin` privilege grants full access to all features. Removal of all privileges effectively creates a "read-only" user.

Note: Some operations also enforce resource-level access (e.g., category, group, or target restrictions). Having a privilege is necessary, but certain actions may additionally require access to the specific resource.

## Special

### admin
Full administrator access; implies all privileges and bypasses normal restrictions.

## Alerts

Managing alert definitions, including testing, requires an account without category or group restrictions in addition to the privileges below. This also applies to changing alert-invocation ticket associations (`edit_tickets`) and deleting invocations (`delete_alerts`). Restrictions include those inherited from Roles; administrators bypass them. See [Alerts](alerts.md#privileges) for read-access details.

### create_alerts
Create new alert definitions that evaluate monitor data and trigger actions.

### edit_alerts
Edit existing alert definitions, including expressions, messages, and settings.

### delete_alerts
Delete alert definitions and remove their associated configuration.

## Buckets

### create_buckets
Create new data storage buckets for artifacts or structured data.

### edit_buckets
Edit existing buckets, including metadata, data payload, and file lists. This includes deleting individual files and emptying bucket contents; deleting the bucket itself requires `delete_buckets`.

Also required to create, edit, or run events and workflows containing [Store Bucket](actions.md#store-bucket) actions, including inherited actions and nested workflows, and to resume or skip delays on these jobs. Category action updates containing Store Bucket require this privilege too. These checks apply even when the event was configured by an administrator or the account has no category or group restrictions.

### delete_buckets
Delete buckets, including all associated data and files.

## Categories

Limited accounts retain category management within their permitted scope. Category defaults must pass the [action-target access checks](actions.md#access-to-action-targets), including on partial and bulk updates.

### create_categories
Create new event categories that define defaults and organization.

### edit_categories
Edit existing categories and their defaults (limits, actions, colors, etc.).

### delete_categories
Delete categories from the system (subject to normal references and usage).

## Channels

Creating, editing, or deleting channels requires an account without category or group restrictions in addition to the privileges below. Restrictions include those inherited from Roles; administrators bypass them. Listing and reading channels remain available with a valid session or API Key.

Creating or editing channels controls shared notification destinations and actions. Changes can redirect job or alert information to other recipients, so grant these privileges only to users you trust to manage those destinations.

### create_channels
Create outbound notification channels (e.g., email, web hook destinations).

### edit_channels
Edit existing notification channels and their delivery settings.

### delete_channels
Delete notification channels from the system.

## Events

Creating or editing events and workflows also enforces [action-target access checks](actions.md#access-to-action-targets), including inherited category actions and events launched through channels.

Event write access controls what runs automatically on the permitted targets. If a plugin exposes an unlocked script or command parameter, event authors can supply arbitrary code through that parameter without plugin write access. Keep code-execution parameters administrator locked unless you intend to grant this capability. See also the [Jobs](#jobs) note below.

### create_events
Create new events and workflows, including schedules, targets, and plugin settings.

### edit_events
Edit existing events and workflows, including schedules, limits, actions, and parameters.

### delete_events
Delete events and workflows (optionally including associated jobs where applicable).

## Groups

Group write access affects both job targeting and access control. Creating or editing hostname matching rules can change which servers belong to a group, which jobs run on them, and which group-restricted accounts can access them. Grant these privileges with care to users you trust to manage server membership.

### create_groups
Create new server groups for organizing and targeting servers.

### edit_groups
Edit existing server groups, including titles, rules, and alert settings.

### delete_groups
Delete server groups from the system.

## Jobs

Job privileges act on the permitted categories and targets, but `run_jobs` and `update_jobs` also allow changes to unlocked plugin parameters. If these parameters accept scripts or commands, the user can supply arbitrary code for execution by the plugin. Administrator-locked parameters remain protected for non-admin users and API Keys. See the [Shell Plugin](plugins.md#shell-plugin) for an example.

### run_jobs
Run events on demand and upload pre-run input files for jobs.

### abort_jobs
Abort running jobs.

### update_jobs
Update running jobs.

### delete_jobs
Delete jobs and their associated files or logs (where applicable).

### tag_jobs
Add or update tags on completed jobs.

## Monitors

Managing monitor definitions, including testing, requires an account without group restrictions in addition to the privileges below. Restrictions include those inherited from Roles; administrators bypass them. Changes affect shared monitoring data and can alter the values used by alerts and job server selection.

### create_monitors
Create new monitors that collect and process server or application metrics.

### edit_monitors
Edit existing monitors, including expressions, matching rules, and settings.

### delete_monitors
Delete monitors from the system.

## Plugins

Plugin write access is an **admin-level privilege**. In particular, the ability to create or edit plugins allows a user to define commands and scripts that execute arbitrary code by design. These are very powerful privileges, so please grant them with special care and only to users you fully trust to administer the system.

### create_plugins
Create new plugins (event, monitor, action, or scheduler types).

### edit_plugins
Edit existing plugin definitions and their configuration.

### delete_plugins
Delete plugins from the system.

## Tags

### create_tags
Create system tags for organizing events, jobs, and related data.

### edit_tags
Edit existing tags.

### delete_tags
Delete tags from the system.

## Tickets

### create_tickets
Create new tickets for tracking tasks, reviews, or follow-ups.

### edit_tickets
Edit existing tickets, including subject, details, assignees, and status.

### delete_tickets
Delete tickets from the system.

## Web Hooks

Creating or editing web hooks controls HTTP requests sent by the conductor, including destinations, methods, headers, and bodies. This can reach internal services accessible to the conductor and send job or alert data to external destinations. Editing also permits testing requests and using secrets assigned to the web hook, so grant this access only to users you trust with those services and credentials.

### create_web_hooks
Create new web hooks for outgoing notifications and integrations.

### edit_web_hooks
Edit existing web hooks and their request details.

The standard default user privileges do not include `edit_web_hooks`. A full administrator must grant it directly or through a Role. Treat it as an admin-level privilege: a user with access can change a saved hook's destination or body, test the hook, and send its assigned secrets to a destination they control. This does not require permission to decrypt secrets directly.

### delete_web_hooks
Delete web hooks from the system.

## Servers

### add_servers
Add new servers on-demand in the UI, and also allow access to the API to dynamically register ephemeral servers.

This is an infrastructure trust privilege: it allows new servers to join the system and receive jobs. API Keys with this privilege and no category or group restrictions can also submit satellite/runner job-completion reports and upload job files. Grant it with care, and protect enrollment tokens and keys as infrastructure credentials.

### update_servers
Update server metadata, such as the title (label), icon, groups, and user data.

Changing a server's groups affects both job targeting and which group-restricted accounts can access it. This privilege also allows enabling or disabling servers for job execution, so it grants operational control beyond descriptive metadata.

### create_snapshots
Create on-demand server snapshots and set/cancel watches that take periodic snapshots.

### delete_snapshots
Delete server or group snapshots from the system.

## Misc

### send_emails
Send custom emails using the [send_email](api.md#send_email) API.

### bulk_export
Allow bulk data exports using the [admin_export_data](api.md#admin_export_data) API.

Treat this as **admin-level read access** to stored data. Exports are not filtered by the account's category or group restrictions and can include user records with password hashes, API Key hashes, encrypted secret data, job logs, and files. Grant this privilege only to trusted backup or administrative users and API Keys, and protect the resulting archives accordingly.

### update_state
Toggle scheduler, update event cursors and stats, and update the sync metadata.

This privilege changes global system state without category or group filtering. It can stop or start scheduling for the entire system, and changing event cursors can cause catch-up runs to be skipped or repeated. Reserve it for users and API Keys you trust to manage system-wide scheduling and state.

### revoke_user_sessions
Log out all xyOps sessions for a specified user and deauthorize their connected sockets using the [admin_logout_all](api.md#admin_logout_all) API. This allows identity-management integrations to invalidate sessions after external group membership changes without full administrator access. See [SSO session behavior and revoking access](sso.md#session-behavior-and-revoking-access).

This privilege applies to any user, including administrators, regardless of category or group restrictions. It does not grant user-editing access or access to the administrator screens. It is not included in the default user privileges; grant it explicitly to trusted Users, API Keys, or Roles.

### see_all_users
For category or group restricted users, allow them to see all users in the system.
