// xyOps API Layer - Satellite Install Utilities
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const Path = require('path');
const assert = require("assert");
const async = require('async');
const Tools = require("pixl-tools");

class Satellite {
	
	getSatelliteBaseURL(request) {
		// Start with the web server's standard self-referencing URL.
		var base_url = this.web.getSelfURL(request).replace(/\/$/, '');
		
		// Preserve an explicit external port from the request.  Docker and reverse
		// proxies may forward it to a different internal WebServer port.
		if (request.headers.host.match(/:\d+$/)) {
			base_url = (request.headers.ssl ? 'https://' : 'http://') + request.headers.host;
		}
		
		return base_url;
	}
	
	api_get_satellite_token(args, callback) {
		// generate time-based satellite install token
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		var sat = this.config.get('satellite');
		if (!this.requireMaster(args, callback)) return;
		
		// pull out expires, and delete from params
		var expires = params.expires || 86400;
		delete params.expires;
		
		// if group is zero length, pull it out
		if (params.groups && !params.groups.length) delete params.groups;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'add_servers', callback)) return;
			
			var token = Tools.generateUniqueID();
			
			self.transferTokens[token] = {
				id: token,
				type: 'satellite',
				params: params,
				expires: Tools.timeNow(true) + expires
			};
			
			self.logDebug(9, "Generated satellite install token: " + token, params);
			
			// generate base url for satellite install
			var base_url = '';
			if (sat.config.host) {
				if (sat.config.secure) {
					base_url = 'https://' + sat.config.host;
					if (sat.config.port != 443) base_url += ':' + sat.config.port;
				}
				else {
					base_url = 'http://' + sat.config.host;
					if (sat.config.port != 80) base_url += ':' + sat.config.port;
				}
			}
			else if (sat.config.secure) {
				base_url = 'https://' + self.hostID;
				if (sat.config.port != 443) base_url += ':' + sat.config.port;
			}
			else {
				base_url = 'http://' + self.hostID;
				if (sat.config.port != 80) base_url += ':' + sat.config.port;
			}
			
			callback({ 
				code: 0, 
				token: token, 
				base_url: base_url,
				image: self.config.getPath('satellite.image'),
				version: self.config.getPath('satellite.version')
			});	
		} ); // loaded session
	}
	
	api_get_satellite_releases(args, callback) {
		// get list of avaialble satellite versions to install
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		var sat = this.config.get('satellite');
		var cache_file = Path.join( this.config.get('temp_dir'), 'xysat-releases.json' );
		var cache_ttl = sat.cache_ttl || 3600;
		if (!this.requireMaster(args, callback)) return;
		
		// custom ttl for satellite releases (so we don't hit GH too often)
		this.setCacheResponse(args, cache_ttl);
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			if (self.config.getPath('airgap.enabled') && sat.bucket) {
				// return canned list for airgap mode
				return callback({ code: 0, releases: ['airgap'] });
			}
			
			if (sat.disable_version_checks || (sat.enable_version_checks === false)) {
				return callback({ code: 0, releases: ['latest'] });
			}
			
			var finish = function(data) {
				var releases = ['latest'].concat( data.map( function(release) { return release.tag_name; } ) );
				callback({ code: 0, releases: releases, data: params.verbose ? data : undefined });
			}; // finish
			
			// use cached sat release data, or fetch from origin if stale
			fs.stat( cache_file, function(err, stats) {
				if (err || (stats.mtimeMs / 1000 < Tools.timeNow() - cache_ttl)) {
					// fetch from origin
					self.logDebug(9, "Fetching satellite release list: " + sat.list_url );
					
					// fetch actual list from source (usually github)
					self.request.json( sat.list_url, false, { retries: 8, retryDelay: 50 }, function(err, resp, data, perf) {
						if (err) {
							return self.doError('satellite', "Failed to fetch satellite release list: " + err, callback);
						}
						
						// sanity check
						if (!data || !Array.isArray(data) || !data.length) {
							return self.doError('multi', "Failed to fetch satellite release list: Invalid response from provider", callback);
						}
						
						// filter out prereleases
						data = data.filter( item => !item.prerelease );
						
						Tools.writeFileAtomic( cache_file, JSON.stringify(data), function(err) {
							if (err) return self.doError('satellite', "Failed to write cache file: " + cache_file + ": " + err, callback);
							
							finish(data);
						}); // writeFileAtomic
					} ); // request.json
					return;
				} // err or stale
				
				// use cached file
				self.logDebug(9, "Using satellite release cache: " + cache_file);
				
				fs.readFile( cache_file, 'utf8', function(err, contents) {
					if (err) return self.doError('satellite', "Failed to read cache file: " + cache_file + ": " + err, callback);
					var data = null;
					
					try { data = JSON.parse(contents); }
					catch (err) { return self.doError('satellite', "Failed to parse cache file: " + cache_file + ": " + err, callback); }
					
					finish(data);
				} ); // fs.readFile
			} ); // fs.stat
		}); // loadSession
	}
	
	api_satellite(args, callback) {
		// main entrypoint for satellite related install requests
		var self = this;
		var query = args.query;
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.requireParams(query, {
			t: /^[\w\-]+$/
		}, callback)) return;
		
		// token may be an API KEY, so copy token into params
		args.params.api_key = query.t;
		
		this.loadSession(args, function(err, session, user) {
			if (err) {
				// not an api key, so fallback to token check
				var token = self.transferTokens[query.t];
				if (!token || (token.type != 'satellite')) {
					// allow server auth tokens as well (server must be live or recently live)
					if (query.s && (self.servers[query.s] || self.serverCache[query.s])) {
						var correct_token = Tools.digestHex( query.s + self.config.get('secret_key'), 'sha256' );
						if (query.t === correct_token) {
							// authed successfully via server token
							token = null;
						}
						else return self.doError('satellite', "Access denied.", callback); // deliberately vague
					}
					else {
						return self.doError('satellite', "Access denied.", callback); // deliberately vague
					}
				}
				
				// save token in args for later use
				args.transferToken = token;
			}
			else {
				// loaded via api key, but it have correct privs
				if (!self.requireValidUser(session, user, callback)) return;
				if (!self.requirePrivilege(user, 'add_servers', callback)) return;
			}
			
			// continue with satellite install
			if (!args.request.url.match(/\/satellite\/(\w+)/)) {
				return self.doError('satellite', "Invalid satellite API URL.", callback);
			}
			
			var func = 'fetch_satellite_' + RegExp.$1;
			if (!self[func]) return self.doError('satellite', "Invalid satellite API method.", callback);
			
			self[func]( args, callback );
		}); // loaded session
	}
	
	fetch_satellite_install(args, callback) {
		// get satellite install script
		var self = this;
		var sat = this.config.get('satellite');
		var filename = (args.query.os == 'windows') ? 'sat-install.ps1' : 'sat-install.sh';
		
		this.logDebug(9, "Fetching satellite install script: " + filename, args.query);
		
		// allow extra query params to augment initial config
		if (args.transferToken) {
			var extra_params = Tools.copyHashRemoveKeys(args.query, { t:1, os:1 });
			if (Tools.numKeys(extra_params)) {
				this.logDebug(9, "Merging extra params into initial server setup", extra_params);
				Tools.mergeHashInto( args.transferToken.params, extra_params );
			}
		}
		
		// Linux/macOS: curl -s https://XYOPS/api/app/satellite/install?t=123456 | sudo sh
		// Windows: powershell -Command "IEX (New-Object Net.WebClient).DownloadString('https://XYOPS/api/app/satellite/install?t=123456&os=windows')"
		
		fs.readFile( `internal/${filename}`, 'utf8', function(err, template) {
			if (err) return self.doError('satellite', "Failed to load satellite script: " + err, callback);
			
			var script = Tools.sub( template, {
				auth_token: args.query.t,
				base_url: self.getSatelliteBaseURL(args.request)
			} );
			
			callback( "200 OK", { 'Content-Type': "text/plain" }, script );
		}); // fs.readFile
	}
	
	fetch_satellite_upgrade(args, callback) {
		// get satellite upgrade script
		var self = this;
		var sat = this.config.get('satellite');
		var filename = (args.query.os == 'windows') ? 'sat-upgrade.ps1' : 'sat-upgrade.sh';
		
		if (!this.requireParams(args.query, {
			s: /^\w+$/ // server id required
		}, callback)) return;
		
		this.logDebug(9, "Fetching satellite upgrade script: " + filename, args.query);
		
		fs.readFile( `internal/${filename}`, 'utf8', function(err, template) {
			if (err) return self.doError('satellite', "Failed to load satellite script: " + err, callback);
			
			var script = Tools.sub( template, {
				server_id: args.query.s,
				auth_token: args.query.t,
				base_url: self.getSatelliteBaseURL(args.request)
			} );
			
			callback( "200 OK", { 'Content-Type': "text/plain" }, script );
		}); // fs.readFile
	}
	
	fetch_satellite_core(args, callback) {
		// get satellite core install bundle
		var self = this;
		var query = args.query;
		var sat = this.config.get('satellite');
		
		if (!this.requireParams(query, {
			os: /^\w+$/,
			arch: /^\w+$/
		}, callback)) return;
		
		var filename = `satellite-${query.os}-${query.arch}.tar.gz`;
		var storage_key = `satellite/${sat.version}/${filename}`;
		
		var headers = {
			'Content-Type': "application/gzip", 
			'Content-Disposition': 'attachment; filename="' + filename + '"'
		};
		
		this.logDebug(9, "Fetching local satellite core: " + storage_key);
		
		// optionally use storage bucket (i.e. for airgap)
		if (sat.bucket) {
			this.storage.get( `buckets/${sat.bucket}/files`, function(err, files) {
				if (err) return callback( "404 Not Found", {}, "Bucket files not found for fetching Satellite core: " + sat.bucket );
				
				var file = Tools.findObject( files, { filename } );
				if (!file) return callback( "404 Not Found", {}, "Bucket file not found for fetching Satellite core: " + sat.bucket + '/' + filename );
				
				self.logDebug(9, "Using file from bucket: " + file.path, { file, bucket: sat.bucket } );
				
				self.storage.getStream( file.path, function(err, stream) {
					if (err) return self.doError('satellite', "Failed to fetch satellite core from bucket: " + err, callback);
					
					callback( "200 OK", headers, stream );
				} ); // storage.getStream
			} ); // storage.get
			return;
		} // sat.bucket
		
		// check if we have this in cache
		this.storage.lock( storage_key, true, function() {
			self.storage.head( storage_key, function(err, info) {
				if (!err && info) {
					// found in cache, stream it back
					self.logDebug(9, "Found satellite core in cache: " + storage_key, info);
					
					if (info.mod >= Tools.timeNow(true) - sat.cache_ttl) {
						self.logDebug(9, "Using cached version (still fresh)");
						
						self.storage.getStream( storage_key, function(err, stream) {
							self.storage.unlock( storage_key );
							if (err) return self.doError('satellite', "Failed to fetch satellite core from cache: " + err, callback);
							
							callback( "200 OK", headers, stream );
						} ); // getStream
						
						return;
					}
					else {
						self.logDebug(5, "Cached version has expired, will fetch from upstream");
					}
				}
				
				// not in cache or expired, fetch it from upstream
				var url = sat.base_url;
				if (sat.version == 'latest') url += `/latest/download/${filename}`;
				else url += `/download/${sat.version}/${filename}`;
				
				var temp_file = self.config.get('temp_dir') + '/satellite-temp-' + Tools.generateUniqueID() + '.tar.gz';
				var fetch_opts = {
					download: temp_file,
					retries: 8,
					retryDelay: 50
				};
				
				self.logDebug(5, "Fetching satellite core from upstream: " + url);
				
				self.request.get( url, fetch_opts, function(err, resp, data, perf) {
					if (err) {
						fs.unlink( temp_file, function() {} ); // just in case
						self.storage.unlock( storage_key );
						return self.doError('satellite', "Failed to fetch satellite core from upstream: " + err, callback);
					}
					
					// stream the temp file back to save time
					callback( "200 OK", headers, fs.createReadStream(temp_file) );
					
					self.logDebug(9, "Storing satellite core in cache: " + storage_key);
					
					// save in storage cache
					self.storage.putStream( storage_key, fs.createReadStream(temp_file), function(err) {
						self.storage.unlock( storage_key );
						
						fs.unlink( temp_file, function(err) {
							if (err) self.logError( "Failed to delete temp file: " + temp_file + ": " + err );
						} ); // fs.unlink
						
						if (err) {
							return self.doError('satellite', "Failed to store satellite core in cache: " + err, callback);
						}
					}); // putStream
				}); // request.get
			}); // storage.head
		}); // storage.lock
	}
	
	fetch_satellite_config(args, callback) {
		// get satellite config file
		var self = this;
		var sat = this.config.get('satellite');
		var sconfig = Tools.copyHash( sat.config, true );
		
		// add in airgap settings
		if (!sconfig.airgap) sconfig.airgap = this.config.get('airgap');
		
		// optionally allow original token request to augment config (e.g. groups)
		if (args.transferToken && args.transferToken.params && Tools.numKeys(args.transferToken.params)) {
			sconfig.initial = args.transferToken.params;
		}
		
		// populate master hosts
		// (only use current master for initial setup -- sat will receive full peer list after auth handshake)
		sconfig.hosts = [ this.hostID ];
		
		// generate server id and auth token
		sconfig.server_id = Tools.generateShortID('s');
		sconfig.auth_token = Tools.digestHex( sconfig.server_id + this.config.get('secret_key'), 'sha256' );
		
		this.logDebug(9, "Generated satellite config: " + sconfig.server_id, sconfig);
		
		var headers = {
			'Content-Type': "application/json", 
			'Content-Disposition': 'attachment; filename="config.json"'
		};
		callback( "200 OK", headers, JSON.stringify(sconfig, null, "\t") + "\n" );
	}
	
}; // class Satellite

module.exports = Satellite;
