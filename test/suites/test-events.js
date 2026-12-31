const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Tools = require('pixl-tools');
const API = require('../../lib/api.js');
const Util = require('../../lib/util.js');
const Scheduler = require('../../lib/schedule.js');
const Workflows = require('../../lib/workflow.js');
const Jobs = require('../../lib/job.js');
const Actions = require('../../lib/action.js');
const Alerts = require('../../lib/alert.js');
const server_ui = { ui: { server: require('../../internal/ui.json').server } };

// Representative reserved output and runtime fields, including the reported
// attachment/update payloads.  Nested values with these names remain ordinary data.
function getReservedEventJobData() {
	return {
		files: ['/private/example.txt'], update_event: { params: { script: 'injected' } }, delete_event: true,
		push: { actions: [] }, data: { injected: true }, table: { rows: [] }, html: { content: '<b>unsafe</b>' },
		text: { content: 'injected' }, markdown: { content: 'injected' }, sections: [{ id: 'injected', content: 'unsafe' }],
		state: 'complete', complete: true, final: true, code: 1, progress: 1, retry_count: 99,
		serverData: { injected: true }, activity: [], command: 'untrusted', env: { PATH: 'untrusted' },
		test: true, secrets: { injected: true }, log_file: '/private/example.txt'
	};
}

function getCustomEventData() {
	// Cronicle import leftovers and extension properties must survive saving.
	// These are not Job properties, so they stay out of Event-to-job copies.
	return {
		timezone: 'America/Los_Angeles', catch_up: 1, queue_max: 100, retries: 2, chain: 'legacy_event',
		custom_metadata: { files: ['ordinary metadata'], data: { update_event: 'ordinary metadata' } },
		future_event_property: 'extension value'
	};
}

// helper: sleep while waiting for an asynchronously launched job
async function sleep(ms) {
	await new Promise(res => setTimeout(res, ms));
}

// helper: poll active jobs until the specified job has completed
async function waitForJob(ctx, job_id, opts = {}) {
	const timeout = opts.timeout || 20000;
	const interval = opts.interval || 250;
	const start = performance.now();
	
	while (performance.now() - start < timeout) {
		let { data } = await ctx.request.json(ctx.api_url + '/app/get_active_jobs/v1', {});
		if (data.code !== 0) throw new Error('get_active_jobs failed');
		if (!data.rows.find(row => row.id === job_id)) return;
		await sleep(interval);
	}
	
	throw new Error('Timed out waiting for job to finish');
}

// Supply the server catalog to isolated API instances, as the engine does.
function createEventAPI() {
	var api = new API();
	api.getErrorMessage = Util.prototype.getErrorMessage;
	api.getJobMetaMessage = Util.prototype.getJobMetaMessage;
	api.smartSub = Util.prototype.smartSub;
	api.messageSub = Util.prototype.messageSub;
	return api;
}

// helper: exercise the real Magic Link handler without launching satellite jobs.
// Each fixture has its own saved defaults, parameter definitions and token.
function createMagicAPIFixture(type = 'event') {
	var api = createEventAPI();
	var token = 'magic-param-test-key';
	var jobs = [];
	var event = {
		id: 'magic_param_test', title: 'Magic Parameter Test', enabled: true, type: type,
		plugin: (type == 'workflow') ? '_workflow' : 'magic_test_plugin',
		params: { saved_only: 'saved default' },
		fields: [
			{ id: 'caller', type: 'text', value: 'default caller' },
			{ id: 'count', type: 'text', value: '1', required: true, regex: '^\\d+$' }
		],
		triggers: [{ id: 'magic_test_trigger', type: 'magic', enabled: true, token: Tools.digestHex(token + 'magic_param_test', 'sha256') }]
	};
	var plugin = {
		id: 'magic_test_plugin',
		params: [{ id: 'script', locked: true, required: true }, { id: 'annotate' }]
	};
	if (type == 'workflow') event.workflow = { nodes: [] };
	else Object.assign(event.params, { script: '#!/bin/bash\necho saved\n', annotate: false });
	
	api.events = [event];
	api.plugins = (type == 'workflow') ? [] : [plugin];
	api.config = {
		get: function() { return 'test-secret'; },
		getPath: function(path) { return Tools.getPath(server_ui, path); }
	};
	api.api = { logError: function() {} };
	api.requireMaster = function() { return true; };
	api.logAPI = function() {};
	api.stringValue = Util.prototype.stringValue;
	api.launchJob = function(job, callback) {
		jobs.push(job);
		callback(null, 'magic_test_job');
	};
	
	return {
		event, jobs,
		invoke(params = {}, query = {}, request = {}) {
			var response = null;
			api.api_magic({ params, query, request: { url: '/api/app/magic/v1/' + token, ...request } }, function(data) {
				response = data;
			});
			assert.ok(response, 'Magic Link handler responded');
			return response;
		}
	};
}

function createBackfillToolset() {
	return {
		id: 'mode', type: 'toolset', title: 'Mode', value: 'standard',
		data: { tools: [
			{ id: 'standard', title: 'Standard', fields: [] },
			{ id: 'backfill', title: 'Backfill', fields: [
				{ id: 'startdate', type: 'text', variant: 'date', title: 'Start Date', value: '' },
				{ id: 'enddate', type: 'text', variant: 'date', title: 'End Date', value: '' }
			] }
		] }
	};
}

// helper: exercise authenticated parameter handling without saving real events
// or starting jobs. Keep the real validators, access checks and parameter locks.
function createParamAPIFixture(type = 'event', admin = false) {
	var api = createEventAPI();
	var jobs = [];
	var writes = [];
	var user = {
		username: 'param_runner', active: true, categories: ['param_cat'], groups: ['param_group'],
		privileges: { admin, run_jobs: true, create_events: true, edit_events: true }
	};
	var event = {
		id: 'param_event', title: 'Parameter Test', enabled: true, type,
		category: 'param_cat', targets: (type == 'workflow') ? [] : ['param_group'], algo: 'random',
		plugin: (type == 'workflow') ? '_workflow' : 'param_plugin',
		params: { saved_only: 'trusted saved value', caller: 'saved caller' },
		fields: [{ id: 'caller', type: 'text', value: 'default caller' }, { id: 'count', type: 'text', value: '1', regex: '^\\d+$' }],
		triggers: [{ id: 'manual', type: 'manual', enabled: true }]
	};
	if (type == 'workflow') event.workflow = { nodes: [], connections: [] };
	else Object.assign(event.params, { script: 'trusted script', annotate: true });
	
	api.master = true;
	api.events = [event];
	api.plugins = [{ id: 'param_plugin', params: [{ id: 'script', locked: true, required: true, value: 'default script' }, { id: 'annotate' }] }];
	api.categories = [{ id: 'param_cat' }];
	api.roles = api.tags = [];
	api.api = { logError: function() {} };
	api.config = {
		get: function() { return 'test-secret'; },
		getPath: function(path) {
			if (path == 'ui.control_type_labels.text') return 'Text';
			if (path == 'ui.control_type_labels.toolset') return 'Toolset';
			if (path == 'ui.text_field_variants') return [{ id: 'date' }];
			return Tools.getPath(server_ui, path) ?? [];
		}
	};
	api.stringValue = Util.prototype.stringValue;
	api.formatDuration = Util.prototype.formatDuration;
	api.formatBytes = Util.prototype.formatBytes;
	api.loadSession = function(args, callback) { callback(null, { username: user.username }, user); };
	api.logAPI = api.logTransaction = api.putState = api.doUserBroadcastAllEvents = function() {};
	api.getClientInfo = function() { return {}; };
	api.launchJob = function(job, callback) { jobs.push(job); callback(null, 'param_job'); };
	api.storage = {
		listPush: function(key, data, callback) { writes.push(Tools.copyHash(data, true)); callback(); },
		listFindUpdate: function(key, criteria, data, callback) {
			var updated = Tools.mergeHashes(event, data);
			writes.push(Tools.copyHash(updated, true));
			callback(null, updated);
		}
	};
	
	return {
		api, event, jobs, writes, user,
		invoke(method, params = {}, query = {}) {
			var response = null;
			api['api_' + method]({ params, query, ips: ['127.0.0.1'], request: { method: 'POST', url: '/api/app/' + method + '/v1', headers: {} } }, function(data) { response = data; });
			assert.ok(response, method + ' handler responded');
			return response;
		}
	};
}

// helper: use the authenticated fixture for action authorization and workflow
// traversal.  Keep storage writes and job launches observable in each test.
function createActionAPIFixture(type = 'event') {
	var fixture = createParamAPIFixture(type);
	var api = fixture.api;
	fixture.user.privileges.update_jobs = true;
	api.config.getPath = function(path) {
		if (path == 'ui.control_type_labels.text') return 'Text';
		if (path == 'ui.menus.workflow_node_types') return ['event', 'job', 'action', 'note', 'trigger'].map(id => ({ id }));
		return Tools.getPath(server_ui, path) ?? [];
	};
	api.storage.concurrency = 2;
	api.activeJobs = { [fixture.event.id]: Tools.copyHash(fixture.event, true) };
	api.doPageRestrictedBroadcast = function() {};
	fixture.target = Tools.copyHash(fixture.event, true);
	Object.assign(fixture.target, { id: 'action_target', type: 'event', plugin: 'param_plugin', targets: ['param_group'] });
	delete fixture.target.workflow;
	api.events.push(fixture.target);
	return fixture;
}

function runEventAction(event_id = 'action_target', condition = 'complete', enabled = true) {
	return { type: 'run_event', event_id, condition, enabled };
}

function actionWorkflow(action) {
	return { nodes: [{ id: 'action_node', type: 'action', x: 100, y: 100, data: action }], connections: [] };
}

// helper: validate workflow node params in isolation, without starting a server
// or saving events.  Use the real validator and API error callback for each type.
function createWorkflowNodeValidationFixture(type, fields) {
	var api = createEventAPI();
	api.events = [{ id: 'node_event', fields: fields }];
	api.plugins = [{ id: 'node_plugin', params: fields }];
	api.config = { getPath: function(path) {
		if (path == 'ui.menus.workflow_node_types') return [{ id: 'event' }, { id: 'job' }, { id: 'action' }];
		return Tools.getPath(server_ui, path);
	} };
	api.api = { logError: function() {} };
	api.stringValue = Util.prototype.stringValue;
	api.checkNumberRange = Util.prototype.checkNumberRange;
	
	return function(params) {
		var data = (type == 'event') ? { event: 'node_event' } :
			(type == 'job') ? { plugin: 'node_plugin' } : { type: 'plugin', plugin_id: 'node_plugin' };
		if (params !== undefined) data.params = params;
		var response = null;
		var result = api.requireValidEventData({
			type: 'workflow',
			workflow: {
				nodes: [{ id: 'test_node', type: type, x: 100, y: 100, data: data }],
				connections: []
			}
		}, function(value) { response = value; });
		
		return { result, response, data };
	};
}

