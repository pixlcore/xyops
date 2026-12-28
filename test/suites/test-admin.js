const assert = require('node:assert/strict');
const async = require('async');
const fs = require('node:fs');
const { Writable } = require('node:stream');
const Tools = require('pixl-tools');
const Config = require('pixl-config');
const ui = require('../../internal/ui.json');
const Admin = require('../../lib/api/admin.js');
const API = require('../../lib/api.js');
const Util = require('../../lib/util.js');

// Keep the download and read-only exceptions out of this list.  Token creation,
// test jobs, email, and broadcasts still require POST, PUT, or DELETE.
var write_endpoints = [
	'update_global_state',
	'test_internal_job',
	'bulk_search_delete_jobs',
	'bulk_search_delete_tickets',
	'bulk_search_delete',
	'admin_run_maintenance',
	'admin_run_optimization',
	'admin_reset_daily_stats',
	'admin_reset_job_rate_limits',
	'get_transfer_token',
	'admin_rotate_secret_key',
	'admin_import_data',
	'admin_delete_data',
	'admin_upgrade_workers',
	'admin_upgrade_masters',
	'admin_logout_all',
	'admin_send_test_email',
	'send_email',
	'admin_broadcast_message',
	'admin_multi_update_all'
];

// Run the bulk exporter against a small, synchronous mock.  This gives us a
// deterministic way to close the response between two top-level export items.
function runMockAdminExport(opts) {
	return new Promise( function(resolve, reject) {
		var admin = new Admin();
		admin.config = new Config({ ui }, false, true);
		var response = new Writable({
			write(chunk, encoding, callback) { callback(); }
		});
		var fetched = [];
		var callback_count = 0;
		var finished = 0;
		var updated = 0;
		var job = null;
		var searched = [];
		var indexed = [];
		
		response.setHeader = function() {};
		response.writeHead = function() {};
		
		admin.requireMaster = function() { return true; };
		// Use the real boundary validators in this isolated exporter fixture too.
		admin.requireSimpleSearchQuery = API.prototype.requireSimpleSearchQuery;
		admin.validateOptionalParams = API.prototype.validateOptionalParams;
		admin.loadSession = function(args, callback) {
			callback(null, { id: 'session' }, { username: 'admin' });
		};
		admin.requireValidUser = function() { return true; };
		admin.requirePrivilege = function() { return true; };
		admin.logAPI = function() {};
		admin.logError = function() {};
		
		// Match the real internal-job behavior by removing convenience methods
		// when finish() is called.  The old exporter crashed on its next update().
		admin.startInternalJob = function() {
			job = {
				update() { updated++; },
				finish() {
					finished++;
					delete job.update;
					delete job.finish;
				}
			};
			return job;
		};
		
		admin.unbase = {
			indexes: {
				jobs: { id: 'jobs' },
				servers: { id: 'servers' }
			},
			get(index, id, callback) {
				indexed.push(index + '/' + id);
				callback(null, {
					id: id,
					log_file_size: 100,
					output: opts.output || ''
				});
			}
		};
		
		admin.storage = {
			searchRecords(query, index, callback) {
				searched.push(index.id);
				callback(null, (index.id === 'servers') ? {} : { job1: 1 });
			},
			get(key, callback) {
				fetched.push(key);
				if (opts.abort && key.match(/log\.txt\.gz$/)) response.emit('close');
				if (key.match(/log\.txt\.gz$/)) return callback(new Error('Not found'));
				callback(null, { first_page: 1, last_page: 0 });
			}
		};
		
		try {
			admin.api_admin_export_data({
				params: opts.params || (('items' in opts) ? { items: opts.items } : {}),
				query: opts.query || {},
				request: { headers: {} },
				response: response
			}, function() {
				callback_count++;
				setImmediate( function() {
					resolve({ fetched, searched, indexed, callback_count, finished, updated });
				});
			});
		}
		catch (err) {
			reject(err);
		}
	});
}

// helper: sleep
async function sleep(ms) {
  await new Promise(res => setTimeout(res, ms));
}

// helper: poll internal jobs until specified job id disappears (or title not found)
async function waitForJobGone(ctx, matcher, opts = {}) {
  const timeoutMs = opts.timeoutMs || 20000;
  const intervalMs = opts.intervalMs || 250;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    let { data } = await ctx.request.json(ctx.api_url + '/app/get_internal_jobs/v1', {});
    if (data.code !== 0) throw new Error('get_internal_jobs failed');
    const rows = data.rows || [];
    let keepWaiting = false;
    if (typeof matcher === 'string') {
      keepWaiting = !!rows.find(r => r.id === matcher);
    }
    else if (matcher && matcher.title) {
      keepWaiting = !!rows.find(r => r.title === matcher.title);
    }
    else if (typeof matcher === 'function') {
      keepWaiting = !!rows.find(matcher);
    }
    else {
      // no matcher means wait for any jobs to disappear
      keepWaiting = rows.length > 0;
    }
    if (!keepWaiting) return;
    await sleep(intervalMs);
  }
  throw new Error('Timed out waiting for internal job to finish');
}

