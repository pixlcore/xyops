const assert = require('node:assert/strict');
const Tools = require('pixl-tools');
const API = require('../../lib/api.js');

// helper: sleep
async function sleep(ms) {
	await new Promise(res => setTimeout(res, ms));
}

// helper: poll internal alerts until at least one is present
async function waitForActiveAlerts(ctx, opts = {}) {
	const timeout = opts.timeout || 20000;
	const interval = opts.interval || 250;
	const start = performance.now();
	
	while (performance.now() - start < timeout) {
		if (Tools.numKeys(ctx.xy.activeAlerts)) return;
		await sleep(interval);
	}
	
	throw new Error('Timed out waiting for active alerts');
}

// helper: wait for db query to return at least one row
async function waitForAlertsDatabase(ctx, opts = {}) {
	const timeout = opts.timeout || 20000;
	const interval = opts.interval || 250;
	const start = performance.now();
	
	while (performance.now() - start < timeout) {
		let { data } = await ctx.request.json(ctx.api_url + '/app/search_alerts/v1', { query: opts.query, offset: 0, limit: 1 });
		if (data.code !== 0) throw new Error('search_alerts failed');
		if (data.rows.length > 0) return data.rows;
		await sleep(interval);
	}
	
	throw new Error('Timed out waiting for alert db to show rows');
}