exports.tests = [

	async function test_api_event_rejects_malformed_write_values(test) {
		for (const method of ['create_event', 'update_event']) {
			const f = createParamAPIFixture();
			const base = (method == 'create_event') ? { ...f.event, id: 'new_event' } : { id: f.event.id };
			for (const [field, value] of [
				['title', ['Bad Title']], ['icon', {}], ['notes', 1], ['update_state', []],
				['triggers', { length: 1 }], ['triggers', [null]], ['triggers', [{ type: 1 }]],
				['triggers', [{ type: 'schedule', params: 'bad' }]], ['fields', [null]]
			]) {
				assert.equal( f.invoke(method, { ...base, [field]: value }).code, 'api', method + ': rejected invalid ' + field );
			}
			assert.equal( f.writes.length, 0 );
		}
	},
	
	async function test_api_event_rejected_update_preserves_cached_triggers(test) {
		const f = createParamAPIFixture();
		f.event.triggers = [{ type: 'schedule', enabled: true, params: { caller: 'old value' } }];
		f.event.fields = [{ id: 'caller', type: 'hidden', value: 'old value' }];
		
		// The request inherits saved triggers, but fails category validation.
		assert.equal( f.invoke('update_event', {
			id: f.event.id, category: 'missing_category', fields: [{ id: 'caller', type: 'hidden', value: 'new value' }]
		}).code, 'api' );
		assert.equal( f.event.triggers[0].params.caller, 'old value' );
		assert.equal( f.writes.length, 0 );
	},
	
	async function test_api_event_run_validates_selection_and_test_flag(test) {
		const f = createParamAPIFixture();
		assert.equal( f.invoke('run_event', { id: [f.event.id] }).code, 'api' );
		assert.equal( f.invoke('run_event', { title: [f.event.title] }).code, 'api' );
		assert.equal( f.invoke('run_event', { id: f.event.id, test: {} }).code, 'api' );
		
		// The query string 'false' must not enable test mode for a disabled event.
		f.event.enabled = false;
		assert.equal( f.invoke('run_event', { id: f.event.id }, { test: 'false' }).code, 'event' );
		assert.equal( f.jobs.length, 0 );
	},
	
	async function test_api_event_writes_preserve_legacy_and_custom_properties(test) {
		// Keep Event write behavior unchanged, including arbitrary properties.
		// Job-only fields are filtered later when the saved Event is copied.
		for (var method of ['create_event', 'update_event']) {
			for (var type of ['event', 'workflow']) {
				for (var admin of [false, true]) {
					var f = createParamAPIFixture(type, admin);
					f.user.privileges.run_jobs = false;
					f.api.plugins[0].params.push({ id: 'files' });
					var custom = getCustomEventData();
					Object.assign(f.event, Tools.copyHash(custom, true));
					var params = (method == 'create_event') ? Tools.copyHash(f.event, true) : { id: f.event.id };
					if (method == 'create_event') params.id = 'new_filtered_event';
					Object.assign(params, getReservedEventJobData(), { notes: 'Safe edit', custom_edit: 'new extension value', update_state: { cursor: 1234 } });
					if (type == 'event') params.params = { script: 'trusted script', files: 'ordinary plugin parameter' };
					var label = method + '/' + type + '/' + admin;
					assert.equal(f.invoke(method, params).code, 0, label + ': save succeeds');
					assert.equal(f.writes.length, 1, label + ': event saved');
					var saved = f.writes[0];
					for (var key of Object.keys(getReservedEventJobData())) {
						// Process-launch fields were already excluded by the write APIs.
						if ((key == 'command') || (key == 'env')) assert.ok(!Object.hasOwn(saved, key), label + ': existing launch protection retained');
						else assert.deepEqual(saved[key], getReservedEventJobData()[key], label + ': stored ' + key + ' preserved');
					}
					for (var key of Object.keys(custom)) assert.deepEqual(saved[key], custom[key], label + ': ' + key + ' preserved');
					assert.equal(saved.notes, 'Safe edit', label + ': ordinary edit saved');
					assert.equal(saved.custom_edit, 'new extension value', label + ': new custom property saved');
					assert.ok(!Object.hasOwn(saved, 'update_state'), label + ': state is not an Event property');
					if (type == 'event') assert.equal(saved.params.files, 'ordinary plugin parameter', label + ': nested param preserved');
					assert.equal(f.jobs.length, 0, label + ': save does not launch a job');
				}
			}
		}
	},
	
	async function test_api_event_update_preserves_legacy_records(test) {
		// Full editor round trips and sparse API updates must both work when an
		// existing Event contains reserved keys from before this fix.
		for (var full of [false, true]) {
			var f = createParamAPIFixture();
			f.user.privileges.run_jobs = false;
			Object.assign(f.event, getReservedEventJobData(), getCustomEventData());
			var params = full ? Tools.copyHash(f.event, true) : { id: f.event.id };
			params.notes = 'Legacy event edited';
			assert.equal(f.invoke('update_event', params).code, 0, 'legacy Event save succeeds');
			assert.equal(f.writes[0].notes, params.notes, 'ordinary edit saved');
			assert.deepEqual(f.writes[0].custom_metadata, getCustomEventData().custom_metadata, 'custom metadata retained');
		}
	},
	
	async function test_event_copies_filter_legacy_job_keys(test) {
		// Exercise every Event-to-job boundary with an already contaminated saved
		// record.  The copy must be safe without rewriting the original Event.
		for (var route of ['manual', 'magic', 'schedule', 'startup', 'activity', 'workflow', 'action', 'alert']) {
			for (var type of ['event', 'workflow']) {
				var f = createParamAPIFixture(type);
				var api = f.api;
				Object.assign(f.event, getReservedEventJobData(), getCustomEventData());
				f.event.params.saved_only = { files: ['ordinary parameter'], data: { update_event: 'ordinary parameter' } };
				f.event.triggers.push({ id: 'schedule', type: 'schedule', enabled: true });
				f.event.triggers.push({ id: 'startup', type: 'startup', enabled: true });
				f.event.triggers.push({ id: 'activity', type: 'activity', enabled: true, activities: ['event_create'] });
				f.event.triggers.push({ id: 'magic', type: 'magic', enabled: true, token: Tools.digestHex('copy-test' + f.event.id, 'sha256') });
				api.categories[0].enabled = api.plugins[0].enabled = true;
				api.config.get = function(key) { return (key == 'min_startup_trigger_uptime') ? '100 years' : (key == 'tz') ? 'UTC' : 1000; };
				api.getState = function() { return true; };
				api.logScheduler = api.logWorkflow = api.logAction = api.logAlert = api.appendMetaLog = function() {};
				api.mergeTriggerParams = Scheduler.prototype.mergeTriggerParams;
				api.getLastDayInMonth = Scheduler.prototype.getLastDayInMonth;
				api.enqueueLaunch = function(job, callback) { api.launchJob(job, callback || function() {}); };
				api.lastMonthDayCache = {};
				api.countTotalWFJobs = function() { return 0; };
				api.jobDetails = { parent_job: { data: { trusted: true }, files: [], workflowData: { trusted: true } } };
				var parent = { id: 'parent_job', event: 'parent_event', params: {}, workflow: { state: { child: {} }, jobs: {}, connections: [] } };
				var original = Tools.copyHash(f.event, true);
				
				if (route == 'manual') assert.equal(f.invoke('run_event', { id: f.event.id }).code, 0);
				else if (route == 'magic') {
					api.api_magic({ params: {}, query: {}, request: { url: '/api/app/magic/v1/copy-test', headers: {} } }, function(data) { assert.equal(data.code, 0); });
				}
				else if (route == 'schedule') Scheduler.prototype.schedulerMinuteTick.call(api, { epoch: 1800000000 });
				else if (route == 'startup') Scheduler.prototype.checkStartupTriggers.call(api);
				else if (route == 'activity') Scheduler.prototype.checkActivityTriggers.call(api, 'event_create', {});
				else if (route == 'workflow') Workflows.prototype.runWFNode_event.call(api, { job: parent, node: { id: 'child', data: { event: f.event.id } } });
				else if (route == 'action') Actions.prototype.runJobAction_run_event.call(api, parent, { event_id: f.event.id });
				else Alerts.prototype.runAlertAction_run_event.call(api, { event_id: f.event.id }, { alert_def: { title: 'Alert' }, global_alert: {} });
				
				var label = route + '/' + type;
				assert.equal(f.jobs.length, 1, label + ': launched one job');
				var job = f.jobs[0];
				for (var key of Object.keys(getReservedEventJobData())) {
					assert.ok(!Object.hasOwn(job, key), label + ': legacy ' + key + ' removed');
				}
				for (var key of Object.keys(getCustomEventData())) assert.ok(!Object.hasOwn(job, key), label + ': unknown ' + key + ' excluded');
				assert.deepEqual(f.event, original, label + ': saved Event unchanged');
				assert.deepEqual(job.params.saved_only, original.params.saved_only, label + ': nested parameter data preserved');
				job.fields.push({ id: 'copy_only', type: 'text' });
				assert.deepEqual(f.event.fields, original.fields, label + ': field declarations deep copied');
				assert.equal(job.source, (route == 'manual') ? 'user' : (route == 'schedule') ? 'scheduler' : route, label + ': trusted source survives');
				if (route == 'workflow') assert.deepEqual(job.workflowData, { trusted: true }, label + ': trusted workflow context survives');
				if (route == 'action') assert.deepEqual(job.input.data, { trusted: true }, label + ': trusted input survives');
			}
		}
	},
	
	async function test_alert_run_event_only_overrides_declared_fields(test) {
		// Alert and group actions share this launch path.  A previously saved
		// action may contain arbitrary params, including an admin-locked script.
		for (var type of ['event', 'workflow']) {
			var f = createParamAPIFixture(type);
			var action = { event_id: f.event.id, params: {
				caller: 'alert override', count: '2', script: 'attacker script',
				annotate: false, saved_only: 'attacker value', unknown: 'attacker value'
			} };
			var original = Tools.copyHash(f.event, true);
			f.api.logAlert = function() {};
			f.api.enqueueLaunch = f.api.launchJob;
			
			Alerts.prototype.runAlertAction_run_event.call(f.api, action, {
				alert_def: { title: 'Test Alert' }, global_alert: {}
			});
			
			assert.equal(action.code, 0, type + ': alert action launched');
			assert.equal(f.jobs.length, 1, type + ': one job launched');
			assert.equal(f.jobs[0].params.caller, 'alert override', type + ': Event field override retained');
			assert.equal(f.jobs[0].params.count, '2', type + ': second Event field override retained');
			assert.equal(f.jobs[0].params.saved_only, 'trusted saved value', type + ': saved param retained');
			assert.equal(f.jobs[0].params.unknown, undefined, type + ': unknown param ignored');
			if (type == 'event') {
				assert.equal(f.jobs[0].params.script, 'trusted script', 'locked Shell script retained');
				assert.equal(f.jobs[0].params.annotate, true, 'plugin param retained');
			}
			assert.deepEqual(f.event, original, type + ': saved Event unchanged');
		}
	},
	
	async function test_api_store_bucket_privilege(test) {
		// Exercise each authenticated write/run path with supplied, saved and
		// inherited actions. Unrestricted users must pass the same bucket check.
		for (var method of ['create_event', 'update_event', 'run_event', 'update_active_job']) {
			for (var type of ['event', 'workflow']) {
				for (var source of ['supplied', 'saved', 'category', 'universal']) {
					for (var limited of [true, false]) {
						for (var enabled of [true, false]) {
							var f = createActionAPIFixture(type);
							if (!limited) f.user.categories = f.user.groups = [];
							f.api.buckets = [{ id: 'test_bucket' }];
							var action = { type: 'store', bucket_id: 'test_bucket', bucket_sync: 'data_and_files', condition: 'complete', enabled };
							var definition = (type == 'workflow') ? { workflow: actionWorkflow(action) } : { actions: [action] };
							var params = (method == 'create_event') ? Object.assign(Tools.copyHash(f.event, true), { id: 'new_store_event' }) : { id: f.event.id };
							if (source == 'supplied') Object.assign(params, definition);
							else if (source == 'saved') {
								Object.assign(f.event, definition);
								Object.assign(f.api.activeJobs[f.event.id], Tools.copyHash(definition, true));
								if (method == 'create_event') Object.assign(params, definition);
							}
							else if (source == 'category') f.api.categories[0].actions = [action];
							else {
								var getPath = f.api.config.getPath;
								f.api.config.getPath = path => path == 'job_universal_actions.' + ((type == 'workflow') ? 'workflow' : 'default') ? [action] : getPath(path);
							}
							var label = [method, type, source, limited, enabled].join('/');
							var before = Tools.copyHash(f.api.activeJobs, true);
							var response = f.invoke(method, Tools.copyHash(params, true));
							assert.equal(response.code, 'access', label + ': bucket write denied');
							assert.match(response.description, /edit_buckets/, label + ': required privilege identified');
							assert.equal(f.writes.length + f.jobs.length, 0, label + ': no write or launch');
							assert.deepEqual(f.api.activeJobs, before, label + ': live job unchanged');
							
							// Role-granted privileges use the same path as direct privileges.
							f.api.roles = [{ id: 'bucket_writer', enabled: true, privileges: { edit_buckets: true } }];
							f.user.roles = ['bucket_writer'];
							assert.equal(f.invoke(method, Tools.copyHash(params, true)).code, 0, label + ': role grants bucket write access');
						}
					}
				}
			}
		}
	},
	
	async function test_api_store_bucket_nested_privilege(test) {
		// Follow cycles, nested workflows, channels and ad-hoc job defaults.
		// API Keys also need edit_buckets even without category or group limits.
		for (var route of ['event_action', 'workflow_action', 'event_node', 'channel', 'job_node']) {
			var f = createActionAPIFixture('workflow');
			f.user.categories = f.user.groups = [];
			Object.assign(f.user, { key: 'test_key', title: 'Test API Key' });
			var action = { type: 'store', bucket_id: 'test_bucket', bucket_sync: 'data', condition: 'complete', enabled: false };
			f.target.actions = [runEventAction(f.target.id)];
			f.target.type = 'workflow';
			f.target.workflow = actionWorkflow(action);
			f.api.channels = [{ id: 'test_channel', run_event: f.target.id }];
			var actions = (route == 'event_action') ? [runEventAction()] : [];
			var workflow = (route == 'workflow_action') ? actionWorkflow(runEventAction()) :
				(route == 'channel') ? actionWorkflow({ type: 'channel', channel_id: 'test_channel' }) :
				(route == 'event_node') ? { nodes: [{ type: 'event', data: { event: f.target.id } }] } :
				(route == 'job_node') ? { nodes: [{ type: 'job', data: { category: 'param_cat' } }] } : null;
			if (route == 'job_node') f.api.categories[0].actions = [action];
			var response;
			assert.equal(f.api.requireWorkflowPrivileges(f.user, workflow, actions, data => { response = data; }), false, route + ': nested store denied');
			assert.match(response.description, /API Key.*edit_buckets/, route + ': API Key privilege identified');
			f.user.privileges.edit_buckets = true;
			assert.equal(f.api.requireWorkflowPrivileges(f.user, workflow, actions, assert.fail), true, route + ': direct privilege allowed');
			delete f.user.privileges.edit_buckets;
			f.user.privileges.admin = true;
			assert.equal(f.api.requireWorkflowPrivileges(f.user, workflow, actions, assert.fail), true, route + ': admin allowed');
		}
		
		// Fetch Bucket remains readable without bucket write access.
		var f = createActionAPIFixture();
		f.api.buckets = [{ id: 'test_bucket' }];
		assert.equal(f.invoke('run_event', { id: f.event.id, actions: [{ type: 'fetch', bucket_id: 'test_bucket', bucket_sync: 'files', condition: 'start', enabled: true }] }).code, 0, 'Fetch Bucket does not require edit_buckets');
	},
	
	async function test_api_store_bucket_category_privilege(test) {
		// Category writes share the same authorization, including sparse and bulk
		// updates that omit actions but retain a saved Store Bucket action.
		for (var method of ['create_category', 'update_category', 'multi_update_category']) {
			for (var supplied of [true, false]) {
				if ((method == 'create_category') && !supplied) continue;
				if ((method == 'multi_update_category') && supplied) continue;
				var f = createActionAPIFixture();
				f.user.categories = f.user.groups = [];
				Object.assign(f.user.privileges, { create_categories: true, edit_categories: true });
				f.api.buckets = [{ id: 'test_bucket' }];
				f.api.doUserBroadcastAllCategories = function() {};
				f.api.storage.listEachPageUpdate = (key, iterate, callback) => iterate(f.api.categories, callback);
				f.api.storage.listGet = (key, offset, limit, callback) => callback(null, f.api.categories);
				var action = { type: 'store', bucket_id: 'test_bucket', bucket_sync: 'files', condition: 'complete', enabled: true };
				var params = { id: (method == 'create_category') ? 'new_cat' : 'param_cat', title: 'Bucket Category' };
				if (supplied) params.actions = [action];
				else f.api.categories[0].actions = [action];
				if (method == 'multi_update_category') params = { items: [{ id: params.id, sort_order: 0 }] };
				assert.equal(f.invoke(method, Tools.copyHash(params, true)).code, 'access', method + ': category store denied');
				assert.equal(f.writes.length, 0, 'denied category was not saved');
				f.user.privileges.edit_buckets = true;
				assert.equal(f.invoke(method, Tools.copyHash(params, true)).code, 0, method + ': category store allowed with privilege');
			}
		}
	},
	
	async function test_api_store_bucket_resume_privilege(test) {
		// Resuming a suspension or skipping a delay can release pending writes.
		// Check saved actions on ordinary jobs and action nodes on workflows.
		for (var method of ['resume_job', 'job_skip_delay']) {
			for (var type of ['event', 'workflow']) {
				var f = createActionAPIFixture(type);
				f.user.categories = f.user.groups = [];
				var job = f.api.activeJobs[f.event.id];
				var action = { type: 'store', bucket_id: 'test_bucket', bucket_sync: 'data', condition: 'complete', enabled: true };
				Object.assign(job, { suspended: true, until: Tools.timeNow() + 600, actions: [{ type: 'suspend', active: true, date: Tools.timeNow(true) }] });
				if (type == 'workflow') job.workflow = actionWorkflow(action);
				else job.actions.push(action);
				f.api.jobDetails = { [job.id]: {} };
				f.api.appendMetaLog = function() {};
				var before = Tools.copyHash(job, true);
				assert.equal(f.invoke(method, { id: job.id }).code, 'access', method + '/' + type + ': store denied');
				assert.deepEqual(job, before, 'denied job is unchanged');
				f.user.privileges.edit_buckets = true;
				assert.equal(f.invoke(method, { id: job.id }).code, 0, method + '/' + type + ': store allowed with privilege');
			}
		}
	},
	
	async function test_api_event_action_target_access(test) {
		// Both category and group restrictions apply independently.  Mixed targets
		// must require every group, including a foreign group after an allowed one.
		for (var method of ['create_event', 'update_event', 'run_event', 'update_active_job']) {
			for (var type of ['event', 'workflow']) {
				for (var restriction of ['category', 'group', 'mixed_groups']) {
					for (var condition of ['start', 'complete']) {
						var f = createActionAPIFixture(type);
						if (restriction == 'category') {
							f.user.groups = [];
							f.target.category = 'foreign_cat';
						}
						else {
							f.user.categories = [];
							f.target.targets = (restriction == 'group') ? ['foreign_group'] : ['param_group', 'foreign_group'];
						}
						var params = { actions: [runEventAction(f.target.id, condition)] };
						if (method == 'create_event') Object.assign(params, Tools.copyHash(f.event, true), { id: 'new_action_event' });
						else params.id = f.event.id;
						var response = f.invoke(method, params);
						var label = [method, type, restriction, condition].join('/');
						assert.equal(response.code, 'access', label + ': foreign action target denied');
						assert.equal(f.writes.length, 0, label + ': no event saved');
						assert.equal(f.jobs.length, 0, label + ': no job launched');
						assert.equal(f.api.activeJobs[f.event.id].actions, undefined, label + ': live job unchanged');
						f.target.category = 'param_cat';
						f.target.targets = ['param_group'];
						assert.equal(f.invoke(method, params).code, 0, label + ': accessible target allowed');
					}
				}
			}
		}
	},
	
	async function test_api_workflow_action_target_access(test) {
		// Action nodes can stand alone or attach to event/job nodes. Check all
		// nodes regardless of connections, enabled flags or completion conditions.
		for (var method of ['create_event', 'update_event', 'run_event', 'update_active_job']) {
			for (var enabled of [true, false]) {
				var f = createActionAPIFixture('workflow');
				f.target.category = 'foreign_cat';
				var params = { workflow: actionWorkflow(runEventAction(f.target.id, 'complete', enabled)) };
				if (method == 'create_event') params = Object.assign(Tools.copyHash(f.event, true), params, { id: 'new_action_workflow' });
				else params.id = f.event.id;
				assert.equal(f.invoke(method, params).code, 'access', method + '/' + enabled + ': workflow action denied');
			}
		}
	},
	
	async function test_api_channel_action_target_access(test) {
		// Channels dispatch run_event indirectly, from either event actions or
		// workflow action nodes. Email-only channels must remain usable.
		for (var method of ['create_event', 'update_event', 'run_event', 'update_active_job']) {
			for (var type of ['event', 'workflow']) {
				var f = createActionAPIFixture(type);
				f.api.channels = [{ id: 'test_channel', run_event: f.target.id }];
				f.target.category = 'foreign_cat';
				var action = { type: 'channel', channel_id: 'test_channel', condition: 'complete', enabled: true };
				var params = (type == 'workflow') ? { workflow: actionWorkflow(action) } : { actions: [action] };
				if (method == 'create_event') params = Object.assign(Tools.copyHash(f.event, true), params, { id: 'new_channel_event' });
				else params.id = f.event.id;
				assert.equal(f.invoke(method, params).code, 'access', method + '/' + type + ': channel target denied');
				delete f.api.channels[0].run_event;
				assert.equal(f.invoke(method, params).code, 0, method + '/' + type + ': notification-only channel allowed');
			}
		}
	},
	
	async function test_api_inherited_category_action_access(test) {
		// A category action must not provide an indirect route to a foreign event.
		for (var method of ['create_event', 'update_event', 'run_event', 'update_active_job']) {
			for (var type of ['event', 'workflow']) {
				var f = createActionAPIFixture(type);
				f.api.categories[0].actions = [runEventAction()];
				f.target.category = 'foreign_cat';
				var params = (method == 'create_event') ? Object.assign(Tools.copyHash(f.event, true), { id: 'new_category_event' }) : { id: f.event.id };
				assert.equal(f.invoke(method, params).code, 'access', method + '/' + type + ': category action target denied');
			}
		}
		
		// Ad-hoc workflow jobs inherit category actions too.
		var f = createActionAPIFixture('workflow');
		f.api.categories.push({ id: 'child_cat', actions: [runEventAction()] });
		f.user.categories.push('child_cat');
		f.target.category = 'foreign_cat';
		var workflow = { nodes: [{ id: 'child', type: 'job', x: 0, y: 0,
			data: { category: 'child_cat', targets: ['param_group'], plugin: 'param_plugin', params: { script: 'trusted script' } } }], connections: [] };
		assert.equal(f.invoke('update_event', { id: f.event.id, workflow }).code, 'access', 'ad-hoc job category actions checked');
	},
	
	async function test_api_category_action_writes(test) {
		// Cover explicit action edits and the saved actions on reordered categories.
		// Check access to target categories, groups and archived replays.
		for (var method of ['create_category', 'update_category', 'multi_update_category']) {
			for (var restriction of ['category', 'group', 'replay']) {
				if (method == 'multi_update_category' && restriction == 'category') continue; // bulk requires all categories
				var f = createActionAPIFixture();
				Object.assign(f.user.privileges, { create_categories: true, edit_categories: true });
				f.api.doUserBroadcastAllCategories = function() {};
				f.api.storage.listEachPageUpdate = function(key, iterate, callback) {
					iterate(f.api.categories, err => { f.writes.push(key); callback(err); });
				};
				f.api.storage.listGet = (key, offset, limit, callback) => callback(null, f.api.categories);
				if (restriction == 'category') { f.user.groups = []; f.target.category = 'foreign_cat'; }
				else if (restriction == 'group') { f.user.categories = []; f.target.targets = ['foreign_group']; }
				else {
					f.user.categories = [];
					Object.assign(f.target, { type: 'workflow', targets: [], workflow: { nodes: [
						{ type: 'job', data: { category: 'param_cat', targets: ['param_group'], replay: 'foreign_job' } }
					] } });
					f.api.unbase = { get: (index, id, callback) => callback(null, { id, category: 'param_cat', targets: ['foreign_group'] }) };
				}
				var params = { id: (method == 'create_category') ? 'new_cat' : 'param_cat', title: 'Category', actions: [runEventAction()] };
				if (f.user.categories.length) f.user.categories.push('new_cat');
				if (method == 'multi_update_category') {
					f.api.categories[0].actions = params.actions;
					params = { items: [{ id: params.id, sort_order: 0 }] };
				}
				var invoke = () => new Promise(resolve => f.api['api_' + method]({ params, request: { method: 'POST' } }, resolve));
				assert.equal((await invoke()).code, 'access', method + '/' + restriction + ': unsafe category action denied');
				assert.equal(f.writes.length, 0, 'rejected category changes are not saved');
				f.target.category = 'param_cat';
				f.target.targets = ['param_group'];
				delete f.target.workflow;
				f.target.type = 'event';
				assert.equal((await invoke()).code, 0, method + '/' + restriction + ': accessible action allowed');
			}
		}
	},
	
	async function test_api_event_action_recursive_access(test) {
		// Follow action chains, linked event actions and action-launched workflows.
		// An allowed intermediate event must not conceal a foreign descendant.
		for (var route of ['chain', 'workflow', 'linked_event', 'nested_workflow']) {
			var f = createActionAPIFixture();
			var foreign = Tools.copyHash(f.target, true);
			Object.assign(foreign, { id: 'foreign_event', category: 'foreign_cat' });
			f.api.events.push(foreign);
			if (route == 'chain' || route == 'linked_event') f.target.actions = [runEventAction(foreign.id)];
			else {
				Object.assign(f.target, { type: 'workflow', targets: [], workflow: actionWorkflow(runEventAction(foreign.id)) });
			}
			var workflow = (route == 'linked_event' || route == 'nested_workflow') ? {
				nodes: [{ type: 'event', data: { event: f.target.id } }]
			} : null;
			var error;
			assert.equal(f.api.requireWorkflowPrivileges(f.user, workflow, workflow ? [] : [runEventAction()], data => { error = data; }), false, route + ': recursive access denied');
			assert.equal(error.code, 'access', route + ': foreign descendant identified');
		}
		
		// Cycles are legal definitions. A repeat visit must still check that
		// occurrence's overrides, and a cycle must not hide later unsafe actions.
		var f = createActionAPIFixture();
		f.target.actions = [runEventAction(f.target.id)];
		assert.equal(f.invoke('update_event', { id: f.event.id, actions: [runEventAction()] }).code, 0, 'self-referencing action terminates');
		f.target.type = 'workflow';
		f.target.workflow = { nodes: [{ type: 'event', data: { event: f.target.id, targets: ['foreign_group'] } }] };
		assert.equal(f.invoke('update_event', { id: f.event.id, actions: [runEventAction()] }).code, 'access', 'revisited node override denied');
	},
	
	async function test_api_event_action_replay_access(test) {
		// Replays can be hidden inside workflows launched by an ordinary event's
		// action, or via a nested workflow action node. Load each archive only once.
		for (var route of ['event_action', 'workflow_action', 'linked_event', 'channel']) {
			var f = createActionAPIFixture();
			var reads = [];
			f.target.type = 'workflow';
			f.target.targets = [];
			f.target.actions = [runEventAction(f.target.id)];
			f.target.workflow = { nodes: [{ type: 'job', data: { replay: ['archived_job', 'archived_job'] } }] };
			f.api.unbase = { get(index, id, callback) {
				reads.push(id);
				callback(null, { id, category: 'foreign_cat', targets: ['param_group'] });
			} };
			f.api.channels = [{ id: 'replay_channel', run_event: f.target.id }];
			var actions = (route == 'channel') ? [{ type: 'channel', channel_id: 'replay_channel' }] : [runEventAction()];
			var workflow = (route == 'event_action' || route == 'channel') ? null : (route == 'workflow_action') ? actionWorkflow(runEventAction()) : {
				nodes: [{ type: 'event', data: { event: f.target.id } }]
			};
			var error = await new Promise(resolve => {
				f.api.verifyDeepWorkflowAccess(f.user, workflow, workflow ? [] : actions, resolve);
			});
			assert.match(error.message, /replayed jobs/, route + ': foreign replay denied');
			assert.deepEqual(reads, ['archived_job'], route + ': archive reads deduplicated through cycles');
			f.user.privileges.admin = true;
			await new Promise((resolve, reject) => f.api.verifyDeepWorkflowAccess(f.user, workflow, [runEventAction()], err => err ? reject(err) : resolve()));
			assert.equal(reads.length, 1, route + ': admin bypasses replay restrictions');
		}
	},

	async function test_api_run_event_filters_job_output_and_runtime_keys(test) {
		// Exercise request formats and ignored legacy keys, including future job properties.
		// Ordinary plugin params and input data may still use these same names.
		var blocked = {
			files: ['/private/example.txt'], update_event: { enabled: false }, delete_event: true, push: { actions: [] },
			data: { injected: true }, serverData: { injected: true }, html: { content: '<b>unsanitized</b>' },
			sections: [{ id: 'injected', type: 'html', content: '<b>unsanitized</b>' }],
			state: 'complete', complete: true, final: true, code: 1, retry_count: 99, activity: [],
			command: 'untrusted', env: { PATH: 'untrusted' }, magic: { injected: true }, future_job_property: 'untrusted'
		};
		for (var transport of ['post', 'query', 'json', 'legacy', 'saved']) {
			var fixture = createParamAPIFixture();
			fixture.api.plugins[0].params.push({ id: 'files' });
			var params = { id: fixture.event.id, params: { files: 'ordinary plugin parameter' }, input: { data: { files: 'ordinary input' } } };
			var query = {};
			if (transport == 'post') Object.assign(params, Tools.copyHash(blocked, true));
			else if (transport == 'query') query = Tools.copyHash(blocked, true);
			else if (transport == 'json') params.json = JSON.stringify(blocked);
			else if (transport == 'saved') Object.assign(fixture.event, Tools.copyHash(blocked, true));
			else Object.keys(blocked).forEach(function(key) { query[key + '/injected'] = 'untrusted'; });
			
			assert.equal(fixture.invoke('run_event', params, query).code, 0, transport + ' succeeds');
			var job = fixture.jobs[0];
			for (var key of Object.keys(blocked)) {
				assert.ok(!Object.hasOwn(job, key), transport + ': ' + key + ' cannot enter the job');
			}
			assert.equal(job.params.files, 'ordinary plugin parameter', 'declared params are preserved');
			assert.equal(job.input.data.files, 'ordinary input', 'input data is preserved');
		}
	},
	
	async function test_run_event_cannot_supply_workflow_parent(test) {
		// A manual run of an ordinary event cannot claim a running workflow as
		// its parent, even if a legacy Event has a stored workflow property.
		for (var transport of ['post', 'query', 'json', 'saved']) {
			var fixture = createParamAPIFixture();
			var forged = { job: 'foreign_workflow_job', node: 'foreign_node' };
			var params = { id: fixture.event.id };
			var query = {};
			if (transport == 'post') params.workflow = forged;
			else if (transport == 'query') query.workflow = forged;
			else if (transport == 'json') params.json = JSON.stringify({ workflow: forged });
			else fixture.event.workflow = forged;
			
			assert.equal(fixture.invoke('run_event', params, query).code, 0, transport + ' succeeds');
			assert.ok(!Object.hasOwn(fixture.jobs[0], 'workflow'), transport + ': no parent workflow is copied');
		}
		
		// Real workflow runs still accept an unsaved definition from the UI.
		// Runtime parent data cannot be added to that definition by the caller.
		var fixture = createParamAPIFixture('workflow');
		var definition = { nodes: [], connections: [], start: 'manual' };
		var forged = { ...definition, job: 'foreign_workflow_job', node: 'foreign_node', state: { injected: true }, jobs: { injected: [] } };
		assert.equal(fixture.invoke('run_event', { id: fixture.event.id, workflow: forged }).code, 0);
		assert.deepEqual(fixture.jobs[0].workflow, definition, 'only workflow definition is copied');
	},
	
	async function test_update_active_job_preserves_workflow_engine_fields(test) {
		// Category-limited callers may edit their own workflow graph, but cannot
		// replace job history or connect a queued ordinary job to another parent.
		var standard = createActionAPIFixture();
		var standard_job = standard.api.activeJobs[standard.event.id];
		assert.equal(standard.invoke('update_active_job', {
			id: standard_job.id, workflow: { job: 'foreign_workflow', node: 'slow' }
		}).code, 'api');
		assert.ok(!Object.hasOwn(standard_job, 'workflow'), 'ordinary job has no forged parent');
		for (var field of ['event', 'source', 'data']) {
			assert.equal(standard.invoke('update_active_job', {
				id: standard_job.id, [field]: 'foreign_event'
			}).code, 'api', field + ' is engine-owned');
			assert.ok(!Object.hasOwn(standard_job, field), field + ' was not added to the job');
		}
		
		var workflow = createActionAPIFixture('workflow');
		var workflow_job = workflow.api.activeJobs[workflow.event.id];
		workflow_job.workflow.state = { slow: { active: true } };
		workflow_job.workflow.jobs = { slow: [] };
		assert.equal(workflow.invoke('update_active_job', {
			id: workflow_job.id, workflow: { jobs: { injected: [{ id: 'foreign_job' }] } }
		}).code, 'api');
		assert.deepEqual(workflow_job.workflow.jobs, { slow: [] }, 'workflow history is unchanged');
		assert.equal(workflow.invoke('update_active_job', {
			id: workflow_job.id, workflow: { nodes: [], connections: [] }
		}).code, 0, 'graph edits still work');
		assert.deepEqual(workflow_job.workflow.state, { slow: { active: true } }, 'engine state survives graph edit');
	},
	
	async function test_api_job_updates_validate_labels(test) {
		// Keep the real authorization and validators for both update APIs.
		// Rejected labels must never reach live jobs, storage or broadcasts.
		for (var mode of ['event', 'workflow', 'adhoc', 'admin_active', 'admin_complete']) {
			for (var label of ['<img src=x onerror=alert(1) ', '<img src=x onerror=alert(1)>', 'bad > label',
				null, false, 0, 123, [], {}, { toString: 'invalid' },
				'', 'Nightly Backup', 'QA & Production "test"', 'Line one\nLine two', undefined]) {
				var fixture = createActionAPIFixture(mode == 'workflow' ? 'workflow' : 'event');
				var api = fixture.api;
				var job = api.activeJobs[fixture.event.id];
				job.label = 'Original Label';
				if (mode == 'adhoc') job.type = 'adhoc';
				var method = mode.startsWith('admin_') ? 'update_job' : 'update_active_job';
				fixture.user.privileges.admin = mode.startsWith('admin_');
				var broadcasts = [];
				var writes = [];
				api.doPageRestrictedBroadcast = function(page, name, params, updated) {
					broadcasts.push(Tools.copyHash(updated, true));
				};
				api.unbase = {
					update(index, id, params, callback) {
						writes.push(Tools.copyHash(params, true));
						Tools.mergeHashInto(job, params);
						callback(null, job);
					}
				};
				if (mode == 'admin_complete') delete api.activeJobs[job.id];
				var before = Tools.copyHash(job, true);
				var params = { id: job.id };
				if (label !== undefined) params.label = label;
				var response = fixture.invoke(method, params);
				var valid = (label === undefined) || ((typeof(label) == 'string') && !/[<>]/.test(label));
				
				if (!valid) {
					assert.equal(response.code, 'api', mode + ': invalid label rejected');
					assert.match(response.description, /label/, 'error identifies the label field');
					assert.deepEqual(job, before, 'rejected update leaves the job unchanged');
					assert.equal(writes.length, 0, 'rejected update is not persisted');
					assert.equal(broadcasts.length, 0, 'rejected update is not broadcast');
				}
				else {
					var expected = (label === undefined) ? before.label : label;
					assert.equal(response.code, 0, mode + ': valid update succeeds');
					assert.equal(job.label, expected, 'valid label is preserved, including empty labels');
					assert.equal(writes.length, mode == 'admin_complete' ? 1 : 0);
					assert.equal(broadcasts.length, 1, 'successful update is broadcast');
					assert.equal(broadcasts[0].label, expected, 'broadcast contains the saved label');
				}
			}
		}
	},
	
	async function test_api_run_event_validates_job_labels(test) {
		// Exercise the real request decoding and validation as an ordinary user.
		// HTML and malformed labels must fail before a job can be launched.
		for (var type of ['event', 'workflow']) {
			for (var transport of ['post', 'query', 'json']) {
				for (var label of ['<img src=x onerror=alert(1)>', '<svg onload=alert(1)', 'bad > label',
					null, false, 0, 123, [], {}, { toString: 'invalid' }]) {
					var fixture = createParamAPIFixture(type);
					var incoming = { id: fixture.event.id, label };
					var params = (transport == 'post') ? incoming : { id: fixture.event.id };
					var query = (transport == 'query') ? incoming : {};
					if (transport == 'json') params.json = JSON.stringify(incoming);
					var response = fixture.invoke('run_event', params, query);
					assert.equal(response.code, 'api', type + '/' + transport + ': invalid label rejected');
					assert.match(response.description, /label/, 'error identifies the label field');
					assert.equal(fixture.jobs.length, 0, 'invalid label never reaches job launch');
				}
				
				// Empty labels and ordinary text remain valid and are stored verbatim.
				for (var label of ['', 'Nightly Backup', 'QA & Production "test"', 'Line one\nLine two']) {
					var fixture = createParamAPIFixture(type);
					var incoming = { id: fixture.event.id, label };
					var params = (transport == 'post') ? incoming : { id: fixture.event.id };
					var query = (transport == 'query') ? incoming : {};
					if (transport == 'json') params.json = JSON.stringify(incoming);
					assert.equal(fixture.invoke('run_event', params, query).code, 0);
					assert.equal(fixture.jobs.length, 1);
					assert.equal(fixture.jobs[0].label, label, 'valid label is preserved');
				}
			}
		}
	},
	
	async function test_api_run_event_preserves_unsaved_event_tests(test) {
		// Match the UI: submit the full edited Event record with test controls,
		// without saving it. Keep the existing category/type/field restrictions.
		for (var type of ['event', 'workflow']) {
			var fixture = createParamAPIFixture(type, true);
			fixture.event.enabled = false;
			fixture.event.triggers = [];
			fixture.api.tags = [{ id: 'test_tag' }];
			fixture.api.plugins.push({ id: 'edited_plugin', params: [{ id: 'script' }] });
			var original = Tools.copyHash(fixture.event, true);
			var edits = {
				title: 'Unsaved title', enabled: true, icon: 'test-tube', notes: 'Unsaved notes',
				tags: ['test_tag'], targets: ['edited_target'], expression: 'true', algo: 'least_cpu',
				limits: [{ type: 'time', enabled: true, duration: 10 }], actions: [],
				triggers: [{ id: 'edited_manual', type: 'manual', enabled: true }],
				test: true, test_actions: true, test_limits: false, test_conditions: ['success'],
				input: { data: { message: 'test input' } }, workflowData: { shared: 'test data' },
				label: 'Test', priority: true, now: 1234567890, tickets: ['test_ticket'],
				invisible: true, ephemeral: true, post_data: { raw: 'test data' }
			};
			if (type == 'event') Object.assign(edits, { plugin: 'edited_plugin', params: { script: 'unsaved script' } });
			else Object.assign(edits, { workflow: { nodes: [], connections: [], start: 'edited_manual' }, opts: ['isolate_files'], bubble: 'leaf' });
			var params = Object.assign(Tools.copyHash(fixture.event, true), Tools.copyHash(edits, true), {
				created: 123, modified: 456, revision: 7, username: 'untrusted'
			});
			
			assert.equal(fixture.invoke('run_event', params).code, 0, type + ' unsaved test succeeds');
			var job = fixture.jobs[0];
			for (var key of Object.keys(edits)) {
				if (key != 'params') assert.deepEqual(job[key], edits[key], type + ': unsaved ' + key + ' survives');
			}
			if (type == 'event') assert.equal(job.params.script, 'unsaved script', 'unsaved plugin params survive');
			assert.equal(job.category, original.category, 'saved category is retained');
			assert.equal(job.type, original.type, 'saved type is retained');
			assert.deepEqual(job.fields, original.fields, 'saved field declarations are retained');
			assert.equal(job.username, fixture.user.username, 'caller identity is authoritative');
			assert.equal(job.source, 'user', 'source is assigned after filtering');
			assert.equal(job.revision, 7, 'Event metadata is accepted');
			assert.deepEqual(fixture.event, original, 'unsaved test does not modify the saved Event');
		}
	},
	
	async function test_api_job_overrides_allow_only_documented_retargeting(test) {
		// Unknown prefixed names must fail even if declared, empty, or not yet
		// recognized by the engine. Ordinary params are not part of this namespace.
		var fixture = createParamAPIFixture();
		for (var key of ['files', 'targets', 'ordinary_param']) {
			assert.equal(fixture.api.isReservedJobOverrideKey(key), false, key + ' is an ordinary name');
		}
		for (var key of ['_xy_override_targets', '_xy_override_algo', '_xy_override_expression']) {
			assert.equal(fixture.api.isReservedJobOverrideKey(key), false, key + ' is documented');
			assert.equal(fixture.api.requireValidJobOverrides({ [key]: '' }, 'Test', function() {}), true, 'empty retargeting is allowed');
		}
		for (var key of ['_xy_override_files', '_xy_override_update_event', '_xy_override_delete_event', '_xy_override_push', '_xy_override_state', '_xy_override_future', '_xy_override_', '_xy_override_targets.extra']) {
			assert.equal(fixture.api.isReservedJobOverrideKey(key), true, key + ' is reserved');
			var response = fixture.invoke('run_event', { id: fixture.event.id, params: { [key]: '' } });
			assert.equal(response.code, 'api', key + ' is rejected before declaration filtering');
		}
		assert.equal(fixture.jobs.length, 0, 'reserved overrides never reach launch');
	},
	
	async function test_api_run_event_filters_undeclared_params(test) {
		// Filter after unpacking every supported transport, using saved Event
		// declarations rather than a caller's attempted replacement fields.
		for (var type of ['event', 'workflow']) {
			for (var admin of [false, true]) {
				for (var transport of ['post', 'query', 'json']) {
					var fixture = createParamAPIFixture(type, admin);
					fixture.user.privileges = { admin, run_jobs: true };
					var incoming = { LD_PRELOAD: 'untrusted', NODE_OPTIONS: 'untrusted', BASH_ENV: 'untrusted', PATH: 'untrusted', 'BASH-ENV': 'untrusted', constructor: 'untrusted', saved_only: 'untrusted', caller: '', count: 0 };
					if (type == 'event') Object.assign(incoming, { script: 'replacement script', annotate: false });
					var params = { id: fixture.event.id, input: { data: { LD_PRELOAD: 'ordinary input' } }, fields: [{ id: 'LD_PRELOAD', type: 'text' }] };
					var query = {};
					if (transport == 'post') params.params = incoming;
					else if (transport == 'query') query.params = incoming;
					else if (transport == 'json') params.json = JSON.stringify({ params: incoming });
					
					assert.equal(fixture.invoke('run_event', params, query).code, 0, type + ': ' + transport + ' succeeds');
					var job = fixture.jobs[0];
					assert.deepEqual(job.fields, fixture.event.fields, 'caller cannot redefine fields for a later resume');
					for (var key of ['LD_PRELOAD', 'NODE_OPTIONS', 'BASH_ENV', 'PATH', 'BASH-ENV', 'constructor']) {
						assert.ok(!Object.hasOwn(job.params, key), key + ' cannot become a job parameter');
					}
					assert.equal(job.params.saved_only, 'trusted saved value', 'saved-only names cannot be overridden');
					assert.equal(job.params.caller, '', 'declared empty string survives');
					assert.equal(job.params.count, 0, 'declared zero survives');
					assert.deepEqual(job.input.data, { LD_PRELOAD: 'ordinary input' }, 'input data remains separate');
					if (type == 'event') {
						assert.equal(job.params.script, admin ? 'replacement script' : 'trusted script', 'locks retain their existing behavior');
						assert.equal(job.params.annotate, false, 'declared false survives');
					}
				}
			}
		}
	},
	
	async function test_api_workflow_nodes_filter_undeclared_params(test) {
		// Cover writes, unsaved runs, old saved workflows and live edits for both account types.
		for (var method of ['create_event', 'update_event', 'run_event', 'saved_run', 'update_active_job']) {
			for (var admin of [false, true]) {
				for (var type of ['event', 'job']) {
					var f = createActionAPIFixture('workflow');
					f.user.privileges.admin = admin;
					f.api.plugins[0].params.push(createBackfillToolset());
					var data = {
						params: { caller: 'declared caller', count: 0, script: 'replacement script', annotate: false,
							mode: 'backfill', startdate: '2026-12-01', enddate: '2026-12-09',
							NODE_OPTIONS: 'untrusted', LD_PRELOAD: 'untrusted', BASH_ENV: 'untrusted', 'NODE-OPTIONS': 'untrusted' },
						fields: [{ id: 'NODE_OPTIONS', type: 'text' }]
					};
					if (type == 'event') data.event = f.target.id;
					else Object.assign(data, { plugin: 'param_plugin', category: 'param_cat', targets: ['param_group'], algo: 'random' });
					var definition = { nodes: [{ id: 'worker', type, x: 100, y: 100, data }], connections: [] };
					var params = { id: f.event.id, workflow: definition };
					if (method == 'create_event') params = { ...Tools.copyHash(f.event, true), id: 'new_workflow', workflow: definition };
					if (method == 'saved_run') {
						f.event.workflow = definition;
						params = { id: f.event.id };
					}
					var original = Tools.copyHash(f.event, true);
					var response = f.invoke(method == 'saved_run' ? 'run_event' : method, params);
					var label = [method, admin, type].join('/');
					assert.equal(response.code, 0, label + ': request succeeds');
					var result = (method == 'update_active_job') ? f.api.activeJobs[f.event.id] :
						(method == 'run_event' || method == 'saved_run') ? f.jobs[0] : response.event;
					var node = result.workflow.nodes[0];
					for (var key of ['NODE_OPTIONS', 'LD_PRELOAD', 'BASH_ENV', 'NODE-OPTIONS']) {
						assert.ok(!Object.hasOwn(node.data.params, key), label + ': discards ' + key);
					}
					assert.equal(node.data.params.annotate, false, label + ': declared false survives');
					assert.equal(node.data.params.startdate, '2026-12-01', label + ': toolset subfield survives');
					assert.equal(node.data.params.enddate, '2026-12-09', label + ': other toolset subfield survives');
					assert.equal(Object.hasOwn(node.data.params, 'caller'), type == 'event', label + ': only Event nodes accept Event fields');
					if (type == 'event') assert.equal(node.data.params.count, 0, label + ': declared zero survives');
					else assert.ok(!Object.hasOwn(node.data, 'fields'), label + ': forged fields cannot authorize later resumes');
					if (method == 'run_event' || method == 'saved_run') assert.deepEqual(f.event, original, label + ': saved workflow is unchanged');
					if (admin || method == 'saved_run') assert.equal(node.data.params.script, 'replacement script', label + ': declared script survives');
					else if (type == 'event') assert.ok(!Object.hasOwn(node.data.params, 'script'), label + ': linked Event retains its locked script');
					else assert.equal(node.data.params.script, 'default script', label + ': locked plugin default survives');
				}
			}
		}
	},
	
	async function test_api_workflow_node_type_changes_reapply_locked_defaults(test) {
		// Save attacker-controlled params on a note or an unlocked Event node,
		// then reuse its ID for an executable node with a locked script.
		for (var method of ['update_event', 'run_event', 'update_active_job']) {
			for (var variant of ['note_to_job', 'note_to_event', 'event_to_job']) {
				var f = createActionAPIFixture('workflow');
				f.target.params.script = 'trusted script';
				var old_node = { id: 'worker', type: 'note', x: 100, y: 100, data: {
					body: 'Ordinary note', params: { script: 'untrusted script' }
				} };
				if (variant == 'note_to_event') old_node.data.event = f.target.id;
				if (variant == 'event_to_job') {
					// This Event legitimately accepts a script as an unlocked user field.
					f.api.plugins.push({ id: 'unlocked_plugin', params: [{ id: 'script' }] });
					f.target.plugin = 'unlocked_plugin';
					f.target.fields.push({ id: 'script', type: 'text' });
					old_node.type = 'event';
					old_node.data.event = f.target.id;
				}
				
				var saved = f.invoke('update_event', { id: f.event.id, workflow: { nodes: [old_node], connections: [] } });
				assert.equal(saved.code, 0, 'staging node can be saved');
				assert.equal(saved.event.workflow.nodes[0].data.params.script, 'untrusted script', 'staging params survive storage');
				
				var node = { id: 'worker', type: 'job', x: 100, y: 100, data: {
					plugin: 'param_plugin', category: 'param_cat', targets: ['param_group'], algo: 'random',
					params: { script: 'untrusted script', annotate: false }
				} };
				if (variant == 'note_to_event') {
					node.type = 'event';
					node.data = { event: f.target.id, params: { script: 'untrusted script', annotate: false } };
				}
				if (method == 'update_active_job') f.api.activeJobs[f.event.id] = Tools.copyHash(saved.event, true);
				var response = f.invoke(method, { id: f.event.id, workflow: { nodes: [node], connections: [] } });
				var label = method + '/' + variant;
				assert.equal(response.code, 0, label + ': transition succeeds');
				var result = method == 'run_event' ? f.jobs[0] : method == 'update_active_job' ? f.api.activeJobs[f.event.id] : response.event;
				var params = result.workflow.nodes[0].data.params;
				assert.equal(params.script, variant == 'note_to_event' ? undefined : 'default script', label + ': untrusted old script is discarded');
				assert.equal(params.annotate, false, label + ': unlocked parameters remain editable');
				assert.equal(f.target.params.script, 'trusted script', label + ': linked Event script is unchanged');
			}
		}
	},
	
	async function test_api_workflow_node_locks_follow_target_identity(test) {
		// Admin-authored values survive ordinary edits to the same node/target.
		// Changing the Plugin or linked Event must use the new target's defaults.
		for (var method of ['update_event', 'run_event', 'update_active_job']) {
			for (var variant of ['job_same', 'job_changed', 'event_same', 'event_changed']) {
				var f = createActionAPIFixture('workflow');
				f.api.plugins.push({ id: 'other_plugin', params: [{ id: 'script', locked: true, value: 'other plugin default' }] });
				f.target.fields.push({ id: 'locked_field', type: 'text', locked: true, value: 'original field default' });
				var other = Tools.copyHash(f.target, true);
				other.id = 'other_event';
				Tools.findObject(other.fields, { id: 'locked_field' }).value = 'other field default';
				f.api.events.push(other);
				var is_event = variant.startsWith('event');
				var changed = variant.endsWith('changed');
				var node = { id: 'worker', type: is_event ? 'event' : 'job', x: 100, y: 100, data: {
					params: { script: 'trusted node script' }
				} };
				if (is_event) {
					node.data.event = f.target.id;
					node.data.params.locked_field = 'trusted node field';
				}
				else Object.assign(node.data, { plugin: 'param_plugin', category: 'param_cat', targets: ['param_group'], algo: 'random' });
				
				// Seed a trusted node through the real administrator write path.
				f.user.privileges.admin = true;
				var saved = f.invoke('update_event', { id: f.event.id, workflow: { nodes: [node], connections: [] } });
				assert.equal(saved.code, 0);
				assert.equal(saved.event.workflow.nodes[0].data.params.script, 'trusted node script', 'administrator may set locked values');
				f.user.privileges.admin = false;
				if (method == 'update_active_job') f.api.activeJobs[f.event.id] = Tools.copyHash(saved.event, true);
				
				node = Tools.copyHash(node, true);
				node.data.params.script = 'untrusted replacement';
				if (is_event) node.data.params.locked_field = 'untrusted replacement';
				if (changed) {
					if (is_event) node.data.event = other.id;
					else node.data.plugin = 'other_plugin';
				}
				var response = f.invoke(method, { id: f.event.id, workflow: { nodes: [node], connections: [] } });
				var label = method + '/' + variant;
				assert.equal(response.code, 0, label + ': edit succeeds');
				var result = method == 'run_event' ? f.jobs[0] : method == 'update_active_job' ? f.api.activeJobs[f.event.id] : response.event;
				var params = result.workflow.nodes[0].data.params;
				assert.equal(params.script, changed ? (is_event ? undefined : 'other plugin default') : 'trusted node script', label + ': script follows target identity');
				if (is_event) assert.equal(params.locked_field, changed ? 'other field default' : 'trusted node field', label + ': locked field follows Event identity');
			}
		}
	},
	
	async function test_workflow_job_node_cannot_update_saved_event(test) {
		// A normal user can save unknown node properties, but they must never
		// become job output that rewrites the saved workflow on completion.
		var f = createActionAPIFixture('workflow');
		var api = f.api;
		delete f.user.privileges.update_jobs;
		var data = { plugin: 'param_plugin', category: 'param_cat', targets: ['param_group'], algo: 'random', params: { script: 'untrusted initial script' } };
		function graph(data) {
			return {
				nodes: [{ id: 'manual', type: 'trigger', x: 0, y: 0 }, { id: 'step', type: 'job', x: 100, y: 0, data }],
				connections: [{ id: 'wire', source: 'manual', dest: 'step' }]
			};
		}
		var replacement = graph({ ...data, params: { script: 'untrusted replacement script' } });
		var response = f.invoke('create_event', {
			...Tools.copyHash(f.event, true), id: 'node_update_probe',
			workflow: graph({ ...data, update_event: { workflow: replacement } })
		});
		assert.equal(response.code, 0, 'ordinary user can create the workflow');
		var saved = Tools.findObject(api.events, { id: 'node_update_probe' });
		assert.equal(saved.workflow.nodes[1].data.params.script, 'default script', 'normal input respects the Plugin lock');
		assert.ok(saved.workflow.nodes[1].data.update_event, 'unknown properties remain on the stored node');
		var original = Tools.copyHash(saved, true);
		assert.equal(f.invoke('run_event', { id: saved.id }).code, 0);
		
		// The launch fixture captures jobs before normal runtime IDs are assigned.
		var parent = f.jobs[0];
		Object.assign(parent, { id: 'parent_probe', event: saved.id });
		parent.workflow.state = { step: {} };
		parent.workflow.jobs = {};
		api.jobDetails = { parent_probe: { workflowData: {} } };
		api.countTotalWFJobs = () => 0;
		api.logWorkflow = function() {};
		Workflows.prototype.runWFNode_job.call(api, { job: parent, node: parent.workflow.nodes[1] });
		var child = f.jobs[1];
		assert.equal(child.params.script, 'default script', 'child starts with the trusted default');
		
		// Exercise the real completion path. Job indexing can remain pending;
		// event updates run independently and must never be triggered here.
		var updates = [];
		var jobs = Object.assign(new Jobs(), {
			config: api.config, events: api.events, tags: [], jobDetails: {},
			getJobMetaMessage: api.getJobMetaMessage, smartSub: api.smartSub, messageSub: api.messageSub,
			prepJobLog(job, callback) { callback(); }, runJobActions(job, conditions, callback) { callback(); },
			logJob() {}, appendMetaLog() {}, calcAvgDiskNet() {}, updateDailyStat() {},
			doUserBroadcastAll() {}, logTransaction() {}, doUserBroadcastAllEvents() {},
			unbase: { insert() {} },
			storage: {
				listFindUpdate(key, criteria, update, callback) {
					updates.push(Tools.copyHash(update, true));
					Tools.mergeHashInto(saved, update);
					callback(null, saved);
				},
				listGet(key, start, length, callback) { callback(null, api.events); }
			}
		});
		Object.assign(child, { id: 'child_probe', started: Tools.timeNow(), code: 0 });
		jobs.jobDetails[child.id] = {};
		jobs.finishJob(child);
		assert.equal(updates.length, 0, 'node data cannot trigger an event update on completion');
		assert.deepEqual(saved, original, 'saved workflow remains unchanged');
		assert.equal(f.invoke('run_event', { id: saved.id }).code, 0);
		assert.equal(f.jobs[2].workflow.nodes[1].data.params.script, 'default script', 'next run still uses the trusted script');
	},
	
	async function test_workflow_job_node_copy_preserves_settings_and_context(test) {
		// Compare a normal node with an older stored node containing injected
		// runtime/output fields. Both must launch exactly the same trusted job.
		var f = createActionAPIFixture('workflow');
		var api = f.api;
		var settings = {
			params: { script: 'trusted script', annotate: false, payload: { update_event: 'ordinary nested data' } },
			targets: ['param_group'], expression: 'true', algo: 'random', tags: ['test'],
			label: 'Task', icon: 'console', category: 'param_cat', plugin: 'param_plugin'
		};
		var parent = {
			id: 'parent', event: f.event.id, params: {}, now: 12345,
			test: true, test_actions: false, test_limits: false, test_conditions: ['success'], invisible: true, ephemeral: true,
			workflow: { state: { step: {} }, jobs: {}, nodes: [
				{ id: 'limit', type: 'limit', data: { type: 'time', enabled: true, duration: 60 } },
				{ id: 'action', type: 'action', data: { type: 'disable', enabled: true } }
			], connections: [{ source: 'step', dest: 'limit' }, { source: 'step', dest: 'action', condition: 'success' }] }
		};
		api.jobDetails = { parent: { workflowData: { trusted: true }, magic: { headers: { example: 'trusted' } } } };
		api.countTotalWFJobs = () => 0;
		api.logWorkflow = function() {};
		var overrides = { input: { data: { trusted: 'input' } }, until: 12345 };
		function launch(data) {
			Workflows.prototype.runWFNode_job.call(api, { job: parent, node: { id: 'step', data }, overrides });
			return f.jobs[f.jobs.length - 1];
		}
		var normal = launch(settings);
		var polluted = { ...settings, ...getReservedEventJobData(),
			id: 'forged_id', username: 'admin', fields: [{ id: 'forged' }], uid: '0', clear_alert: 'forged_alert',
			output: 'forged output', magic: { forged: true }, custom_property: 'stored metadata'
		};
		var original = Tools.copyHash(polluted, true);
		var child = launch(polluted);
		assert.deepEqual(child, normal, 'unknown node properties cannot influence the launched job');
		assert.deepEqual(polluted, original, 'stored node data is not rewritten');
		assert.deepEqual(child.params, settings.params, 'Plugin parameters and nested data are preserved');
		for (var key of ['targets', 'expression', 'algo', 'tags', 'category', 'plugin']) assert.deepEqual(child[key], settings[key], key + ' is preserved');
		assert.equal(child.plabel, settings.label, 'node label becomes the child label');
		assert.equal(child.picon, settings.icon, 'node icon becomes the child icon');
		assert.deepEqual(child.input, overrides.input, 'inherited input is preserved');
		assert.equal(child.until, overrides.until, 'controller delay is preserved');
		assert.equal(child.actions[0].type, 'disable', 'attached actions are preserved');
		assert.equal(child.limits[0].duration, 60, 'attached limits are preserved');
		assert.deepEqual(child.magic, api.jobDetails.parent.magic, 'trusted Magic metadata is preserved');
		assert.equal(child.test_actions, false, 'parent test flags override node data');
		assert.equal(child.invisible, true);
		assert.equal(child.ephemeral, true);
		child.params.payload.update_event = 'changed child data';
		assert.equal(polluted.params.payload.update_event, 'ordinary nested data', 'node parameters are deeply copied');
		
		// Retargeting and replay still use their existing runtime paths.
		parent.params._xy_override_algo = 'least_cpu';
		assert.equal(launch(settings).algo, 'least_cpu', 'documented retargeting still overrides node settings');
		var replay;
		api.replayWorkflowJob = opts => { replay = opts; };
		var count = f.jobs.length;
		var opts = { job: parent, node: { id: 'step', data: { replay: 'archived_job' } } };
		Workflows.prototype.runWFNode_job.call(api, opts);
		assert.equal(replay, opts, 'replay is dispatched before the filtered copy');
		assert.equal(f.jobs.length, count, 'replay does not launch a fresh job');
	},
	
	async function test_workflow_job_copy_uses_trusted_node_declarations(test) {
		// Scheduler and nested-workflow launches share this copy path. Sub-workflow
		// overrides accept only its saved Event fields, not forged node declarations.
		var f = createActionAPIFixture('workflow');
		f.target.type = 'workflow';
		f.target.plugin = '_workflow';
		f.event.workflow = { nodes: [{ id: 'nested', type: 'event', x: 0, y: 0, data: {
			event: f.target.id, fields: [{ id: 'NODE_OPTIONS', type: 'text' }],
			params: { caller: 'declared caller', script: 'untrusted', annotate: false, NODE_OPTIONS: 'untrusted' }
		} }], connections: [] };
		var original = Tools.copyHash(f.event, true);
		var job = f.api.copyEventForJob(f.event);
		assert.deepEqual(job.workflow.nodes[0].data.params, { caller: 'declared caller' });
		assert.deepEqual(f.event, original, 'copying for launch leaves the saved definition intact');
	},
	
	async function test_api_workflow_node_filter_preserves_access_checks(test) {
		// A rejected request must still report forbidden runtime targeting and leave saved data intact.
		for (var method of ['create_event', 'update_event', 'run_event', 'update_active_job']) {
			var f = createActionAPIFixture('workflow');
			var workflow = { nodes: [{ id: 'worker', type: 'job', x: 0, y: 0, data: {
				plugin: 'param_plugin', category: 'param_cat', targets: ['param_group'],
				params: { script: 'valid script', NODE_OPTIONS: 'untrusted', _xy_override_targets: 'param_group' }
			} }], connections: [] };
			var params = (method == 'create_event') ? { ...Tools.copyHash(f.event, true), id: 'new_workflow', workflow } : { id: f.event.id, workflow };
			var original = Tools.copyHash(f.event, true);
			assert.equal(f.invoke(method, params).code, 'access', method + ': targeting is rejected before filtering');
			assert.equal(f.writes.length + f.jobs.length, 0, method + ': no write or launch');
			assert.deepEqual(f.event, original, method + ': saved data remains intact');
		}
	},
	
	async function test_api_run_event_ignores_legacy_parameter_keys(test) {
		// Slash keys must not mutate prototypes, bypass locks or replace nested JSON values.
		for (var transport of ['post', 'query', 'json']) {
			var fixture = createParamAPIFixture();
			delete fixture.user.privileges.admin; // Match ordinary users without an explicit admin flag.
			var incoming = {
				id: fixture.event.id, targets: ['param_group'],
				params: { caller: 'nested caller', count: 0, script: 'untrusted script', annotate: false },
				'__proto__/admin': { path: '/nonexistent' },
				'params/caller': 'legacy caller', 'params/script': 'legacy script',
				'targets/0': 'outside_group'
			};
			var params = (transport == 'post') ? incoming : { id: fixture.event.id };
			var query = (transport == 'query') ? incoming : {};
			if (transport == 'json') params.json = JSON.stringify(incoming);
			
			// Restore the shared prototype even if a regression reintroduces the unsafe assignment.
			var original_admin = Object.getOwnPropertyDescriptor(Object.prototype, 'admin');
			try {
				assert.equal(fixture.invoke('run_event', params, query).code, 0, transport + ' succeeds');
				assert.deepEqual(Object.getOwnPropertyDescriptor(Object.prototype, 'admin'), original_admin, 'prototype is unchanged');
				assert.ok(!fixture.api.getComputedPrivileges(fixture.user).admin, 'caller remains non-admin');
				var job = fixture.jobs[0];
				assert.equal(job.params.script, 'trusted script', 'locked script cannot be overridden');
				assert.equal(job.params.caller, 'nested caller', 'nested JSON takes effect without slash expansion');
				assert.equal(job.params.count, 0, 'nested numeric value survives');
				assert.equal(job.params.annotate, false, 'nested boolean value survives');
				assert.deepEqual(job.targets, ['param_group'], 'slash keys cannot replace validated targets');
				assert.ok(!Object.keys(job).some(key => key.includes('/')), 'slash keys are not copied into jobs');
			}
			finally {
				if (original_admin) Object.defineProperty(Object.prototype, 'admin', original_admin);
				else delete Object.prototype.admin;
			}
		}
	},
	
	async function test_api_preserves_declared_toolset_subfields(test) {
		var fixture = createParamAPIFixture();
		var dates = { startdate: '2026-12-01', enddate: '2026-12-09' };
		var plugin = fixture.api.plugins[0];
		plugin.params.push(createBackfillToolset());
		
		// Persist flattened plugin params when creating and editing an event.
		var response = fixture.invoke('create_event', {
			...fixture.event, id: 'backfill_event', params: { mode: 'backfill', ...dates, script: 'trusted script', undeclared: 'discard' }
		});
		assert.equal(response.code, 0, response.description);
		assert.deepEqual(fixture.writes[0].params, { mode: 'backfill', ...dates, script: 'default script' });
		
		response = fixture.invoke('update_event', {
			id: fixture.event.id, params: { mode: 'backfill', ...dates, script: 'trusted script', undeclared: 'discard' }
		});
		assert.equal(response.code, 0, response.description);
		assert.deepEqual(fixture.writes[1].params, { mode: 'backfill', ...dates, script: 'trusted script' });
		
		// A manual run can override just the dates and use the saved selection.
		assert.equal(fixture.invoke('run_event', {
			id: fixture.event.id, params: { ...dates, startdate: '2026-12-02', undeclared: 'discard' }
		}).code, 0);
		var job = fixture.jobs[0];
		assert.equal(job.params.mode, 'backfill');
		assert.equal(job.params.startdate, '2026-12-02');
		assert.equal(job.params.enddate, dates.enddate);
		assert.ok(!Object.hasOwn(job.params, 'undeclared'));
		
		// Resume can update a declared date without resending the selector.
		Object.assign(job, { id: 'param_job', suspended: true, actions: [{ type: 'suspend', active: true, date: Tools.timeNow(true) }] });
		fixture.api.activeJobs = { [job.id]: job };
		fixture.api.jobDetails = { [job.id]: {} };
		assert.equal(fixture.invoke('resume_job', {
			id: job.id, params: { enddate: '2026-12-10', undeclared: 'discard' }
		}).code, 0);
		assert.equal(job.params.enddate, '2026-12-10');
		assert.ok(!Object.hasOwn(job.params, 'undeclared'));
	},
	
	async function test_api_run_event_accepts_event_toolset_subfields(test) {
		// Match the manual run form, which sends both dates alongside the selector.
		var fixture = createParamAPIFixture();
		fixture.event.fields.push(createBackfillToolset());
		var params = { mode: 'backfill', startdate: '2026-12-01', enddate: '2026-12-09' };
		var response = fixture.invoke('run_event', { id: fixture.event.id, params: { ...params, undeclared: 'discard' } });
		assert.equal(response.code, 0, response.description);
		var job = fixture.jobs[0];
		assert.equal(job.params.mode, params.mode);
		assert.equal(job.params.startdate, params.startdate);
		assert.equal(job.params.enddate, params.enddate);
		assert.ok(!Object.hasOwn(job.params, 'undeclared'));
	},
	
	async function test_api_resume_job_filters_undeclared_params(test) {
		// A resume may change declared values, but cannot introduce new process
		// environment names or replace trusted saved-only parameters.
		for (var type of ['event', 'workflow']) {
			for (var admin of [false, true]) {
				var fixture = createParamAPIFixture(type, admin);
				fixture.user.privileges = { admin, run_jobs: true };
				var job = Tools.copyHash(fixture.event, true);
				Object.assign(job, { id: 'param_job', suspended: true, actions: [{ type: 'suspend', active: true, date: Tools.timeNow(true) }] });
				fixture.api.activeJobs = { param_job: job };
				fixture.api.jobDetails = { param_job: {} };
				var params = { LD_PRELOAD: 'untrusted', NODE_OPTIONS: 'untrusted', BASH_ENV: 'untrusted', PATH: 'untrusted', 'BASH-ENV': 'untrusted', constructor: 'untrusted', saved_only: 'untrusted', caller: '', count: 0, script: 'replacement script', annotate: false };
				
				assert.equal(fixture.invoke('resume_job', { id: job.id, params }).code, 0, 'resume succeeds');
				for (var key of ['LD_PRELOAD', 'NODE_OPTIONS', 'BASH_ENV', 'PATH', 'BASH-ENV', 'constructor']) {
					assert.ok(!Object.hasOwn(job.params, key), key + ' cannot become a job parameter');
				}
				assert.equal(job.params.saved_only, 'trusted saved value', 'existing saved-only value is preserved');
				assert.equal(job.params.caller, '', 'declared empty string survives');
				assert.equal(job.params.count, 0, 'declared zero survives');
				assert.ok(!job.suspended, 'job is resumed');
				if (type == 'event') {
					assert.equal(job.params.script, admin ? 'replacement script' : 'trusted script', 'locks retain their existing behavior');
					assert.equal(job.params.annotate, false, 'declared plugin parameter survives');
				}
				else assert.ok(!Object.hasOwn(job.params, 'script') && !Object.hasOwn(job.params, 'annotate'), 'workflows only accept Event fields');
			}
		}
	},
	
	async function test_api_event_writes_filter_undeclared_params(test) {
		// Both persistence routes filter explicit incoming params. Updates use
		// the effective field/plugin definitions, including sparse requests.
		for (var method of ['create_event', 'update_event']) {
			for (var type of ['event', 'workflow']) {
				for (var admin of [false, true]) {
					var fixture = createParamAPIFixture(type, admin);
					var params = (method == 'create_event') ? Tools.copyHash(fixture.event, true) : { id: fixture.event.id };
					if (method == 'create_event') params.id = 'new_param_event';
					params.params = { LD_PRELOAD: 'untrusted', NODE_OPTIONS: 'untrusted', BASH_ENV: 'untrusted', PATH: 'untrusted', 'BASH-ENV': 'untrusted', constructor: 'untrusted', saved_only: 'untrusted', caller: '', count: 0, script: 'replacement script', annotate: false };
					
					assert.equal(fixture.invoke(method, params).code, 0, method + ': ' + type + ' succeeds');
					var saved = fixture.writes[0];
					for (var key of ['LD_PRELOAD', 'NODE_OPTIONS', 'BASH_ENV', 'PATH', 'BASH-ENV', 'constructor', 'saved_only']) {
						assert.ok(!Object.hasOwn(saved.params, key), key + ' cannot be persisted without a declaration');
					}
					assert.equal(saved.params.caller, '', 'declared empty string is persisted');
					assert.equal(saved.params.count, 0, 'declared zero is persisted');
					if (type == 'event') {
						assert.equal(saved.params.script, admin ? 'replacement script' : (method == 'create_event') ? 'default script' : 'trusted script', 'locked values retain their existing behavior');
						assert.equal(saved.params.annotate, false, 'declared false is persisted');
					}
					else assert.ok(!Object.hasOwn(saved.params, 'script') && !Object.hasOwn(saved.params, 'annotate'), 'workflows only persist Event fields');
				}
			}
		}
		
		var fixture = createParamAPIFixture();
		assert.equal(fixture.invoke('update_event', { id: fixture.event.id, title: 'Sparse update' }).code, 0);
		assert.equal(fixture.writes[0].params.saved_only, 'trusted saved value', 'omitted params preserve saved values');
	},
	
	async function test_api_param_filter_uses_effective_declarations(test) {
		// Plugin switches use the selected plugin's schema. Field edits on the
		// persistence route use the new declarations supplied with the update.
		for (var method of ['run_event', 'update_event']) {
			var fixture = createParamAPIFixture();
			fixture.api.plugins.push({ id: 'other_plugin', params: [{ id: 'other', value: 'default' }] });
			assert.equal(fixture.invoke(method, { id: fixture.event.id, plugin: 'other_plugin', params: { other: 'accepted', annotate: false, LD_PRELOAD: 'untrusted' } }).code, 0);
			var result = (method == 'run_event') ? fixture.jobs[0] : fixture.writes[0];
			assert.equal(result.params.other, 'accepted', 'new plugin parameter is accepted');
			assert.ok(!Object.hasOwn(result.params, 'LD_PRELOAD'), 'unknown name remains filtered');
			if (method == 'update_event') assert.ok(!Object.hasOwn(result.params, 'annotate'), 'old plugin does not authorize incoming names');
		}
		
		var fixture = createParamAPIFixture();
		assert.equal(fixture.invoke('update_event', {
			id: fixture.event.id, fields: [{ id: 'new_field', type: 'text' }],
			params: { script: 'trusted script', new_field: 'accepted', caller: 'removed field' }
		}).code, 0);
		assert.equal(fixture.writes[0].params.new_field, 'accepted', 'new field declaration is used');
		assert.ok(!Object.hasOwn(fixture.writes[0].params, 'caller'), 'removed field no longer authorizes incoming names');
	},

	async function test_api_get_events(test) {
		// list all events
		let { data } = await this.request.json( this.api_url + '/app/get_events/v1', {} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},

	async function test_api_get_event_missing_param(test) {
		// missing id param
		let { data } = await this.request.json( this.api_url + '/app/get_event/v1', {} );
		assert.ok( !!data.code, "expected error for missing id" );
	},

	async function test_api_create_event_missing_plugin(test) {
		// create event missing plugin should error (non-workflow)
		let { data } = await this.request.json( this.api_url + '/app/create_event/v1', {
			"title": "Bad Event",
			"enabled": true,
			"category": this.category_final_id || 'general',
			"targets": ["main"]
		});
		assert.ok( !!data.code, "expected error for missing plugin" );
	},

	async function test_api_create_event_missing_targets(test) {
		// create event missing targets should error (non-workflow)
		let { data } = await this.request.json( this.api_url + '/app/create_event/v1', {
			"title": "Bad Event 2",
			"enabled": true,
			"category": this.category_final_id || 'general',
			"plugin": "shellplug"
		});
		assert.ok( !!data.code, "expected error for missing targets" );
	},

	async function test_api_create_event_invalid_limit(test) {
		// invalid limit (duration must be number for time)
		const category_id = this.category_final_id || 'general';
		let { data } = await this.request.json( this.api_url + '/app/create_event/v1', {
			"title": "Bad Event 3",
			"enabled": true,
			"category": category_id,
			"targets": ["main"],
			"plugin": "shellplug",
			"limits": [ { enabled: true, type: 'time', duration: 'nope' } ]
		});
		assert.ok( !!data.code, "expected error for invalid limit" );
	},
	
	async function test_api_validate_job_rate_limits(test) {
		// Exercise rate-specific validation directly so the test does not need to
		// create and delete several otherwise-valid events.
		var api = createEventAPI();
		api.config = this.xy.config;
		api.api = { logError() {} };
		
		function validate(rate, window) {
			var last_error = '';
			var result = api.requireValidLimits({
				limits: [ { type: 'job', enabled: true, amount: 1, rate: rate, window: window } ]
			}, response => { last_error = response.description; });
			return { result, error: last_error };
		}
		
		// Zero disables the rate while preserving a valid stored window.  All
		// supported fixed-window durations should pass validation.
		[ 1, 60, 3600, 86400 ].forEach( function(window) {
			var check = validate(1, window);
			assert.equal( check.result, true, "accepted fixed rate window: " + window );
			assert.equal( check.error, '', "valid rate window produced no error: " + window );
		} );
		assert.equal( validate(0, 1).result, true, "zero rate is accepted as disabled" );
		
		var fractional = validate(1.5, 60);
		var negative = validate(-1, 60);
		var zero_window = validate(1, 0);
		var custom_window = validate(1, 300);
		assert.equal( fractional.result, false, "fractional rate is rejected" );
		assert.match( fractional.error, /non-negative integer/, "fractional rate returns the expected validation error" );
		assert.equal( negative.result, false, "negative rate is rejected" );
		assert.match( negative.error, /non-negative integer/, "negative rate returns the expected validation error" );
		assert.equal( zero_window.result, false, "zero-length rate window is rejected" );
		assert.match( zero_window.error, /positive number/, "zero-length window returns the expected validation error" );
		assert.equal( custom_window.result, false, "unsupported custom rate window is rejected" );
		assert.match( custom_window.error, /1, 60, 3600, or 86400/, "unsupported window returns the expected validation error" );
	},

	async function test_api_workflow_node_missing_required_params(test) {
		// Reproduce the approval_note crash for event, job and action-plugin nodes.
		// A field default does not satisfy required-value validation at this stage.
		for (var type of ['event', 'job', 'action']) {
			var validate = createWorkflowNodeValidationFixture(type, [
				{ id: 'approval_note', required: true, value: 'Ready for review' }
			]);
			var kind = (type == 'event') ? 'event' : (type == 'job') ? 'plugin' : 'action plugin';
			
			for (var params of [undefined, null, {}]) {
				var label = type + ': ' + JSON.stringify(params);
				var check = validate(params);
				assert.equal(check.result, false, label + ': missing required value fails validation');
				assert.equal(check.response.code, 'api', label + ': returns an API error without throwing');
				assert.equal(check.response.description,
					"Malformed workflow node #test_node: Missing required " + kind + " parameter 'approval_note'.",
					label + ': preserves the field-specific validation error');
			}
		}
	},
	
	async function test_api_workflow_node_missing_optional_params(test) {
		// Optional regex and range checks also read params. Missing values should
		// pass these checks, including nodes with no parameter definitions at all.
		for (var type of ['event', 'job', 'action']) {
			for (var fields of [[], [{ id: 'note', regex: '^approved$' }], [{ id: 'count', range: '1-5/1' }]]) {
				var validate = createWorkflowNodeValidationFixture(type, fields);
				for (var params of [undefined, null, {}]) {
					var check = validate(params);
					assert.equal(check.result, true, type + ': omitted optional params pass validation');
					assert.equal(check.response, null, type + ': no API error for optional params');
					assert.deepEqual(check.data.params, {}, type + ': later node processing receives an object');
				}
			}
		}
	},
	
	async function test_api_workflow_node_invalid_params_type(test) {
		// Empty schemas must not let malformed containers bypass the object guard.
		for (var type of ['event', 'job', 'action']) {
			var validate = createWorkflowNodeValidationFixture(type, []);
			for (var params of [[], 'invalid', '', 42, 0, true, false]) {
				var check = validate(params);
				assert.equal(check.result, false, type + ': invalid params type fails validation');
				assert.equal(check.response.code, 'api', type + ': invalid params returns an API error');
				assert.match(check.response.description, /Node data\.params is not an object/, type + ': identifies malformed params');
			}
		}
	},
	
	async function test_api_workflow_node_supplied_params(test) {
		// Normal values and the existing required, regex, range and reserved-key
		// checks must keep working after normalizing missing parameter objects.
		for (var type of ['event', 'job', 'action']) {
			var validate = createWorkflowNodeValidationFixture(type, [
				{ id: 'count', required: true, regex: '^\\d+$', range: '1-5/1' }
			]);
			// A parameter named length is valid and does not make this an array.
			var params = { count: '3', extra: 'preserved', length: 10 };
			var check = validate(params);
			assert.equal(check.result, true, type + ': supplied params pass validation');
			assert.equal(check.response, null, type + ': valid params produce no API error');
			assert.deepEqual(check.data.params, { count: '3', extra: 'preserved', length: 10 }, type + ': supplied values are preserved');
			
			for (var invalid of [{ count: '' }, { count: 'abc' }, { count: '9' }, { count: '3', _xy_override_plugin: 'other' }]) {
				check = validate(invalid);
				assert.equal(check.result, false, type + ': invalid supplied values still fail validation');
				assert.equal(check.response.code, 'api', type + ': invalid supplied values return an API error');
			}
		}
	},
	
	async function test_api_create_event_invalid_action(test) {
		// invalid action (email requires users array or email string)
		const category_id = this.category_final_id || 'general';
		let { data } = await this.request.json( this.api_url + '/app/create_event/v1', {
			"title": "Bad Event 4",
			"enabled": true,
			"category": category_id,
			"targets": ["main"],
			"plugin": "shellplug",
			"actions": [ { enabled: true, condition: 'error', type: 'email' } ]
		});
		assert.ok( !!data.code, "expected error for invalid action" );
	},

	async function test_api_create_event(test) {
		// create new event (non-workflow)
		const category_id = this.category_final_id || 'general';
		const single_epoch = 2000000037;
		const range_start = 2000000098;
		const range_end = 2000003729;
		const blackout_start = 2000000159;
		const blackout_end = 2000007359;
		let { data } = await this.request.json( this.api_url + '/app/create_event/v1', {
			"title": "Unit Test Event",
			"enabled": true,
			"category": category_id,
			"targets": ["main"],
			"algo": "random",
			"plugin": "shellplug",
			"params": { "script": "#!/bin/bash\necho hello\n", "annotate": false, "json": false },
			"limits": [ { enabled: true, type: 'time', duration: 60 } ],
			"actions": [ { enabled: true, condition: 'error', type: 'email', users: ['admin'] } ],
			"triggers": [
				{ "type": "manual", "enabled": true },
				{ "type": "single", "enabled": true, "epoch": single_epoch },
				{ "type": "range", "enabled": true, "start": range_start, "end": range_end },
				{ "type": "blackout", "enabled": true, "start": blackout_start, "end": blackout_end }
			],
			"notes": "Created by unit tests"
		});
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.event && data.event.id, "expected event in response" );
		
		// Calendar boundary epochs should be floored to whole minutes on create.
		let single = Tools.findObject( data.event.triggers, { type: 'single' } );
		let range = Tools.findObject( data.event.triggers, { type: 'range' } );
		let blackout = Tools.findObject( data.event.triggers, { type: 'blackout' } );
		assert.equal( single.epoch, Math.floor(single_epoch / 60) * 60, "single shot epoch should be minute-aligned" );
		assert.equal( range.start, Math.floor(range_start / 60) * 60, "range start should be minute-aligned" );
		assert.equal( range.end, Math.floor(range_end / 60) * 60, "range end should be minute-aligned" );
		assert.equal( blackout.start, Math.floor(blackout_start / 60) * 60, "blackout start should be minute-aligned" );
		assert.equal( blackout.end, Math.floor(blackout_end / 60) * 60, "blackout end should be minute-aligned" );
		this.event_id = data.event.id;
	},
	
	async function test_api_create_wait_event(test) {
		// Create a dedicated Event with both Manual and Magic Link triggers so
		// the two synchronous API variants can share the same fixture.
		this.wait_event_id = 'wait_api_test';
		this.wait_magic_key = 'unit-test-wait-magic-key';
		
		let { data } = await this.request.json( this.api_url + '/app/create_event/v1', {
			id: this.wait_event_id,
			title: 'Wait API Test Event',
			enabled: true,
			category: this.category_final_id || 'general',
			targets: ['main'],
			algo: 'random',
			plugin: 'shellplug',
			params: { script: "#!/bin/bash\necho hello\n", annotate: false, json: false },
			fields: [
				{ id: 'duration', type: 'text', value: '1' },
				{ id: 'caller', type: 'text', value: '' },
				{ id: 'output_file', type: 'text', value: '' }
			],
			limits: [],
			actions: [],
			triggers: [
				{ type: 'manual', enabled: true },
				{ type: 'magic', enabled: true, key: this.wait_magic_key }
			],
			notes: 'Created by wait API unit tests'
		});
		
		assert.equal( data.code, 0, 'successful wait Event creation' );
		assert.equal( data.event.id, this.wait_event_id, 'expected wait Event ID' );
		assert.ok( Tools.findObject(data.event.triggers, { type: 'magic' }).token, 'Magic Link key was hashed' );
	},
	
	async function test_api_event_launch_rejects_malformed_inline_json(test) {
		// An inline envelope must be a nonblank string containing a JSON object.
		var manual = createParamAPIFixture();
		var magic = createMagicAPIFixture();
		for (var json of ['', ' ', false, null, {}, '[]', 'null', '{']) {
			assert.equal(manual.invoke('run_event', { id: manual.event.id, json }).code, 'api');
			assert.equal(magic.invoke({ json }).code, 'api');
		}
		assert.equal(manual.jobs.length, 0);
		assert.equal(magic.jobs.length, 0);
	},
	
	async function test_api_magic_filters_undefined_params(test) {
		// Unknown names stay available as request metadata, but never become
		// job params or process environment variables, regardless of transport.
		// Include normalized env names, prototype names and a saved-only default:
		// saved values are trusted, but do not authorize caller-supplied overrides.
		for (var type of ['event', 'workflow']) {
			var keys = ['BASH_ENV', 'LD_PRELOAD', 'PATH', 'NODE_OPTIONS', 'BASH-ENV', 'unknown', 'constructor', 'saved_only'];
			if (type == 'workflow') keys.push('annotate');
			
			for (var key of keys) {
				var incoming = { [key]: 'untrusted' };
				for (var transport of ['query', 'post', 'json']) {
					var fixture = createMagicAPIFixture(type);
					var params = (transport == 'post') ? incoming : (transport == 'json') ? { json: JSON.stringify(incoming) } : {};
					var query = (transport == 'query') ? incoming : {};
					var response = fixture.invoke(params, query);
					
					assert.equal(response.code, 0, type + ': accepts request with ' + key + ' via ' + transport);
					assert.equal(fixture.jobs.length, 1, 'filtered request launches exactly one job');
					var job = fixture.jobs[0];
					if (key == 'saved_only') assert.equal(job.params[key], 'saved default', 'unknown caller name cannot replace a trusted saved value');
					else assert.ok(!Object.hasOwn(job.params, key), 'unknown caller name is absent from job params');
					assert.deepEqual(job.magic.params, params, 'original POST params remain available as metadata');
					assert.deepEqual(job.magic.query, query, 'original query params remain available as metadata');
				}
			}
		}
	},
	
	async function test_api_magic_request_metadata(test) {
		// The retained body must survive job JSON serialization exactly, including
		// whitespace, escaped values and Unicode that would change if reserialized.
		var body = Buffer.from('{\r\n\t"caller": "café 漢字 😀 e\u0301",\r\n\t"count": "2", "script": "untrusted", "BASH_ENV": "untrusted",\r\n\t"escaped": "\\u0061\\n", "input": { "data": { "value": 42 } }\r\n}\n');
		var signature = crypto.createHmac('sha256', 'magic-test-secret').update(body).digest('hex');
		var sensitive = ['x-api-key', 'x-session-id', 'x-csrf-token', 'authorization', 'proxy-authorization', 'cookie'];
		var headers = { 'content-type': 'application/json; charset=utf-8', 'linear-signature': signature, 'x-custom': 'keep me' };
		sensitive.forEach(function(key) { headers[key] = 'synthetic secret'; });
		var original_headers = Tools.copyHash(headers, true);
		
		for (var type of ['event', 'workflow']) {
			var fixture = createMagicAPIFixture(type);
			var params = JSON.parse(body.toString('utf8'));
			var query = { caller: 'query caller', unknown: 'query data' };
			assert.equal(fixture.invoke(params, query, { headers, body }).code, 0, 'signed request launches a job');
			var job = fixture.jobs[0];
			var magic = JSON.parse(JSON.stringify(job)).magic;
			
			assert.equal(magic.body, body.toString('utf8'), 'body is the original UTF-8 string');
			assert.deepEqual(Buffer.from(magic.body, 'utf8'), body, 'JSON transport preserves the original bytes');
			assert.equal(crypto.createHmac('sha256', 'magic-test-secret').update(magic.body, 'utf8').digest('hex'), signature, 'original signature still verifies');
			assert.equal(magic.headers['linear-signature'], signature, 'signature header is retained');
			assert.equal(magic.headers['x-custom'], 'keep me', 'ordinary header is retained');
			sensitive.forEach(function(key) { assert.ok(!Object.hasOwn(magic.headers, key), key + ' is scrubbed'); });
			assert.deepEqual(headers, original_headers, 'live request headers are unchanged');
			assert.deepEqual(magic.params, params, 'parsed POST data is retained before parameter filtering');
			assert.deepEqual(magic.query, query, 'query data is kept separate from POST data');
			assert.equal(job.params.caller, 'query caller', 'existing query precedence is preserved');
			assert.ok(!Object.hasOwn(job.params, 'BASH_ENV') && !Object.hasOwn(job.params, 'unknown'), 'metadata does not become arbitrary job params');
			assert.deepEqual(job.input, params.input, 'input handling is unchanged');
			if (type == 'event') assert.equal(job.params.script, fixture.event.params.script, 'locked value is preserved separately from the request');
		}
	},
	
	async function test_api_magic_body_availability(test) {
		// Raw-body requests should keep only the UTF-8 string, not a redundant
		// Buffer in magic.params. A caller's ordinary JSON field named raw stays.
		var cases = [
			{ params: { caller: 'form caller' }, body: undefined, expected: null },
			{ params: { raw: Buffer.alloc(0) }, body: Buffer.alloc(0), expected: '' },
			{ params: { raw: Buffer.from('raw text: café\n') }, body: Buffer.from('raw text: café\n'), expected: 'raw text: café\n' },
			{ params: { raw: 'JSON field' }, body: Buffer.from('{"raw":"JSON field"}'), expected: '{"raw":"JSON field"}' }
		];
		
		for (var item of cases) {
			var fixture = createMagicAPIFixture();
			assert.equal(fixture.invoke(item.params, {}, { body: item.body }).code, 0, 'request is accepted');
			var magic = fixture.jobs[0].magic;
			assert.equal(magic.body, item.expected, 'body distinguishes absent, empty and populated payloads');
			if (item.params.raw == 'JSON field') assert.equal(magic.params.raw, 'JSON field', 'ordinary JSON raw field is preserved');
			else assert.ok(!Object.hasOwn(magic.params, 'raw'), 'raw Buffer is not duplicated in metadata');
		}
	},
	
	async function test_api_magic_preserves_declared_params_and_input(test) {
		// Declared event fields and plugin params remain usable through all three
		// transports. Locked values and saved defaults still come from the Event.
		for (var type of ['event', 'workflow']) {
			for (var transport of ['query', 'post', 'json']) {
				var fixture = createMagicAPIFixture(type);
				var input = { data: { BASH_ENV: 'input data', unknown: { nested: true } }, files: [] };
				var incoming = { caller: 'magic caller', count: '2', input: input };
				if (type == 'event') Object.assign(incoming, { script: 'untrusted replacement', annotate: true });
				var params = (transport == 'post') ? incoming : (transport == 'json') ? { json: JSON.stringify(incoming) } : {};
				var query = (transport == 'query') ? incoming : {};
				var response = fixture.invoke(params, query);
				
				assert.equal(response.code, 0, type + ': accepts declared params via ' + transport);
				assert.equal(fixture.jobs.length, 1, 'valid request launches exactly one job');
				var job = fixture.jobs[0];
				assert.equal(job.params.caller, 'magic caller', 'declared Event field is preserved');
				assert.equal(job.params.count, '2', 'declared value passes regex validation');
				assert.equal(job.params.saved_only, 'saved default', 'saved undeclared defaults remain intact');
				assert.deepEqual(job.input, input, 'input data and files remain separate and intact');
				assert.ok(!('input' in job.params) && !('BASH_ENV' in job.params), 'input is not merged into job params');
				assert.equal(fixture.event.fields[0].value, 'default caller', 'saved field default is unchanged');
				
				if (type == 'event') {
					assert.equal(job.params.script, fixture.event.params.script, 'locked plugin value cannot be overridden');
					assert.equal(job.params.annotate, true, 'unlocked plugin parameter is preserved');
					assert.equal(fixture.event.params.annotate, false, 'saved plugin value is unchanged');
				}
				else assert.equal(job.workflow.start, 'magic_test_trigger', 'workflow still starts at its Magic Link trigger');
			}
		}
		
		var fixture = createMagicAPIFixture();
		assert.equal(fixture.invoke().code, 0, 'empty request accepts saved defaults');
		assert.equal(fixture.jobs[0].params.caller, 'default caller', 'missing Event field uses its default');
		assert.equal(fixture.jobs[0].params.count, '1', 'missing required field uses its default');
		assert.equal(fixture.jobs[0].input, null, 'missing input remains null');
	},
	
	async function test_api_magic_preserves_declared_toolset_subfields(test) {
		var fixture = createMagicAPIFixture('workflow');
		fixture.event.fields.push(createBackfillToolset());
		var params = { mode: 'backfill', startdate: '2026-12-01', enddate: '2026-12-09', undeclared: 'discard' };
		assert.equal(fixture.invoke(params).code, 0);
		var job = fixture.jobs[0];
		assert.equal(job.params.mode, params.mode);
		assert.equal(job.params.startdate, params.startdate);
		assert.equal(job.params.enddate, params.enddate);
		assert.ok(!Object.hasOwn(job.params, 'undeclared'));
	},
	
	async function test_api_magic_preserves_parameter_validation(test) {
		// The name allowlist supplements existing validation, including reserved
		// overrides that must fail even when a legacy Event declares that field.
		var fixture = createMagicAPIFixture();
		for (var invalid of [
			{ params: { count: '' }, message: 'is required' },
			{ params: { count: 'invalid' }, message: 'value is invalid' },
			{ params: { input: 'invalid' }, message: 'must be object' }
		]) {
			var response = fixture.invoke(invalid.params);
			assert.equal(response.code, 'api', 'invalid value is rejected');
			assert.ok(response.description.includes(invalid.message), 'existing validation explains the rejection');
			assert.equal(fixture.jobs.length, 0, 'validation failure never launches a job');
		}
		
		fixture.event.fields.push({ id: '_xy_override_uid', value: '' });
		var response = fixture.invoke({ _xy_override_uid: '0' });
		assert.equal(response.code, 'api', 'declared reserved override is rejected');
		assert.ok(response.description.includes('(reserved)'), 'reserved-key validation remains active');
		assert.equal(fixture.jobs.length, 0, 'reserved override never launches a job');
	},
	
	async function test_api_magic_filters_undefined_params_http(test) {
		// Exercise query, JSON and the legacy JSON wrapper through the real HTTP
		// API. Wait for completion so no background jobs outlive the shared Event.
		var url = this.api_url + '/app/magic/v1/' + encodeURIComponent(this.wait_magic_key) + '/wait';
		var options = { headers: { 'X-Session-ID': '', Cookie: '' } };
		var responses = [
			await this.request.get(url + '?BASH_ENV=untrusted', options),
			await this.request.json(url, { LD_PRELOAD: 'untrusted' }, options),
			await this.request.json(url, { json: JSON.stringify({ PATH: 'untrusted' }) }, options)
		];
		
		for (var idx = 0; idx < responses.length; idx++) {
			var result = responses[idx];
			var data = Buffer.isBuffer(result.data) ? JSON.parse(result.data.toString('utf8')) : result.data;
			assert.equal(result.resp.statusCode, 200, 'unknown names do not reject webhook requests');
			assert.equal(data.code, 0, 'successful Magic Link response');
			assert.ok(data.job.id && data.job.final, 'request returns a completed Job');
			for (var key of ['BASH_ENV', 'LD_PRELOAD', 'PATH']) assert.ok(!Object.hasOwn(data.job.params, key), key + ' never reaches job params');
			if (idx == 0) assert.equal(data.job.magic.query.BASH_ENV, 'untrusted', 'unknown query name remains metadata');
			else if (idx == 1) assert.equal(data.job.magic.params.LD_PRELOAD, 'untrusted', 'unknown POST name remains metadata');
			else assert.equal(JSON.parse(data.job.magic.params.json).PATH, 'untrusted', 'original JSON wrapper remains metadata');
		}
	},
	
	async function test_api_magic_utf8_body_http(test) {
		// Send exact bytes through the real request parser, conductor storage and
		// satellite socket transport, rather than letting the HTTP client encode JSON.
		var body = Buffer.from('{\r\n\t"caller": "café 😀", "escaped": "\\u0061", "unknown": { "value": 42 }\r\n}\n');
		var signature = crypto.createHmac('sha256', 'magic-http-secret').update(body).digest('hex');
		var url = this.api_url + '/app/magic/v1/' + encodeURIComponent(this.wait_magic_key) + '/wait?caller=query&unknown=query';
		var received_magic = null;
		var original_launch = this.satellite.prepLaunchJob;
		var event_id = this.wait_event_id;
		this.satellite.prepLaunchJob = function(job, details, sec) {
			if (job.event == event_id) received_magic = Tools.copyHash(details.magic, true);
			return original_launch.call(this, job, details, sec);
		};
		
		try {
			let { resp, data } = await this.request.json(url, body, { headers: {
				'Content-Type': 'application/json; charset=utf-8',
				'Linear-Signature': signature, 'X-Session-ID': '', Cookie: ''
			} });
			assert.equal(resp.statusCode, 200, 'signed HTTP request succeeds');
			assert.equal(data.code, 0, 'successful Magic Link response');
			assert.ok(data.job.final, 'response contains the stored completed Job');
			assert.equal(data.job.magic.body, body.toString('utf8'), 'HTTP body is preserved exactly as UTF-8');
			assert.equal(crypto.createHmac('sha256', 'magic-http-secret').update(data.job.magic.body, 'utf8').digest('hex'), signature, 'signature survives the complete HTTP request');
			assert.equal(data.job.magic.headers['linear-signature'], signature, 'HTTP signature header is normalized and retained');
			assert.ok(!Object.hasOwn(data.job.magic.headers, 'x-session-id') && !Object.hasOwn(data.job.magic.headers, 'cookie'), 'credential headers are scrubbed');
			assert.deepEqual(data.job.magic.params, JSON.parse(body.toString('utf8')), 'original parsed POST data survives storage');
			assert.deepEqual(data.job.magic.query, { caller: 'query', unknown: 'query' }, 'query data survives independently');
			assert.equal(data.job.params.caller, 'query', 'declared query parameter still overrides POST');
			assert.ok(!Object.hasOwn(data.job.params, 'unknown'), 'unknown payload does not become a job parameter');
			assert.deepEqual(received_magic, data.job.magic, 'mock satellite received the original metadata in job details');
		}
		finally {
			this.satellite.prepLaunchJob = original_launch;
		}
	},
	
	async function test_api_run_event_wait(test) {
		// The /wait suffix should hold the request open and return the completed
		// Job instead of the usual background Job ID response.
		let { data } = await this.request.json( this.api_url + '/app/run_event/v1/wait', {
			id: this.wait_event_id,
			params: {
				duration: 1,
				caller: 'run_event',
				output_file: 'run-event-wait.txt'
			}
		});
		
		assert.equal( data.code, 0, 'successful run_event wait response' );
		assert.ok( data.job && data.job.id, 'response contains the completed Job' );
		assert.equal( data.job.event, this.wait_event_id, 'Job belongs to the requested Event' );
		assert.equal( data.job.params.caller, 'run_event', 'Event parameter override was preserved' );
		assert.equal( data.job.code, 0, 'Job completed successfully' );
		assert.equal( data.job.final, true, 'Job record is fully finalized' );
		assert.equal( data.job.data.num, 42, 'response includes Job output data' );
		assert.equal( data.job.files.length, 1, 'response includes Job output files' );
		assert.equal( data.job.files[0].filename, 'run-event-wait.txt', 'output filename is preserved' );
		assert.equal( data.job.files[0].path, 'files/jobs/' + data.job.id + '/unit-test/run-event-wait.txt', 'output file path is URL-ready' );
	},
	
	async function test_api_magic_204(test) {
		// Reuse the wait Event to verify empty HTTP 204 responses, both suffix
		// orders, and the different headers for background and completed Jobs.
		var base_url = this.api_url + '/app/magic/v1/' + encodeURIComponent(this.wait_magic_key);
		
		for (var suffix of ['/204', '/wait/204', '/204/wait']) {
			var do_wait = suffix.includes('/wait');
			
			// A query value containing /wait must remain an ordinary Job param.
			// Clear user credentials so the Magic Link token authenticates on its own.
			let { resp, data: raw_data } = await this.request.get(base_url + suffix + '?duration=1&caller=/wait', {
				headers: { 'X-Session-ID': '', Cookie: '' }
			});
			assert.equal( resp.statusCode, 204, suffix + ': HTTP 204 response' );
			assert.equal( raw_data.length, 0, suffix + ': empty response body' );
			
			var id = resp.headers['x-job-id'];
			assert.ok( id, suffix + ': Job ID header is present' );
			
			if (do_wait) {
				assert.equal( resp.headers['x-job-code'], '0', suffix + ': successful Job code header' );
				assert.equal( resp.headers['x-job-description'], 'Unit Test Job Complete', suffix + ': Job description header' );
				assert.equal( resp.headers['x-stream-token'], undefined, suffix + ': no background stream token' );
			}
			else {
				var stream_token = Tools.digestHex( id + this.xy.config.get('secret_key') + 'stream', 'sha256' );
				assert.equal( resp.headers['x-stream-token'], stream_token, suffix + ': valid stream token header' );
				assert.equal( resp.headers['x-job-code'], undefined, suffix + ': no completed Job code' );
				
				// Finish the background Job before the shared Event is deleted.
				await waitForJob(this, id);
			}
			
			// The waiting variants must already have a finalized Job when the
			// response arrives, and all variants must preserve query parameters.
			let { data } = await this.request.json( this.api_url + '/app/get_job/v1', { id: id } );
			assert.equal( data.code, 0, suffix + ': completed Job can be fetched' );
			assert.equal( data.job.final, true, suffix + ': Job is fully finalized' );
			assert.equal( data.job.event, this.wait_event_id, suffix + ': expected Event' );
			assert.equal( data.job.params.caller, '/wait', suffix + ': query parameter was preserved' );
		}
	},
	
	async function test_api_magic_wait(test) {
		// Magic Link parameters remain ordinary Event overrides, while /wait is
		// carried in the URL path and returns the same completed Job shape.
		var url = this.api_url + '/app/magic/v1/' + encodeURIComponent(this.wait_magic_key) + '/wait';
		url += '?duration=1&caller=magic&output_file=magic-wait.txt';
		
		// Magic Link auth remains independent of ordinary URL API key support.
		let { data: raw_data } = await this.request.get(url, {
			headers: { 'X-Session-ID': '', Cookie: '' }
		});
		let data = JSON.parse( raw_data.toString('utf8') );
		
		assert.equal( data.code, 0, 'successful Magic Link wait response' );
		assert.ok( data.job && data.job.id, 'response contains the completed Magic Link Job' );
		assert.equal( data.job.event, this.wait_event_id, 'Magic Link launched the expected Event' );
		assert.equal( data.job.source, 'magic', 'Job records the Magic Link source' );
		assert.equal( data.job.params.caller, 'magic', 'Magic Link query parameter was preserved' );
		assert.equal( data.job.code, 0, 'Magic Link Job completed successfully' );
		assert.equal( data.job.final, true, 'Magic Link Job record is fully finalized' );
		assert.equal( data.job.data.num, 42, 'response includes Magic Link Job output data' );
		assert.equal( data.job.files.length, 1, 'response includes Magic Link Job output files' );
		assert.equal( data.job.files[0].filename, 'magic-wait.txt', 'Magic Link output filename is preserved' );
		assert.equal( data.job.files[0].path, 'files/jobs/' + data.job.id + '/unit-test/magic-wait.txt', 'Magic Link output file path is URL-ready' );
	},
	
	async function test_api_delete_wait_event(test) {
		// Clean up the dedicated wait fixture after both endpoint variants run.
		let { data } = await this.request.json( this.api_url + '/app/delete_event/v1', {
			id: this.wait_event_id
		});
		
		assert.equal( data.code, 0, 'successful wait Event deletion' );
		delete this.wait_event_id;
		delete this.wait_magic_key;
	},

	async function test_api_get_new_event(test) {
		// fetch our new event
		let { data } = await this.request.json( this.api_url + '/app/get_event/v1', { id: this.event_id } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.event && data.event.id === this.event_id, "event id unexpected" );
		assert.ok( Array.isArray(data.jobs) && typeof data.queued === 'number', "expected jobs and queued in response" );
		assert.ok( Array.isArray(data.event.limits) && data.event.limits.length === 1, "expected one limit" );
		assert.ok( data.event.limits[0].type === 'time' && data.event.limits[0].duration === 60, "unexpected limit content" );
		assert.ok( Array.isArray(data.event.actions) && data.event.actions.length === 1, "expected one action" );
		assert.ok( data.event.actions[0].type === 'email' && data.event.actions[0].enabled === true, "unexpected action content" );
		
		// Verify the normalized trigger epochs were actually persisted.
		let single = Tools.findObject( data.event.triggers, { type: 'single' } );
		let range = Tools.findObject( data.event.triggers, { type: 'range' } );
		let blackout = Tools.findObject( data.event.triggers, { type: 'blackout' } );
		assert.equal( single.epoch % 60, 0, "persisted single shot epoch should be minute-aligned" );
		assert.equal( range.start % 60, 0, "persisted range start should be minute-aligned" );
		assert.equal( range.end % 60, 0, "persisted range end should be minute-aligned" );
		assert.equal( blackout.start % 60, 0, "persisted blackout start should be minute-aligned" );
		assert.equal( blackout.end % 60, 0, "persisted blackout end should be minute-aligned" );
	},

	async function test_api_event_rejects_reserved_job_override(test) {
		// Reserved _xy_override_* params cannot alter launch context or force a
		// server, regardless of account privileges. Validation is shared by APIs.
		let event = Tools.findObject( this.xy.events, { id: this.event_id } );
		for (var key of ['_xy_override_uid', '_xy_override_server']) {
			let error = null;
			let valid = this.xy.requireValidEventData(
				Tools.mergeHashes(event, { params: { [key]: '0' } }),
				function(data) { error = data; }
			);
			
			assert.ok( valid === false, "reserved job override should fail validation" );
			assert.ok( error && error.code === 'api', "expected api validation error" );
			assert.ok( error.description.match(/reserved/), "expected reserved-key error" );
		}
		
		for (var api of ['create_event', 'update_event', 'run_event']) {
			let { data } = await this.request.json( this.api_url + '/app/' + api + '/v1', {
				...event, params: { _xy_override_server: 'outside_server' }
			});
			assert.equal( data.code, 'api', "administrator cannot supply reserved server parameter to " + api );
			assert.ok( data.description.match(/reserved/), "API reports the reserved parameter" );
		}
	},

	async function test_api_update_event_missing_id(test) {
		// update without id should error
		let { data } = await this.request.json( this.api_url + '/app/update_event/v1', { title: 'oops' } );
		assert.ok( !!data.code, "expected error for missing id" );
	},

	async function test_api_update_event(test) {
		// update our event
		const single_epoch = 2000100037;
		const range_start = 2000100098;
		const range_end = 2000103729;
		const blackout_start = 2000100159;
		const blackout_end = 2000107359;
		let { data } = await this.request.json( this.api_url + '/app/update_event/v1', {
			id: this.event_id,
			title: 'UTE v2',
			notes: 'updated by tests',
			triggers: [
				{ type: 'manual', enabled: true },
				{ type: 'single', enabled: true, epoch: single_epoch },
				{ type: 'range', enabled: true, start: range_start, end: range_end },
				{ type: 'blackout', enabled: true, start: blackout_start, end: blackout_end }
			]
		});
		assert.ok( data.code === 0, "successful api response" );
		
		// The same minute normalization must apply when replacing triggers on update.
		let single = Tools.findObject( data.event.triggers, { type: 'single' } );
		let range = Tools.findObject( data.event.triggers, { type: 'range' } );
		let blackout = Tools.findObject( data.event.triggers, { type: 'blackout' } );
		assert.equal( single.epoch, Math.floor(single_epoch / 60) * 60, "updated single shot epoch should be minute-aligned" );
		assert.equal( range.start, Math.floor(range_start / 60) * 60, "updated range start should be minute-aligned" );
		assert.equal( range.end, Math.floor(range_end / 60) * 60, "updated range end should be minute-aligned" );
		assert.equal( blackout.start, Math.floor(blackout_start / 60) * 60, "updated blackout start should be minute-aligned" );
		assert.equal( blackout.end, Math.floor(blackout_end / 60) * 60, "updated blackout end should be minute-aligned" );
	},

	async function test_api_update_event_invalid_limit(test) {
		// invalid limit on update (file.amount must be number)
		let { data } = await this.request.json( this.api_url + '/app/update_event/v1', {
			id: this.event_id,
			limits: [ { enabled: true, type: 'file', amount: 'nope' } ]
		});
		assert.ok( !!data.code, "expected error for invalid limit on update" );
	},

	async function test_api_update_event_invalid_action(test) {
		// invalid action on update (invalid condition)
		let { data } = await this.request.json( this.api_url + '/app/update_event/v1', {
			id: this.event_id,
			actions: [ { enabled: true, condition: 'nope', type: 'email', users: ['admin'] } ]
		});
		assert.ok( !!data.code, "expected error for invalid action on update" );
	},

	async function test_api_update_event_locked_script_non_admin_api_key(test) {
		// create a non-admin API key that can edit events, but cannot edit locked params
		let created = await this.request.json( this.api_url + '/app/create_api_key/v1', {
			title: 'Unit Test Event Edit API Key',
			description: 'Created by event unit tests',
			active: 1,
			privileges: { edit_events: 1 }
		});
		assert.ok( created.data.code === 0, "successful api key creation" );
		assert.ok( created.data.api_key && created.data.api_key.id, "expected api key in response" );
		assert.ok( created.data.plain_key, "expected plain api key" );
		
		let api_key_id = created.data.api_key.id;
		let plain_key = created.data.plain_key;
		let original_script = "#!/bin/bash\necho hello\n";
		let hostile_script = "#!/bin/bash\necho pwned\n";
		let api_headers = {
			'X-Session-ID': '',
			'X-API-Key': plain_key
		};
		
		try {
			// sparse updates may omit the params object entirely, even though the
			// existing plugin has administrator-locked parameters to preserve
			let sparse = await this.request.json( this.api_url + '/app/update_event/v1', {
				id: this.event_id,
				notes: 'updated by tests'
			}, {
				headers: api_headers
			} );
			assert.ok( sparse.data.code === 0, "successful sparse non-admin api response" );
			assert.ok( sparse.data.event.params.script === original_script, "sparse update should preserve locked script" );
			assert.ok( sparse.data.event.params.annotate === false, "sparse update should preserve unlocked params too" );
			
			// attempt to bypass the admin lock by omitting plugin and sending a new script
			let { data } = await this.request.json( this.api_url + '/app/update_event/v1', {
				id: this.event_id,
				title: 'UTE v3',
				params: {
					script: hostile_script,
					annotate: true,
					json: false
				}
			}, {
				headers: api_headers
			} );
			assert.ok( data.code === 0, "successful non-admin api response" );
			assert.ok( data.event && data.event.title === 'UTE v3', "expected unlocked event title update" );
			assert.ok( data.event.params.script === original_script, "locked script should remain unchanged" );
			assert.ok( data.event.params.script !== hostile_script, "locked script should reject non-admin override" );
			assert.ok( data.event.params.annotate === true, "unlocked param should still update" );
			
			// verify the persisted event too, not just the update_event response
			let fetched = await this.request.json( this.api_url + '/app/get_event/v1', { id: this.event_id } );
			assert.ok( fetched.data.code === 0, "successful get_event response" );
			assert.ok( fetched.data.event.params.script === original_script, "persisted locked script should remain unchanged" );
			assert.ok( fetched.data.event.params.script !== hostile_script, "persisted locked script should reject non-admin override" );
			assert.ok( fetched.data.event.params.annotate === true, "persisted unlocked param should still update" );
		}
		finally {
			// clean up the temporary key even if the security assertion fails
			await this.request.json( this.api_url + '/app/delete_api_key/v1', { id: api_key_id } );
		}
	},
	
	async function test_api_get_updated_event(test) {
		// verify updates
		let { data } = await this.request.json( this.api_url + '/app/get_event/v1', { id: this.event_id } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.event && data.event.title === 'UTE v3', "unexpected event title" );
		assert.ok( data.event.notes === 'updated by tests', "unexpected event notes" );
		assert.ok( data.event.params.script === "#!/bin/bash\necho hello\n", "locked script should remain unchanged" );
	},

	async function test_api_get_event_history(test) {
		// fetch history for our event
		const url = this.api_url + '/app/get_event_history/v1';
		let { data } = await this.request.json( url, { id: this.event_id, limit: 50 } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		
		let { data: raw } = await this.request.get( url + '?id=' + encodeURIComponent(this.event_id) + '&offset=0&limit=1&sort_dir=-1' );
		let page = JSON.parse(raw.toString());
		assert.equal( page.code, 0 );
		assert.equal( page.rows.length, 1 );
		
		for (const params of [{ limit: '1row' }, { limit: 0 }, { offset: -1 }, { sort_by: [] }, { sort_dir: 2 }]) {
			let { data } = await this.request.json( url, { id: this.event_id, ...params } );
			assert.equal( data.code, 'api', 'rejected invalid event history options' );
		}
		assert.ok( data.list && (data.list.length >= 1), "expected at least one history record" );
	},

	async function test_api_run_workflow_preserves_locked_event_script(test) {
		// Reproduce issue #397: A workflow Event Node inherits its locked Shell
		// script from the linked Event, rather than storing it as a node override.
		const category_id = this.category_final_id || 'general';
		const trigger_node_id = 'nlockedtrigger';
		const event_node_id = 'nlockedevent';
		const original_script = "#!/bin/bash\necho hello\n";
		const hostile_script = "#!/bin/bash\necho pwned\n";
		const plugin_default_script = "#!/bin/sh\n\n# Enter your shell script code here";
		
		let created_workflow = await this.request.json( this.api_url + '/app/create_event/v1', {
			title: 'Locked Script Workflow Test',
			enabled: true,
			category: category_id,
			type: 'workflow',
			params: {},
			fields: [],
			limits: [],
			actions: [],
			triggers: [ { id: trigger_node_id, type: 'manual', enabled: true } ],
			workflow: {
				nodes: [
					{ id: trigger_node_id, type: 'trigger', x: 100, y: 100 },
					{
						id: event_node_id,
						type: 'event',
						data: {
							event: this.event_id,
							params: {},
							targets: [],
							algo: '',
							tags: []
						},
						x: 300,
						y: 100
					}
				],
				connections: [
					{ id: 'clockedscript', source: trigger_node_id, dest: event_node_id }
				]
			}
		});
		assert.ok( created_workflow.data.code === 0, "successful workflow creation" );
		assert.ok( created_workflow.data.event && created_workflow.data.event.id, "expected workflow in response" );
		
		let workflow = created_workflow.data.event;
		let workflow_id = workflow.id;
		let created_key = await this.request.json( this.api_url + '/app/create_api_key/v1', {
			title: 'Unit Test Workflow Run API Key',
			description: 'Created by event unit tests',
			active: 1,
			privileges: { run_jobs: 1 }
		});
		assert.ok( created_key.data.code === 0, "successful api key creation" );
		assert.ok( created_key.data.api_key && created_key.data.api_key.id, "expected api key in response" );
		assert.ok( created_key.data.plain_key, "expected plain api key" );
		
		let api_key_id = created_key.data.api_key.id;
		let plain_key = created_key.data.plain_key;
		
		try {
			// Match the browser's manual-run behavior by posting a full copy of the
			// workflow.  Also inject a hostile locked override to verify that the
			// server restores the original node state, which here means inheritance.
			let run_payload = Tools.copyHash(workflow, true);
			let event_node = Tools.findObject(run_payload.workflow.nodes, { id: event_node_id });
			event_node.data.params.script = hostile_script;
			
			let { data } = await this.request.json( this.api_url + '/app/run_event/v1', run_payload, {
				headers: {
					'X-Session-ID': '',
					'X-API-Key': plain_key
				}
			});
			assert.ok( data.code === 0, "successful non-admin workflow run" );
			assert.ok( data.id, "expected workflow job id in response" );
			
			// Wait for both the parent workflow and its child Event job to finish,
			// then inspect the exact params delivered to the child job.
			await waitForJob(this, data.id);
			let { data:parent_data } = await this.request.json( this.api_url + '/app/get_job', { id: data.id } );
			assert.ok( parent_data.code === 0 && parent_data.job, "expected completed workflow job" );
			assert.ok( parent_data.job.code === 0, "workflow completed successfully" );
			assert.ok( parent_data.job.workflow.jobs[event_node_id], "expected child job for Event Node" );
			assert.ok( parent_data.job.workflow.jobs[event_node_id].length === 1, "expected exactly one child job" );
			
			let child_job_id = parent_data.job.workflow.jobs[event_node_id][0].id;
			let { data:child_data } = await this.request.json( this.api_url + '/app/get_job', { id: child_job_id } );
			assert.ok( child_data.code === 0 && child_data.job, "expected completed child job" );
			assert.ok( child_data.job.params.script === original_script, "child job inherited the linked Event script" );
			assert.ok( child_data.job.params.script !== hostile_script, "locked runtime script override was rejected" );
			assert.ok( child_data.job.params.script !== plugin_default_script, "linked Event script was not replaced by Plugin default" );
		}
		finally {
			// Clean up temporary definitions even if one of the regression assertions fails.
			await this.request.json( this.api_url + '/app/delete_api_key/v1', { id: api_key_id } );
			await this.request.json( this.api_url + '/app/delete_event/v1', { id: workflow_id } );
		}
	},

	async function test_api_delete_event_missing_id(test) {
		// delete without id should error
		let { data } = await this.request.json( this.api_url + '/app/delete_event/v1', {} );
		assert.ok( !!data.code, "expected error for missing id" );
	},

	async function test_api_delete_event_nonexistent(test) {
		// delete non-existent event should error
		let { data } = await this.request.json( this.api_url + '/app/delete_event/v1', { id: 'nope' } );
		assert.ok( !!data.code, "expected error for missing event" );
	},

	async function test_api_delete_event(test) {
		// delete our event
		const url = this.api_url + '/app/delete_event/v1';
		let { data: bad } = await this.request.json( url, { id: this.event_id, delete_jobs: 'false' } );
		assert.equal( bad.code, 'api', 'rejected a non-boolean delete_jobs flag before deleting the event' );
		let { data } = await this.request.json( url, { id: this.event_id, delete_jobs: false } );
		assert.ok( data.code === 0, "successful api response" );
	},

	async function test_api_get_event_deleted(test) {
		// ensure deleted
		let { data } = await this.request.json( this.api_url + '/app/get_event/v1', { id: this.event_id } );
		assert.ok( !!data.code, "expected error for missing event" );
		delete this.event_id;
	},

];
