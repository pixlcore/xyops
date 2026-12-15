const assert = require('node:assert/strict');
const Tools = require('pixl-tools');
const SecretUtils = require('../../lib/secret.js');

exports.tests = [
	async function test_ordinary_job_does_not_inherit_forged_parent_secrets(test) {
		// A queued ordinary job with a stale parent pointer keeps only its own
		// event, category and plugin secrets.
		const secrets = new SecretUtils();
		secrets.activeJobs = { foreign: { event: 'foreign_event', category: 'foreign_category' } };
		secrets.getSecretsForType = function(type, id) { return { [type + ':' + id]: true }; };
		const job = {
			source: 'user', event: 'own_event', category: 'own_category', plugin: 'own_plugin',
			workflow: { job: 'foreign', node: 'slow' }
		};
		assert.deepEqual(secrets.getSecretsForJob(job), {
			'events:own_event': true,
			'categories:own_category': true,
			'plugins:own_plugin': true
		});
	},

    async function test_api_get_secrets(test) {
        // list all secrets (metadata only)
        let { data } = await this.request.json( this.api_url + '/app/get_secrets/v1', {} );
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( Array.isArray(data.rows), 'expected rows array' );
        assert.ok( data.list && (data.list.length >= 0), 'expected list metadata' );
    },

    async function test_api_get_secret_missing_param(test) {
        // missing id param should error
        let { data } = await this.request.json( this.api_url + '/app/get_secret/v1', {} );
        assert.ok( !!data.code, 'expected error for missing id' );
    },

    async function test_api_create_secret_missing_title(test) {
        // missing required title
        let { data } = await this.request.json( this.api_url + '/app/create_secret/v1', { enabled: true } );
        assert.ok( !!data.code, 'expected error for missing title' );
    },

    async function test_api_create_secret(test) {
        // create a new secret with fields and assignments
        const fields = [
            { name: 'DB_HOST', value: 'db.dev.internal' },
            { name: 'DB_USER', value: 'appuser' },
            { name: 'DB_PASS', value: 'CorrectHorseBatteryStaple' }
        ];
        let { data } = await this.request.json( this.api_url + '/app/create_secret/v1', {
            title: 'Unit Test Secret',
            enabled: true,
            icon: '',
            notes: 'Created by unit tests',
            // use built-in plugin and the final category created by category suite (if present)
            plugins: ['shellplug'],
            categories: this.category_final_id ? [ this.category_final_id ] : [],
            events: [],
            web_hooks: ['example_hook'],
            fields
        });
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( data.secret && data.secret.id, 'expected secret in response' );
        assert.ok( Array.isArray(data.secret.names) && data.secret.names.length === 3, 'expected names array derived from fields' );
        assert.ok( data.secret.names.includes('DB_PASS'), 'expected DB_PASS in names' );
        this.secret_id = data.secret.id;
    },

    async function test_api_get_secret(test) {
        // fetch our new secret (metadata only)
        let { data } = await this.request.json( this.api_url + '/app/get_secret/v1', { id: this.secret_id } );
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( data.secret && data.secret.id === this.secret_id, 'secret id unexpected' );
        assert.ok( Array.isArray(data.secret.names) && data.secret.names[0] === 'DB_HOST', 'unexpected names content' );
        assert.ok( Array.isArray(data.secret.plugins) && data.secret.plugins.includes('shellplug'), 'expected shellplug assignment' );
    },

    async function test_api_decrypt_secret(test) {
        // decrypt our secret (admin only)
        let { data } = await this.request.json( this.api_url + '/app/decrypt_secret/v1', { id: this.secret_id } );
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( Array.isArray(data.fields) && data.fields.length === 3, 'expected fields array' );
        assert.ok( !!Tools.findObject(data.fields, { name: 'DB_PASS', value: 'CorrectHorseBatteryStaple' }), 'expected DB_PASS value' );
    },

    async function test_api_update_secret_missing_id(test) {
        // update without id should error
        let { data } = await this.request.json( this.api_url + '/app/update_secret/v1', { title: 'oops' } );
        assert.ok( !!data.code, 'expected error for missing id' );
    },

    async function test_api_update_secret_metadata(test) {
        // update metadata only
        let { data } = await this.request.json( this.api_url + '/app/update_secret/v1', {
            id: this.secret_id,
            title: 'UTS v2',
            enabled: false,
            notes: 'updated by tests'
        });
        assert.ok( data.code === 0, 'successful api response' );
    },

    async function test_api_get_updated_secret(test) {
        // verify metadata changes
        let { data } = await this.request.json( this.api_url + '/app/get_secret/v1', { id: this.secret_id } );
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( data.secret && data.secret.title === 'UTS v2', 'unexpected secret title' );
        assert.ok( data.secret.enabled === false, 'unexpected secret enabled flag' );
    },

    async function test_api_update_secret_fields(test) {
        // replace variables (fields) and ensure names regenerate
        const newFields = [
            { name: 'API_KEY', value: 'abc123' },
            { name: 'API_URL', value: 'https://api.local' }
        ];
        let { data } = await this.request.json( this.api_url + '/app/update_secret/v1', {
            id: this.secret_id,
            fields: newFields
        });
        assert.ok( data.code === 0, 'successful api response' );
    },

    async function test_api_decrypt_secret_after_update(test) {
        // decrypt again and verify updated values
        let { data } = await this.request.json( this.api_url + '/app/decrypt_secret/v1', { id: this.secret_id } );
        assert.ok( data.code === 0, 'successful api response' );
        assert.ok( Array.isArray(data.fields) && data.fields.length === 2, 'expected 2 fields after update' );
        assert.ok( !!Tools.findObject(data.fields, { name: 'API_KEY', value: 'abc123' }), 'expected API_KEY value' );
        assert.ok( !!Tools.findObject(data.fields, { name: 'API_URL', value: 'https://api.local' }), 'expected API_URL value' );
    },

	async function test_api_secret_request_validation(test) {
		const id = this.secret_id;
		const get_url = this.api_url + '/app/get_secret/v1';
		const { data: before } = await this.request.json( get_url, { id } );
		assert.equal( before.code, 0 );
		
		for (const props of [
			{ title: ['Invalid Vault'] },
			{ enabled: 'false' },
			{ plugins: 'shellplug' },
			{ events: [42] },
			{ fields: { length: 0 } },
			{ fields: [null] },
			{ fields: [{ name: '1KEY', value: 'test' }] },
			{ fields: [{ name: 'KEY' }] },
			{ fields: [{ name: 'KEY', value: 42 }] },
			{ fields: [{ name: 'KEY', value: 'first\x00second' }] },
			{ fields: [{ name: 'KEY', value: 'first' }, { name: 'KEY', value: 'second' }] }
		]) {
			let created = await this.request.json( this.api_url + '/app/create_secret/v1', { title: 'Invalid Vault', ...props } );
			assert.equal( created.data.code, 'api', 'malformed vault creation receives a validation error' );
			let updated = await this.request.json( this.api_url + '/app/update_secret/v1', { id, ...props } );
			assert.equal( updated.data.code, 'api', 'malformed vault update receives a validation error' );
		}
		
		const { data: after } = await this.request.json( get_url, { id } );
		assert.deepEqual( after.secret, before.secret, 'rejected updates leave vault metadata intact' );
	},
	
	async function test_api_secret_field_replacement(test) {
		const id = this.secret_id;
		const update_url = this.api_url + '/app/update_secret/v1';
		const get_url = this.api_url + '/app/get_secret/v1';
		const decrypt_url = this.api_url + '/app/decrypt_secret/v1';
		const fields = [{ name: 'EMPTY', value: '' }, { name: 'MULTILINE', value: 'first\nsecond\n' }];
		
		let updated = await this.request.json( update_url, { id, fields } );
		assert.equal( updated.data.code, 0 );
		let edited = await this.request.json( update_url, { id, notes: 'Metadata edit', names: ['STALE_NAME'], custom_data: { unit_test: true } } );
		assert.equal( edited.data.code, 0 );
		let { data: metadata } = await this.request.json( get_url, { id } );
		assert.deepEqual( metadata.secret.names, ['EMPTY', 'MULTILINE'], 'metadata saves preserve the derived field names' );
		assert.deepEqual( metadata.secret.custom_data, { unit_test: true } );
		let { data: decrypted } = await this.request.json( decrypt_url, { id } );
		assert.deepEqual( decrypted.fields, fields, 'empty and multiline strings round-trip exactly' );
		
		let cleared = await this.request.json( update_url, { id, fields: [] } );
		assert.equal( cleared.data.code, 0 );
		let { data: empty } = await this.request.json( get_url, { id } );
		assert.deepEqual( empty.secret.names, [] );
		let { data: decrypted_empty } = await this.request.json( decrypt_url, { id } );
		assert.deepEqual( decrypted_empty.fields, [] );
	},
	
    async function test_api_delete_secret_missing_id(test) {
        // delete without id should error
        let { data } = await this.request.json( this.api_url + '/app/delete_secret/v1', {} );
        assert.ok( !!data.code, 'expected error for missing id' );
    },

    async function test_api_delete_secret_nonexistent(test) {
        // delete non-existent secret should error
        let { data } = await this.request.json( this.api_url + '/app/delete_secret/v1', { id: 'nope' } );
        assert.ok( !!data.code, 'expected error for missing secret' );
    },

    async function test_api_delete_secret(test) {
        // delete our secret
        let { data } = await this.request.json( this.api_url + '/app/delete_secret/v1', { id: this.secret_id } );
        assert.ok( data.code === 0, 'successful api response' );
    },

    async function test_api_get_secret_deleted(test) {
        // ensure deleted
        let { data } = await this.request.json( this.api_url + '/app/get_secret/v1', { id: this.secret_id } );
        assert.ok( !!data.code, 'expected error for missing secret' );
        delete this.secret_id;
    }

];

