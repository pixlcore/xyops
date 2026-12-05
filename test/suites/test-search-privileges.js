// Regression tests for permission filters appended to user-supplied searches.
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');
const API = require('../../lib/api.js');
const Engine = require('../../lib/engine.js');
const Indexer = require('pixl-server-storage/indexer');
const Config = require('pixl-config');

exports.tests = [
	
	async function test_search_simple_query_validation() {
		var api = new API();
		api.doError = function(code, description, callback) { callback({ code, description }); return false; };
		
		// Match the storage dispatch rule, while allowing ordinary parentheses
		// in field values and quoted text. Limited-user search APIs accept strings.
		for (var query of [undefined, null, '', '*', 'category:general', 'body:"hello (world)"', 'body:hello(world)', '()']) {
			assert.equal(api.requireSimpleSearchQuery(query, function() { assert.fail('valid query rejected'); }), true);
		}
		for (var query of ['(category = "general")', ' \t\n(category = "general" | (category = "finance"))\r\n ', [], {}, 42]) {
			var response = null;
			assert.equal(api.requireSimpleSearchQuery(query, data => { response = data; }), false);
			assert.equal(response.code, 'search');
		}
	},
	
	async function test_search_wire_query_validation() {
		var endpoints = [
			'search_jobs', 'search_tickets', 'search_servers', 'search_alerts', 'search_snapshots'
		];
		for (var query of ['(category = "finance")', ' \n(category = "finance" | (category = "general"))\t ', { mode: 'or', criteria: [{ index: 'category', word: 'finance' }] }, ['(category = "finance")']]) {
			for (var endpoint of endpoints) {
				// Every endpoint must reject before filters, cache lookup, streaming
				// headers or a background task can hide or execute the original input.
				var params = { query, index: 'jobs', type: 'events', format: 'ndjson', columns: ['id'] };
				let { data } = await this.request.json(this.api_url + '/app/' + endpoint + '/v1', params);
				assert.equal(data.code, 'search', endpoint + ' rejects ' + JSON.stringify(query));
			}
			
			// This exporter only requires bulk_export, so limited users may reach it.
			var params = { items: [{ type: 'index', index: 'jobs', query }] };
			let { data } = await this.request.json(this.api_url + '/app/admin_export_data/v1', params);
			assert.equal(data.code, 'search', 'admin_export_data validates item queries');
			
			// Token issuance checks item shapes.  Downloads still validate the
			// search syntax of queries supplied by a token.
			let { data: token } = await this.request.json(this.api_url + '/app/get_transfer_token/v1', params);
			if (typeof(query) == 'string') {
				assert.equal(token.code, 0);
				let { data: exported } = await this.request.json(this.api_url + '/app/admin_export_data/v1', { token: token.token });
				assert.equal(exported.code, 'search', 'export validates token item queries');
			}
			else {
				assert.equal(token.code, 'api', 'token issuance rejects non-string item queries');
			}
		}
		
		// GET query strings take the same path as POST bodies for read APIs.
		let { data } = await this.request.json(this.api_url + '/app/search_jobs/v1?query=' + encodeURIComponent(' \n(category = "finance") '), false, {});
		assert.equal(data.code, 'search', 'query-string search rejected');
	},
	
	async function test_search_privileged_query_apis() {
		// Exercise the actual authorization and handlers, but capture background
		// work so no records are deleted or exported by these acceptance tests.
		var handler = Object.create(Engine.prototype);
		var query = ' \n(category = "finance")\t ';
		var captured = null;
		var user = { username: 'privileged', active: 1, privileges: { admin: true } };
		Object.assign(handler, {
			master: true, roles: [], config: new Config({}),
			requireSimpleSearchQuery() { assert.fail('privileged API invoked the simple-query gate'); },
			loadSession(args, callback) { callback(null, {}, user); },
			doError(code, description, callback) { callback({ code, description }); return false; },
			setCacheResponse() {}, updateDailyStat() {}, forceNoCacheResponse() {}, logAPI() {},
			unbase: { indexes: { jobs: { fields: [] } } },
			unbaseSearch(index, query, params, callback) { captured = query; callback(null, { records: [], total: 0 }); },
			dbSearchDelete(opts) { captured = opts.query; return { id: 'test-delete' }; },
			dbSearchUpdate(opts) { captured = opts.query; return { id: 'test-export' }; }
		});
		
		for (var endpoint of ['search_activity', 'bulk_search_delete_jobs', 'bulk_search_delete_tickets', 'bulk_search_delete']) {
			// Job and ticket bulk deletion also admit unrestricted non-admin users
			// with their specific delete privilege. Keep that route working too.
			user.privileges = endpoint.match(/bulk_search_delete_(jobs|tickets)$/) ? { delete_jobs: true, delete_tickets: true } : { admin: true };
			captured = null;
			var response = await new Promise( resolve => handler['api_' + endpoint]({
				params: { index: 'jobs', query }, query: {}, request: { method: 'POST' }
			}, resolve) );
			assert.equal(response.code, 0, endpoint + ' accepts PxQL');
			assert.equal(captured, query, endpoint + ' preserves the query');
		}
		
		// Search export requires an unrestricted account, rather than admin.
		user.privileges = {};
		var stream = new Writable({ write(chunk, encoding, callback) { callback(); } });
		stream.setHeader = stream.writeHead = function() {};
		captured = null;
		handler.api_bulk_search_export({
			params: { index: 'jobs', query, columns: ['id'], format: 'ndjson' }, query: {}, response: stream
		}, function() {});
		assert.equal(captured, query, 'unrestricted export preserves PxQL');
		stream.end();
		
		// Stop administrative data deletion at job creation, after authorization
		// and before it changes scheduler state or starts deleting any records.
		user.privileges = { admin: true };
		var stopped = new Error('Captured administrative deletion');
		handler.startInternalJob = function(opts) { captured = opts.params.items[0].query; throw stopped; };
		captured = null;
		assert.throws( () => handler.api_admin_delete_data({
			params: { items: [{ type: 'index', index: 'jobs', query }] }, query: {}, request: { method: 'POST' }
		}, function() { assert.fail('administrative deletion rejected its query'); }), err => err === stopped );
		assert.equal(captured, query, 'admin data deletion preserves item PxQL');
	},
	
	async function test_search_websocket_query_validation() {
		var handler = Object.create(Engine.prototype);
		handler.doError = function(code, description, callback) { callback({ code, description }); return false; };
		handler.dbSearchUpdate = function() { assert.fail('rejected query started a background search'); };
		
		for (var options of [
			{ query: ' \n(category = "finance")\t' },
			{ query: { mode: 'or', criteria: [] } },
			{ max: 1.5 },
			{ match: '[', regex: true }
		]) {
			var messages = [];
			handler.ws_search_job_files({
				params: { match: 'needle', loc: 'Search', ...options },
				socket: { send(cmd, data) { messages.push({ cmd, data }); } }
			});
			assert.equal(messages[0].cmd, 'notify');
			assert.equal(messages[0].data.type, 'error', 'WebSocket client receives a visible error');
			assert.equal(messages[1].data.page_cmd, 'search_complete', 'WebSocket client stops its loading indicator');
			assert.equal(messages[1].data.loc, 'Search');
		}
	},
	
	async function test_search_query_sanitizer() {
		var api = new API();
		for (var [query, expected] of [
			[undefined, ''], [null, ''], ['', ''], ['*', '*'],
			['category:finance|', 'category:finance'],
			['category:finance:', 'category:finance'],
			['category:finance | : | \t\r\n', 'category:finance'],
			[' | : | ', ''],
			['category:finance|general', 'category:finance|general'],
			['keywords:"hello world"', 'keywords:"hello world"'],
			['keywords:"hello | world:"', 'keywords:"hello | world:"']
		]) {
			assert.equal(api.sanitizeSearchQuery(query), expected, 'sanitize ' + JSON.stringify(query));
		}
	},
	
	async function test_search_restricted_records() {
		// Use the real API handlers, role computation, query parser and database.
		// Only session lookup and HTTP cache headers are isolated from the server.
		var handler = Object.create(this.xy);
		handler.setCacheResponse = function() {};
		var unbase = this.xy.unbase;
		var inserted = [];
		var tails = ['|', ':', ' | : | \t\n'];
		var profiles = {
			jobs: [ ['category'], ['groups'], ['category', 'groups'] ],
			tickets: [ ['category'] ],
			servers: [ ['groups'] ],
			alerts: [ ['groups'] ],
			snapshots: [ ['groups'] ]
		};
		
		async function search(index, query, expected, extra = {}) {
			var data = await new Promise( resolve => {
				handler['api_search_' + index]({ params: { query, limit: 100, ...extra }, query: {} }, resolve);
			} );
			assert.equal(data.code, 0, index + ': ' + query);
			assert.equal(data.list.length, expected.length, index + ' total: ' + query);
			if (!extra.count) {
				assert.deepEqual(data.rows.map( row => row.id ).sort(), expected.slice().sort(), index + ' records: ' + query);
			}
		}
		
		try {
			for (var index of Object.keys(profiles)) {
				// Cross category and group boundaries so either missing restriction
				// can independently expose a record. Unique IDs avoid other fixtures.
				var records = [];
				for (var category of ['aclallowed', 'aclblocked']) {
					for (var group of ['aclpublic', 'aclprivate']) {
						var record = { id: 'acltest_' + index + '_' + category + '_' + group, category, groups: [group] };
						await new Promise( (resolve, reject) => {
							unbase.insert(index, record.id, record, err => err ? reject(err) : resolve());
						} );
						inserted.push({ index, id: record.id });
						records.push(record);
					}
				}
				
				// The internal queue and storage API must continue to accept PxQL.
				// Workflow history cleanup also relies on this query language.
				var field = (index == 'jobs' || index == 'tickets') ? 'category' : 'groups';
				var value = (field == 'category') ? 'aclblocked' : 'aclprivate';
				var internal = await new Promise( (resolve, reject) => {
					handler.unbaseSearch(index, '(' + field + ' = "' + value + '")', { limit: 100 }, (err, data) => err ? reject(err) : resolve(data));
				} );
				assert.deepEqual(internal.records.map( row => row.id ).sort(), records.filter( record =>
					(field == 'category') ? record.category == value : record.groups.includes(value)
				).map( record => record.id ).sort(), 'internal structured query remains supported');
				
				for (var fields of profiles[index]) {
					for (var inherited of [false, true]) {
						var restrictions = {
							categories: fields.includes('category') ? ['aclallowed', 'aclother'] : [],
							groups: fields.includes('groups') ? ['aclpublic', 'aclothergroup'] : []
						};
						var user = { username: 'acltester', active: 1, privileges: {}, roles: [] };
						handler.roles = [{ id: 'aclrole', enabled: true, ...restrictions }];
						if (inherited) user.roles = ['aclrole'];
						else Object.assign(user, restrictions);
						handler.loadSession = (args, callback) => callback(null, { username: user.username }, user);
						handler.ticketQueryCountCache = {};
						
						var visible = records.filter( record =>
							(!fields.includes('category') || record.category == 'aclallowed') &&
							(!fields.includes('groups') || record.groups.includes('aclpublic'))
						).map( record => record.id );
						
						for (var field of fields) {
							var denied = (field == 'category') ? 'aclblocked' : 'aclprivate';
							var allowed = (field == 'category') ? 'aclallowed' : 'aclpublic';
							for (var tail of tails) {
								await search(index, field + ':' + denied + tail, []);
								await search(index, field + ':' + allowed + tail, visible);
								if (index == 'tickets') await search(index, field + ':' + denied + tail, [], { count: true });
							}
							
							// Legitimate OR lists must retain the user's own alternatives.
							await search(index, field + ':' + denied + '|' + allowed, visible);
						}
						await search(index, '', visible);
						await search(index, '*', visible);
						await search(index, '#id:' + records[3].id, visible);
					}
				}
			}
		}
		finally {
			// Leave the shared test database unchanged, even after an assertion fails.
			for (var item of inserted) {
				await new Promise( (resolve, reject) => {
					unbase.delete(item.index, item.id, err => err ? reject(err) : resolve());
				} );
			}
		}
	},
	
	async function test_search_background_permission_filters() {
		// Inspect the actual parser output for background searches, without
		// opening job files or streaming an export to an HTTP connection.
		var handler = Object.create(Engine.prototype);
		var storage = new Indexer();
		storage.logDebug = function() {};
		var index = { fields: [ { id: 'category' }, { id: 'groups' } ] };
		var captured = null;
		Object.assign(handler, {
			roles: [],
			config: new Config({}),
			unbase: { indexes: { jobs: index } },
			requireMaster() { return true; },
			requireValidUser() { return true; },
			logAPI() {},
			doError(code, description, callback) { callback({ code, description }); return false; },
			forceNoCacheResponse() {},
			dbSearchUpdate(opts) { captured = opts.query; return {}; }
		});
		
		for (var field of ['category', 'groups']) {
			for (var tail of ['|', ':', ' | : | \t\n']) {
				var user = { username: 'acltester', [field == 'category' ? 'categories' : 'groups']: ['allowed', 'other'] };
				handler.loadSession = (args, callback) => callback(null, {}, user);
				var query = field + ':blocked' + tail;
				var expected = {
					mode: 'and', criteria: [
						{ index: field, word: 'blocked' },
						{ mode: 'or', criteria: [ { index: field, word: 'allowed' }, { index: field, word: 'other' } ] }
					]
				};
				
				// WebSocket job-file searches use the socket's computed restrictions.
				captured = null;
				handler.ws_search_job_files({
					socket: { id: 'acltest', username: user.username, loc: {}, computed: handler.getComputedUser(user), send() {} },
					params: { query, match: 'needle', loc: 'Search' }
				});
				assert.ok(captured, 'job-file search started');
				assert.deepEqual(storage.parseSearchQuery(captured, index), expected, 'job-file ' + field + tail);
				
				// Exports currently deny restricted accounts before query construction.
				// Keep that policy check, then isolate the defensive append path too.
				handler.requireUnrestrictedUser = API.prototype.requireUnrestrictedUser;
				var args = { params: { index: 'jobs', format: 'ndjson', columns: ['id'], query }, query: {} };
				var response = await new Promise( resolve => handler.api_bulk_search_export(args, resolve) );
				assert.equal(response.code, 'access', 'restricted exports remain denied');
				
				handler.requireUnrestrictedUser = function() { return true; };
				args.response = new Writable({ write(chunk, encoding, callback) { callback(); } });
				args.response.setHeader = args.response.writeHead = function() {};
				captured = null;
				handler.api_bulk_search_export(args, function() {});
				assert.ok(captured, 'export search started');
				assert.deepEqual(storage.parseSearchQuery(captured, index), expected, 'export ' + field + tail);
				args.response.end();
			}
		}
	}
	
];