exports.tests = [
	
	async function test_echo_validates_delay_and_preserves_payload(test) {
		var url = this.api_url + '/app/echo/v1';
		var { data } = await this.request.json(url + '?sleep=0', { custom: { value: true } });
		assert.deepEqual(data.params.custom, { value: true });
		
		for (var sleep of ['-1', '1.5', '30001']) {
			var { data } = await this.request.json(url + '?sleep=' + sleep, false);
			assert.equal(data.code, 'api');
		}
	},
	
	async function test_message_and_sso_logout_bootstrap_fields(test) {
		async function getMessageQuery(ctx, path) {
			var { data } = await ctx.request.get(ctx.api_url + '/app/' + path);
			var match = data.toString().match(/src="\/api\/app\/config\?([^"]*)"/);
			assert.ok(match, 'page includes the bootstrap script');
			return new URLSearchParams(match[1]);
		}
		
		var message = await getMessageQuery(this, 'message/v1?title=Notice&description=Detail&unused=extra');
		assert.deepEqual(Object.fromEntries(message), { code: '1', title: 'Notice', description: 'Detail' });
		
		var logout = await getMessageQuery(this, 'sso_logout/v1?title=Other&description=Other&type=error');
		assert.match(logout.get('title'), /Logout Successful$/);
		assert.match(logout.get('description'), /Identity Provider/);
		assert.equal(logout.get('type'), 'info');
		
		var { data } = await this.request.json(this.api_url + '/app/message/v1', { title: ['Notice'] });
		assert.equal(data.code, 'api');
	},
	
	async function test_admin_mutations_require_write_methods(test) {
		// Check real HTTP routing for authenticated requests, including legacy URLs.
		// Empty GETs previously could start destructive bulk jobs or maintenance.
		for (var endpoint of write_endpoints) {
			for (var suffix of [ '', '/v1' ]) {
				for (var method of [ 'GET', 'HEAD', 'PATCH' ]) {
					var { resp, data } = await this.request.request(this.api_url + '/app/' + endpoint + suffix, { method });
					assert.equal(resp.statusCode, 405, endpoint + ' rejects ' + method + suffix);
					assert.equal(resp.headers.allow, 'POST, PUT, DELETE', 'advertises the allowed write methods');
					if (method != 'HEAD') {
						assert.equal(JSON.parse(data.toString()).code, 'api', 'method failure is not a session failure');
					}
				}
			}
		}
	},
	
	async function test_admin_mutations_require_csrf(test) {
		// Use the real CSRF-enabled session loader with isolated storage.  Supply
		// valid inputs so each handler reaches authentication, not a validation error.
		var endpoint_params = {
			bulk_search_delete: { index: 'jobs', query: '*' },
			admin_rotate_secret_key: { password: 'test-password' },
			admin_delete_data: { items: [{ type: 'list', key: 'global/tags' }] },
			admin_upgrade_workers: { release: 'latest', stagger: 0, targets: ['test-server'] },
			admin_upgrade_masters: { release: 'latest', stagger: 0, targets: ['test-conductor'] },
			admin_logout_all: { username: 'tester' },
			admin_send_test_email: { to: 'test@example.com' },
			send_email: { to: 'test@example.com', subject: 'Test', body: 'Test' },
			admin_broadcast_message: { type: 'info', message: 'Test' },
			admin_multi_update_all: { list: 'tags', update: { enabled: false } }
		};
		for (var method of [ 'POST', 'PUT', 'DELETE' ]) {
			for (var endpoint of write_endpoints) {
				for (var token of [ null, 'wrong-token' ]) {
					var api = new API();
					Object.assign(api, {
						master: true,
						config: { getPath: key => (key == 'ui.list_list') ? [{ id: 'tags' }] : this.xy.config.getPath(key) },
						getErrorMessage: Util.prototype.getErrorMessage,
						usermgr: { config: { get: () => true } },
						api: { logError() {} },
						logError() {},
						storage: {
							get(key, callback) {
								assert.equal(key, 'sessions/test-session', 'CSRF failure stops before loading the user');
								callback(null, { username: 'tester', csrf_token: 'test-csrf-token' });
							}
						}
					});
					
					// This upload fixture is validated but never opened or written.
					var args = {
						request: { method: method, headers: token ? { 'x-csrf-token': token } : {} },
						cookies: { session_id: 'test-session' },
						params: Tools.copyHash(endpoint_params[endpoint] || {}, true),
						query: {},
						files: { file: { path: 'not-opened.txt', name: 'test.txt', size: 1 } }
					};
					var response = await new Promise(resolve => api['api_' + endpoint](args, resolve));
					assert.equal(response.code, 'session', endpoint + ' rejects a missing or invalid CSRF token with ' + method);
				}
			}
		}
	},
	
	async function test_admin_write_method_compatibility(test) {
		// Exercise real JSON body parsing and authentication for all allowed methods.
		// Use an isolated state key and API key so no existing settings are changed.
		var state_key = 'unit_test_write_methods';
		var had_value = state_key in this.xy.state;
		var saved_value = this.xy.getState(state_key);
		var api_key_id = null;
		
		try {
			var { data: key_data } = await this.request.json(this.api_url + '/app/create_api_key/v1', {
				title: 'Write Method Compatibility Test',
				active: true,
				privileges: { update_state: true }
			});
			assert.equal(key_data.code, 0, 'created isolated API key');
			api_key_id = key_data.api_key.id;
			
			for (var use_api_key of [ false, true ]) {
				for (var method of [ 'POST', 'PUT', 'DELETE' ]) {
					var value = method + (use_api_key ? '-api-key' : '-session');
					var headers = use_api_key ? { 'X-Session-ID': '', Cookie: '', 'X-API-Key': key_data.plain_key } : {};
					var { data } = await this.request.json(this.api_url + '/app/update_global_state/v1', {
						[state_key]: value
					}, { method, headers });
					assert.equal(data.code, 0, value + ' succeeds');
					assert.equal(this.xy.getState(state_key), value, value + ' parses and applies the JSON body');
				}
			}
		}
		finally {
			if (!had_value) this.xy.deleteState(state_key);
			else this.xy.putState(state_key, saved_value);
			
			if (api_key_id) {
				var { data: deleted } = await this.request.json(this.api_url + '/app/delete_api_key/v1', { id: api_key_id });
				assert.equal(deleted.code, 0, 'removed isolated API key');
			}
		}
	},
	
	async function test_admin_read_only_gets(test) {
		// Preserve the UI's authenticated reads and the standalone terminal page.
		for (var endpoint of [ 'get_servers', 'get_global_state', 'get_internal_jobs', 'admin_stats' ]) {
			var { resp, data } = await this.request.get(this.api_url + '/app/' + endpoint + '/v1');
			assert.equal(resp.statusCode, 200, endpoint + ' accepts GET');
			assert.equal(JSON.parse(data.toString()).code, 0, endpoint + ' returns its normal response');
		}
		var result = await this.request.get(this.api_url + '/app/term?server=satunit1');
		assert.equal(result.resp.statusCode, 200, 'terminal page accepts GET');
		assert.match(result.data.toString(), /Terminal\.class\.js/, 'terminal page contains its UI script');
	},

	async function test_api_get_multiple_validation(test) {
		const url = this.api_url + '/app/get_multiple/v1';
		
		// GET selectors and flags arrive as strings.
		let { data: raw } = await this.request.get( url + '?lists=events,categories&jobs=0&state=false&alerts=true' );
		let result = JSON.parse(raw.toString());
		assert.equal( result.code, 0 );
		assert.ok( Array.isArray(result.events) && Array.isArray(result.categories) );
		assert.ok( 'activeAlerts' in result );
		assert.ok( !('activeJobs' in result) && !('state' in result) );
		
		let { data: enabled } = await this.request.get( url + '?lists=events&jobs=1' );
		assert.ok( 'activeJobs' in JSON.parse(enabled.toString()) );
		
		// A JSON client can request only live data with an empty list selector.
		let { data } = await this.request.json( url, { lists: [], jobs: true, alerts: 0, state: false } );
		assert.equal( data.code, 0 );
		assert.ok( 'activeJobs' in data );
		assert.ok( !('activeAlerts' in data) && !('state' in data) );
		
		for (const params of [{}, { lists: { length: 0 } }, { lists: [], jobs: [] }, { lists: [], stats: 'maybe' }]) {
			let { data } = await this.request.json( url, params );
			assert.equal( data.code, 'api', 'rejected malformed get_multiple parameters' );
		}
		
		let { data: invalidList } = await this.request.json( url, { lists: ['unknown_list'] } );
		assert.equal( invalidList.code, 'admin', 'rejected an unrecognized list name' );
	},

	async function test_api_marketplace_extension_validation(test) {
		const api = Object.assign(new API(), {
			master: true,
			config: new Config({ ui }, false, true),
			getErrorMessage: Util.prototype.getErrorMessage,
			api: { logError() {} },
			loadSession(args, callback) { callback(new Error('Stop before Marketplace lookup')); }
		});
		const id = 'myorg/xyext-example';
		const invoke = (method, params, query = {}) => new Promise(resolve => {
			api['api_' + method]({ params, query, request: { method: 'POST' } }, resolve);
		});
		
		for (const method of ['create_extension', 'update_extension']) {
			for (const params of [
				{ id: [id], version: 'v1.0.0' }, { id: 'xyext-example', version: 'v1.0.0' },
				{ id, version: ['v1.0.0'] }, { id, version: 'delete' },
				{ id, version: 'v1.0.0', restart: 'false' }
			]) {
				assert.equal( (await invoke(method, params)).code, 'api' );
			}
			const body = { id, version: 'v1.0.0', restart: true };
			const query = { id: [], version: 'delete', restart: '0' };
			assert.equal( (await invoke(method, body, query)).code, 'session' );
			assert.equal( (await invoke(method, {}, { id, version: 'v1.0.0' })).code, 'api' );
		}
		assert.equal( (await invoke('delete_extension', { id, restart: [] })).code, 'api' );
		assert.equal( (await invoke('delete_extension', {}, { id })).code, 'api' );
		
		// Stop at the maintenance check. The delete route skips the release
		// lookup even when a version is supplied in the body.
		Object.assign(api, {
			loadSession(args, callback) { callback(null, {}, {}); },
			requireAdmin: () => true,
			getMarketplaceMetadata(callback) { callback(null, { rows: [{ id, type: 'extension', versions: [] }] }); },
			findInternalJobs: () => [{}]
		});
		let removed = await invoke('delete_extension', { id, version: 'v99.0.0' });
		assert.equal( removed.code, 'ext' );
		assert.match( removed.description, /maintenance job is already running/ );
	},

  async function test_admin_get_servers(test) {
    // get live snapshot of servers and conductor peers
    let { data } = await this.request.json(this.api_url + '/app/get_servers/v1', {});
    assert.ok(data.code === 0, 'successful api response');
    assert.ok(data.servers && typeof data.servers === 'object', 'expected servers object');
    assert.ok(data.masters && typeof data.masters === 'object', 'expected masters object');
    assert.ok(!!data.servers['satunit1'], 'expected satunit1 server present');
  },

  async function test_admin_get_global_state(test) {
    // fetch state pre-update
    let { data } = await this.request.json(this.api_url + '/app/get_global_state/v1', {});
    assert.ok(data.code === 0, 'successful api response');
    assert.ok(data.state && typeof data.state === 'object', 'expected state object');
  },

  async function test_admin_update_global_state(test) {
    // set an arbitrary state flag and verify
    let { data } = await this.request.json(this.api_url + '/app/update_global_state/v1', { unit_test: 1 });
    assert.ok(data.code === 0, 'successful api response');

    let { data: data2 } = await this.request.json(this.api_url + '/app/get_global_state/v1', {});
    assert.ok(data2.code === 0, 'successful state fetch');
    assert.ok(data2.state && data2.state.unit_test === 1, 'expected unit_test state flag');
  },

  async function test_admin_update_global_state_naughty_key(test) {
    // attempt to set a naughty key (should error)
    let { data } = await this.request.json(this.api_url + '/app/update_global_state/v1', { "__proto__.x": 1 });
    assert.ok(!!data.code, 'expected error for naughty key');
  },

  async function test_admin_internal_job_before(test) {
    // ensure our test job is not currently running
    let { data } = await this.request.json(this.api_url + '/app/get_internal_jobs/v1', {});
    assert.ok(data.code === 0, 'successful api response');
    const found = (data.rows || []).find(r => r.title === 'Test job that does nothing');
    assert.ok(!found, 'no existing test internal job running');
  },

  async function test_admin_test_internal_job(test) {
    // start the 1-second test job and verify it appears
    let { data } = await this.request.json(this.api_url + '/app/test_internal_job/v1', { duration: 1 });
    assert.ok(data.code === 0, 'successful api response');

    // fetch jobs to capture id
    let { data: jobs } = await this.request.json(this.api_url + '/app/get_internal_jobs/v1', {});
    assert.ok(jobs.code === 0, 'successful jobs fetch');
    const job = (jobs.rows || []).find(r => r.title === 'Test job that does nothing');
    assert.ok(!!job && !!job.id, 'expected test internal job present');
    this.test_job_id = job.id;
  },

  async function test_admin_wait_internal_job_done(test) {
    // wait until the test job disappears from the running list
    await waitForJobGone(this, this.test_job_id, { timeoutMs: 10000 });
    delete this.test_job_id;
  },

  async function test_admin_dash_stats_before(test) {
    // capture stats before reset
    let { data } = await this.request.json(this.api_url + '/app/dash_stats/v1', {});
    assert.ok(data.code === 0, 'successful api response');
    assert.ok(data.stats && data.stats.day && data.stats.day.transactions, 'expected day stats');
    this.server_add_before = (data.stats.day.transactions.server_add || 0);
  },

  async function test_admin_reset_daily_stats(test) {
    // reset daily stats
    let { data } = await this.request.json(this.api_url + '/app/admin_reset_daily_stats/v1', {});
    assert.ok(data.code === 0, 'successful api response');
  },

	async function test_admin_reset_job_rate_limits(test) {
		// Exercise both reset scopes through the real authenticated API.  A targeted
		// reset must leave unrelated pools intact, while the global reset clears all.
		const original_rate_limits = this.xy.jobRateLimits;
		try {
			this.xy.jobRateLimits = {
				'cap:unit-test-api': { count: 2, max: 2, expires: Tools.timeNow(true) + 3600 },
				'cap:unit-test-other': { count: 1, max: 3, expires: Tools.timeNow(true) + 86400 }
			};
			
			let { data } = await this.request.json(this.api_url + '/app/admin_reset_job_rate_limits/v1', { id: '' });
			assert.equal(data.code, 'api', 'an empty pool ID is rejected');
			assert.deepEqual(Object.keys(this.xy.jobRateLimits), ['cap:unit-test-api', 'cap:unit-test-other'], 'an invalid ID leaves all pools intact');
			
			({ data } = await this.request.json(this.api_url + '/app/admin_reset_job_rate_limits/v1', { id: 'cap:unit-test-api' }));
			assert.ok(data.code === 0, 'successful individual rate limit reset response');
			assert.equal('cap:unit-test-api' in this.xy.jobRateLimits, false, 'selected rate limit pool was reset');
			assert.equal('cap:unit-test-other' in this.xy.jobRateLimits, true, 'unselected rate limit pool was preserved');
			
			({ data } = await this.request.json(this.api_url + '/app/admin_reset_job_rate_limits/v1', {}));
			assert.ok(data.code === 0, 'successful job rate limit reset response');
			assert.deepEqual(this.xy.jobRateLimits, {}, 'all job rate limit windows were reset');
		}
		finally {
			this.xy.jobRateLimits = original_rate_limits;
		}
	},

  async function test_admin_dash_stats_after(test) {
    // verify daily stats were reset (server_add is a good metric to check)
    let { data } = await this.request.json(this.api_url + '/app/dash_stats/v1', {});
    assert.ok(data.code === 0, 'successful api response');
    const after = (data.stats.day.transactions.server_add || 0);
    assert.ok(after <= this.server_add_before, 'server_add should not increase after reset');
  },

	async function test_admin_delete_data_rejects_malformed_items(test) {
		// A later invalid item must reject the entire selection before a job starts.
		const scheduler_enabled = this.xy.getState('scheduler.enabled');
		const { data } = await this.request.json(this.api_url + '/app/admin_delete_data/v1', {
			items: [ { type: 'list', key: 'global/unused-test-list' }, { type: 'index', index: 'unused_test_index', query: false } ]
		});
		assert.equal(data.code, 'api');
		assert.match(data.description, /items\[1\]\.query/);
		assert.equal(this.xy.getState('scheduler.enabled'), scheduler_enabled);
	},
	
  async function test_admin_delete_data_tags(test) {
    // delete only the tags list via background internal job
    let { data } = await this.request.json(this.api_url + '/app/admin_delete_data/v1', {
      items: [ { type: 'list', key: 'global/tags' } ]
    });
    assert.ok(data.code === 0 && data.id, 'successful delete start with job id');
    await waitForJobGone(this, data.id, { timeoutMs: 20000 });
  },

	async function test_admin_import_data_tags(test) {
		// Import the fixture with the same multipart format field the browser uses.
		let { data: raw } = await this.request.post(this.api_url + '/app/admin_import_data/v1', {
			files: { file: 'test/fixtures/data-export-tags.txt' },
			data: { format: 'xyops', danger: 'false' }
		});
		const body = (typeof raw === 'string') ? raw : raw.toString();
		let data = {};
		try { data = JSON.parse(body); }
		catch (err) { assert.ok(false, 'invalid JSON response for admin_import_data'); }
		assert.ok(data.code === 0 && data.id, 'successful import start with job id');
		await waitForJobGone(this, data.id, { timeoutMs: 30000 });
	},

	async function test_admin_import_reloads_secret_cache(test) {
		// Create a normal secret so we can capture a valid encrypted storage record.
		let { data: created } = await this.request.json( this.api_url + '/app/create_secret/v1', {
			title: 'Imported Cache Test',
			enabled: true,
			icon: '',
			notes: 'Imported by the admin regression test',
			plugins: ['shellplug'],
			categories: [],
			events: [],
			web_hooks: [],
			fields: [ { name: 'IMPORTED_CACHE_VALUE', value: 'cache-is-current' } ]
		});
		assert.equal( created.code, 0, 'created secret for import regression test' );
		
		var secret = created.secret;
		var encrypted = await new Promise( (resolve, reject) => {
			this.storage.get( 'secrets/' + secret.id, function(err, record) {
				if (err) return reject(err);
				resolve(record);
			});
		});
		
		// Delete the source record so the in-memory cache matches an empty destination.
		let { data: deleted } = await this.request.json( this.api_url + '/app/delete_secret/v1', { id: secret.id } );
		assert.equal( deleted.code, 0, 'deleted source secret before import' );
		assert.ok( !this.xy.secretCache[secret.id], 'secret cache is empty before import' );
		
		var import_file = 'test/temp/data-import-secret-cache.txt';
		var rows = [
			{ cmd: 'listDelete', args: ['global/secrets', false] },
			{ key: 'global/secrets', value: { page_size: 100, first_page: 0, last_page: 0, length: 1, type: 'list' } },
			{ key: 'global/secrets/0', value: { type: 'list_page', items: [secret] } },
			{ key: 'secrets/' + secret.id, value: encrypted }
		];
		fs.writeFileSync( import_file, rows.map( row => JSON.stringify(row) ).join("\n") + "\n" );
		
		try {
			// Import should make the secret immediately usable without a save or restart.
			let { data: raw } = await this.request.post(this.api_url + '/app/admin_import_data/v1', {
				files: { file: import_file }
			});
			var body = (typeof raw === 'string') ? raw : raw.toString();
			var imported = JSON.parse(body);
			assert.ok( imported.code === 0 && imported.id, 'started secret import job' );
			await waitForJobGone(this, imported.id, { timeoutMs: 30000 });
			
			assert.ok( this.xy.secretCache[secret.id], 'import populated the encrypted secret cache' );
			var env = this.xy.getSecretsForType('plugins', 'shellplug');
			assert.equal( env.IMPORTED_CACHE_VALUE, 'cache-is-current', 'runtime resolved imported secret value' );
			
			// The direct storage-backed UI path should agree with the runtime cache path.
			let { data: decrypted } = await this.request.json( this.api_url + '/app/decrypt_secret/v1', { id: secret.id } );
			assert.equal( decrypted.code, 0, 'UI API decrypted imported secret' );
			assert.equal( decrypted.fields[0].value, 'cache-is-current', 'UI and runtime secret values agree' );
		}
		finally {
			try { fs.unlinkSync(import_file); } catch (err) {;}
			if (this.xy.secrets.find( item => item.id == secret.id )) {
				await this.request.json( this.api_url + '/app/delete_secret/v1', { id: secret.id } );
			}
		}
	},

  async function test_admin_export_data_tags(test) {
    // request a transfer token for tags-only export
    let { data: tok } = await this.request.json(this.api_url + '/app/get_transfer_token/v1', {
      lists: ['tags'],
      indexes: [],
      extras: []
    });
    assert.ok(tok.code === 0 && tok.token, 'successful token creation');

    // download gzip file using token
    let url = this.api_url + '/app/admin_export_data/v1?token=' + encodeURIComponent(tok.token);
    let { data: gz } = await this.request.get(url);
    assert.ok(Buffer.isBuffer(gz) && gz.length > 0, 'received non-empty buffer');
    // gzip magic bytes 0x1f 0x8b
    assert.ok(gz[0] === 0x1f && gz[1] === 0x8b, 'buffer looks like gzip');
  },

	async function test_admin_export_data_accepts_scalar_selectors(test) {
		// HTTP query parsers produce strings for single values and arrays for
		// repeated values.  All three convenience selectors should accept both.
		var list_result = await runMockAdminExport({
			query: { lists: 'roles' }
		});
		var index_result = await runMockAdminExport({
			query: { indexes: 'jobs' }
		});
		var extra_result = await runMockAdminExport({
			query: { extras: 'monitor_data' }
		});
		
		assert.deepEqual(list_result.fetched, [ 'global/roles' ], 'exported scalar list selector');
		assert.deepEqual(index_result.searched, [ 'jobs' ], 'exported scalar index selector');
		assert.deepEqual(index_result.indexed, [ 'jobs/job1' ], 'loaded record from scalar index selector');
		assert.deepEqual(extra_result.searched, [ 'servers' ], 'exported scalar extra selector');
	},

	async function test_admin_export_data_skips_unrequested_job_logs(test) {
		// A small log must not bypass either the item.logs or job.output checks.
		var unrequested_result = await runMockAdminExport({
			items: [ { type: 'jobFiles', logs: false, files: false } ]
		});
		var inline_result = await runMockAdminExport({
			output: 'Inline job output',
			items: [ { type: 'jobFiles', logs: true, files: false } ]
		});
		
		assert.deepEqual(unrequested_result.fetched, [], 'did not fetch an unrequested job log');
		assert.deepEqual(inline_result.fetched, [], 'did not fetch an inline job log from storage');
		assert.equal(unrequested_result.finished, 1, 'finished the unrequested-log export job once');
		assert.equal(inline_result.finished, 1, 'finished the inline-log export job once');
	},

	async function test_admin_export_data_stops_after_disconnect(test) {
		// Simulate a disconnect during a benign missing-log error, with another
		// top-level item waiting.  The exporter must not call job.update() again.
		var result = await runMockAdminExport({
			abort: true,
			items: [
				{ type: 'jobFiles', logs: true, files: false },
				{ type: 'list', key: 'global/should-not-export' }
			]
		});
		
		assert.deepEqual(result.fetched, [ 'logs/jobs/job1/log.txt.gz' ], 'stopped before the next export item');
		assert.equal(result.updated, 1, 'did not update the finished internal job');
		assert.equal(result.finished, 1, 'finished the internal export job once');
		assert.equal(result.callback_count, 1, 'completed the API request once');
	},

	async function test_admin_logout_all_privileges(test) {
		// Exercise real authentication, role resolution and revocation against
		// isolated records. The target is an administrator, which is allowed.
		var cases = [
			{ name: 'ordinary user', privileges: {}, code: 'access' },
			{ name: 'direct user grant', privileges: { revoke_user_sessions: true }, code: 0 },
			{ name: 'user role grant', roles: ['revoker'], code: 0 },
			{ name: 'administrator', privileges: { admin: true }, code: 0 },
			{ name: 'disabled user', active: 0, privileges: { revoke_user_sessions: true }, code: 'session' },
			{ name: 'ordinary API key', key: true, code: 'access' },
			{ name: 'direct API key grant', key: true, privileges: { revoke_user_sessions: true }, code: 0 },
			{ name: 'API key role grant', key: true, roles: ['revoker'], code: 0 },
			{ name: 'disabled role', key: true, roles: ['disabled'], code: 'access' },
			{ name: 'administrator API key', key: true, privileges: { admin: true }, code: 0 },
			{ name: 'disabled API key', key: true, active: 0, privileges: { revoke_user_sessions: true }, code: 'session' },
			{ name: 'expired API key', key: true, expires: 1, privileges: { revoke_user_sessions: true }, code: 'session' },
			{ name: 'no credentials', anonymous: true, code: 'session' }
		];
		
		for (var item of cases) {
			var api = new API();
			var deleted = [];
			var messages = [];
			var jobs = [];
			var finished = 0;
			var state = {};
			var caller = {
				id: 'krevoke', username: 'integration', title: item.name,
				active: ('active' in item) ? item.active : 1, expires: item.expires || 0,
				privileges: item.privileges || {}, roles: item.roles || [],
				categories: ['limited'], groups: ['limited']
			};
			var records = {
				'sessions/caller': { id: 'caller', username: caller.username },
				'users/integration': caller,
				'sessions/target-one': { username: 'admin' },
				'sessions/target-two': { username: 'admin' }
			};
			var history = [
				{ action: 'user_login', session_id: 'target-one' },
				{ action: 'user_update' },
				{ action: 'user_login', session_id: 'target-two' }
			];
			
			Object.assign(api, {
				master: true, config: new Config({ ui }, false, true),
				roles: [
					{ id: 'revoker', enabled: true, privileges: { revoke_user_sessions: true } },
					{ id: 'disabled', enabled: false, privileges: { revoke_user_sessions: true } }
				],
				api_keys: [], api: { logError() {} }, logAPI() {}, logError() {},
				getErrorMessage: Util.prototype.getErrorMessage,
				getState: key => state[key], putState: (key, value) => { state[key] = value; },
				usermgr: { config: { get: () => false }, normalizeUsername: name => name },
				sockets: {
					target: { type: 'user', username: 'admin', auth: true, send: name => messages.push(name) },
					other: { type: 'user', username: 'other', auth: true, send() { assert.fail('unrelated socket notified'); } }
				},
				storage: {
					get(key, callback) { callback(records[key] ? null : new Error('Not found'), records[key]); },
					delete(key, callback) { deleted.push(key); delete records[key]; callback(); },
					listEach(key, iterator, callback) {
						assert.equal(key, 'security/admin');
						async.eachOfSeries(history, iterator, callback);
					}
				},
				startInternalJob(opts) {
					jobs.push(opts);
					return { id: 'irevoke', finish() { finished++; } };
				}
			});
			
			// Authenticate API keys through the actual loader, including its
			// disabled/expired checks and removal of the key creator's username.
			var headers = {};
			if (item.key) {
				caller.key = Tools.digestHex('fixture-key' + caller.id, 'sha256');
				api.api_keys = [caller];
				headers['x-api-key'] = 'fixture-key';
			}
			var args = {
				params: { username: 'admin' }, query: {},
				cookies: (item.key || item.anonymous) ? {} : { session_id: 'caller' },
				request: { method: 'POST', headers }
			};
			var response = await new Promise(resolve => api.api_admin_logout_all(args, resolve));
			
			// The API responds before the sweep; let the isolated background work finish.
			await new Promise(resolve => setImmediate(resolve));
			assert.equal(response.code, item.code, item.name);
			assert.equal(finished, item.code === 0 ? 1 : 0, item.name + ': job completion');
			assert.deepEqual(deleted, item.code === 0 ? ['sessions/target-one', 'sessions/target-two'] : [], item.name + ': session deletion');
			assert.deepEqual(messages, item.code === 0 ? ['logout'] : [], item.name + ': socket notification');
			assert.equal(api.sockets.target.auth, item.code !== 0, item.name + ': target socket authorization');
			assert.equal(api.sockets.other.auth, true, item.name + ': unrelated socket remains authorized');
			
			if (item.code === 0) {
				assert.equal(response.id, 'irevoke');
				assert.equal(jobs[0].username, item.key ? caller.id : caller.username, 'job identifies the calling credential');
				assert.ok(records['sessions/caller'], 'unrelated session remains intact');
				
				// The new grant must not unlock other administrator APIs.
				if (!caller.privileges.admin) {
					var other_args = { params: {}, query: {}, cookies: {}, request: { method: 'POST', headers: {} } };
					if (item.key) other_args.request.headers['x-api-key'] = 'fixture-key';
					else other_args.cookies.session_id = 'caller';
					var denied = await new Promise(resolve => api.api_get_internal_jobs(other_args, resolve));
					assert.equal(denied.code, 'access', item.name + ': administrator API remains protected');
				}
			}
		}
	},

  async function test_admin_logout_all(test) {
    // logout all sessions for admin user via background job
    let { data } = await this.request.json(this.api_url + '/app/admin_logout_all/v1', { username: 'admin' });
    assert.ok(data.code === 0 && data.id, 'successful logout start with job id');
    await waitForJobGone(this, data.id, { timeoutMs: 15000 });
  },

  async function test_admin_run_maintenance(test) {
    // run maintenance and wait for job completion
    let { data } = await this.request.json(this.api_url + '/app/admin_run_maintenance/v1', {});
    assert.ok(data.code === 0, 'successful api response');
    if (data.id) {
      await waitForJobGone(this, data.id, { timeoutMs: 60000 });
    }
    else {
      // fallback: match by title if server is on older API (no id)
      await waitForJobGone(this, { title: 'Daily maintenance manual run' }, { timeoutMs: 60000 });
    }
  },

  async function test_admin_stats(test) {
    // verify admin_stats returns rich stats structure
    let { data } = await this.request.json(this.api_url + '/app/admin_stats/v1', {});
    assert.ok(data.code === 0, 'successful api response');
    assert.ok(data.stats && typeof data.stats === 'object', 'expected stats object');
    assert.ok(!!data.stats.version, 'expected version');
    assert.ok(data.stats.db && typeof data.stats.db === 'object', 'expected db stats');
    assert.ok(data.stats.unbase && typeof data.stats.unbase === 'object', 'expected unbase stats');
    assert.ok(Array.isArray(data.stats.sockets), 'expected sockets array');
  },

  async function test_admin_run_optimization(test) {
    // run optimization if supported; gracefully handle not-required configs
    let { data } = await this.request.json(this.api_url + '/app/admin_run_optimization/v1', {});
    if (data.code === 0) {
      if (data.id) {
        await waitForJobGone(this, data.id, { timeoutMs: 120000 });
      }
      else {
        await waitForJobGone(this, { title: 'Database integrity and optimization' }, { timeoutMs: 120000 });
      }
    }
    else {
      // Accept environments that don't require optimization (non-SQLite)
      assert.ok(!!data.code, 'expected error for unsupported optimization');
    }
  }

];
