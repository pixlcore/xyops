const assert = require('node:assert/strict');
const Tools = require('pixl-tools');

exports.tests = [
	
	async function test_api_get_bucket_missing_param(test) {
		// missing id param
		let { data } = await this.request.json( this.api_url + '/app/get_bucket/v1', {} );
		assert.ok( !!data.code, "expected error for missing id" );
	},

	async function test_api_create_bucket_missing_title(test) {
		// missing required title
		let { data } = await this.request.json( this.api_url + '/app/create_bucket/v1', {
			"enabled": true
		});
		assert.ok( !!data.code, "expected error for missing title" );
	},

	async function test_api_get_buckets(test) {
		// get all buckets
		let { data } = await this.request.json( this.api_url + '/app/get_buckets/v1', {} );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.list && (data.list.length >= 0), "expected list metadata" );
	},

	async function test_api_create_bucket(test) {
		// create new bucket with initial data
		let { data } = await this.request.json( this.api_url + '/app/create_bucket/v1', {
			"title": "Unit Test Bucket",
			"enabled": true,
			"icon": "",
			"notes": "Created by unit tests",
			"data": { "hello": "world" }
		});
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.bucket, "expected bucket in response" );
		assert.ok( data.bucket.id, "expected bucket.id in response" );
		
		// save for later
		this.bucket_id = data.bucket.id;
	},

	async function test_api_get_bucket(test) {
		// fetch our new bucket by id
		let { data } = await this.request.json( this.api_url + '/app/get_bucket/v1', { id: this.bucket_id } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.bucket && data.bucket.id === this.bucket_id, "bucket id unexpected" );
		assert.ok( data.data && data.data.hello === 'world', "unexpected bucket data" );
		assert.ok( Array.isArray(data.files), "expected files array" );
	},

	async function test_api_update_bucket(test) {
		// update bucket (shallow merge)
		let { data } = await this.request.json( this.api_url + '/app/update_bucket/v1', {
			"id": this.bucket_id,
			"notes": "unit test notes",
			"custom_data": { "source": "unit test" }
		});
		assert.ok( data.code === 0, "successful api response" );
	},

	async function test_api_update_bucket_missing_id(test) {
		// update without id should error
		let { data } = await this.request.json( this.api_url + '/app/update_bucket/v1', {
			"notes": "oops"
		});
		assert.ok( !!data.code, "expected error for missing id" );
	},

	async function test_api_update_bucket_not_found(test) {
		// update non-existent bucket should error
		let { data } = await this.request.json( this.api_url + '/app/update_bucket/v1', {
			"id": "nope",
			"notes": "nope"
		});
		assert.ok( !!data.code, "expected error for missing bucket" );
	},

	async function test_api_get_updated_bucket(test) {
		// verify update took
		let { data } = await this.request.json( this.api_url + '/app/get_bucket/v1', { id: this.bucket_id } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.bucket && data.bucket.id === this.bucket_id, "bucket id unexpected" );
		assert.ok( data.bucket.notes === 'unit test notes', "unexpected bucket notes" );
		assert.deepEqual( data.bucket.custom_data, { source: 'unit test' } );
	},
	
	async function test_api_bucket_validates_data_and_files(test) {
		const id = this.bucket_id;
		for (const [name, fields] of [
			['update_bucket', { enabled: 'false' }],
			['update_bucket', { files: { length: 0 } }],
			['update_bucket', { files: [{ filename: 'report.txt', path: 'files/bucket/another/token/report.txt' }] }],
			['write_bucket_data', { replace: true }],
			['write_bucket_data', { data: null }],
			['delete_bucket_file', { extra: null }],
			['empty_bucket', { data: 'false' }]
		]) {
			let { data } = await this.request.json( this.api_url + '/app/' + name + '/v1', { id, ...fields } );
			assert.equal( data.code, 'api', name + ' rejects a malformed payload' );
		}
		
		// A false query flag must leave the original keys in the merged object.
		const url = this.api_url + '/app/write_bucket_data/v1?id=' + encodeURIComponent(id) + '&replace=false&fetch=true';
		let { data } = await this.request.json( url, { data: { list: [1, false, null] } } );
		assert.equal( data.code, 0 );
		assert.deepEqual( data.data, { hello: 'world', list: [1, false, null] } );
	},
	
	async function test_api_bucket_array_data(test) {
		const url = this.api_url + '/app/';
		let { data: created } = await this.request.json( url + 'create_bucket/v1', { title: 'Array Data Test', data: ['Canada', 'Japan'] } );
		assert.equal( created.code, 0 );
		const id = created.bucket.id;
		
		try {
			let { data } = await this.request.json( url + 'get_bucket/v1', { id } );
			assert.deepEqual( data.data, ['Canada', 'Japan'] );
			
			({ data } = await this.request.json( url + 'update_bucket/v1', { id, data: ['Brazil', 'France'] } ));
			assert.equal( data.code, 0 );
			({ data } = await this.request.json( url + 'get_bucket/v1', { id } ));
			assert.deepEqual( data.data, ['Brazil', 'France'] );
			
			// A shorter array replaces the entire value, including any tail entries.
			({ data } = await this.request.json( url + 'write_bucket_data/v1', { id, data: ['Mexico'], fetch: true } ));
			assert.equal( data.code, 0 );
			assert.deepEqual( data.data, ['Mexico'] );
			
			({ data } = await this.request.json( url + 'write_bucket_data/v1', { id, data: { country: 'Mexico' }, fetch: true } ));
			assert.equal( data.code, 0 );
			assert.deepEqual( data.data, { country: 'Mexico' } );
			
			({ data } = await this.request.json( url + 'write_bucket_data/v1', { id, data: [], fetch: true } ));
			assert.equal( data.code, 0 );
			assert.deepEqual( data.data, [] );
		}
		finally {
			let { data } = await this.request.json( url + 'delete_bucket/v1', { id } );
			assert.equal( data.code, 0, 'removed the array data fixture' );
		}
	},

	async function test_api_upload_bucket_files(test) {
		// upload a file to our bucket
		let { data: raw } = await this.request.post( this.api_url + '/app/upload_bucket_files/v1', {
			data: { bucket: this.bucket_id },
			files: { file1: 'test/fixtures/rgb-ramp.png' }
		});
		let body = (typeof raw === 'string') ? raw : raw.toString();
		let data = {};
		try { data = JSON.parse(body); }
		catch (err) { assert.ok(false, 'invalid JSON response for upload_bucket_files'); }
		assert.ok( data.code === 0, "successful api response" );
	},

	async function test_api_upload_bucket_files_missing_files(test) {
		// upload with no files should error
		let { data: raw } = await this.request.post( this.api_url + '/app/upload_bucket_files/v1', {
			data: { bucket: this.bucket_id }
		});
		let body = (typeof raw === 'string') ? raw : raw.toString();
		let data = {};
		try { data = JSON.parse(body); }
		catch (err) { assert.ok(false, 'invalid JSON response for upload_bucket_files (neg)'); }
		assert.ok( !!data.code, "expected error for missing files" );
	},

	async function test_api_get_bucket_with_file(test) {
		// confirm file exists in bucket
		let { data } = await this.request.json( this.api_url + '/app/get_bucket/v1', { id: this.bucket_id } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( Array.isArray(data.files) && data.files.length >= 1, "expected at least one file" );
		assert.ok( !!Tools.findObject(data.files, { filename: 'rgb-ramp.png' }), "expected rgb-ramp.png in files" );
	},

	async function test_api_delete_bucket_file(test) {
		// delete our uploaded file
		let { data } = await this.request.json( this.api_url + '/app/delete_bucket_file/v1', {
			"id": this.bucket_id,
			"filename": "rgb-ramp.png"
		});
		assert.ok( data.code === 0, "successful api response" );
	},

	async function test_api_delete_bucket_file_missing_filename(test) {
		// attempt delete without filename should error
		let { data } = await this.request.json( this.api_url + '/app/delete_bucket_file/v1', {
			"id": this.bucket_id
		});
		assert.ok( !!data.code, "expected error for missing filename" );
	},

	async function test_api_get_bucket_after_file_delete(test) {
		// verify file is gone
		let { data } = await this.request.json( this.api_url + '/app/get_bucket/v1', { id: this.bucket_id } );
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( !Tools.findObject(data.files, { filename: 'rgb-ramp.png' }), "rgb-ramp.png should be deleted" );
	},
	
	async function test_api_empty_bucket(test) {
		// empty our bucket
		let { data } = await this.request.json( this.api_url + '/app/empty_bucket/v1', {
			"id": this.bucket_id,
			"files": true,
			"data": true
		});
		assert.ok( data.code === 0, "successful api response" );
	},

	async function test_api_delete_bucket(test) {
		// delete our bucket
		let { data } = await this.request.json( this.api_url + '/app/delete_bucket/v1', {
			"id": this.bucket_id
		});
		assert.ok( data.code === 0, "successful api response" );
	},

	async function test_api_delete_bucket_missing_id(test) {
		// delete without id should error
		let { data } = await this.request.json( this.api_url + '/app/delete_bucket/v1', {} );
		assert.ok( !!data.code, "expected error for missing id" );
	},

	async function test_api_get_bucket_deleted(test) {
		// ensure bucket is no longer fetchable
		let { data } = await this.request.json( this.api_url + '/app/get_bucket/v1', { id: this.bucket_id } );
		assert.ok( !!data.code, "expected error for missing bucket" );
		delete this.bucket_id;
	},

	async function test_api_bucket_file_operations_validate_stored_paths(test) {
		const url = this.api_url + '/app/';
		const { data: created } = await this.request.json( url + 'create_bucket/v1', { title: 'Legacy Bucket File Test' } );
		assert.equal( created.code, 0 );
		const id = created.bucket.id;
		const filename = 'rgb-ramp.png';
		const legacy_file = { filename, path: 'test-fixtures/missing-bucket-file.png' };
		
		// Seed older metadata directly. Current create/update requests reject it.
		const saveFiles = files => new Promise((resolve, reject) => {
			this.storage.put( 'buckets/' + id + '/files', files, err => err ? reject(err) : resolve() );
		});
		
		try {
			await saveFiles([legacy_file]);
			const { data: raw } = await this.request.post( url + 'upload_bucket_files/v1', {
				data: { id }, files: { file1: 'test/fixtures/' + filename }
			});
			const upload = JSON.parse(raw.toString());
			assert.equal( upload.code, 'bucket' );
			assert.match( upload.description, /Stored file path does not belong to this bucket/ );
			
			// Each delete operation can clean up legacy metadata without opening its referenced file.
			let { data } = await this.request.json( url + 'delete_bucket_file/v1', { id, filename } );
			assert.equal( data.code, 0 );
			({ data } = await this.request.json( url + 'get_bucket/v1', { id } ));
			assert.deepEqual( data.files, [] );
			
			await saveFiles([null, legacy_file]);
			({ data } = await this.request.json( url + 'empty_bucket/v1', { id, files: true } ));
			assert.equal( data.code, 0 );
			({ data } = await this.request.json( url + 'get_bucket/v1', { id } ));
			assert.deepEqual( data.files, [] );
			
			await saveFiles([null, legacy_file]);
			({ data } = await this.request.json( url + 'delete_bucket/v1', { id } ));
			assert.equal( data.code, 0 );
		}
		finally {
			if (Tools.findObject(this.xy.buckets, { id })) {
				await saveFiles([]);
				await this.request.json( url + 'delete_bucket/v1', { id } );
			}
		}
	},
	
	async function test_api_create_bucket_final(test) {
		// create a new bucket for other suites to use later
		let { data } = await this.request.json( this.api_url + '/app/create_bucket/v1', {
			"title": "Unit Test Bucket Final",
			"enabled": true,
			"notes": "Keep me for future tests"
		});
		assert.ok( data.code === 0, "successful api response" );
		assert.ok( data.bucket && data.bucket.id, "expected bucket in response" );
		this.bucket_final_id = data.bucket.id;
	}

];
