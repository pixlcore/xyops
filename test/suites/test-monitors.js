const assert = require('node:assert/strict');
const Tools = require('pixl-tools');
const Config = require('pixl-config');
const Configuration = require('../../lib/api/config.js');
const Monitoring = require('../../lib/monitor.js');
const ui = require('../../internal/ui.json');

exports.tests = [

	async function test_api_get_monitors(test) {
		// list all monitors
		let { data } = await this.request.json( this.api_url + '/app/get_monitors/v1', {} );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( Array.isArray(data.rows), 'expected rows array' );
		assert.ok( data.list && (data.list.length >= 0), 'expected list metadata' );
	},

	async function test_api_get_monitor_missing_param(test) {
		// fetch missing id
		let { data } = await this.request.json( this.api_url + '/app/get_monitor/v1', {} );
		assert.ok( !!data.code, 'expected error for missing id' );
	},

	async function test_api_get_monitor_missing(test) {
		// fetch non-existent monitor
		let { data } = await this.request.json( this.api_url + '/app/get_monitor/v1', { id: 'nope' } );
		assert.ok( !!data.code, 'expected error for missing monitor' );
	},

	async function test_api_create_monitor_missing_title(test) {
		// missing required title
		let { data } = await this.request.json( this.api_url + '/app/create_monitor/v1', {
			id: 'ut_mon1',
			source: 'cpu.currentLoad',
			data_type: 'float'
		});
		assert.ok( !!data.code, 'expected error for missing title' );
	},

	async function test_api_create_monitor_missing_source(test) {
		// missing required source
		let { data } = await this.request.json( this.api_url + '/app/create_monitor/v1', {
			id: 'ut_mon2',
			title: 'UT Monitor 2',
			data_type: 'float'
		});
		assert.ok( !!data.code, 'expected error for missing source' );
	},

	async function test_api_create_monitor_missing_data_type(test) {
		// missing required data_type
		let { data } = await this.request.json( this.api_url + '/app/create_monitor/v1', {
			id: 'ut_mon3',
			title: 'UT Monitor 3',
			source: 'cpu.currentLoad'
		});
		assert.ok( !!data.code, 'expected error for missing data_type' );
	},

	async function test_api_create_monitor(test) {
		// create a new monitor
		let { data } = await this.request.json( this.api_url + '/app/create_monitor/v1', {
			// omit id to test auto-generation
			title: 'CPU Usage % (UT)',
			source: 'cpu.currentLoad',
			data_type: 'float',
			suffix: '%',
			display: true,
			min_vert_scale: 100,
			groups: [],
			delta_min_value: false,
			custom_data: { unit_test: true }
		});
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.monitor && data.monitor.id, 'expected monitor in response' );
		this.monitor_id = data.monitor.id;
	},

	async function test_api_get_new_monitor(test) {
		// fetch our monitor
		let { data } = await this.request.json( this.api_url + '/app/get_monitor/v1', { id: this.monitor_id } );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.monitor && data.monitor.id === this.monitor_id, 'monitor id unexpected' );
		assert.ok( data.monitor.title === 'CPU Usage % (UT)', 'unexpected monitor title' );
		assert.deepEqual( data.monitor.custom_data, { unit_test: true }, 'custom monitor fields are saved' );
	},

	async function test_api_update_monitor_missing_id(test) {
		// update without id should error
		let { data } = await this.request.json( this.api_url + '/app/update_monitor/v1', { title: 'oops' } );
		assert.ok( !!data.code, 'expected error for missing id' );
	},

	async function test_api_update_monitor(test) {
		// update our monitor
		let { data } = await this.request.json( this.api_url + '/app/update_monitor/v1', {
			id: this.monitor_id,
			notes: 'unit test notes',
			suffix: '% CPU',
			min_vert_scale: null // older monitor forms sent null for a blank scale
		});
		assert.ok( data.code === 0, 'successful api response' );
	},

	async function test_api_get_updated_monitor(test) {
		// verify updates
		let { data } = await this.request.json( this.api_url + '/app/get_monitor/v1', { id: this.monitor_id } );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.monitor && data.monitor.notes === 'unit test notes', 'unexpected monitor notes' );
		assert.ok( data.monitor.suffix === '% CPU', 'unexpected monitor suffix' );
		assert.equal( data.monitor.min_vert_scale, 0, 'a legacy blank scale selects automatic scaling' );
	},
	
	async function test_api_update_monitor_keeps_expression_on_validation_error(test) {
		const id = this.monitor_id;
		const before = this.xy.expressionCache[id];
		assert.ok( before, 'monitor has a compiled expression' );
		
		let { data } = await this.request.json( this.api_url + '/app/update_monitor/v1', {
			id, source: '42', data_match: '['
		});
		assert.equal( data.code, 'monitor', 'invalid data_match rejects the update' );
		assert.equal( this.xy.expressionCache[id], before, 'the previous expression stays active' );
	},
	
	async function test_api_monitor_field_validation(test) {
		const definition = { title: 'Unit Test Monitor', source: 'cpu.currentLoad', data_type: 'float' };
		for (const [method, params] of [
			['create_monitor', { ...definition, title: ['Unit Test Monitor'] }],
			['create_monitor', { ...definition, groups: [42] }],
			['update_monitor', { id: this.monitor_id, source: '' }],
			['update_monitor', { id: this.monitor_id, min_vert_scale: '100' }],
			['update_monitor', { id: this.monitor_id, delta_min_value: true }],
			['test_monitor', { ...definition, server: 'satunit1', data_type: 'unknown' }],
			['get_quickmon_data', { server: ['satunit1'] }],
			['get_latest_monitor_data', { server: 'satunit1', sys: 'hourly', limit: [3] }],
			['get_historical_monitor_data', { server: 'satunit1', sys: 'hourly', date: '9007199254740992', limit: 3 }]
		]) {
			let { data } = await this.request.json( this.api_url + '/app/' + method + '/v1', params );
			assert.equal( data.code, 'api', 'rejected malformed request to ' + method );
		}
	},

	async function test_api_test_monitor(test) {
		// test monitor evaluation on live server data
		let { data } = await this.request.json( this.api_url + '/app/test_monitor/v1', {
			server: 'satunit1',
			source: 'cpu.currentLoad',
			data_type: 'float'
		});
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( typeof data.value === 'number', 'expected numeric value' );
	},

	async function test_api_test_monitor_missing_server(test) {
		// missing server should error
		let { data } = await this.request.json( this.api_url + '/app/test_monitor/v1', {
			source: 'cpu.currentLoad',
			data_type: 'float'
		});
		assert.ok( !!data.code, 'expected error for missing server' );
	},

	async function test_api_test_monitor_missing_source(test) {
		// missing source should error
		let { data } = await this.request.json( this.api_url + '/app/test_monitor/v1', {
			server: 'satunit1',
			data_type: 'float'
		});
		assert.ok( !!data.code, 'expected error for missing source' );
	},

	async function test_api_test_monitor_missing_data_type(test) {
		// missing data_type should error
		let { data } = await this.request.json( this.api_url + '/app/test_monitor/v1', {
			server: 'satunit1',
			source: 'cpu.currentLoad'
		});
		assert.ok( !!data.code, 'expected error for missing data_type' );
	},

	async function test_admin_save_quick_monitors(test) {
		// Exercise the save handler and compiler without waiting for a file reload.
		const stock = ui.server.quick_monitors;
		const custom = { id: '_qm_custom', title: 'Custom Memory', source: 'mem.free', type: 'bytes' };
		const override = { ...stock[0], title: 'Custom CPU', source: 'cpu.currentLoad' };
		const context = Object.assign(new Monitoring(), {
			config: new Config({ ui, quick_monitors: [] }, false, true),
			monitors: [],
			alerts: [],
			requireMaster: () => true,
			requirePost: () => true,
			requireAdmin: () => true,
			loadSession: (args, callback) => callback(null, {}, {}),
			logAPI() {},
			logMonitor() {},
			logTransaction() {},
			getClientInfo() {},
			updateConfigOverrides(overrides) {
				this.config.set('quick_monitors', overrides.quick_monitors);
			}
		});
		context.precompileMonitors();
		assert.deepEqual(context.quickMonitors, stock);
		
		function save(quick_monitors) {
			return new Promise(resolve => Configuration.prototype.api_admin_update_config.call(context, {
				params: { quick_monitors }
			}, resolve));
		}
		
		let response = await save([custom]);
		assert.equal(response.code, 0);
		assert.deepEqual(response.quick_monitors, [...stock, custom]);
		assert.deepEqual(context.config.get('quick_monitors'), [custom]);
		assert.equal(context.expressionCache[custom.id].evalSync({ mem: { free: 42 } }), 42);
		
		response = await save([custom, override]);
		assert.deepEqual(response.quick_monitors, [override, ...stock.slice(1), custom]);
		assert.equal(context.expressionCache[override.id].evalSync({ cpu: { currentLoad: 12 } }), 12);
		
		const legacy = [custom, ...stock.slice(1).reverse(), override];
		response = await save(legacy);
		assert.deepEqual(response.quick_monitors, legacy);
		assert.deepEqual(context.quickMonitors, legacy);
		
		response = await save([]);
		assert.deepEqual(response.quick_monitors, stock);
		assert.equal(context.expressionCache[custom.id], undefined);
		assert.equal(context.expressionCache[override.id].evalSync({ cpu: { avgLoad: 2 } }), 2);
	},
	
	async function test_api_get_quickmon_data_all(test) {
		// get quickmon data for all servers
		let { data } = await this.request.json( this.api_url + '/app/get_quickmon_data/v1', {} );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.servers && data.servers.satunit1, 'expected satunit1 in quickmon servers' );
		assert.ok( Array.isArray(data.servers.satunit1), 'expected quickmon array for satunit1' );
		assert.ok( data.servers.satunit1.length >= 0, 'expected quickmon length present' );
	},

	async function test_api_get_quickmon_data_server(test) {
		// get quickmon data for a single server
		let { data } = await this.request.json( this.api_url + '/app/get_quickmon_data/v1', { server: 'satunit1' } );
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( data.servers && data.servers.satunit1, 'expected satunit1 in quickmon servers' );
		assert.ok( Array.isArray(data.servers.satunit1), 'expected quickmon array for satunit1' );
	},

	async function test_api_get_latest_monitor_data(test) {
		// fetch latest timeline entries + current snapshot
		let { data } = await this.request.json( this.api_url + '/app/get_latest_monitor_data/v1', {
			server: 'satunit1',
			sys: 'hourly',
			limit: 3
		});
		assert.ok( data.code === 0, 'successful api response' );
		assert.ok( Array.isArray(data.rows), 'expected rows array' );
		assert.ok( data.rows.length >= 0, 'expected rows length present' );
		assert.ok( data.data && data.data.data, 'expected server data snapshot present' );
	},

	async function test_api_get_historical_monitor_data(test) {
		// fetch historical timeline entries for current time window
		const now = Tools.timeNow(true) - 60; // last minute, in case we cross the minute boundary during the test run
		let { data } = await this.request.json( this.api_url + '/app/get_historical_monitor_data/v1', {
			server: 'satunit1',
			sys: 'hourly',
			date: now,
			limit: 3
		});
		assert.ok( data.code === 0, 'successful api response' );
		// Expect at least one record; if this fails, mock data may not be indexed yet
		assert.ok( Array.isArray(data.rows), 'expected rows array' );
		assert.ok( data.rows.length >= 1, 'expected at least one historical row' );
		
		// A GET range ending just before the first entry has no rows.
		const first = await new Promise( (resolve, reject) => {
			this.storage.listGet( 'timeline/satunit1/hourly', 0, 1, (err, items) => err ? reject(err) : resolve(items[0]) );
		});
		const system = Tools.findObject(this.xy.systems, { id: 'hourly' });
		const date = (first.epoch_div - 1) * system.epoch_div;
		let { data: raw } = await this.request.get( this.api_url + '/app/get_historical_monitor_data/v1?server=satunit1&sys=hourly&limit=1&date=' + date );
		assert.deepEqual( JSON.parse(raw), { code: 0, rows: [] } );
	},
	
	async function test_monitor_data_group_restrictions(test) {
		// Concrete monitoring data is server-scoped even though monitor
		// definitions themselves remain visible to all authenticated users.
		let created = await this.request.json( this.api_url + '/app/create_api_key/v1', {
			title: 'Unit Test Restricted Monitor API Key',
			description: 'Created by monitor unit tests',
			active: 1,
			privileges: {},
			groups: ['forbidden_group']
		});
		assert.ok( created.data.code === 0, 'successful restricted api key creation' );
		
		var key_id = created.data.api_key.id;
		var plain_key = created.data.plain_key;
		var key_opts = {
			headers: { 'X-Session-ID': '', 'X-API-Key': plain_key }
		};
		
		try {
			let all = await this.request.json( this.api_url + '/app/get_quickmon_data/v1', {}, key_opts );
			assert.ok( all.data.code === 0, 'restricted quickmon list succeeds' );
			assert.ok( !all.data.servers.satunit1, 'forbidden server omitted from quickmon list' );
			
			let single = await this.request.json( this.api_url + '/app/get_quickmon_data/v1', { server: 'satunit1' }, key_opts );
			assert.ok( single.data.code === 'access', 'forbidden quickmon server is rejected' );
			
			let group = await this.request.json( this.api_url + '/app/get_quickmon_data/v1', { group: this.group_final_id }, key_opts );
			assert.ok( group.data.code === 'access', 'forbidden quickmon group is rejected' );
			
			let latest = await this.request.json( this.api_url + '/app/get_latest_monitor_data/v1', {
				server: 'satunit1', sys: 'hourly', limit: 3
			}, key_opts );
			assert.ok( latest.data.code === 'access', 'forbidden latest monitor data is rejected' );
			
			let historical = await this.request.json( this.api_url + '/app/get_historical_monitor_data/v1', {
				server: 'satunit1', sys: 'hourly', date: Tools.timeNow(true), limit: 3
			}, key_opts );
			assert.ok( historical.data.code === 'access', 'forbidden historical monitor data is rejected' );
			
			// Confirm this is resource filtering, not a blanket API-key ban.
			let updated = await this.request.json( this.api_url + '/app/update_api_key/v1', {
				id: key_id,
				groups: [this.group_final_id]
			});
			assert.ok( updated.data.code === 0, 'api key updated to allowed group' );
			
			single = await this.request.json( this.api_url + '/app/get_quickmon_data/v1', { server: 'satunit1' }, key_opts );
			assert.ok( single.data.code === 0 && single.data.servers.satunit1, 'allowed quickmon server is returned' );
			
			latest = await this.request.json( this.api_url + '/app/get_latest_monitor_data/v1', {
				server: 'satunit1', sys: 'hourly', limit: 3
			}, key_opts );
			assert.ok( latest.data.code === 0 && latest.data.data, 'allowed latest monitor data is returned' );
		}
		finally {
			await this.request.json( this.api_url + '/app/delete_api_key/v1', { id: key_id } );
		}
	},

	async function test_api_multi_update_monitor_validation(test) {
		const url = this.api_url + '/app/multi_update_monitor/v1';
		const id = this.monitor_id;
		
		// Batch writes refresh the in-memory cache after responding.
		const readMonitor = () => new Promise( (resolve, reject) => {
			this.storage.listFind( 'global/monitors', { id }, (err, item) => err ? reject(err) : resolve(item) );
		});
		const before = Tools.copyHash( await readMonitor(), true );
		
		for (const items of [
			{ length: 1 },
			[],
			[null],
			[{ id }],
			[{ id, sort_order: -1 }],
			[{ id, sort_order: 0.5 }],
			[{ id, sort_order: before.sort_order + 1 }, { id: 'unused_test_monitor', sort_order: '0' }],
			[{ id, sort_order: before.sort_order + 1, source: '42' }]
		]) {
			let { data } = await this.request.json( url, { items } );
			assert.equal( data.code, 'api', 'rejected malformed monitor batch' );
		}
		assert.deepEqual( await readMonitor(), before, 'rejected batches left the monitor untouched' );
		
		const sort_order = before.sort_order + 1;
		let { data } = await this.request.json( url, { items: [{ id, sort_order }] } );
		assert.equal( data.code, 0, 'accepted the UI reorder payload' );
		assert.deepEqual( await readMonitor(), { ...before, sort_order }, 'only the sort order changed' );
	},
	
	async function test_api_delete_monitor_missing_id(test) {
		// delete without id should error
		let { data } = await this.request.json( this.api_url + '/app/delete_monitor/v1', {} );
		assert.ok( !!data.code, 'expected error for missing id' );
	},

	async function test_api_delete_monitor_missing(test) {
		// delete non-existent monitor should error
		let { data } = await this.request.json( this.api_url + '/app/delete_monitor/v1', { id: 'nope' } );
		assert.ok( !!data.code, 'expected error for missing monitor' );
	},

	async function test_api_delete_monitor(test) {
		// delete our monitor
		let { data } = await this.request.json( this.api_url + '/app/delete_monitor/v1', { id: this.monitor_id } );
		assert.ok( data.code === 0, 'successful api response' );
	},

	async function test_api_get_monitor_deleted(test) {
		// ensure deleted
		let { data } = await this.request.json( this.api_url + '/app/get_monitor/v1', { id: this.monitor_id } );
		assert.ok( !!data.code, 'expected error for missing monitor' );
		delete this.monitor_id;
	}

];
