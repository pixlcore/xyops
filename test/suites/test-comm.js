const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const WebSocket = require('ws');
const Communication = require('../../lib/comm.js');
const Multi = require('../../lib/multi.js');
const Engine = require('../../lib/engine.js');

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

exports.tests = [
	async function test_master_register_accepts_both_auth_protocols(test) {
		var conductor = Object.create(Engine.prototype);
		var host = 'conductor.example';
		var version = 1;
		conductor.master = false;
		conductor.config = { get: () => 'test-secret', getPath: () => version };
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
	
	async function test_master_command_validates_argument_list(test) {
		var conductor = Object.create(Engine.prototype);
		var host = 'peer.example';
		var sent = [];
		Object.assign(conductor, {
			master: true,
			hostID: 'primary.example',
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
			config: { get(key) { return (key == 'multi') ? {} : 5; } },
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
		var ws = new WebSocket(this.server.config.get('base_app_url').replace(/^http/, 'ws'));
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
