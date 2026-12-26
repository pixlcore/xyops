const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const Tools = require('pixl-tools');
const Config = require('pixl-config');
const API = require('../../lib/api.js');
const ui = require('../../internal/ui.json');

async function searchJobFiles(job, params = {}) {
	// Run the real WebSocket handler and iterator without starting a server or database job.
	var handler = new API();
	var messages = [];
	var opts;
	Object.assign(handler, {
		config: new Config({ ui, secret_key: 'section-search-test' }, false, true),
		logAPI() {},
		storage: { getStream() { assert.fail('inline section search should not open files'); } },
		dbSearchUpdate(options) { opts = options; opts.id = 'section-search'; return opts; }
	});
	handler.ws_search_job_files({
		params: { match: 'needle', loc: 'Search', ...params },
		socket: {
			id: 'section-search', username: 'tester', loc: { loc: 'Search' },
			computed: { privileges: { admin: true } },
			send(cmd, data) { messages.push(data); }
		}
	});
	await new Promise( (resolve, reject) => {
		opts.iterator(job, err => err ? reject(err) : resolve());
	});
	opts.icount = 1;
	opts.callback();
	return {
		rows: messages.filter(message => message.page_cmd == 'search_result').map(message => message.page_data),
		complete: messages.find(message => message.page_cmd == 'search_complete').page_data
	};
}

