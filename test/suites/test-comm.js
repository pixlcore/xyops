const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const vm = require('node:vm');
const WebSocket = require('ws');
const marked = require('marked');
const Tools = require('pixl-tools');
const Communication = require('../../lib/comm.js');
const Multi = require('../../lib/multi.js');
const Util = require('../../lib/util.js');
const Engine = require('../../lib/engine.js');
const ServerManager = require('../../lib/server.js');
const ui = require('../../internal/ui.json');

// Cover valid JSON with invalid protocol shapes, including each command that
// can inspect data before authentication.  None should enter a command handler.
var malformed_frames = [ 'null', 'false', 'true', '0', '"hello"', '[]', '{}',
	'{"cmd":null,"data":{}}', '{"cmd":{},"data":{}}', '{"cmd":[],"data":{}}',
	'{"cmd":"","data":{}}', '{"data":{}}' ];

for (var cmd of [ 'hello', 'join', 'master', 'echoback', 'authenticate' ]) {
	malformed_frames.push(JSON.stringify({ cmd }));
	for (var data of [ null, false, true, 0, 'hello', [] ]) {
		malformed_frames.push(JSON.stringify({ cmd, data }));
	}
}

function createListener() {
	// Use the real receive listener with a fake transport, so escaping exceptions
	// fail the test without risking a crash of the shared test server.
	var conductor = new Communication();
	Object.assign(conductor, {
		numSocketClients: 0,
		sockets: {},
		errors: [],
		logComm() {},
		logError(code, message) { this.errors.push({ code, message }); }
	});
	var ws = new EventEmitter();
	conductor.handleNewSocket(ws, { socket: { remoteAddress: '127.0.0.1' }, headers: {} });
	return { conductor, ws };
}

function createUserAuthListener() {
	// Hold the session callback so tests can deliver a hello before, during,
	// or after browser authentication using the real receive and close handlers.
	var { conductor, ws } = createListener();
	var socket = Object.values(conductor.sockets)[0];
	var messages = [], sessions = [], removed = [];
	ws.readyState = WebSocket.OPEN;
	ws.send = json => messages.push(JSON.parse(json));
	socket.request.headers.cookie = 'session_id=' + 'a'.repeat(64);
	Object.assign(conductor, {
		master: true,
		terminals: {},
		usermgr: { config: { get: () => true } },
		server: { __version: 'test' },
		getExtensionChecksum() { return ''; },
		getComputedUser() { return { privileges: {} }; },
		validateServer() { return true; },
		loadSession(args, callback) { sessions.push(callback); },
		removeServer(server) { removed.push(server); }
	});
	
	return {
		conductor, ws, socket, messages, sessions, removed,
		send(cmd) {
			var data = (cmd == 'hello') ? { id: 'stest', hostname: 'test', groups: [] } : { csrf_token: 'private-token' };
			ws.emit('message', JSON.stringify({ cmd, data }));
		},
		completeAuth() {
			assert.equal(sessions.length, 1, 'one browser session lookup is pending');
			sessions.shift()(null, { id: 'test', csrf_token: 'private-token' }, { username: 'test' });
		}
	};
}

