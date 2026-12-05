const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const Path = require('node:path');
const Tools = require('pixl-tools');

exports.tests = [

	async function test_api_get_active_servers(test) {
		// list all active servers
		let { data } = await this.request.json( this.api_url + '/app/get_active_servers/v1', {} );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( Array.isArray(data.rows), 'expected rows array' );
		assert.ok( data.list && (data.list.length >= 0), 'expected list metadata' );
		assert.ok( Tools.findObject(data.rows, { id: 'satunit1' }), 'expected satunit1 in active servers' );
	},

	async function test_api_get_active_server_missing_param(test) {
		// fetch active server with missing id
		let { data } = await this.request.json( this.api_url + '/app/get_active_server/v1', {} );
		assert.ok( !!data.code, 'expected error for missing id' );
	},

	async function test_api_get_active_server_missing(test) {
		// fetch non-existent active server
		let { data } = await this.request.json( this.api_url + '/app/get_active_server/v1', { id: 'nope' } );
		assert.ok( !!data.code, 'expected error for missing active server' );
	},

	async function test_api_get_active_server(test) {
		// fetch single active server by id
		let { data } = await this.request.json( this.api_url + '/app/get_active_server/v1', { id: 'satunit1' } );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.server && data.server.id === 'satunit1', 'unexpected server id' );
	},
	
	async function test_satellite_install_preserves_external_port(test) {
		// Generate a normal temporary installer token through the same API used by
		// the Add Server dialog.
		let { data: token_data } = await this.request.json( this.api_url + '/app/get_satellite_token/v1', {} );
		assert.ok( token_data.code === 0, 'successful satellite token response' );
		assert.ok( !!token_data.token, 'expected satellite installer token' );
		
		// Simulate Docker forwarding external port 7552 to the test server's
		// internal port.  The generated script must retain the external port.
		let install_url = this.api_url + '/app/satellite/install?t=' + token_data.token;
		let { resp, data: script } = await this.request.get( install_url, {
			headers: { Host: 'workers.example.test:7552' }
		} );
		
		assert.ok( resp.statusCode === 200, 'successful satellite installer response' );
		assert.match( script.toString(), /^BASE_URL="http:\/\/workers\.example\.test:7552"$/m );
	},
	
	async function test_satellite_bootstrap_request_validation(test) {
		let token_url = this.api_url + '/app/get_satellite_token/v1';
		for (let params of [
			{ expires: '3600' }, { expires: 0 }, { expires: 0.5 },
			{ title: [] }, { enabled: 'false' }, { groups: 'main' }, { groups: [42] }
		]) {
			let { data } = await this.request.json( token_url, params );
			assert.equal( data.code, 'api', 'invalid token options receive a validation error' );
		}
		
		// The Add Server form sends blank labels and an empty list for automatic grouping.
		let created = await this.request.json( token_url, {
			expires: 3600, title: '', icon: '', enabled: true, groups: [], custom_data: { unit_test: true }
		} );
		assert.equal( created.data.code, 0 );
		let token = created.data.token;
		let base = this.api_url + '/app/satellite/';
		let opts = { headers: { 'X-Session-ID': '', Cookie: '' } };
		
		// Follow the bootstrap token route, without the test client's user session.
		for (let path of [
			'config?t=' + token + '&t=' + token,
			'upgrade?t=' + token + '&s=satunit1&s=satunit1',
			'install?t=' + token + '&os=windows&os=windows',
			'core?t=' + token + '&os=linux&arch=x64&arch=x64',
			'install?t=' + token + '&groups=main,,build'
		]) {
			let { data } = await this.request.json( base + path, false, opts );
			assert.equal( data.code, 'api', 'invalid query options receive a validation error' );
		}
		
		let install = await this.request.get( base + 'install?t=' + token + '&os=windows&groups=main,build&enabled=0&custom_label=worker', opts );
		assert.equal( install.resp.statusCode, 200 );
		assert.match( install.data.toString(), /^\$base_url\s+=\s+"https?:\/\//m );
		
		let { data: config } = await this.request.json( base + 'config?t=' + token, false, opts );
		assert.deepEqual( config.initial, {
			title: '', icon: '', enabled: false, groups: ['main', 'build'],
			custom_data: { unit_test: true }, custom_label: 'worker'
		}, 'config carries typed options and custom metadata' );
		
		// Requests enforce token expiration even before maintenance removes the record.
		this.xy.transferTokens[token].expires = Tools.timeNow(true);
		let expired = await this.request.json( base + 'config?t=' + token, false, opts );
		assert.equal( expired.data.code, 'satellite' );
	},
	
	async function test_satellite_release_request_validation(test) {
		let url = this.api_url + '/app/get_satellite_releases/v1';
		for (let query of ['verbose=yes', 'verbose=1&verbose=1']) {
			let { data } = await this.request.json( url + '?' + query, false );
			assert.equal( data.code, 'api', 'invalid release options receive a validation error' );
		}
		
		// Exercise the UI's verbose query with cached data and no upstream request.
		let cache_file = Path.join( this.xy.config.get('temp_dir'), 'xysat-releases.json' );
		let releases = [{ tag_name: 'v1.2.3' }];
		await fs.writeFile( cache_file, JSON.stringify(releases), { flag: 'wx' } );
		try {
			let { data: verbose } = await this.request.json( url + '?verbose=1', false );
			assert.deepEqual( verbose, { code: 0, releases: ['latest', 'v1.2.3'], data: releases } );
			let { data: brief, resp: default_resp } = await this.request.json( url + '?verbose=false', false );
			assert.deepEqual( brief, { code: 0, releases: ['latest', 'v1.2.3'] } );
			
			let { data: uncached, resp: uncached_resp } = await this.request.json( url + '?ttl=0', false );
			assert.deepEqual( uncached, brief );
			assert.equal( uncached_resp.headers['cache-control'], 'public, max-age=0, must-revalidate' );
			
			for (let query of ['ttl=minutes', 'ttl=60&ttl=60']) {
				let { data, resp } = await this.request.json( url + '?' + query, false );
				assert.deepEqual( data, brief, 'an invalid TTL does not fail the request' );
				assert.equal( resp.headers['cache-control'], default_resp.headers['cache-control'] );
			}
		}
		finally { await fs.unlink(cache_file); }
	},
	
	async function test_satellite_install_api_key_with_legacy_support_disabled(test) {
		// Satellite bootstrap deliberately accepts API keys through its t URL token.
		// Create a dedicated key with the privilege required by this exception.
		let { data: key_data } = await this.request.json( this.api_url + '/app/create_api_key/v1', {
			title: 'Unit Test Satellite Install API Key',
			active: 1,
			privileges: { add_servers: 1 }
		});
		assert.equal( key_data.code, 0, 'successful satellite API key creation' );
		
		var config = this.xy.config.get();
		var had_legacy = Object.prototype.hasOwnProperty.call(config, 'legacy_api_key_support');
		var saved_legacy = config.legacy_api_key_support;
		
		try {
			config.legacy_api_key_support = false;
			var install_url = this.api_url + '/app/satellite/install?t=' + encodeURIComponent(key_data.plain_key);
			
			// Clear session credentials so only the API key in t can authenticate.
			// Fetch the script without executing or installing anything.
			let { resp, data: script } = await this.request.get( install_url, {
				headers: { 'X-Session-ID': '', Cookie: '' }
			} );
			assert.equal( resp.statusCode, 200, 'successful satellite installer response' );
			assert.ok( script.toString().includes('AUTH_TOKEN="' + key_data.plain_key + '"'), 'installer retains the API key bootstrap token' );
			
			// The URL exception must still enforce the add_servers privilege.
			let { data: updated } = await this.request.json( this.api_url + '/app/update_api_key/v1', {
				id: key_data.api_key.id,
				privileges: {}
			});
			assert.equal( updated.code, 0, 'successful removal of satellite install privilege' );
			
			let { data } = await this.request.json( install_url, false, {
				headers: { 'X-Session-ID': '', Cookie: '' }
			} );
			assert.equal( data.code, 'access', 'satellite URL API key still requires add_servers' );
		}
		finally {
			// Restore the config and remove the fixture even if an assertion fails.
			if (had_legacy) config.legacy_api_key_support = saved_legacy;
			else delete config.legacy_api_key_support;
			
			let { data } = await this.request.json( this.api_url + '/app/delete_api_key/v1', { id: key_data.api_key.id } );
			assert.equal( data.code, 0, 'successful satellite API key cleanup' );
		}
	},
	
	async function test_satellite_upgrade_preserves_external_https_port(test) {
		// xySat authenticates upgrade requests using its server ID and auth token.
		var server_id = 'satunit1';
		var auth_token = Tools.digestHex( server_id + this.server.config.get('secret_key'), 'sha256' );
		var upgrade_url = this.api_url + '/app/satellite/upgrade?s=' + server_id + '&t=' + auth_token;
		
		// Simulate a TLS-terminating proxy on a nonstandard public port.  The web
		// server detects HTTPS from this forwarded header.
		let { resp, data: script } = await this.request.get( upgrade_url, {
			headers: {
				Host: 'workers.example.test:8443',
				'X-Forwarded-Proto': 'https'
			}
		} );
		
		assert.ok( resp.statusCode === 200, 'successful satellite upgrade response' );
		assert.match( script.toString(), /^BASE_URL="https:\/\/workers\.example\.test:8443"$/m );
	},

	async function test_api_get_server_missing_param(test) {
		// fetch server with missing id
		let { data } = await this.request.json( this.api_url + '/app/get_server/v1', {} );
		assert.ok( !!data.code, 'expected error for missing id' );
	},

	async function test_api_get_server_missing(test) {
		// fetch non-existent server
		let { data } = await this.request.json( this.api_url + '/app/get_server/v1', { id: 'nope' } );
		assert.ok( !!data.code, 'expected error for missing server' );
	},

	async function test_api_get_server(test) {
		// fetch server by id, include data + online flag
		let { data } = await this.request.json( this.api_url + '/app/get_server/v1', { id: 'satunit1' } );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.server && data.server.id === 'satunit1', 'unexpected server id' );
		assert.ok( typeof data.online === 'boolean', 'expected online boolean' );
		assert.ok( data.data && (typeof data.data === 'object'), 'expected data object' );
	},

	async function test_api_update_server_missing_id(test) {
		// update without id should error
		let { data } = await this.request.json( this.api_url + '/app/update_server/v1', { title: 'oops' } );
		assert.ok( !!data.code, 'expected error for missing id' );
	},

	async function test_api_server_request_validation(test) {
		for (const [endpoint, fields] of [
			['update_server', { title: [] }],
			['update_server', { icon: {} }],
			['update_server', { enabled: 'yes' }],
			['update_server', { groups: { length: 0 } }],
			['update_server', { groups: [42] }],
			['update_server', { maxJobs: -1 }],
			['update_server', { userData: [] }],
			['update_server_data', { data: {}, replace: 'yes' }],
			['update_server_data', { data: [], userData: {} }],
			['watch_server', { duration: [60] }],
			['watch_server', { duration: '9007199254740991' }],
			['create_snapshot', { server: ['satunit1'] }]
		]) {
			let { data } = await this.request.json( this.api_url + '/app/' + endpoint + '/v1', { id: 'satunit1', ...fields } );
			assert.equal( data.code, 'api', 'malformed request receives a validation error from ' + endpoint );
		}
	},
	
	async function test_api_update_server(test) {
		// update server metadata (disable autoGroup to set explicit groups)
		let groupId = this.group_final_id; // created in groups suite
		let { data } = await this.request.json( this.api_url + '/app/update_server/v1?autoGroup=false&maxJobs=0', {
			id: 'satunit1',
			title: 'UT Server',
			enabled: true,
			icon: 'server',
			custom_metadata: { unit_test: true },
			groups: groupId ? [ groupId ] : []
		});
		assert.ok( data.code === 0, 'successful api response' );
	},

	async function test_api_get_updated_server(test) {
		// verify updates took effect
		let { data } = await this.request.json( this.api_url + '/app/get_server/v1', { id: 'satunit1' } );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.server && data.server.title === 'UT Server', 'unexpected server title' );
		assert.ok( data.server.icon === 'server', 'unexpected server icon' );
		assert.equal( data.server.autoGroup, false );
		assert.equal( data.server.maxJobs, 0 );
		assert.deepEqual( data.server.custom_metadata, { unit_test: true } );
		if (this.group_final_id) {
			assert.ok( Array.isArray(data.server.groups), 'expected groups array' );
			assert.ok( data.server.groups.includes(this.group_final_id), 'expected server to include final group' );
		}
	},
	
	async function test_api_update_server_destination_groups(test) {
		// A group-limited user may update a server only while both its current
		// and proposed group lists remain visible under the any-match policy.
		let created = await this.request.json( this.api_url + '/app/create_api_key/v1', {
			title: 'Unit Test Restricted Server API Key',
			description: 'Created by server unit tests',
			active: 1,
			privileges: { update_servers: 1 },
			groups: [this.group_final_id]
		});
		assert.ok( created.data.code === 0, 'successful restricted api key creation' );
		
		var key_id = created.data.api_key.id;
		var key_opts = {
			headers: { 'X-Session-ID': '', 'X-API-Key': created.data.plain_key }
		};
		
		try {
			let replaced = await this.request.json( this.api_url + '/app/update_server/v1', {
				id: 'satunit1', autoGroup: false, groups: ['forbidden_group']
			}, key_opts );
			assert.ok( replaced.data.code === 'access', 'replacing with a forbidden group is rejected' );
			
			let cleared = await this.request.json( this.api_url + '/app/update_server/v1', {
				id: 'satunit1', autoGroup: false, groups: []
			}, key_opts );
			assert.ok( cleared.data.code === 'access', 'clearing all server groups is rejected' );
			
			let mixed = await this.request.json( this.api_url + '/app/update_server/v1', {
				id: 'satunit1', autoGroup: false, groups: [this.group_final_id, 'forbidden_group']
			}, key_opts );
			assert.ok( mixed.data.code === 0, 'one matching destination group grants access' );
			
			let restored = await this.request.json( this.api_url + '/app/update_server/v1', {
				id: 'satunit1', groups: [this.group_final_id]
			}, key_opts );
			assert.ok( restored.data.code === 0, 'server groups restored after destination test' );
		}
		finally {
			await this.request.json( this.api_url + '/app/delete_api_key/v1', { id: key_id } );
		}
	},

	async function test_api_update_server_revert(test) {
		// revert autoGroup and clear title/icon
		let { data } = await this.request.json( this.api_url + '/app/update_server/v1', {
			id: 'satunit1',
			title: '',
			icon: '',
			autoGroup: true
		});
		assert.ok( data.code === 0, 'successful api response' );
	},

	async function test_api_get_server_reverted(test) {
		// verify revert
		let { data } = await this.request.json( this.api_url + '/app/get_server/v1', { id: 'satunit1' } );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.server && data.server.id === 'satunit1', 'unexpected server id' );
		assert.ok( data.server.autoGroup === true, 'expected autoGroup true' );
	},
	
	async function test_api_update_server_data(test) {
		// update server user data
		let { data } = await this.request.json( this.api_url + '/app/update_server_data/v1', {
			id: 'satunit1',
			data: { "foo": "bar1" }
		});
		assert.ok( data.code === 0, 'successful api response' );
	},
	
	async function test_api_get_updated_server_data(test) {
		// verify data updates took effect
		let { data } = await this.request.json( this.api_url + '/app/get_server/v1', { id: 'satunit1' } );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( !!data.server, 'server object missing' );
		assert.ok( !!data.server.userData, 'userData object missing' );
		assert.ok( data.server.userData.foo == "bar1", 'unexpected result in user data' );
	},
	
	async function test_api_update_server_data_shallow_merge(test) {
		// update server user data
		let { data } = await this.request.json( this.api_url + '/app/update_server_data/v1', {
			id: 'satunit1',
			userData: { added: 'zzz', length: 0, nested: [1, 2] },
			replace: 'false'
		});
		assert.ok( data.code === 0, 'successful api response' );
	},
	
	async function test_api_get_updated_server_data_merged(test) {
		// verify data updates took effect
		let { data } = await this.request.json( this.api_url + '/app/get_server/v1', { id: 'satunit1' } );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( !!data.server, 'server object missing' );
		assert.ok( !!data.server.userData, 'userData object missing' );
		assert.ok( data.server.userData.foo == "bar1", 'unexpected foo result in user data' );
		assert.ok( data.server.userData.added == "zzz", 'unexpected added result in user data' );
		assert.equal( data.server.userData.length, 0 );
		assert.deepEqual( data.server.userData.nested, [1, 2] );
	},
	
	async function test_api_get_servers_admin_snapshot(test) {
		// admin endpoint: get snapshot of all connected servers + masters
		let { data } = await this.request.json( this.api_url + '/app/get_servers/v1', {} );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.servers && typeof data.servers === 'object', 'expected servers object' );
		assert.ok( data.servers['satunit1'], 'expected satunit1 in servers' );
		assert.ok( data.masters && typeof data.masters === 'object', 'expected masters object' );
	},

	async function test_api_get_server_summaries(test) {
		// summaries across indexed servers
		let { data } = await this.request.json( this.api_url + '/app/get_server_summaries/v1', {} );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.summaries && typeof data.summaries === 'object', 'expected summaries object' );
	},

	async function test_api_watch_server_duration(test) {
		const id = 'satunit1';
		const url = this.api_url + '/app/watch_server/v1';
		const start = Tools.timeNow(true);
		
		try {
			let { data } = await this.request.json( url + '?duration=60', { id } );
			assert.equal( data.code, 0 );
			let expiration = this.xy.state.watches.servers[id];
			assert.ok( Number.isSafeInteger(expiration) && expiration >= start + 60 && expiration <= Tools.timeNow(true) + 60 );
		}
		finally {
			let { data } = await this.request.json( url + '?duration=0', { id } );
			assert.equal( data.code, 0 );
			assert.equal( this.xy.state.watches.servers[id], undefined, 'zero cancels the watch' );
		}
	},

	async function test_api_delete_server_false_history(test) {
		// An offline ID gives us the keep-history path without uninstalling a server.
		const url = this.api_url + '/app/delete_server/v1';
		let invalid = await this.request.json( url, { id: 'inactive_test_server', history: ['true'] } );
		assert.equal( invalid.data.code, 'api' );
		let { data } = await this.request.json( url + '?history=false', { id: 'inactive_test_server' } );
		assert.equal( data.code, 'server' );
		assert.match( data.description, /gone offline/ );
	},
	
	async function test_api_create_snapshot(test) {
		// take snapshot of server
		let { data } = await this.request.json( this.api_url + '/app/create_snapshot/v1', {
			server: 'satunit1'
		} );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( !!data.id, 'found snap id in resp' );
		
		this.snapshot_id = data.id;
	},
	
	async function test_api_delete_snapshot(test) {
		// take snapshot of server
		let { data } = await this.request.json( this.api_url + '/app/delete_snapshot/v1', {
			id: this.snapshot_id
		} );
		assert.ok( data.code === 0, 'successful api response' );
		
		delete this.snapshot_id;
	},
	
	async function test_api_create_final_snapshot(test) {
		// take another snapshot of server, for searching later
		let { data } = await this.request.json( this.api_url + '/app/create_snapshot/v1', {
			server: 'satunit1'
		} );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( !!data.id, 'found snap id in resp' );
		
		this.final_snapshot_id = data.id;
	},

];