exports.tests = [
	
	async function test_search_job_file_sections() {
		// All four section formats arrive as rendered HTML. Retained table rows and
		// internal metadata must not produce extra matches alongside the visible content.
		var job = {
			id: 'section-job', sections: [
				{ id: 'text', type: 'html', content: '<pre>First needle\nAnother NEEDLE</pre>' },
				{ id: 'markdown', type: 'html', content: '<div class="markdown-body"><strong>needle</strong></div>' },
				{ id: 'html', type: 'html', content: '<p>needle</p>' },
				{ id: 'table', type: 'html', content: '<table><tr><td>needle</td></tr></table>', rows: [['needle']] },
				{ id: 'needle', type: 'html', title: 'needle', caption: 'needle', content: '<p>No match</p>' },
				{ id: 'deleted', type: 'html', delete: true, content: 'needle' },
				null, 'needle', [], { type: 'html', content: { value: 'needle' } },
				{ type: 'markdown', content: 'needle' }, { type: 'html' }
			]
		};
		var original = structuredClone(job);
		var { rows } = await searchJobFiles(job);
		assert.deepEqual(rows.map(row => row.file), [0, 1, 2, 3].map(idx => 'custom/sections.' + idx + '.content'));
		assert.deepEqual(rows.map(row => row.count), [2, 1, 1, 1]);
		assert.deepEqual(rows[0].preview, { before: '<pre>First ', matched: 'needle', after: '' });
		assert.ok(rows.every(row => row.job == job.id), 'each section result belongs to the job');
		assert.deepEqual(job, original, 'search leaves section data unchanged');
		
		// Legacy jobs still work, including absent or malformed section collections.
		for (var sections of [undefined, null, {}, [], 'needle']) {
			var { rows } = await searchJobFiles({
				id: 'legacy-job', sections, html: { content: 'needle' }, table: { header: ['Header'], rows: [['needle']] }
			});
			assert.deepEqual(rows.map(row => row.file), ['custom/html.content', 'custom/table']);
		}
	},
	
	async function test_search_job_file_sections_max() {
		// Reaching the limit inside the section loop must stop before later sections,
		// legacy content, inline output or stored files are searched.
		var job = {
			id: 'limited-job', sections: [
				{ id: 'first', type: 'html', content: 'needle needle' },
				{ id: 'second', type: 'html', content: 'needle' }
			],
			html: { content: 'needle' }, output: 'needle', files: [{ path: 'files/needle.txt' }]
		};
		var { rows, complete } = await searchJobFiles(job, { max: 1 });
		assert.deepEqual(rows.map(row => row.file), ['custom/sections.0.content']);
		assert.equal(rows[0].count, 2, 'the limit counts result rows, not occurrences');
		assert.equal(complete.hit_max, true);
	},
	
	async function test_search_job_file_sections_client() {
		// Exercise the actual page handler so section placeholders link to Job Details,
		// while distinct sections retain their own rows and repeated results are deduplicated.
		var context = { Page: { PageUtils: class {} }, config: { ui }, commify: String };
		vm.runInNewContext(fs.readFileSync(require.resolve('../../htdocs/js/pages/Search.class.js'), 'utf8'), context);
		var page = new context.Page.Search();
		var links = [];
		var rendered = [];
		page.div = { find() { return { find() { return { append(html) { rendered.push(html); } }; } }; } };
		page.jobFileSearch = { count: 0, uniques: {} };
		page.getNiceFile = (title, url, icon) => { links.push({ title, url, icon }); return title; };
		page.getNiceJob = page.getNiceJobEvent = page.getRelativeDateTime = () => '';
		page.updateJobFileSearchCount = () => {};
		
		for (var idx of [0, 1, 0]) {
			page.handleJobFileSearchResult({
				job: 'section-job', file: 'custom/sections.' + idx + '.content', count: 1,
				preview: { before: '', matched: 'needle', after: '' }
			});
		}
		assert.deepEqual(links, [0, 1].map(() => ({ title: ui.titles.user_content, url: '#Job?id=section-job', icon: 'account-details' })));
		assert.equal(rendered.length, 2);
		assert.equal(page.jobFileSearch.count, 2);
	},
	
	// Jobs
	
	async function test_api_search_jobs_basic(test) {
		// job search
		let { data } = await this.request.json( this.api_url + '/app/search_jobs/v1', {
			query: '*',
			offset: 0,
			limit: 25
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_jobs_pagination(test) {
		// job search (page 2)
		let { data } = await this.request.json( this.api_url + '/app/search_jobs/v1', {
			query: '*',
			offset: 25,
			limit: 25
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length > 25), "expected list length to be greater than limit" );
	},
	
	async function test_api_search_get_options(test) {
		// CLI and UI requests send pagination and projection in the query string.
		let { data } = await this.request.json( this.api_url + '/app/search_jobs/v1?query=*&limit=1&offset=0&sort_dir=-1&select=id,code', false );
		assert.equal( data.code, 0 );
		assert.equal( data.rows.length, 1 );
		assert.deepEqual( Object.keys(data.rows[0]).sort(), ['code', 'id'] );
		
		// Seed one day so the graph request has history even on a fresh test database.
		let stats = { id: 'unit_search_stats', currentDay: { timeStart: Tools.timeNow(true) - 86400 } };
		await new Promise( (resolve, reject) => {
			this.storage.listPush( 'global/stats', stats, err => err ? reject(err) : resolve() );
		});
		try {
			let url = this.api_url + '/app/search_stat_history/v1?offset=-1&limit=1&path=currentDay&current_day=';
			let { data: history } = await this.request.json( url + 'false', false );
			let { data: current } = await this.request.json( url + 'true', false );
			assert.equal( history.code, 0 );
			assert.equal( current.code, 0 );
			assert.equal( history.items.length, 1 );
			assert.equal( current.items.length, 2 );
		}
		finally {
			await new Promise( (resolve, reject) => {
				this.storage.listFindDelete( 'global/stats', { id: stats.id }, err => err ? reject(err) : resolve() );
			});
		}
	},
	
	async function test_api_search_request_validation(test) {
		for (let [endpoint, params] of [
			['search_jobs', { select: [42] }],
			['search_servers', { limit: '12rows' }],
			['search_alerts', { sort_dir: 2 }],
			['search_snapshots', { verbose: 'yes' }],
			['search_activity', { query: [] }],
			['search_revision_history', { type: ['events'] }],
			['search_stat_history', { path: 1 }],
			['marketplace', { query: [] }],
			['marketplace', { tags: [1] }],
			['bulk_search_export', { index: 'jobs', format: 'csv', columns: [] }],
			['admin_search_logs', { log: 'xyOps', rows: 10, cols: {} }],
			['admin_search_logs', { log: 'xyOps', rows: 10, date: '2026-02-30' }],
			['admin_search_logs', { log: 'xyOps', rows: 10, regex: true, match: '[' }]
		]) {
			let { data } = await this.request.json( this.api_url + '/app/' + endpoint + '/v1', params );
			assert.equal( data.code, 'api', 'invalid search options receive an API error from ' + endpoint );
		}
	},
	
	async function test_api_search_jobs_event(test) {
		// job search for specific event
		let { data } = await this.request.json( this.api_url + '/app/search_jobs/v1', {
			query: 'event:' + this.event_id,
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_jobs_category(test) {
		// job search for specific category
		let { data } = await this.request.json( this.api_url + '/app/search_jobs/v1', {
			query: 'category:' + this.category_id,
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_jobs_tag(test) {
		// job search for specific tag
		let { data } = await this.request.json( this.api_url + '/app/search_jobs/v1', {
			query: 'tags:' + this.tag_id,
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_jobs_source(test) {
		// job search for specific source
		let { data } = await this.request.json( this.api_url + '/app/search_jobs/v1', {
			query: 'source:workflow',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_jobs_date_range(test) {
		// job search for date range
		let { data } = await this.request.json( this.api_url + '/app/search_jobs/v1', {
			query: 'date:<=now',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_jobs_negative(test) {
		// job search for something that should not match
		let { data } = await this.request.json( this.api_url + '/app/search_jobs/v1', {
			query: 'tags:sdfkjhsdkfhdskjf',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length == 0, "expected rows to be empty" );
		assert.ok( data.list && (data.list.length == 0), "expected list metadata" );
	},
	
	// Servers
	
	async function test_api_search_servers_basic(test) {
		// server search
		let { data } = await this.request.json( this.api_url + '/app/search_servers/v1', {
			query: '*',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
		
		var server = data.rows[0];
		assert.ok( !!server, "expected server in rows idx 0" );
		assert.ok( server.id == 'satunit1', "expected correct server id" );
		assert.ok( !!server.info, "expected server to have info object" );
		assert.ok( server.info.platform == 'linux', "expected server.info.platform to be linux" );
	},
	
	async function test_api_search_servers_keywords(test) {
		// server search for specific keyword
		let { data } = await this.request.json( this.api_url + '/app/search_servers/v1', {
			query: 'keywords:linux',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
		
		var server = data.rows[0];
		assert.ok( !!server, "expected server in rows idx 0" );
		assert.ok( server.id == 'satunit1', "expected correct server id" );
	},
	
	async function test_api_search_servers_groups(test) {
		// server search for specific group
		let { data } = await this.request.json( this.api_url + '/app/search_servers/v1', {
			query: 'groups:' + this.group_final_id,
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
		
		var server = data.rows[0];
		assert.ok( !!server, "expected server in rows idx 0" );
		assert.ok( server.id == 'satunit1', "expected correct server id" );
	},
	
	async function test_api_search_servers_created_range(test) {
		// server search for created range
		let { data } = await this.request.json( this.api_url + '/app/search_servers/v1', {
			query: 'created:<=now',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
		
		var server = data.rows[0];
		assert.ok( !!server, "expected server in rows idx 0" );
		assert.ok( server.id == 'satunit1', "expected correct server id" );
	},
	
	async function test_api_search_servers_negative(test) {
		// server search for something that should not match
		let { data } = await this.request.json( this.api_url + '/app/search_servers/v1', {
			query: 'keywords:gdljhflskdhfl1234',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length == 0, "expected rows to be empty" );
		assert.ok( data.list && (data.list.length == 0), "expected list metadata" );
	},
	
	// Alerts
	
	async function test_api_search_alerts_basic(test) {
		// alert search
		let { data } = await this.request.json( this.api_url + '/app/search_alerts/v1', {
			query: '*',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
		
		var alert = data.rows[0];
		assert.ok( !!alert, "expected alert in rows idx 0" );
		assert.ok( alert.alert == this.alert_id, "expected correct alert id" );
	},
	
	async function test_api_search_alerts_def(test) {
		// alert search by definition
		let { data } = await this.request.json( this.api_url + '/app/search_alerts/v1', {
			query: 'alert:' + this.alert_id,
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
		
		var alert = data.rows[0];
		assert.ok( !!alert, "expected alert in rows idx 0" );
		assert.ok( alert.alert == this.alert_id, "expected correct alert id" );
	},
	
	async function test_api_search_alerts_active(test) {
		// alert search by active flag
		let { data } = await this.request.json( this.api_url + '/app/search_alerts/v1', {
			query: 'active:true',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
		
		var alert = data.rows[0];
		assert.ok( !!alert, "expected alert in rows idx 0" );
		assert.ok( alert.alert == this.alert_id, "expected correct alert id" );
	},
	
	async function test_api_search_alerts_start_range(test) {
		// alert search for start range
		let { data } = await this.request.json( this.api_url + '/app/search_alerts/v1', {
			query: 'start:<=now',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
		
		var alert = data.rows[0];
		assert.ok( !!alert, "expected alert in rows idx 0" );
		assert.ok( alert.alert == this.alert_id, "expected correct alert id" );
	},
	
	async function test_api_search_alerts_negative(test) {
		// alert search for something that should not match
		let { data } = await this.request.json( this.api_url + '/app/search_alerts/v1', {
			query: 'alert:gdljhflskdhfl1234',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length == 0, "expected rows to be empty" );
		assert.ok( data.list && (data.list.length == 0), "expected list metadata" );
	},
	
	// Snapshots
	
	async function test_api_search_snapshots_basic(test) {
		// snapshot search
		let { data } = await this.request.json( this.api_url + '/app/search_snapshots/v1', {
			query: '*',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_snapshots_type_source(test) {
		// snapshot search for specific type and source
		let { data } = await this.request.json( this.api_url + '/app/search_snapshots/v1', {
			query: 'type:server source:user',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
		
		var snap = data.rows[0];
		assert.ok( !!snap, "expected snap in rows idx 0" );
		assert.ok( snap.id == this.final_snapshot_id, "expected correct snap id" );
	},
	
	async function test_api_search_snapshots_date_range(test) {
		// snapshot search for date range
		let { data } = await this.request.json( this.api_url + '/app/search_snapshots/v1', {
			query: 'date:<=now',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_snapshots_negative(test) {
		// snapshot search for criteria that should not match
		let { data } = await this.request.json( this.api_url + '/app/search_snapshots/v1', {
			query: 'server:adkljfhdsklfh',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length == 0, "expected rows to be empty" );
		assert.ok( data.list && (data.list.length == 0), "expected list metadata" );
	},
	
	// Activity
	
	async function test_api_search_activity_basic(test) {
		// activity search
		let { data } = await this.request.json( this.api_url + '/app/search_activity/v1', {
			query: '*',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_activity_action(test) {
		// activity search for specific action
		let { data } = await this.request.json( this.api_url + '/app/search_activity/v1', {
			query: 'action:event_create',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_activity_keywords(test) {
		// activity search for specific keywords
		let { data } = await this.request.json( this.api_url + '/app/search_activity/v1', {
			query: 'keywords:testuser',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_activity_date_range(test) {
		// activity search for date range
		let { data } = await this.request.json( this.api_url + '/app/search_activity/v1', {
			query: 'date:<=now',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},
	
	async function test_api_search_activity_negative(test) {
		// activity search for criteria that should not match
		let { data } = await this.request.json( this.api_url + '/app/search_activity/v1', {
			query: 'keywords:adkljfhdsklfh',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length == 0, "expected rows to be empty" );
		assert.ok( data.list && (data.list.length == 0), "expected list metadata" );
	},
	
	// Revision History
	
	async function test_api_search_revision_history(test) {
		// revision history search
		let { data } = await this.request.json( this.api_url + '/app/search_revision_history/v1', {
			type: 'events',
			query: '',
			offset: 0,
			limit: 50
		} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.rows), "expected rows array" );
		assert.ok( data.rows.length > 0, "expected rows to be populated" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	}
	
];