exports.tests = [
	function test_user_login_then_hello_cannot_become_server(test) {
		var client = createUserAuthListener();
		client.send('authenticate');
		client.completeAuth();
		assert.equal(client.socket.auth, true, 'browser login succeeds');
		client.send('hello');
		assert.equal(client.socket.server, undefined, 'authenticated user cannot establish server state');
		assert.deepEqual(client.messages.map(message => message.cmd), ['login'], 'hello is ignored');
		
		// The rejected hello must not subscribe the user to satellite secrets
		// or trigger server removal when the browser connection closes.
		client.conductor.doServerBroadcastAll('update', { commands: [{ sec: { TEST: 'private' } }] });
		assert.equal(client.messages.length, 1, 'user receives no satellite broadcast');
		client.ws.emit('close');
		assert.deepEqual(client.removed, [], 'user disconnect does not remove a server');
		assert.deepEqual(client.conductor.errors, [], 'no handler errors were swallowed');
		test.done();
	},
	
	function test_hello_then_user_login_cannot_authenticate_server(test) {
		var client = createUserAuthListener();
		client.send('hello');
		assert.equal(client.socket.server.pending, true, 'ordinary satellite hello remains accepted');
		client.send('authenticate');
		assert.equal(client.sessions.length, 0, 'pending satellite cannot start a browser session lookup');
		assert.equal(client.socket.user, undefined, 'satellite is never marked as a browser');
		assert.equal(client.socket.auth, false, 'browser login cannot authenticate a pending satellite');
		assert.deepEqual(client.messages.map(message => message.cmd), ['hello'], 'no browser login is sent');
		client.ws.emit('close');
		assert.deepEqual(client.removed, [], 'unauthenticated satellite disconnect does not remove a server');
		assert.deepEqual(client.conductor.errors, [], 'no handler errors were swallowed');
		test.done();
	},
	
	function test_hello_during_user_login_cannot_become_server(test) {
		var client = createUserAuthListener();
		client.send('authenticate');
		assert.equal(client.socket.auth, false, 'session lookup has not authenticated the socket');
		assert.equal(client.socket.user, true, 'browser role is reserved before the session lookup completes');
		client.send('hello');
		assert.equal(client.socket.server, undefined, 'hello cannot create server state during session lookup');
		client.completeAuth();
		assert.equal(client.socket.auth, true, 'pending browser login still succeeds');
		assert.equal(client.socket.type, 'user');
		assert.equal(client.socket.server, undefined, 'completed browser login has no server state');
		assert.deepEqual(client.messages.map(message => message.cmd), ['login'], 'hello is ignored');
		assert.deepEqual(client.conductor.errors, [], 'no handler errors were swallowed');
		test.done();
	},
	
	function test_authenticated_socket_cannot_replace_server_hello(test) {
		// The auth guard also prevents an authenticated satellite from replacing
		// its identity with another hello, even without the browser user flag.
		var client = createUserAuthListener();
		var server = { id: 'soriginal', hostname: 'original' };
		client.socket.auth = true;
		client.socket.type = 'server';
		client.socket.server = server;
		client.send('hello');
		assert.equal(client.socket.server, server, 'authenticated satellite identity is preserved');
		assert.deepEqual(client.messages, [], 'repeated hello is ignored');
		assert.deepEqual(client.conductor.errors, [], 'no handler errors were swallowed');
		test.done();
	},
	
	function test_server_labels_escape_titles(test) {
		// Render the actual browser method with the shared HTML encoders.  Both
		// linked and plain labels must display markup as text, including cached servers.
		var context = { Page: class {}, app: { formatHostname: value => value } };
		vm.runInNewContext(fs.readFileSync(require.resolve('pixl-xyapp/js/tools.js'), 'utf8'), context);
		vm.runInNewContext(fs.readFileSync(require.resolve('../../htdocs/js/pages/Base.class.js'), 'utf8'), context);
		var page = new context.Page.Base();
		var title = '<img src=x onerror="alert(1)"> & "Server"';
		var server = { id: 'stest', title, hostname: 'test' };
		context.app.serverCache = { stest: server };
		context.app.servers = {};
		context.find_object = (items, criteria) => Object.values(items || {}).find(item => item.id == criteria.id);
		
		for (var item of [server, 'stest']) {
			for (var link of [false, true]) {
				var html = page.getNiceServer(item, link);
				assert.ok(html.includes('<span data-private>' + context.encode_entities(title) + '</span>'), 'title appears as escaped text');
				assert.ok(html.includes('title="' + context.encode_attrib_entities(title) + '"'), 'tooltip is escaped exactly once');
				assert.doesNotMatch(html, /<img\b/, 'title never creates an HTML element');
				assert.equal(html.includes('<a href="#Servers?id=stest"'), link, 'server link behavior is preserved');
			}
		}
		assert.ok(page.getNiceServer({ id: 'stest', hostname: 'ordinary-host' }).includes('<span data-private>ordinary-host</span>'), 'hostname fallback is preserved');
		test.done();
	},
	
	function test_browser_socket_requires_session_csrf_token(test) {
		// Browser authentication requires the session's CSRF token when present.
		// The configured email URL must not restrict the browser's origin.
		var conductor = new Communication();
		var messages, logs, session_token, use_csrf, loads = 0, starts = 0;
		Object.assign(conductor, {
			master: true,
			config: { get: () => 'https://xyops.example.com:443/app/' },
			usermgr: { config: { get: () => use_csrf } },
			server: { __version: 'test' },
			logComm(...args) { logs.push(args); },
			getErrorMessage() { return 'Invalid session'; },
			getExtensionChecksum() { return ''; },
			getComputedUser() { return { privileges: {} }; },
			loadSession(args, callback) {
				loads++;
				callback(null, { id: 'test', csrf_token: session_token }, { username: 'test' });
			},
			termClientStart() { starts++; }
		});
		
		// Disabling CSRF must also work for sessions that already contain a token.
		// Keep compatibility with older sessions that have no token yet.
		for (var scenario of [
			{ enabled: true, token: 'private-token' },
			{ enabled: true, token: undefined },
			{ enabled: false, token: 'private-token' },
			{ enabled: false, token: undefined }
		]) {
			use_csrf = scenario.enabled;
			session_token = scenario.token;
			
			for (var origin of [undefined, 'null', 'https://sibling.example.com',
				'http://alternate.example.com', 'http://xyops.example.com',
				'https://xyops.example.com:8443', 'https://xyops.example.com']) {
				for (var token of [undefined, null, '', false, 0, 'wrong-token', 'private-token']) {
					messages = [];
					logs = [];
					var socket = {
						auth: false,
						request: { headers: { origin, cookie: 'session_id=' + 'a'.repeat(64) } },
						
						send(cmd, data) { messages.push({ cmd, data }); }
					};
					var data = {};
					if (token !== undefined) data.csrf_token = token;
					var previous_loads = loads, previous_starts = starts;
					conductor.handleSocketMessage(socket, { cmd: 'authenticate', data });
					assert.equal(loads, previous_loads + 1, 'load the session regardless of origin');
					assert.doesNotMatch(JSON.stringify(logs), /private-token|wrong-token/, 'auth logs never contain CSRF tokens');
					
					// Failed authentication must also block the socket's Terminal API.
					conductor.handleSocketMessage(socket, { cmd: 'termClientStart', data: {} });
					if (!use_csrf || !session_token || (token === session_token)) {
						assert.equal(socket.auth, true);
						assert.equal(socket.type, 'user');
						assert.equal(starts, previous_starts + 1);
						assert.deepEqual(messages, [{ cmd: 'login', data: { version: 'test', extChecksum: '' } }],
							'login never discloses the session CSRF token');
					}
					else {
						assert.equal(socket.auth, false);
						assert.equal(socket.type, undefined);
						assert.equal(starts, previous_starts, 'invalid token cannot start a terminal');
						if (!token) {
							// Legacy clients need the version announcement to offer a refresh,
							// but this compatibility message does not authenticate the socket.
							assert.deepEqual(messages, [{ cmd: 'login', data: {
								forceRefresh: true, version: 'test', extChecksum: ''
							} }]);
						}
						else {
							assert.deepEqual(messages, [{ cmd: 'auth_failure', data: { description: 'Invalid session' } }]);
						}
					}
				}
			}
		}
		
		test.done();
	},
	
	function test_legacy_browser_socket_login_does_not_grant_access(test) {
		// Exercise the real receive listener on a reconnect from an old client.
		// Even an admin session must not grant any socket access without its token.
		var { conductor, ws } = createListener();
		var socket = Object.values(conductor.sockets)[0];
		var messages = [], calls = [];
		ws.readyState = WebSocket.OPEN;
		ws.send = function(json) { messages.push(JSON.parse(json)); };
		socket.request.headers.cookie = 'session_id=' + 'a'.repeat(64);
		Object.assign(conductor, {
			master: true,
			usermgr: { config: { get: () => true } },
			server: { __version: 'test' },
			getExtensionChecksum() { return 'extensions'; },
			getComputedUser() {
				calls.push('getComputedUser');
				return { privileges: { admin: true } };
			},
			loadSession(args, callback) {
				callback(null, { id: 'test', csrf_token: 'private-token' }, { username: 'admin' });
			}
		});
		
		// Record entry into every protected browser command handler.  Assertions
		// run outside the listener because it deliberately catches handler errors.
		for (var method of ['termClientStart', 'termClientResize', 'termClientWrite',
			'termClientFiles', 'ws_search_job_files', 'sendExtMessage']) {
			conductor[method] = function() { calls.push('protected command'); };
		}
		ws.emit('message', JSON.stringify({ cmd: 'authenticate', data: { attempt: 2 } }));
		assert.deepEqual(messages, [{ cmd: 'login', data: {
			forceRefresh: true, version: 'test', extChecksum: 'extensions'
		} }], 'only announce the version, without a CSRF token or reconnect data');
		
		// The client sends user_nav and flushes queued commands after login.
		// The server must ignore these despite the client believing it is authed.
		for (var cmd of ['user_nav', 'termClientStart', 'termClientResize',
			'termClientWrite', 'termClientFiles', 'search_job_files', 'ext_msg']) {
			ws.emit('message', JSON.stringify({ cmd, data: { loc: 'Home' } }));
		}
		assert.deepEqual(calls, [], 'no user computation or protected command handler runs');
		assert.equal(socket.auth, false, 'compatibility login leaves the socket unauthenticated');
		assert.equal(socket.user, true, 'pending browser role remains reserved without granting access');
		for (var field of ['type', 'username', 'session_id', 'admin', 'computed', 'loc']) {
			assert.equal(socket[field], undefined, 'no authenticated socket field: ' + field);
		}
		assert.ok(!conductor.navChanged, 'unauthenticated navigation has no side effects');
		
		// The pending socket must not receive user, admin, page, or data broadcasts.
		conductor.doUserBroadcastAll('update', { private: true });
		conductor.doAdminBroadcastAll('update', { private: true });
		conductor.doUserBroadcast('admin', 'update', { private: true });
		conductor.doPageBroadcast('Home', 'update', { private: true });
		conductor.doPageRestrictedBroadcast('Home', 'update', { private: true }, {});
		for (var method of ['doUserBroadcastAllEvents', 'doUserBroadcastAllCategories',
			'doUserBroadcastAllGroups', 'doUserBroadcastAllServers', 'doUserBroadcastAllActiveAlerts']) {
			conductor[method]();
		}
		assert.equal(messages.length, 1, 'no protected broadcasts reach the unauthenticated socket');
		assert.deepEqual(conductor.getSocketNavData(), {}, 'socket is absent from authenticated navigation data');
		assert.deepEqual(conductor.errors, [], 'no handler errors were swallowed');
		test.done();
	},
	
	function test_duplicate_server_hello_does_not_store_untrusted_fields(test) {
		// A duplicate ID is rejected before satellite authentication.  Its
		// transaction must not inherit arbitrary hello fields.
		var manager = new ServerManager();
		var activity;
		Object.assign(manager, {
			config: this.xy.config,
			getErrorMessage: Util.prototype.getErrorMessage,
			storage: { normalizeKey: value => value },
			servers: { local: { hostname: 'original-host' } },
			logTransaction(code, msg, data) { activity = { code, msg, data }; }
		});
		var hello = {
			id: 'local',
			hostname: 'different-host',
			description: 'attacker description',
			details: '<img src=x onerror=alert(1)>'
		};
		assert.equal(manager.validateServer(hello), false);
		assert.equal(activity.code, 'warning');
		assert.deepEqual(activity.data, { server: 'local', hostname: 'different-host' });
		assert.match(activity.msg, /duplicate ID/);
		test.done();
	},
	
	function test_activity_report_uses_safe_markdown_for_existing_entries(test) {
		// Previously stored entries still reach the details dialog.  Verify the
		// browser page requests the existing text-safe Markdown renderer.
		var context = { Page: { PageUtils: class {} }, config: { ui },
			substitute: Tools.sub.bind(Tools),
			app: { privacyMode: () => false, formatHostname: value => value },
			deep_copy_object: value => structuredClone(value),
			marked,
			encode_entities: value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
			hash_keys_to_array: value => Object.keys(value),
			CodeMirror: { defineMode() {} }, $: { fn: {} } };
		vm.runInNewContext(fs.readFileSync(require.resolve('../../htdocs/js/pages/admin/Activity.class.js'), 'utf8'), context);
		vm.runInNewContext(fs.readFileSync(require.resolve('../../htdocs/js/utils.js'), 'utf8'), context);
		var page = new context.Page.ActivityLog();
		var report;
		page.items = [{
			id: 'activity-id', action: 'warning', epoch: 1, _type: { label: 'Warning' },
			_desc: 'Duplicate server', details: '<img src=x onerror=alert(1)>\n[click](javascript:alert(1))'
		}];
		page.getNiceCopyableID = id => id;
		page.getNiceDateTimeText = () => 'date';
		page.viewMarkdownAuto = (title, markdown, button, restricted) => {
			report = { title, markdown, restricted };
		};
		page.showActionReport(0, 'unused');
		assert.equal(report.restricted, true);
		assert.ok(report.markdown.includes(page.items[0].details), 'old entry remains visible as text');
		var html = context.renderMarkdownText(report.markdown);
		assert.match(html, /&lt;img/, 'the malicious tag is shown as text');
		assert.doesNotMatch(html, /<img/, 'the malicious tag is never emitted as HTML');
		assert.doesNotMatch(html, /href="javascript:/, 'unsafe Markdown links are filtered');
		test.done();
	},
	
	function test_diagnostic_report_uses_safe_markdown_for_existing_entries(test) {
		// Existing Activity rows may contain unauthenticated peer host names.
		// Exercise the real report builder and dialog renderer, including critical
		// details, so removing the safe-rendering flag exposes the regression.
		var payload = 'h<img src=x onerror="alert(1)">';
		var rows = [
			{ id: 'old_warning', action: 'warning', epoch: 1, description: 'Conductor authentication failure: ' + payload },
			{ id: 'normal_warning', action: 'warning', epoch: 1, description: 'Conductor authentication failure: host-b' },
			{ id: 'old_critical', action: 'critical', epoch: 1, description: '<svg onload="alert(1)">',
				details: '<script>alert(1)</script>\n[click](javascript:alert(1))\n\n**Readable details**\n\n```\ncount < 5\n```' }
		];
		var html;
		var context = vm.createContext({
			Page: class {}, config: { ui, tz: 'UTC' }, marked,
			time_now: () => 1, num_keys: value => Object.keys(value).length, commify: String,
			hash_keys_to_array: Object.keys, substitute: Tools.sub.bind(Tools),
			ucfirst: value => value[0].toUpperCase() + value.slice(1),
			escape_regexp: value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
			encode_entities: value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
			encode_attrib_entities: value => value.replace(/"/g, '&quot;'),
			CodeMirror: { defineMode() {} }, $: { fn: {} },
			Dialog: { showProgress() {}, hide() {} },
			CodeEditor: { showSimpleDialog(title, content) { html = content; } },
			app: {
				users: [{ username: 'reviewer' }], user: { timezone: 'UTC' }, masters: {}, servers: {}, stats: {},
				api: { get(name, opts, callback) {
					assert.equal(name, 'app/search_activity');
					assert.equal(opts.limit, 50);
					assert.match(opts.query, /action:critical\|error\|warning date:>=/);
					callback({ rows });
				} }
			}
		});
		
		// Keep the real Base dialog method and Markdown helper. Only unrelated
		// UI setup, date formatting and the Activity API transport need stubs.
		for (var file of ['../../htdocs/js/utils.js', '../../htdocs/js/pages/Base.class.js']) {
			vm.runInContext(fs.readFileSync(require.resolve(file), 'utf8'), context);
		}
		context.Page.PageUtils = context.Page.Base;
		vm.runInContext(fs.readFileSync(require.resolve('../../htdocs/js/pages/admin/System.class.js'), 'utf8'), context);
		var page = new context.Page.System();
		Object.assign(page, {
			data: { storage_engine: 'Test', db: { records: { jobs: 0 } } },
			getNiceDateTimeText: () => 'date', getShortDateTimeText: () => 'date',
			getDateArgsTZ: () => ({ year: 2026, month: 12 }), parseDateTZ: () => 1,
			highlightCodeBlocks() {}, expandInlineImages() {}
		});
		page.do_diag_report();
		
		assert.doesNotMatch(html, /<img|<svg|<script|href="javascript:/i, 'stored HTML and unsafe links never become active markup');
		assert.match(html, /&lt;img/, 'warning payload remains visible as text');
		assert.match(html, /&lt;svg/, 'critical description remains visible as text');
		assert.match(html, /&lt;script/, 'critical details remain visible as text');
		assert.match(html, /host-b/, 'ordinary host names are preserved');
		assert.match(html, /<table>/, 'the Activity summary remains a Markdown table');
		assert.match(html, /<strong>Readable details<\/strong>/, 'normal Markdown remains formatted');
		assert.match(html, /<pre><code>count &lt; 5/, 'code blocks preserve literal comparisons');
		assert.ok(page._temp_code.includes(payload), 'clipboard Markdown retains the original warning text');
		assert.ok(page._temp_code.includes(rows[2].details), 'clipboard Markdown retains the original critical details');
		test.done();
	},
	
	async function test_master_register_accepts_both_auth_protocols(test) {
		var conductor = Object.create(Engine.prototype);
		var host = 'conductor.example';
		var version = 1;
		conductor.master = false;
		conductor.config = {
			get: () => 'test-secret',
			getPath: path => (path == 'multi.auth_version') ? version : this.xy.config.getPath(path)
		};
		conductor.api = { logError() {} };
		
		for (version of [1, 2]) {
			var params = { host, auth: conductor.getPeerAuthToken(host) };
			var data = await new Promise(resolve => conductor.api_master_register({ request: { method: 'POST' }, params }, resolve));
			assert.deepEqual(data, { code: 0, master: false });
		}
		
		for (var params of [{ host: [host], auth: 'test' }, { host, auth: ['test'] }]) {
			var data = await new Promise(resolve => conductor.api_master_register({ request: { method: 'POST' }, params }, resolve));
			assert.equal(data.code, 'api');
		}
	},
	
	async function test_legacy_peer_rejects_old_stream_token(test) {
		// V1 peer auth once shared the old stream token's hash input.
		// Cover both the HTTP registration and incoming WebSocket paths.
		var conductor = Object.create(Engine.prototype);
		var host = 'streamjtestjob123456';
		var secret_key = 'test-secret';
		var warnings = [];
		conductor.master = false;
		conductor.config = {
			get: () => secret_key,
			getPath: path => (path == 'multi.auth_version') ? 1 : this.xy.config.getPath(path)
		};
		conductor.api = { logError() {} };
		conductor.logTransaction = (code, message) => warnings.push({ code, message });
		var auth = conductor.getPeerAuthToken(host);
		assert.equal(auth, Tools.digestHex(host + secret_key, 'sha256'));
		
		var params = { host, auth };
		var response = await new Promise(resolve => conductor.api_master_register({ request: { method: 'POST' }, params }, resolve));
		assert.equal(response.code, 'auth', 'V1 HTTP registration rejects old stream token');
		
		var socket = {};
		conductor.receiveNewMaster(socket, { host, auth });
		assert.equal(socket.master, undefined, 'V1 WebSocket does not authenticate old stream token');
		assert.ok(!conductor.masterHost);
		assert.equal(warnings.length, 1);
	},
	
	async function test_master_command_validates_argument_list(test) {
		var conductor = Object.create(Engine.prototype);
		var host = 'peer.example';
		var sent = [];
		Object.assign(conductor, {
			master: true,
			hostID: 'primary.example',
			config: this.xy.config,
			api: { logError() {} },
			peers: [{ id: host, socket: { connected: true, send: (cmd, data) => sent.push({ cmd, data }) } }],
			loadSession: (args, callback) => callback(null, {}, { username: 'testuser' }),
			requireAdmin: () => true,
			logMulti() {},
			logTransaction() {}
		});
		
		for (var [commands, code] of [
			[{ 0: 'restart', length: 1 }, 'api'],
			[['upgrade', 123], 'api'],
			[['restart', 'unused'], 'master'],
			[['upgrade', 'v1.2.3', 'unused'], 'master'],
			[['upgrade', 'v1.2.3'], 0]
		]) {
			var args = { request: { method: 'POST' }, params: { host, commands } };
			var data = await new Promise(resolve => conductor.api_master_command(args, resolve));
			assert.equal(data.code, code);
		}
		assert.deepEqual(sent, [{ cmd: 'masterCommand', data: { host, commands: ['upgrade', 'v1.2.3'] } }]);
	},
	
	function test_socket_rejects_malformed_frames(test) {
		var { conductor, ws } = createListener();
		var socket = Object.values(conductor.sockets)[0];
		var dispatched = 0;
		conductor.master = true;
		conductor.validateServer = conductor.receiveNewMaster = function() { dispatched++; };
		socket.send = function() { dispatched++; };
		
		// Catching a TypeError is insufficient: reject bad shapes before dispatch.
		for (var frame of malformed_frames) ws.emit('message', Buffer.from(frame));
		assert.equal(dispatched, 0, 'malformed envelopes and data never reach command handlers');
		assert.equal(conductor.errors.length, 0, 'shape validation prevents handler exceptions');
		assert.equal(socket.auth, false, 'invalid frames do not authenticate the socket');
		assert.equal(socket.server, undefined, 'invalid hello frames do not create pending servers');
		
		// Invalid JSON keeps the existing parse-error behavior.
		ws.emit('message', Buffer.from('{'));
		assert.equal(conductor.errors.length, 0);
		test.done();
	},
	
	function test_socket_contains_synchronous_handler_errors(test) {
		var { conductor, ws } = createListener();
		var calls = 0;
		conductor.handleSocketMessage = function() {
			calls++;
			if (calls == 1) throw new TypeError('Invalid nested command field');
		};
		
		ws.emit('message', Buffer.from('{"cmd":"hello","data":{"token":"private-token"}}'));
		assert.equal(conductor.errors.length, 1, 'handler exception was contained and logged');
		assert.equal(conductor.errors[0].code, 'socket');
		assert.match(conductor.errors[0].message, /Invalid nested command field/);
		assert.ok(!conductor.errors[0].message.includes('private-token'), 'payload omitted from error log');
		
		ws.emit('message', Buffer.from('{"cmd":"authenticate","data":{}}'));
		assert.equal(calls, 2, 'listener still handles subsequent frames');
		test.done();
	},
	
	function test_authenticated_satellite_commands_keep_server_scope(test) {
		var received = [];
		var conductor = Object.assign(new Communication(), {
			activeJobs: {
				job_a: { id: 'job_a', server: 'server_a', state: 'active' },
				job_b: { id: 'job_b', server: 'server_b', state: 'active' }
			},
			logComm() {},
			updateJobData(data, opts) { received.push({ cmd: 'jobs', data, opts }); },
			appendJobLog(job, text) { received.push({ cmd: 'job_log', id: job.id, text }); },
			appendMetaLog(job, text) { received.push({ cmd: 'job_meta', id: job.id, text }); }
		});
		var socket = { id: 'test_socket', auth: true, type: 'server', server: { id: 'server_a' } };
		
		// Socket authentication identifies the sender; the update handler still
		// needs that identity to check each job in the payload.
		var data = { job_a: { id: 'job_a' } };
		conductor.handleSocketMessage(socket, { cmd: 'jobs', data });
		assert.deepEqual(received[0], { cmd: 'jobs', data, opts: { server: 'server_a' } });
		
		// Logs and metadata are direct socket commands, so check them here too.
		for (var cmd of ['job_log', 'job_meta']) {
			conductor.handleSocketMessage(socket, { cmd, data: { id: 'job_b', text: 'foreign' } });
			conductor.handleSocketMessage(socket, { cmd, data: { id: 'job_a', text: 'own' } });
		}
		assert.deepEqual(received.slice(1), [
			{ cmd: 'job_log', id: 'job_a', text: 'own' },
			{ cmd: 'job_meta', id: 'job_a', text: 'own' }
		]);
		test.done();
	},
	
	async function test_peer_socket_malformed_frames_over_network(test) {
		// Use the real peer wrapper and its normal listeners against a local peer.
		// Port zero delays the client connection until the test server is listening.
		var conductor = new Multi();
		Object.assign(conductor, {
			config: {
				get(key) { return (key == 'multi') ? {} : 5; },
				getPath: path => this.xy.config.getPath(path)
			},
			getActivityMessage: Util.prototype.getActivityMessage,
			web: { config: { get() { return 0; } } },
			server: {},
			getPeerAuthToken() { return 'test-peer-token'; },
			logTransaction() {},
			broadcastPeerUpdate() {},
			logActivity() { throw new TypeError('Invalid peer activity field'); }
		});
		var peer = { id: '127.0.0.1', auth: false };
		conductor.setupPeer(peer);
		var errors = [];
		peer.socket.logError = function(code, message) { errors.push(message); };
		var wss = new WebSocket.Server({ host: '127.0.0.1', port: 0 });
		try {
			await new Promise(function(resolve, reject) {
				var timer = setTimeout(function() { reject(new Error('Peer socket regression test timed out')); }, 5000);
				function finish(err) {
					clearTimeout(timer);
					if (err) reject(err);
					else resolve();
				}
				wss.on('error', finish);
				wss.on('connection', function(ws) {
					ws.on('error', finish);
					ws.on('message', function(message) {
						try {
							var json = JSON.parse(message);
							if (json.cmd == 'master') {
								// Include invalid JSON, invalid envelopes, and missing echo data.
								ws.send('{');
								for (var frame of malformed_frames) ws.send(frame);
								ws.send('{"cmd":"echo"}');
								for (var data of [ null, false, 0, 'hello', [] ]) {
									ws.send(JSON.stringify({ cmd: 'echo', data }));
								}
								
								// Exercise real standby, activity, and update listeners.  The
								// activity exception must not prevent subsequent messages.
								ws.send('{"cmd":"standby","data":{"version":"test-standby"}}');
								ws.send('{"cmd":"notice","data":{"description":"test-notice"}}');
								ws.send('{"cmd":"update","data":{"version":"test-update"}}');
								ws.send('{"cmd":"echo","data":{"last_ping_ms":37}}');
							}
							else {
								assert.deepEqual(json, { cmd: 'echoback', data: { last_ping_ms: 37 } });
								assert.equal(peer.auth, true, 'valid standby still authenticates the peer');
								assert.equal(peer.version, 'test-update', 'valid updates survive a listener exception');
								assert.equal(peer.socket.lastPingMs, 37, 'valid echo still updates ping statistics');
								assert.equal(errors.filter(msg => msg.includes('Failed to parse JSON')).length, 1);
								assert.equal(errors.filter(msg => msg.includes('Invalid peer socket message format')).length,
									malformed_frames.length + 6, 'all malformed frames rejected before dispatch');
								assert.equal(errors.filter(msg => msg.includes('Invalid peer activity field')).length, 1,
									'synchronous listener exception contained and logged');
								finish();
							}
						}
						catch (err) { finish(err); }
					});
				});
				wss.once('listening', function() {
					peer.socket.port = wss.address().port;
					peer.socket.connect();
				});
			});
		}
		finally {
			conductor.shut = true;
			peer.socket.disconnect(true);
			for (var ws of wss.clients) ws.terminate();
			await new Promise(function(resolve) { wss.close(resolve); });
		}
	},
	
	async function test_socket_malformed_frames_over_network(test) {
		// Send the report's payloads through a real unauthenticated connection.
		// A final auth response establishes that every preceding frame was handled.
		var ws = new WebSocket(this.server.config.get('base_app_url').replace(/^http/, 'ws'), {
			origin: new URL(this.server.config.get('base_app_url')).origin
		});
		try {
			await new Promise(function(resolve, reject) {
				var timer = setTimeout(function() { reject(new Error('WebSocket regression test timed out')); }, 5000);
				function finish(err) {
					clearTimeout(timer);
					if (err) reject(err);
					else resolve();
				}
				ws.on('error', finish);
				ws.once('close', function() { finish(new Error('Server closed the unauthenticated socket')); });
				ws.once('message', function(message) {
					try {
						assert.deepEqual(JSON.parse(message), {
							cmd: 'auth_failure', data: { description: 'No cookie found' }
						});
						finish();
					}
					catch (err) { finish(err); }
				});
				ws.once('open', function() {
					for (var frame of malformed_frames) ws.send(frame);
					ws.send('{');
					
					// Object data can still contain invalid nested fields.  Exercise
					// real pre-auth handlers that throw during string coercion.
					ws.send('{"cmd":"hello","data":{"hostname":{"toString":null}}}');
					ws.send('{"cmd":"master","data":{"host":{"toString":null}}}');
					ws.send('{"cmd":"authenticate","data":{}}');
				});
			});
			
			// The HTTP API and the existing authenticated worker must also survive.
			var { data } = await this.request.json(this.api_url + '/app/echo', { socket_test: true });
			assert.equal(data.params.socket_test, true, 'HTTP API remains available');
			assert.ok(this.xy.servers.satunit1, 'authenticated satellite remains connected');
		}
		finally { ws.terminate(); }
	}
];