exports.tests = [
	
	async function test_api_alert_and_channel_management_requires_unrestricted_user(test) {
		// Exercise each real handler with its normal privilege granted, so only
		// category/group restrictions (including inherited roles) cause denial.
		var api = new API();
		var user;
		api.master = true;
		api.api = { logError() {} };
		api.roles = [
			{ id: 'category_role', enabled: true, categories: ['limited_cat'] },
			{ id: 'group_role', enabled: true, groups: ['limited_group'] },
			{ id: 'admin_role', enabled: true, privileges: { admin: true } }
		];
		api.loadSession = (args, callback) => callback(null, { username: 'alert_editor' }, user);
		
		for (var restriction of ['category', 'group', 'both', 'category_role', 'group_role']) {
			user = { username: 'alert_editor', active: true, categories: [], groups: [], roles: [],
				privileges: { create_alerts: true, edit_alerts: true, delete_alerts: true, edit_tickets: true, create_channels: true, edit_channels: true, delete_channels: true } };
			if (restriction == 'category' || restriction == 'both') user.categories = ['limited_cat'];
			if (restriction == 'group' || restriction == 'both') user.groups = ['limited_group'];
			if (restriction.endsWith('_role')) user.roles = [restriction];
			
			for (var method of ['create_alert', 'update_alert', 'test_alert', 'delete_alert', 'manage_alert_invocation_tickets', 'delete_alert_invocation', 'create_channel', 'update_channel', 'delete_channel']) {
				var params = (method == 'manage_alert_invocation_tickets') ? { id: 'test_alert', tickets: [] } :
					{ id: 'test_alert', title: 'Test Alert', server: 'test_server', expression: 'true', message: 'Test message' };
				var response;
				api['api_' + method]({ params, request: { method: 'POST' } }, data => { response = data; });
				assert.equal(response.code, 'access', method + '/' + restriction + ': limited account denied');
			}
		}
		
		// Unrestricted users and direct or role-based admins retain access.
		for (var account of [
			{ privileges: {} },
			{ privileges: { admin: true }, categories: ['limited_cat'], groups: ['limited_group'] },
			{ roles: ['admin_role'], categories: ['limited_cat'], groups: ['limited_group'] }
		]) {
			assert.equal(api.requireUnrestrictedUser(account, () => assert.fail('Expected unrestricted access')), true);
		}
	},
	
	async function test_api_get_alerts(test) {
		// get all alerts
		let { data } = await this.request.json( this.api_url + '/app/get_alerts/v1', {} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.rows.length, "expected rows" );
		assert.ok( Tools.findObject(data.rows, { id: 'load_avg_high' } ), "expected load_avg_high" );
		assert.ok( data.list.length, "expected list length" );
	},

	async function test_api_get_alert_missing_param(test) {
		// fetch alert with missing id param
		let { data } = await this.request.json( this.api_url + '/app/get_alert/v1', {} );
		assert.ok( !!data.code, "expected error for missing id" );
	},

	async function test_api_get_alert(test) {
		// fetch single alert by id
		let { data } = await this.request.json( this.api_url + '/app/get_alert/v1', { id: 'load_avg_high' } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.alert, "expected alert in response" );
		assert.ok( data.alert.id == 'load_avg_high', "alert id == load_avg_high" );
	},

	async function test_api_get_alert_missing(test) {
		// fetch non-existent alert
		let { data } = await this.request.json( this.api_url + '/app/get_alert/v1', { id: 'nope' } );
		assert.ok( !!data.code, "expected error for missing alert" );
	},

	async function test_api_create_alert_missing_title(test) {
		// create alert without required title
		let { data } = await this.request.json( this.api_url + '/app/create_alert/v1', {
			"expression": "monitors.cpu_usage >= 90",
			"message": "CPU usage is too high: {{pct(monitors.cpu_usage)}}"
		});
		assert.ok( !!data.code, "expected error for missing title" );
	},

	async function test_api_create_alert_missing_expression(test) {
		// create alert without required expression
		let { data } = await this.request.json( this.api_url + '/app/create_alert/v1', {
			"title": "High CPU Usage",
			"message": "CPU usage is too high: {{pct(monitors.cpu_usage)}}"
		});
		assert.ok( !!data.code, "expected error for missing expression" );
	},
	
	async function test_api_create_alert(test) {
		// create new alert
		let { data } = await this.request.json( this.api_url + '/app/create_alert/v1', {
			"title": "High CPU Usage",
			"expression": "monitors.cpu_usage >= 90",
			"message": "CPU usage is too high: {{pct(monitors.cpu_usage)}}",
			"groups": [],
			"email": "",
			"web_hook": "",
			"monitor_id": "cpu_usage",
			"enabled": true,
			"samples": 1,
			"notes": ""
		});
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.alert, "expected alert in response" );
		assert.ok( data.alert.id, "expected alert.id in response" );
		
		// save our new alert id for later
		this.alert_id = data.alert.id;
	},
	
	async function test_api_get_new_alert(test) {
		// fetch our new alert by id
		let { data } = await this.request.json( this.api_url + '/app/get_alert/v1', { id: this.alert_id } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( !!data.alert, "expected alert in response" );
		assert.ok( data.alert.id == this.alert_id, "alert id unexpected" );
	},
	
	async function test_api_update_alert(test) {
		// update our alert (shallow merge)
		let { data } = await this.request.json( this.api_url + '/app/update_alert/v1', {
			"id": this.alert_id,
			"notes": "unit test notes",
			"custom_data": { "source": "unit test" }
		});
		assert.ok( data.code === 0, "successful api response" );
	},

	async function test_api_update_alert_missing_id(test) {
		// update without id should error
		let { data } = await this.request.json( this.api_url + '/app/update_alert/v1', {
			"notes": "oops"
		});
		assert.ok( !!data.code, "expected error for missing id" );
	},
	
	async function test_api_get_updated_alert(test) {
		// make sure our changes took
		let { data } = await this.request.json( this.api_url + '/app/get_alert/v1', { id: this.alert_id } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( !!data.alert, "expected alert in response" );
		assert.ok( data.alert.id == this.alert_id, "alert id unexpected" );
		assert.ok( data.alert.notes == "unit test notes", "unexpected alert notes" );
		assert.deepEqual( data.alert.custom_data, { source: 'unit test' }, "custom alert properties are preserved" );
	},
	
	async function test_api_update_alert_rejects_invalid_data(test) {
		const url = this.api_url + '/app/update_alert/v1';
		for (const [key, value] of [['enabled', 'false'], ['samples', 0], ['groups', ['main', 1]], ['actions', null], ['expression', '']]) {
			let { data } = await this.request.json( url, { id: this.alert_id, [key]: value } );
			assert.equal( data.code, 'api', 'invalid ' + key + ' rejected' );
		}
		
		// A valid replacement expression must not become live when a later
		// syntax check rejects the update.
		const previous = this.xy.expressionCache[this.alert_id];
		let { data } = await this.request.json( url, { id: this.alert_id, expression: 'false', message: '{{ @ }}' } );
		assert.equal( data.code, 'alert', 'invalid message macro rejected' );
		assert.equal( this.xy.expressionCache[this.alert_id], previous, 'live expression is preserved' );
	},
	
	async function test_api_test_alert(test) {
		// test alert expression and message
		let { data } = await this.request.json( this.api_url + '/app/test_alert/v1', {
			"server": "satunit1",
			"expression": "monitors.cpu_usage >= 90",
			"message": "CPU usage is too high: {{pct(monitors.cpu_usage)}}",
		});
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( !data.result, "expected result to be false" );
		assert.ok( !!data.message, "expected message to be present" );
		assert.ok( !!data.message.match(/CPU usage is too high/), "unexpected message content" );
	},

	async function test_api_test_alert_missing_server(test) {
		// test alert missing server should error
		let { data } = await this.request.json( this.api_url + '/app/test_alert/v1', {
			"expression": "monitors.cpu_usage >= 90",
			"message": "CPU usage is too high: {{pct(monitors.cpu_usage)}}"
		});
		assert.ok( !!data.code, "expected error for missing server" );
	},

	async function test_api_test_alert_missing_expression(test) {
		// test alert missing expression should error
		let { data } = await this.request.json( this.api_url + '/app/test_alert/v1', {
			"server": "satunit1",
			"message": "CPU usage is too high: {{pct(monitors.cpu_usage)}}"
		});
		assert.ok( !!data.code, "expected error for missing expression" );
	},
	
	async function test_api_delete_alert(test) {
		// delete our alert
		let { data } = await this.request.json( this.api_url + '/app/delete_alert/v1', {
			"id": this.alert_id
		});
		assert.ok( data.code === 0, "successful api response" );
	},

	async function test_api_delete_alert_missing_id(test) {
		// delete without id should error
		let { data } = await this.request.json( this.api_url + '/app/delete_alert/v1', {} );
		assert.ok( !!data.code, "expected error for missing id" );
	},

	async function test_api_delete_alert_missing(test) {
		// delete non-existent alert
		let { data } = await this.request.json( this.api_url + '/app/delete_alert/v1', { id: 'nope' } );
		assert.ok( !!data.code, "expected error for missing alert" );
	},
	
	async function test_api_get_alert_deleted(test) {
		// make sure our deleted alert is no longer fetchable
		let { data } = await this.request.json( this.api_url + '/app/get_alert/v1', { 
			id: this.alert_id
		} );
		assert.ok( !!data.code, "expected error for missing alert" );
		delete this.alert_id;
	},
	
	async function test_api_create_alert_for_firing(test) {
		// create new alert that will always fire
		let { data } = await this.request.json( this.api_url + '/app/create_alert/v1', {
			"title": "Server Has Memory (LOL)",
			"expression": "memory.total > 0",
			"message": "Server has non-zero total memory: {{bytes(memory.total)}}",
			"groups": [],
			"email": "",
			"web_hook": "",
			"monitor_id": "",
			"enabled": true,
			"samples": 1,
			"notes": ""
		});
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.alert, "expected alert in response" );
		assert.ok( data.alert.id, "expected alert.id in response" );
		
		// save our new alert id for later
		this.alert_id = data.alert.id;
	},
	
	async function test_alert_fire(test) {
		// trigger an alert to fire (here be dragons)
		
		// first, clear out our server's last_time_code, so it doesn't block the duplicate monitoring submission
		let server = this.xy.servers['satunit1'];
		assert.ok( !!server, "Found our server object" );
		server.last_time_code = 0;
		
		// next, clear out the server hourly timeline, again so we don't get dupe-blocked
		var timeline_key = 'timeline/' + server.id + '/hourly';
		await new Promise(res => {
			this.xy.storage.listDelete( timeline_key, false, res );
		});
		
		// next, trigger our mock satellite to send in a minute monitoring data packet
		this.satellite.runMonitors({});
		
		// wait for alert to show up in memory
		await waitForActiveAlerts(this);
		
		assert.ok( Tools.numKeys(this.xy.activeAlerts) == 1, "only one alert is expected" );
		
		let alert = Object.values(this.xy.activeAlerts)[0];
		assert.ok( alert.alert == this.alert_id, "expected alert id" );
		
		// "exp": "memory.total > 0",
		assert.ok( !!alert.exp.match(/memory\.total/), "expected expression pattern in alert" );
		
		// "message": "Server has non-zero total memory: 906.2 MB",
		assert.ok( !!alert.message.match(/total\s+memory\:\s+(\d+)/), "expected message pattern in alert" );
		
		// now wait for alert to show up in db (async)
		let rows = await waitForAlertsDatabase(this, { query: '*' });
		
		assert.ok( rows.length > 0, "expected rows to be non-empty" );
		let db_alert = rows[0];
		
		assert.ok( db_alert.alert == this.alert_id, "expected alert id" );
		
		// "exp": "memory.total > 0",
		assert.ok( !!db_alert.exp.match(/memory\.total/), "expected expression pattern in alert" );
		
		// "message": "Server has non-zero total memory: 906.2 MB",
		assert.ok( !!db_alert.message.match(/total\s+memory\:\s+(\d+)/), "expected message pattern in alert" );
		
		this.alert_invocation_id = db_alert.id;
		this.alert_invocation_groups = db_alert.groups;
	},
	
	async function test_alert_invocation_validates_ids_and_tickets(test) {
		const lookup_url = this.api_url + '/app/get_alert_invocations/v1';
		const tickets_url = this.api_url + '/app/manage_alert_invocation_tickets/v1';
		const id = this.alert_invocation_id;
		let { data } = await this.request.json( lookup_url, { ids: [id, 1] } );
		assert.equal( data.code, 'api', 'non-string invocation ID rejected' );
		
		for (const tickets of [[false], { length: 0 }]) {
			({ data } = await this.request.json( tickets_url, { id, tickets } ));
			assert.equal( data.code, 'api', 'malformed ticket list rejected' );
		}
		
		({ data } = await this.request.json( tickets_url, { id, tickets: [], active: 'extra property' } ));
		assert.equal( data.code, 0, 'empty replacement list and extra property accepted' );
		
		({ data } = await this.request.json( lookup_url, { ids: 'missing_alert, ' + id } ));
		assert.equal( data.code, 0, 'comma-separated invocation IDs accepted' );
		assert.ok( data.alerts[0].err, 'missing invocation has an error in its original position' );
		assert.equal( data.alerts[1].id, id );
		assert.equal( typeof(data.alerts[1].active), 'boolean', 'ticket update only writes ticket associations' );
		assert.deepEqual( data.alerts[1].tickets, [] );
	},
	
	async function test_alert_invocation_group_restrictions(test) {
		// Alert definitions remain global, but concrete invocations are filtered
		// using the server groups captured on each invocation record.
		assert.ok( this.alert_invocation_id, "expected alert invocation fixture" );
		assert.ok( this.alert_invocation_groups && this.alert_invocation_groups.length, "expected invocation groups" );
		
		let created = await this.request.json( this.api_url + '/app/create_api_key/v1', {
			title: 'Unit Test Restricted Alert API Key',
			description: 'Created by alert unit tests',
			active: 1,
			privileges: {},
			groups: ['forbidden_group']
		});
		assert.ok( created.data.code === 0, "successful restricted api key creation" );
		
		var key_id = created.data.api_key.id;
		var key_opts = {
			headers: { 'X-Session-ID': '', 'X-API-Key': created.data.plain_key }
		};
		
		try {
			let denied = await this.request.json( this.api_url + '/app/get_alert_invocations/v1', {
				ids: [this.alert_invocation_id]
			}, key_opts );
			assert.ok( denied.data.code === 0, "restricted invocation request succeeds" );
			assert.ok( denied.data.alerts.length === 1, "invocation response position is preserved" );
			assert.ok( denied.data.alerts[0].err && !denied.data.alerts[0].id, "forbidden invocation uses not-found placeholder" );
			
			let updated = await this.request.json( this.api_url + '/app/update_api_key/v1', {
				id: key_id,
				groups: [this.alert_invocation_groups[0]]
			});
			assert.ok( updated.data.code === 0, "api key updated to allowed group" );
			
			let allowed = await this.request.json( this.api_url + '/app/get_alert_invocations/v1', {
				ids: [this.alert_invocation_id]
			}, key_opts );
			assert.ok( allowed.data.code === 0, "allowed invocation request succeeds" );
			assert.ok( allowed.data.alerts[0].id === this.alert_invocation_id, "allowed invocation is returned" );
		}
		finally {
			await this.request.json( this.api_url + '/app/delete_api_key/v1', { id: key_id } );
			delete this.alert_invocation_id;
			delete this.alert_invocation_groups;
		}
	}
	
];
