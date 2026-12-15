const assert = require('node:assert/strict');
const Tools = require('pixl-tools');
const API = require('../../lib/api.js');
const Actions = require('../../lib/action.js');
const Util = require('../../lib/util.js');

exports.tests = [
	async function test_web_hook_apis_reject_malformed_fields(test) {
		const definition = { title: 'Sample Hook', url: this.api_url + '/app/echo', method: 'POST' };
		for (const [api, params] of [
			['create_web_hook', { ...definition, title: ['Sample Hook'] }],
			['create_web_hook', { ...definition, body: {} }],
			['update_web_hook', { id: 'sample', method: 'POST EXTRA' }],
			['update_web_hook', { id: 'sample', url: 'https://' }],
			['update_web_hook', { id: 'sample', enabled: 'false' }],
			['update_web_hook', { id: 'sample', retries: 1.5 }],
			['update_web_hook', { id: 'sample', timeout: -1 }],
			['update_web_hook', { id: 'sample', max_per_day: 10000000 }],
			['test_web_hook', { ...definition, id: 'sample', headers: [null] }],
			['test_web_hook', { ...definition, id: 'sample', headers: [{ name: 'Bad Name', value: 'test' }] }],
			['test_web_hook', { ...definition, id: 'sample', headers: [{ name: 'X-Sample', value: 1 }] }]
		]) {
			const { data } = await this.request.json( this.api_url + '/app/' + api + '/v1', params );
			assert.equal( data.code, 'api', api + ' should reject malformed fields' );
		}
	},
	
	async function test_fire_job_web_hook_validates_plugin_params(test) {
		const api = new API();
		const job = { id: 'job1', server: 'worker1' };
		const secret_key = 'WEB_HOOK_AUTH_TEST';
		const server_token = Tools.digestHex( job.server + secret_key, 'sha256' );
		const job_token = Tools.digestHex( job.id + server_token, 'sha256' );
		const other_job_token = Tools.digestHex( 'other_job' + server_token, 'sha256' );
		const other_server_token = Tools.digestHex( job.id + Tools.digestHex('worker2' + secret_key, 'sha256'), 'sha256' );
		let actions_run = 0;
		
		api.master = true;
		api.api = { logError() {} };
		api.config = { get() { return secret_key; } };
		api.activeJobs = { [job.id]: job };
		api.servers = { worker1: {}, worker2: {} };
		api.web_hooks = [{ id: 'hook1' }];
		api.runJobAction = function(activeJob, action, callback) {
			assert.equal( activeJob, job );
			actions_run++;
			action.code = 0;
			callback();
		};
		
		const params = { job: job.id, server: job.server, web_hook: 'hook1', auth: job_token, text: '' };
		// Check both malformed input and tokens scoped to a different job or server.
		for (const [changes, code] of [
			[{ job: [job.id] }, 'api'],
			[{ job: 'other_job', auth: other_job_token }, 'api'],
			[{ server: 'worker2' }, 'api'],
			[{ server: 'worker2', auth: other_server_token }, 'api'],
			[{ web_hook: 'missing_hook' }, 'api'],
			[{ auth: undefined }, 'api'],
			[{ auth: server_token }, 'api'],
			[{ auth: other_job_token }, 'api'],
			[{ text: {} }, 'api'],
			[{}, 0]
		]) {
			let result;
			api.api_fire_job_web_hook({ params: { ...params, ...changes }, request: { method: 'POST' } }, data => { result = data; });
			assert.equal( result.code, code );
		}
		assert.equal( actions_run, 1, 'only the authorized request fires the hook' );
	},
	
	async function test_job_web_hook_only_expands_saved_template_macros(test) {
		const util = new Util();
		const action_text = "{{ true ? secrets.TOKEN : 'XY_NO_EXP' }}";
		const hook = {
			id: 'hook1', enabled: true, method: 'POST',
			url: 'https://example.invalid/hook', headers: [],
			body: '{{text}}|{{job.params.TARGET}}|{{secrets.TOKEN}}',
			timeout: 5, retries: 0, follow: false
		};
		const action = { web_hook: hook.id, condition: 'continue', text: action_text };
		let sent_body = '';
		
		// Run the job action and hook renderer with a local HTTP stub.  A saved
		// secret expression should work, while expressions inserted by the job
		// remain literal in the outgoing request.
		const context = {
			web_hooks: [hook],
			getJobHookData() { return { text: 'Base', job: { params: { TARGET: '{{ secrets.TOKEN }}' } } }; },
			appendMetaLog() {},
			logAction() {},
			updateDailyCustomStat() {},
			messageSub: util.messageSub.bind(util),
			getSecretsForType() { return { TOKEN: 'SENTINEL' }; },
			config: { get() { return {}; } },
			fireWebHook: Actions.prototype.fireWebHook,
			request: {
				request(url, opts, callback) {
					sent_body = opts.data.toString();
					callback(null, { statusCode: 200, statusMessage: 'OK', rawHeaders: [] }, Buffer.alloc(0), null);
				}
			}
		};
		
		Actions.prototype.runJobAction_web_hook.call(context, { id: 'job1' }, action, function() {});
		assert.equal( action.code, 0 );
		assert.equal( sent_body, 'Base ' + action_text + '|{{ secrets.TOKEN }}|SENTINEL' );
	},
	
	async function test_web_hook_scrubs_transport_error_details(test) {
		const util = new Util();
		const secret = 'top secret/42';
		const encoded_secret = encodeURIComponent(secret);
		const hook = {
			id: 'hook1', enabled: true, method: 'POST',
			url: 'https://example.invalid/hook', headers: [],
			body: '{{secrets.TOKEN}}', timeout: 5, retries: 0, follow: false
		};
		let result;
		
		// A request library error may echo its URL or request data.  Neither its
		// description nor the detailed markdown report may reveal hook secrets.
		const context = {
			web_hooks: [hook],
			getSecretsForType() { return { TOKEN: secret }; },
			messageSub: util.messageSub.bind(util),
			config: { get() { return {}; } },
			logAction() {},
			updateDailyCustomStat() {},
			request: {
				request(url, opts, callback) {
					callback(new Error('Transport echoed ' + secret + ' and ' + encoded_secret));
				}
			}
		};
		
		Actions.prototype.fireWebHook.call(context, hook, {}, function(err, response) { result = response; });
		assert.equal( result.code, 'webhook' );
		assert.ok( result.details.includes('**Error:**'), 'transport error is included in details' );
		for (const output of [result.description, result.details]) {
			assert.ok( output.includes('(REDACTED)'), 'secret was scrubbed' );
			assert.ok( !output.includes(secret), 'literal secret was removed' );
			assert.ok( !output.includes(encoded_secret), 'URL-encoded secret was removed' );
		}
	},

    async function test_api_get_web_hooks(test) {
        // list all web hooks
        let { data } = await this.request.json( this.api_url + '/app/get_web_hooks/v1', {} );
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( Array.isArray(data.rows), 'expected rows array' );
        assert.ok( data.list && (data.list.length >= 0), 'expected list metadata' );
    },

    async function test_api_get_web_hook_missing_param(test) {
        // missing id param
        let { data } = await this.request.json( this.api_url + '/app/get_web_hook/v1', {} );
        assert.ok( !!data.code, 'expected error for missing id' );
    },

    async function test_api_get_web_hook_missing(test) {
        // non-existent hook
        let { data } = await this.request.json( this.api_url + '/app/get_web_hook/v1', { id: 'nope' } );
        assert.ok( !!data.code, 'expected error for missing web hook' );
    },

    async function test_api_create_web_hook_missing_title(test) {
        // missing required title
        let { data } = await this.request.json( this.api_url + '/app/create_web_hook/v1', {
            method: 'POST',
            url: this.api_url + '/app/echo'
        });
        assert.ok( !!data.code, 'expected error for missing title' );
    },

    async function test_api_create_web_hook_invalid_url(test) {
        // invalid url (must be http/https)
        let { data } = await this.request.json( this.api_url + '/app/create_web_hook/v1', {
            title: 'Bad Hook',
            method: 'POST',
            url: 'ftp://example.com/hook'
        });
        assert.ok( !!data.code, 'expected error for invalid url' );
    },

    async function test_api_create_web_hook_invalid_macro(test) {
        // invalid JEXL macro in body should error
        let { data } = await this.request.json( this.api_url + '/app/create_web_hook/v1', {
            title: 'Bad Macro Hook',
            method: 'POST',
            url: this.api_url + '/app/echo',
            body: '{\n  "text": "{{ ### }}"\n}',
            timeout: 5
        });
        assert.ok( !!data.code, 'expected error for invalid body macro' );
    },

    async function test_api_create_web_hook(test) {
        // create new web hook that points back to our echo API
        let { data } = await this.request.json( this.api_url + '/app/create_web_hook/v1', {
            title: 'Unit Test Web Hook',
            enabled: true,
            url: this.api_url + '/app/echo',
            method: 'POST',
            headers: [
                { name: 'Content-Type', value: 'application/json' },
                { name: 'User-Agent', value: 'xyOps/WebHook' }
            ],
            body: '{\n  "text": "{{text}}",\n  "content": "{{text}}"\n}',
            timeout: 0,
            retries: 0,
            follow: false,
            ssl_cert_bypass: false,
            max_per_day: 0,
            notes: 'Created by unit tests',
            integration_context: { source: 'test' }
        });
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( data.web_hook && data.web_hook.id, 'expected web_hook in response' );
        this.web_hook_id = data.web_hook.id;
    },

    async function test_api_get_new_web_hook(test) {
        // fetch our new web hook
        let { data } = await this.request.json( this.api_url + '/app/get_web_hook/v1', { id: this.web_hook_id } );
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( data.web_hook && data.web_hook.id === this.web_hook_id, 'unexpected web_hook id' );
        assert.ok( data.web_hook.title === 'Unit Test Web Hook', 'unexpected web_hook title' );
        assert.ok( Array.isArray(data.web_hook.headers), 'expected headers array' );
        assert.equal( data.web_hook.timeout, 0, 'preserved the explicit zero timeout' );
        assert.deepEqual( data.web_hook.integration_context, { source: 'test' } );
    },

    async function test_api_update_web_hook_missing_id(test) {
        // update without id should error
        let { data } = await this.request.json( this.api_url + '/app/update_web_hook/v1', { title: 'oops' } );
        assert.ok( !!data.code, 'expected error for missing id' );
    },

    async function test_api_update_web_hook(test) {
        // update our web hook
        let { data } = await this.request.json( this.api_url + '/app/update_web_hook/v1', {
            id: this.web_hook_id,
            title: 'UTWH v2',
            enabled: false,
            timeout: 20,
            follow: true
        });
        assert.ok( data.code === 0, 'successful api response' );
    },

    async function test_api_get_updated_web_hook(test) {
        // verify updates
        let { data } = await this.request.json( this.api_url + '/app/get_web_hook/v1', { id: this.web_hook_id } );
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( data.web_hook && data.web_hook.title === 'UTWH v2', 'unexpected web_hook title' );
        assert.ok( data.web_hook.enabled === false, 'unexpected enabled flag' );
        assert.ok( data.web_hook.follow === true, 'unexpected follow flag' );
        assert.ok( data.web_hook.timeout === 20, 'unexpected timeout value' );
    },

    async function test_api_test_web_hook_missing_title(test) {
        // test requires title/method/url/id
        let { data } = await this.request.json( this.api_url + '/app/test_web_hook/v1', {
            id: this.web_hook_id,
            method: 'POST',
            url: this.api_url + '/app/echo'
        });
        assert.ok( !!data.code, 'expected error for missing title' );
    },

    async function test_api_test_web_hook(test) {
        // run live test against our echo API
        const msg = 'Hello from web hook test';
        let { data } = await this.request.json( this.api_url + '/app/test_web_hook/v1', {
            id: this.web_hook_id,
            title: 'Test Hook',
            method: 'POST',
            url: this.api_url + '/app/echo',
            headers: [ { name: 'Content-Type', value: 'application/json' } ],
            body: `{
  "text": "${msg}"
}`,
            timeout: 10
        });
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( data.result && data.result.code === 0, 'expected test success' );
        assert.ok( typeof data.result.details === 'string', 'expected markdown details' );
        assert.ok( data.result.details.includes('**Method:** POST'), 'expected method in details' );
        assert.ok( data.result.details.includes('**Response Body:**'), 'expected response body in details' );
        assert.ok( data.result.details.includes(msg), 'expected our message echoed back' );
    },

	async function test_api_test_web_hook_without_body(test) {
		// A new hook can be tested using only the required definition fields.
		const { data } = await this.request.json( this.api_url + '/app/test_web_hook/v1', {
			id: 'unsaved_test_hook',
			title: 'Test Hook Without Body',
			method: 'POST',
			url: this.api_url + '/app/echo'
		});
		assert.equal( data.code, 0 );
		assert.equal( data.result.code, 0 );
	},
	
    async function test_api_delete_web_hook_missing_id(test) {
        // delete without id should error
        let { data } = await this.request.json( this.api_url + '/app/delete_web_hook/v1', {} );
        assert.ok( !!data.code, 'expected error for missing id' );
    },

    async function test_api_delete_web_hook_nonexistent(test) {
        // delete non-existent hook should error
        let { data } = await this.request.json( this.api_url + '/app/delete_web_hook/v1', { id: 'nope' } );
        assert.ok( !!data.code, 'expected error for missing web hook' );
    },

    async function test_api_delete_web_hook(test) {
        // delete our web hook
        let { data } = await this.request.json( this.api_url + '/app/delete_web_hook/v1', { id: this.web_hook_id } );
        assert.ok( data.code === 0, 'successful api response' );
    },

    async function test_api_get_web_hook_deleted(test) {
        // ensure deleted
        let { data } = await this.request.json( this.api_url + '/app/get_web_hook/v1', { id: this.web_hook_id } );
        assert.ok( !!data.code, 'expected error for missing web hook' );
        delete this.web_hook_id;
    }

];
