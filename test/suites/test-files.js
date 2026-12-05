const assert = require('node:assert/strict');
const API = require('../../lib/api.js');

exports.tests = [
	
	async function test_api_term_file_validates_upload_shape(test) {
		var url = this.api_url + '/app/term_file/v1';
		var fixture = 'test/fixtures/rgb-ramp.png';
		var params = { tid: 'term1', sid: 'server1', auth: 'test' };
		var { data } = await this.request.post(url, {
			data: params,
			files: { file1: fixture, file2: fixture }
		});
		assert.match(JSON.parse(data.toString()).description, /Exactly one file/);
		
		var { data } = await this.request.post(url, { data: params, files: { file1: fixture } });
		assert.match(JSON.parse(data.toString()).description, /Malformed parameter value: auth/);
	},
	
	async function test_api_file_mutations_require_write_methods(test) {
		// Exercise both API URL forms with an authenticated client.  Even requests
		// with valid query parameters must fail before validation or authentication.
		var endpoints = [ 'upload_files', 'upload_job_file', 'delete_job_file', 'upload_job_input_files' ];
		for (var endpoint of endpoints) {
			for (var suffix of [ '', '/v1' ]) {
				for (var method of [ 'GET', 'HEAD', 'PATCH' ]) {
					var url = this.api_url + '/app/' + endpoint + suffix + '?id=jtest&path=files/test.txt';
					var { resp, data } = await this.request.request(url, { method });
					assert.equal(resp.statusCode, 405, endpoint + ' rejects ' + method + suffix);
					assert.equal(resp.headers.allow, 'POST, PUT, DELETE', 'advertises the allowed write methods');
					
					// HEAD responses intentionally have no body.
					if (method != 'HEAD') {
						var error = JSON.parse(data.toString());
						assert.equal(error.code, 'api', 'returns an API error, not a session error');
						assert.equal(error.description, 'This API call requires HTTP POST, PUT, or DELETE.');
					}
				}
			}
		}
	},
	
	async function test_api_delete_job_file_requires_csrf(test) {
		// The main integration suite disables CSRF.  Exercise the real session
		// loader and deletion handler here with CSRF enabled and in-memory storage.
		for (var method of [ 'POST', 'PUT', 'DELETE' ]) {
			for (var token of [ null, 'wrong-token', 'test-csrf-token' ]) {
				var api = new API();
				var writes = [];
				Object.assign(api, {
					master: true,
					usermgr: { config: { get: () => true }, normalizeUsername: name => name },
					api: { logError() {} },
					logError() {},
					logTransaction() {},
					storage: {
						get(key, callback) {
							if (key == 'sessions/test-session') {
								callback(null, { id: 'test-session', username: 'tester', csrf_token: 'test-csrf-token' });
							}
							else {
								assert.equal(key, 'users/tester');
								callback(null, { username: 'tester', active: true, privileges: { admin: true } });
							}
						},
						delete(key, callback) { writes.push(key); callback(null); }
					},
					unbase: {
						get(index, id, callback) { callback(null, { id, files: [{ path: 'files/test.txt' }] }); },
						insert(index, id, job) { writes.push(job.files); }
					}
				});
				
				var args = {
					request: { method: method, headers: token ? { 'x-csrf-token': token } : {} },
					cookies: { session_id: 'test-session' },
					params: { id: 'jtest', path: 'files/test.txt' },
					query: {}
				};
				var response = await new Promise(resolve => api.api_delete_job_file(args, resolve));
				if (token == 'test-csrf-token') {
					assert.equal(response.code, 0, method + ' with a valid token succeeds');
					assert.deepEqual(writes, [ [], 'files/test.txt' ], 'updates the job and deletes its file');
				}
				else {
					assert.equal(response.code, 'session', method + ' with a missing or invalid token fails');
					assert.deepEqual(writes, [], 'failed CSRF validation cannot change storage');
				}
			}
		}
	},

	async function test_api_upload_files(test) {
		for (var method of [ 'POST', 'PUT', 'DELETE' ]) {
			// Exercise real multipart parsing for every supported write method.
			// Explicit framing is needed for a streaming DELETE body with this client.
			let { data: raw } = await this.request.post( this.api_url + '/app/upload_files/v1', {
				method: method,
				headers: { 'Transfer-Encoding': 'chunked' },
				files: { file1: 'test/fixtures/rgb-ramp.png' }
			});
			let body = (typeof raw === 'string') ? raw : raw.toString();
			let data = {};
			try { data = JSON.parse(body); }
			catch (err) { assert.ok(false, 'invalid JSON response for upload_files'); }
			assert.ok( data.code === 0, "successful api response" );
			assert.ok( Array.isArray(data.urls) && data.urls.length >= 1, "expected urls array" );
			assert.ok( /^https?:\/\//.test(data.urls[0]), "url should be absolute" );
			this.uploaded_file_url = data.urls[0];
		}
	},

	async function test_api_upload_job_file_validation(test) {
		const url = this.api_url + '/app/upload_job_file/v1';
		const fixture = 'test/fixtures/rgb-ramp.png';
		for (const files of [{ extra: fixture }, { file1: fixture, extra: fixture }]) {
			let { data } = await this.request.post(url, { data: { id: 'jtest', auth: 'test' }, files });
			assert.match( JSON.parse(data.toString()).description, /exactly one file in the file1 field/ );
		}
		let { data } = await this.request.post(url, {
			data: { id: 'jtest', auth: 'test', server: ' ' }, files: { file1: fixture }
		});
		assert.equal( JSON.parse(data.toString()).code, 'api', 'rejected an invalid server ID' );
	},

	async function test_api_file_view_direct(test) {
		// view file via absolute URL
		let { resp, data } = await this.request.get( this.uploaded_file_url );
		assert.ok( resp.statusCode === 200, "HTTP 200 for file" );
		assert.ok( resp.headers['content-type'] && resp.headers['content-type'].includes('image/png'), "content-type image/png" );
		assert.ok( data && data.length > 0, "received file data" );
		// PNG signature: 89 50 4E 47 0D 0A 1A 0A
		assert.ok( data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4E && data[3] === 0x47, "PNG signature present" );
	},

	async function test_api_file_view_via_api(test) {
		// view same file via /api/app/file/v1?path=...
		const idx = this.uploaded_file_url.indexOf('/files/');
		assert.ok( idx > 0, "url contains /files/" );
		const rel = this.uploaded_file_url.substring(idx + 7); // after /files/
		let { resp, data } = await this.request.get( this.api_url + '/app/file/v1?path=' + encodeURIComponent(rel) );
		assert.ok( resp.statusCode === 200, "HTTP 200 for file via API" );
		assert.ok( resp.headers['content-type'] && resp.headers['content-type'].includes('image/png'), "content-type image/png (api)" );
		assert.ok( data && data.length > 0, "received file data (api)" );
		
		let legacy = await this.request.get(this.api_url + '/app/file/' + rel);
		assert.equal( legacy.resp.statusCode, 200, 'file path in the URL still works' );
		assert.deepEqual( legacy.data, data );
	},
	
	async function test_api_file_download_parameters(test) {
		const url = this.uploaded_file_url;
		const api = this.api_url + '/app/file/v1';
		const path = encodeURIComponent(new URL(url).pathname.slice('/files/'.length));
		for (const invalid of [api, api + '?path=' + path + '&path=' + path, url + '?download=one&download=two']) {
			let { resp } = await this.request.get(invalid);
			assert.equal( resp.statusCode, 400, 'rejected invalid file parameters' );
		}
		
		let { resp } = await this.request.get(url + '?download=1');
		assert.equal( resp.headers['content-disposition'], 'attachment; filename="rgb-ramp.png"' );
		let quoted = await this.request.get(url + '?download=' + encodeURIComponent('image "copy".png'));
		assert.equal( quoted.resp.headers['content-disposition'], 'attachment; filename="image \\"copy\\".png"' );
		let unicode = await this.request.get(url + '?download=' + encodeURIComponent('画像.png'));
		assert.match( unicode.resp.headers['content-disposition'], /filename\*=UTF-8''%E7%94%BB%E5%83%8F\.png$/ );
	},
	
	async function test_api_file_head_and_range(test) {
		// Read-only file requests retain HEAD and byte-range support.
		var { resp, data } = await this.request.head(this.uploaded_file_url);
		assert.equal(resp.statusCode, 200, 'HEAD still serves file metadata');
		assert.ok(Number(resp.headers['content-length']) > 0, 'HEAD includes the file size');
		assert.equal(data.length, 0, 'HEAD has no response body');
		
		var result = await this.request.get(this.uploaded_file_url, { headers: { Range: 'bytes=0-3' } });
		assert.equal(result.resp.statusCode, 206, 'GET still serves partial content');
		assert.deepEqual(Array.from(result.data), [ 0x89, 0x50, 0x4e, 0x47 ], 'range contains the PNG signature');
		
		let suffix = await this.request.get(this.uploaded_file_url, { headers: { Range: 'bytes=-4' } });
		assert.equal( suffix.resp.statusCode, 206 );
		assert.equal( suffix.data.length, 4 );
		for (const range of ['bytes=-', 'bytes=5-4', 'bytes=0-9007199254740992']) {
			let { resp } = await this.request.get(this.uploaded_file_url, { headers: { Range: range } });
			assert.equal( resp.statusCode, 416, 'rejected invalid range' );
		}
	}

];

