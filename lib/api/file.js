// xyOps API Layer - File upload (attachments) and viewing
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const assert = require("assert");
const Path = require('path');
const os = require('os');
const async = require('async');
const mime = require('mime').default;
const Tools = require("pixl-tools");

const FILE_KEY_PATTERN = /^files\/[\w.-]+(?:\/[\w.-]+)*$/;
const FILE_CACHE_CONTROL = 'public, max-age=0';
const SAFE_INLINE_TYPES = new Set([
	// Raster images, including AVIF (AV1 images), JPEG XL, HEIC, and HEIF.
	'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/jxl',
	'image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence',
	// Audio and video containers used by the job media preview.  AV1 video
	// travels in containers such as MP4 and WebM, not a separate .av1 file.
	'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4',
	'video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v',
	'text/plain', 'application/pdf'
]);

class FileManagement {
	
	api_upload_files(args, callback) {
		// upload file for user
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var files = Tools.hashValuesToArray(args.files || {});
		var urls = [];
		// var dargs = Tools.getDateArgs( Tools.timeNow() );
		var exp_epoch = Tools.timeNow(true) + Tools.getSecondsFromText( this.config.get('file_expiration') );
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateFiles(args, callback)) return;
		
		if (!files.length) {
			return this.doError('file', "No file upload data found in request.", callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var storage_key_prefix = 'files/user/' + (user.username || user.id);
			
			async.eachSeries( files,
				function(file, callback) {
					// process single file upload
					var temp_file = file.path;
					var filename = Path.basename(file.name).replace(/[^\w\-\.]+/g, '_');
					var storage_key = storage_key_prefix + '/' + filename;
					var url = self.server.config.get('base_app_url') + '/' + storage_key;
					
					self.storage.putStream( storage_key, fs.createReadStream(temp_file), function(err) {
						if (err) return callback(err);
						urls.push( url );
						
						// set expiration date for file (fires off background task)
						self.storage.expire( storage_key, exp_epoch );
						
						callback();
					} ); // putStream
				},
				function(err) {
					if (err) return self.doError('file', "Failed to process uploaded file: " + err, callback);
					callback({ code: 0, urls: urls });
				}
			); // async.eachSeries
		} ); // loaded session
	}
	
	api_upload_job_file(args, callback) {
		// upload arbitrary file and associate with job -- this API is used by satellite
		// Accept an API key, a per-server auth token, or a scoped runner token.
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateFiles(args, callback)) return;
		if (!this.requireParams(params, {
			id: ['string', /^[a-z0-9_]+$/],
			auth: ['string', /^[\w-]+$/]
		}, callback)) return;
		if (!this.validateOptionalParams(params, { server: ['string', /\S/] }, callback)) return;
		
		// The satellite sends one multipart file along with the authentication fields.
		var files = args.files || {};
		var file = files.file1;
		if (!file || (Object.keys(files).length != 1)) {
			return this.doError('job', "Upload exactly one file in the file1 field.", callback);
		}
		
		// token may be an API KEY, so copy token into params
		params.api_key = params.auth;
		
		this.loadSession(args, function(err, session, user) {
			if (err) {
				// not an api key, so fallback to token check
				if (!params.server) return self.doError('auth', "Authentication failure", callback);
				
				// Validate the per-server token, or the scoped token passed to a runner,
				// which is derived from the job ID and the per-server token.
				var correct_token_a = Tools.digestHex( params.server + self.config.get('secret_key'), 'sha256' );
				var correct_token_b = Tools.digestHex( params.id + correct_token_a );
				if ((params.auth != correct_token_a) && (params.auth != correct_token_b)) {
					return self.doError('auth', "Authentication failure", callback);
				}
				
				// also validate server is active
				if (!self.servers[params.server]) return self.doError('auth', "Authentication failure", callback);
			}
			else {
				// Authenticated via API key.
				if (!self.requireValidUser(session, user, callback)) return;
				if (!self.requirePrivilege(user, 'add_servers', callback)) return;
				
				// make sure api key is not restricted in any way
				var cuser = self.getComputedUser(user);
				if (cuser.categories.length || cuser.groups.length) {
					return self.doError('auth', "Authorization failure: Restricted key", callback);
				}
			}
			
			// JH 2026-02-28 Skipping this check, as files may come in late, after job has died
			// var job = self.activeJobs[params.id];
			// if (!job) return self.doError('job', "Job not found: " + params.id, callback);
			
			var storage_key_prefix = 'files/jobs/' + params.id + '/' + Tools.generateUniqueBase64(32);
			var temp_file = file.path;
			var filename = Path.basename(file.name).replace(/[^\w\-\.]+/g, '_').toLowerCase();
			var storage_key = storage_key_prefix + '/' + filename;
			
			// storage key must have a file extension to be considered binary
			if (!self.storage.isBinaryKey(storage_key)) storage_key += '.bin';
			
			self.logAPI(7, "Uploading job file", { file, storage_key });
			
			self.storage.putStream( storage_key, fs.createReadStream(temp_file), function(err) {
				if (err) return self.doError('file', "Failed to process uploaded file: " + err, callback);
				
				self.logAPI(9, "Job file stored successfully: " + storage_key);
				
				callback({ code: 0, key: storage_key, size: file.size });
			} ); // putStream
		}); // loadSession
	}
	
	api_delete_job_file(args, callback) {
		// delete file from job
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: ['string', /^[a-z0-9_]+$/],
			path: ['string', FILE_KEY_PATTERN]
		}, callback)) return;
		
		if (Path.posix.normalize(params.path) != params.path) {
			return this.doError('api', "Expected an exact file storage path.", callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'delete_jobs', callback)) return;
			
			args.user = user;
			args.session = session;
			
			// load job from storage
			self.unbase.get( 'jobs', params.id, function(err, job) {
				if (err) return self.doError('job', "Failed to load job details: " + params.id + ": " + err, callback);
				
				if (!self.requireCategoryPrivilege(user, job.category, callback)) return;
				if (!self.requireTargetPrivilege(user, job.targets, callback)) return;
				
				// support both input (limited) and output files
				var file = Tools.findObject(job.files || [], { path: params.path });
				
				if (file) {
					// Output files are covered by the job deletion privileges above.
					Tools.deleteObject(job.files, { path: params.path });
				}
				else if (job.input && job.input.files) {
					// Inputs can refer to files owned by someone else.
					file = Tools.findObject(job.input.files, { path: params.path });
					if (!file) return self.doError('job', "Job file not found: " + Path.basename(params.path), callback);
					
					if (file.bucket) return self.doError('job', "Bucket files cannot be deleted from job: " + Path.basename(params.path), callback);
					if (file.ticket) return self.doError('job', "Ticket files cannot be deleted from job: " + Path.basename(params.path), callback);
					
					// The upload path establishes ownership. The caller can supply file metadata.
					if (!self.getComputedPrivileges(user).admin && !params.path.startsWith(self.getJobInputUploadPrefix(session, user))) {
						return self.doError('job', "Access denied deleting file: " + Path.basename(params.path), callback);
					}
					
					Tools.deleteObject(job.input.files, { path: params.path });
				}
				else {
					return self.doError('job', "Job file not found: " + Path.basename(params.path), callback);
				}
				
				// update the DB in the background
				self.unbase.insert( 'jobs', job.id, job );
				
				// delete the file itself
				self.storage.delete( params.path, function(err) {
					if (err && (err.code != 'NoSuchKey')) {
						return self.doError('job', "Failed to delete job file: " + params.path + ": " + err, callback);
					}
					
					self.logTransaction('job_delete_file', job.id, self.getClientInfo(args, params));
					callback({ code: 0 });
					
				}); // storage.delete
			}); // unbase.get
		}); // loadSession
	}
	
	getJobInputUploadPrefix(session, user) {
		// Keep user and API key ownership distinct, even when their names match.
		var is_key = (session.type == 'api');
		var owner = Tools.digestHex(is_key ? user.id : user.username, 'sha256');
		return 'files/input/' + (is_key ? 'key' : 'user') + '/' + owner + '/';
	}
	
	getFileResponseHeaders(args, storage_key) {
		// All file-serving paths use the same download policy, including HEAD and Range.
		// Only these inert types may display inline on the main application origin.
		var basename = Path.basename(storage_key);
		var content_type = mime.getType(basename) || 'application/octet-stream';
		var headers = { 'Content-Type': content_type };
		var download = args.query.download || (SAFE_INLINE_TYPES.has(content_type) ? '' : '1');
		
		if (download) {
			// Escape the quoted fallback and provide an encoded UTF-8 filename.
			var filename = (download === '1') ? basename : download;
			var fallback = filename.replace(/[^\x20-\x7e]/g, '_');
			headers['Content-Disposition'] = 'attachment; filename="' + fallback.replace(/"/g, '\\"') + '"';
			if (fallback != filename) {
				var encoded = encodeURIComponent(filename).replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
				headers['Content-Disposition'] += "; filename*=UTF-8''" + encoded;
			}
		}
		
		return headers;
	}
	
	api_upload_job_input_files(args, callback) {
		// upload files for job BEFORE job is started (i.e. from run event dialog)
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var exp_epoch = Tools.timeNow(true) + Tools.getSecondsFromText( this.config.getPath('client.job_upload_settings.user_file_expiration') );
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateFiles(args, callback)) return;
		
		if (!args.files || !Tools.firstKey(args.files)) {
			return this.doError('file', "No file upload data found in request.", callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'run_jobs', callback)) return;
			
			var storage_key_prefix = self.getJobInputUploadPrefix(session, user) + Tools.generateUniqueBase64(32);
			var files = [];
			
			async.eachSeries( Object.values(args.files),
				function(file, callback) {
					// process single file upload
					var temp_file = file.path;
					var filename = self.cleanFilename( Path.basename(file.name) );
					var url_filename = self.cleanURLFilename( Path.basename(file.name) );
					var storage_key = storage_key_prefix + '/' + url_filename;
					
					// storage key must have a file extension to be considered binary
					if (!self.storage.isBinaryKey(storage_key)) storage_key += '.bin';
					
					self.storage.putStream( storage_key, fs.createReadStream(temp_file), function(err) {
						if (err) return callback(err);
						
						files.push({
							id: Tools.generateShortID('f'),
							date: Tools.timeNow(true),
							filename: filename, 
							path: storage_key, 
							size: file.size,
							username: user.username || user.id
						});
						
						// set expiration date for file (fires off background task)
						self.storage.expire( storage_key, exp_epoch );
						
						callback();
					} ); // putStream
				},
				function(err) {
					if (err) return self.doError('file', "Failed to process uploaded files: " + err, callback);
					callback({ code: 0, files: files });
				}
			); // async.eachSeries
		} ); // loaded session
	}
	
	api_file(args, callback) {
		// view file for specified user on URI: /files/2018/04/15/myimage.jpg
		var self = this;
		if (!this.requireMaster(args, callback)) return;
		
		// This endpoint streams files, so report invalid parameters as HTTP errors.
		var bad_request = () => callback( "400 Bad Request", {}, null );
		if (!this.validateOptionalParams(args.query, {
			path: 'string',
			download: ['string', /^[^/\\\x00-\x1f\x7f]*$/]
		}, bad_request)) return;
		
		var path = args.query.path || args.request.url.split('?')[0].match(/(?:^|\/)files?\/(.+)$/)?.[1];
		if (!path) return bad_request();
		var storage_key = 'files/' + path;
		
		if (!FILE_KEY_PATTERN.test(storage_key) || (Path.posix.normalize(storage_key) != storage_key) || !this.storage.isBinaryKey(storage_key)) {
			return bad_request();
		}
		
		// handle HTTP HEAD separately
		if (args.request.method == 'HEAD') {
			return this.handle_file_head(args, storage_key, callback);
		}
		
		// handle Range requests separately
		if (args.request.headers['range']) {
			return this.handle_file_range(args, storage_key, callback);
		}
		
		// standard full stream
		this.storage.getStream( storage_key, function(err, stream, info) {
			if (err) {
				if (err.code == "NoSuchKey") return callback( "404 Not Found", {}, '' + err );
				else {
					self.logError('storage', "Unexpected storage getStream error: " + err, err);
					return callback( "500 Internal Server Error", {}, '' + err );
				}
			}
			
			// conditional get
			const file_mtime = info.mod;
			const file_etag = JSON.stringify([info.len, info.mod].join('-'));
			const req_etag = args.request.headers['if-none-match'];
			const req_mtime = Date.parse( args.request.headers['if-modified-since'] ) / 1000;
			
			if ((req_mtime || req_etag) && (!req_etag || (req_etag === file_etag)) && (!req_mtime || (req_mtime >= file_mtime))) {
				// Reuse the cached representation and send its validator and cache policy.
				stream.destroy();
				return callback( "304 Not Modified", { "Etag": file_etag, "Cache-Control": FILE_CACHE_CONTROL }, "" );
			}
			
			var headers = Object.assign(self.getFileResponseHeaders(args, storage_key), {
				"Etag": file_etag,
				"Content-Length": info.len,
				"Last-Modified": (new Date(info.mod * 1000)).toUTCString(),
				"Cache-Control": FILE_CACHE_CONTROL
			});
			
			callback( "200 OK", headers, stream );
		} ); // getStream
	}
	
	handle_file_range(args, storage_key, callback) {
		// handle HTTP Range requests
		var self = this;
		
		if (!args.request.headers['range'].trim().match(/^bytes=(\d*)\-(\d*)$/i)) {
			return callback( "416 Requested Range Not Satisfiable", {}, "" );
		}
		var from = RegExp.$1;
		var to = RegExp.$2;
		var start = parseInt(from, 10);
		var end = parseInt(to, 10);
		if ((!from && !to) || (from && !Number.isSafeInteger(start)) || (to && !Number.isSafeInteger(end)) || (start > end)) {
			return callback( "416 Requested Range Not Satisfiable", {}, "" );
		}
		
		this.storage.getStreamRange( storage_key, start, end, function(err, stream, info) {
			if (err) {
				if (err.code == "NoSuchKey") {
					return callback( "404 Not Found", {}, '' + err );
				}
				else if ((err.code == "InvalidRange") || err.toString().match(/invalid byte range/i)) {
					return callback( "416 Requested Range Not Satisfiable", {}, '' + err );
				}
				else {
					return callback( "500 Internal Server Error", {}, '' + err );
				}
			}
			
			// conditional get
			const file_mtime = info.mod;
			const file_etag = JSON.stringify([info.len, info.mod].join('-'));
			const req_etag = args.request.headers['if-none-match'];
			const req_mtime = Date.parse( args.request.headers['if-modified-since'] ) / 1000;
			
			if ((req_mtime || req_etag) && (!req_etag || (req_etag === file_etag)) && (!req_mtime || (req_mtime >= file_mtime))) {
				// Reuse the cached representation and send its validator and cache policy.
				stream.destroy();
				return callback( "304 Not Modified", { "Etag": file_etag, "Cache-Control": FILE_CACHE_CONTROL }, "" );
			}
			
			if (!info.cr) {
				if (!to) to = (info.len - parseInt(from)) - 1;
				info.cr = "bytes " + from + '-' + to + '/' + info.len;
			}
			
			var headers = Object.assign(self.getFileResponseHeaders(args, storage_key), {
				"Etag": file_etag,
				// "Content-Length": info.len,
				"Content-Range": info.cr,
				"Last-Modified": (new Date(info.mod * 1000)).toUTCString(),
				"Cache-Control": FILE_CACHE_CONTROL
			});
			
			// add content-length using data from content-range header
			if (info.cr && info.cr.toString().match(/bytes\s+(\d+)\-(\d+)/)) {
				var afrom = RegExp.$1, ato = RegExp.$2;
				afrom = parseInt(afrom); ato = parseInt(ato);
				headers['Content-Length'] = '' + Math.floor( (ato - afrom) + 1 );
			}
			
			callback( "206 Partial Content", headers, stream );
		} ); // getStream
	}
	
	handle_file_head(args, storage_key, callback) {
		// handle HTTP HEAD on static view
		var self = this;
		
		this.storage.head( storage_key, function(err, info) {
			if (err) {
				if (err.code == "NoSuchKey") return callback( "404 Not Found", {}, '' + err );
				else return callback( "500 Internal Server Error", {}, '' + err );
			}
			
			// conditional get
			const file_mtime = info.mod;
			const file_etag = JSON.stringify([info.len, info.mod].join('-'));
			const req_etag = args.request.headers['if-none-match'];
			const req_mtime = Date.parse( args.request.headers['if-modified-since'] ) / 1000;
			
			if ((req_mtime || req_etag) && (!req_etag || (req_etag === file_etag)) && (!req_mtime || (req_mtime >= file_mtime))) {
				// Reuse the cached representation and send its validator and cache policy.
				return callback( "304 Not Modified", { "Etag": file_etag, "Cache-Control": FILE_CACHE_CONTROL }, "" );
			}
			
			var headers = Object.assign(self.getFileResponseHeaders(args, storage_key), {
				"Etag": file_etag,
				"Content-Length": info.len,
				"Last-Modified": (new Date(info.mod * 1000)).toUTCString(),
				"Cache-Control": FILE_CACHE_CONTROL
			});
			
			callback( "200 OK", headers, "" );
		} ); // head
	}
	
}; // class FileManagement

module.exports = FileManagement;
