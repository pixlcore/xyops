// xyOps Multi-Conductor Management Layer
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const EventEmitter = require("events").EventEmitter;
const fs = require('fs');
const Path = require('path');
const os = require("os");
const cp = require('child_process');
const async = require("async");
const WebSocket = require('ws');
const Tools = require("pixl-tools");
const mkdirp = Tools.mkdirp;
const rimraf = Tools.rimraf;

class Multi {
	
	master = false;
	hostID = "";
	peers = null;
	electionTimer = null;
	masterHost = "";
	masterData = null;
	masterSocket = null;
	masterListFile = "conf/masters.json";
	
	logMulti(level, msg, data) {
		// log debug msg with pseudo-component
		if (this.debugLevel(level)) {
			this.logger.set( 'component', 'Multi' );
			this.logger.print({ category: 'debug', code: level, msg: msg, data: data });
		}
	}
	
	multiSetup() {
		// initialize multi-master system
		var self = this;
		var multi = this.config.get('multi');
		
		// allow config to customize the masters.json location
		if (multi.master_list_file) this.masterListFile = multi.master_list_file;
		
		// set multiSecure flag
		this.multiSecure = !!(multi.protocol == 'wss:');
		
		// allow config (or CLI args) to set hostname, default to OS hostname
		this.hostID = this.server.hostname.toLowerCase();
		
		// detect hostname changes, as hostname is the primary key for multi-server
		var hostname_file = Path.join( this.config.get('log_dir'), "_hostname.txt" );
		if (fs.existsSync(hostname_file)) {
			this.oldHostID = fs.readFileSync(hostname_file, 'utf8').trim();
			if (this.oldHostID == this.hostID) delete this.oldHostID; // we only care if it changed
		}
		fs.writeFileSync(hostname_file, this.hostID);
		
		this.logMulti(2, "Initializing multi-server management system", {
			id: this.hostID
		});
		
		if (this.oldHostID) {
			this.logMulti(1, `WARNING: Host ID change detected: ${this.oldHostID} to ${this.hostID}`, {
				'old': this.oldHostID,
				'new': this.hostID
			});
		}
		
		if (this.config.get('master')) {
			// CLI is asking us to contact a specific master
			var master_host = this.config.get('master');
			
			// CLI wants us to be our own master (debug mode)
			if (master_host === true) master_host = this.hostID;
			
			this.masterData = {
				masters: [ master_host ]
			};
			this.saveMasterData();
		}
		else if (this.config.get('masters') && (typeof(this.config.get('masters')) == 'string')) {
			// a specific fixed CSV set of masters was specified as ENV or config
			this.masterData = { masters: this.config.get('masters').split(/\,/) };
			this.saveMasterData();
		}
		else if (fs.existsSync(this.masterListFile)) {
			// list of masters exists on disk, load it
			this.masterData = Tools.sjson.parse( fs.readFileSync(this.masterListFile, 'utf8') );
		}
		else {
			// must be first time launch or single master setup
			this.logMulti(1, "No master data found, registering ourselves (first run)");
			
			this.masterData = { masters: [ this.hostID ] };
			this.saveMasterData();
			
			this.becomeMaster();
			return;
		}
		
		// are we even in the list?
		if (this.masterData.masters.includes( this.hostID )) {
			// single master?  if so, we can become master right away
			if (this.masterData.masters.length == 1) {
				this.becomeMaster();
				return;
			}
		}
		else {
			this.logMulti(1, "WARNING: Current Host ID was NOT found in master list: " + this.hostID + " (adding ourselves back in)", this.masterData);
			this.masterData.masters.push( this.hostID );
			
			// remove old host ID if applicable
			if (this.oldHostID && this.masterData.masters.includes(this.oldHostID)) {
				this.logMulti(1, "WARNING: Removing old host ID from master list: " + this.oldHostID);
				this.masterData.masters.splice( this.masterData.masters.indexOf(this.oldHostID), 1 );
			}
			
			this.saveMasterData();
		}
		
		// try to contact a master server and register
		this.logMulti(3, "An election will be held in " + multi.master_timeout_sec + " seconds");
		this.electionTimer = setTimeout( this.electMaster.bind(this), multi.master_timeout_sec * 1000 );
	}
	
	api_master_register(args, callback) {
		// peer asking us who we are, check auth first
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		
		if (!this.requireParams(params, {
			host: ['string', /^[\w\-\.]+$/], // no port allowed
			auth: ['string', /^[\w\-]+$/] // legacy hex or V2 URL-safe Base64
		}, callback)) return;
		
		// V1 peer tokens use the same hash shape as the old stream tokens.
		// Reserve that prefix before a token can register a fake conductor.
		if ((this.config.getPath('multi.auth_version') != 2) && params.host.startsWith('stream')) {
			return this.doError('auth', 'conductor.host_id_reserved', {}, callback);
		}
		
		var correct_token = this.getPeerAuthToken( params.host );
		if (params.auth !== correct_token) {
			// nope
			var key = (params.auth.length == correct_token.length) ? 'conductor.peer_auth_keys_mismatch' : 'conductor.peer_auth_versions_mismatch';
			var err_msg = this.getErrorMessage(key, { host: params.host });
			this.logTransaction('warning', err_msg);
			return this.doError('auth', err_msg, callback);
		}
		
		// detect case where master contacts itself
		if (params.host == this.hostID) {
			var err_msg = this.getErrorMessage('conductor.self_connection', { host: params.host });
			this.logTransaction('warning', err_msg);
			return this.doError('duplicate', err_msg, callback);
		}
		
		// if we are master, register this peer
		if (this.master && !this.masterData.masters.includes(params.host)) {
			this.addNewPeer( params.host );
		}
		else if (this.master && this.masterData.masters.includes(params.host)) {
			// if we are master, and peer is already added but in a retry loop, hurry it up
			// (it may be many seconds to wait it out, due to exponential backoff)
			var peer = Tools.findObject( this.peers, { id: params.host } );
			if (peer && peer.socket && peer.socket.reconnectTimer) {
				clearTimeout( peer.socket.reconnectTimer );
				delete peer.socket.reconnectTimer;
				peer.socket.connect();
			}
		}
		
		callback({
			code: 0,
			master: this.master
		});
	}
	
	api_get_master_releases(args, callback) {
		// get list of avaialble xyops versions to install
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		var multi = this.config.get('multi');
		var cache_file = Path.join( this.config.get('temp_dir'), 'xyops-releases.json' );
		var cache_ttl = multi.cache_ttl || 3600;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.validateOptionalParams(params, { verbose: 'boolean-like' }, callback)) return;
		var verbose = /^(?:true|1)$/.test(params.verbose);
		
		// custom ttl for xyops releases (so we don't hit GH too often)
		this.setCacheResponse(args, cache_ttl);
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			if (multi.disable_version_checks || (multi.enable_version_checks === false)) {
				return callback({ code: 0, releases: ['latest'] });
			}
			
			var finish = function(data) {
				var releases = ['latest'].concat( data.map( function(release) { return release.tag_name; } ) );
				callback({ code: 0, releases: releases, data: verbose ? data : undefined });
			}; // finish
			
			// use cached xyops release data, or fetch from origin if stale
			fs.stat( cache_file, function(err, stats) {
				if (err || (stats.mtimeMs / 1000 < Tools.timeNow() - cache_ttl)) {
					// fetch from origin
					self.logAPI(9, "Fetching master release list: " + multi.list_url );
					
					// fetch actual list from source (usually github)
					self.request.json( multi.list_url, false, { retries: 8, retryDelay: 50 }, function(err, resp, data, perf) {
						if (err) return self.doError('multi', 'conductor.releases_fetch_failed', { error: String(err) }, callback);
						
						// sanity check
						if (!data || !Array.isArray(data) || !data.length) {
							return self.doError('multi', 'conductor.releases_invalid', null, callback);
						}
						
						// filter out prereleases
						data = data.filter( item => !item.prerelease );
						
						Tools.writeFileAtomic( cache_file, JSON.stringify(data), function(err) {
							if (err) return self.doError('multi', 'cache_file.write_failed', { file: cache_file, error: String(err) }, callback);
							
							finish(data);
						}); // writeFileAtomic
					} ); // request.json
					return;
				} // err or stale
				
				// use cached file
				self.logAPI(9, "Using xyops release cache: " + cache_file);
				
				fs.readFile( cache_file, 'utf8', function(err, contents) {
					if (err) return self.doError('multi', 'cache_file.read_failed', { file: cache_file, error: String(err) }, callback);
					var data = null;
					
					try { data = Tools.sjson.parse(contents); }
					catch (err) { return self.doError('multi', 'cache_file.parse_failed', { file: cache_file, error: String(err) }, callback); }
					
					finish(data);
				} ); // fs.readFile
			} ); // fs.stat
		}); // loadSession
	}
	
	api_master_command(args, callback) {
		// web request to restart, shutdown or upgrade a master server
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			host: ['string', /^[\w\-\.]+$/], // no port allowed
			commands: 'array'
		}, callback)) return;
		
		if (!params.commands.length) {
			return this.doError('master', 'conductor.command_required', null, callback);
		}
		var command = params.commands[0];
		if ((typeof(command) != 'string') || !/^(?:stop|restart|upgrade|remove)$/.test(command)) {
			return this.doError('master', 'conductor.command_unsupported', null, callback);
		}
		
		// Only upgrade accepts a second argument. Its release selector follows the admin upgrade API.
		if (params.commands.length > ((command == 'upgrade') ? 2 : 1)) {
			return this.doError('master', 'conductor.command_arguments_unexpected', null, callback);
		}
		if ((params.commands.length == 2) && !this.requireParams({ release: params.commands[1] }, {
			release: ['string', /^[\w\-\.]+$/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			// might be us!
			if (params.host == self.hostID) {
				if (params.commands[0] == "remove") {
					return self.doError('master', 'conductor.primary_remove_denied', null, callback);
				}
				
				self.logMulti(3, "Running master command on self", params);
				
				// add a short delay to help ensure API response reaches client
				setTimeout( function() { 
					if (self.shut) return; // sanity
					self.doMasterCommand( null, params );
				}, 1000 );
			}
			else if (params.commands[0] == "remove") {
				// special behavior for removal
				var peer = Tools.findObject( self.peers, { id: params.host } );
				if (!peer) {
					return self.doError('master', 'conductor.not_found', { host: params.host }, callback);
				}
				if (peer.socket && peer.socket.connected) {
					self.logMulti(3, "Removing master server from cluster", params);
					peer.socket.send('masterCommand', { commands: ["stop"] });
				}
				self.removePeer( params.host );
				callback({ code: 0 });
				return;
			}
			else {
				// send control request to peer
				var peer = Tools.findObject( self.peers, { id: params.host } );
				if (!peer) {
					return self.doError('master', 'conductor.not_found', { host: params.host }, callback);
				}
				if (!peer.socket || !peer.socket.connected) {
					return self.doError('master', 'conductor.offline', { host: params.host }, callback);
				}
				self.logMulti(3, "Sending master command to peer", params);
				peer.socket.send('masterCommand', params);
			}
			
			callback({ code: 0 });
			self.logTransaction('peer_command', self.getActivityMessage('conductor.peer_command', {
				command: params.commands.join(' '), host: params.host
			}), self.getClientInfo(args, params));
			
		}); // loadSession
	}
	
	doMasterCommand(socket, data) {
		// run server control command (e.g. restart)
		var self = this;
		this.logMulti(3, "Running local master command", data);
		
		// do not allow any shell metacharacters here
		data.commands = data.commands.map( function(cmd) {
			return ('' + cmd).replace(/[^\w\-\.]+/g, '').toLowerCase();
		});
		
		// detect debug mode
		if (this.server.debug) {
			this.logMulti(9, "Debug mode detected, performing local shutdown");
			this.server.shutdown();
			return;
		}
		if ((data.commands[0] == 'upgrade') && this.config.getPath('airgap.enabled')) {
			this.logError('multi', "Cannot execute master upgrade in air-gapped mode.");
			return;
		}
		if (this.server.foreground && (data.commands[0] == 'restart')) {
			// always shut down in foreground mode (i.e. running in docker container)
			data.commands[0] = 'stop';
		}
		
		// make sure only one master command runs at a time
		if (this.masterCommandInProgress) {
			this.logError('multi', "A background master command is already in progress. Aborting current request.", data);
			return;
		}
		this.masterCommandInProgress = true;
		
		// keep exclusive raw log of background command output
		var log_file = Path.join( this.config.get('log_dir'), 'background.log' );
		try { fs.unlinkSync(log_file); } catch (e) {;}
		var fd = fs.openSync( log_file, 'a' );
		
		fs.writeSync( fd, `\nStarting background task at ${(new Date()).toString()}.\n` );
		fs.writeSync( fd, `Running master command: ${data.commands.join(' ')}\n` );
		
		// issue command by shelling out to our control script in a detached child
		var child = null;
		try {
			child = cp.spawn( "bin/control.sh", data.commands, { 
				cwd: process.cwd(),
				env: Tools.copyHashRemoveKeys( process.env, { __daemon: 1 } ),
				detached: true,
				stdio: ['ignore', fd, fd]
			} );
			child.on('error', function(err) {
				self.logError('multi', "Failed to run local master command: " + err);
			});
			child.unref();
		}
		catch (err) {
			this.logError('multi', "Failed to run local master command: " + err);
		}
		
		fs.closeSync(fd); // child keeps a copy
		
		// set unref'd timer in case the background command crashes out
		var timeout = 60;
		var timer = setTimeout( function() {
			// release command lock after timeout, so failed commands can be retried
			delete self.masterCommandInProgress;
			
			try {
				var contents = fs.readFileSync(log_file, 'utf8').trim();
				var ui = self.config.getPath('ui.server.misc.conductor_report');
				var details = Tools.sub(ui.command_details, { command: data.commands.join(' '), log: Tools.sub(ui.log_contents, { contents }) });
				var description = self.getActivityMessage('conductor.background_timeout', { command: data.commands[0], seconds: timeout });
				self.logTransaction('critical', description, { details, server: self.hostID, hostname: self.hostID });
				fs.unlinkSync(log_file);
			}
			catch (e) {;}
		}, timeout * 1000 );
		
		timer.unref();
	}
	
	electMaster() {
		// first, see which candidates are online
		var self = this;
		var online = [];
		var found_master = false;
		var multi = this.config.get('multi');
		var preferred_conductors = multi.preferred_conductors || [];
		var port = this.web.config.get( this.multiSecure ? 'https_port' : 'port' );
		
		this.logMulti(5, "Holding master election, contacting all candidates");
		
		async.each(
			this.masterData.masters.filter( function(host) {
				// only contact candidates other than ourself
				return host != self.hostID;
			}),
			function(host, callback) {
				self.logMulti(6, "Contacting server: " + host + ':' + port);
				
				var url = (self.multiSecure ? 'https://' : 'http://') + host + ':' + port + '/api/app/master_register';
				
				var data = {
					host: self.hostID,
					auth: self.getPeerAuthToken( self.hostID )
				};
				var opts = Tools.mergeHashes( multi.socket_opts, {
					timeout: 5000
				});
				
				self.request.json( url, data, opts, function(err, resp, json, perf) {
					if (err) {
						self.logMulti(4, "Failed to contact candidate: " + host + ": " + err);
					}
					else if (json.code) {
						self.logMulti(4, "Error from candidate: " + host + ": " + json.description);
						if (json.code === 'duplicate') self.server.shutdown();
					}
					else if (json.master) {
						found_master = true;
						self.logMulti(3, "Found master server: " + host + " (and we have registered)");
					}
					else {
						online.push(host);
						self.logMulti(4, "Candidate is online: " + host);
					}
					callback();
				});
			},
			function() {
				// all requests complete
				
				// if we found a master, stop now
				// (no need to continue election -- master will contact us)
				if (found_master) return;
				
				// if a master contacted us during the election, stop now
				if (self.masterSocket) return;
				
				// if we are shutting down, stop now
				if (self.shut) return;
				
				// add ourselves to the debate
				online.push( self.hostID );
				
				// sort by preferred rank first, then sort the rest alphabetical
				var preferred = [];
				var sorted = [];
				online.forEach( function(id) {
					if (preferred_conductors.includes(id)) preferred.push(id);
					else sorted.push(id);
				} );
				preferred.sort( function(a, b) {
					// sort these by the natural order in multi.preferred_conductors
					return preferred_conductors.indexOf(a) - preferred_conductors.indexOf(b);
				} );
				sorted.sort(); // alphabetical
				online = [ ...preferred, ...sorted ];
				
				// winner will always be the first entry
				var winner = online[0];
				
				if (winner == self.hostID) {
					// we won!
					self.logMulti(3, "We are the highest ranking candidate", { online });
					self.becomeMaster();
				}
				else {
					self.logMulti(3, "Candidate " + winner + " outranks us, so stepping aside.", { online });
					
					// just in case candidate doesn't become master, or dies, schedule another election
					self.electionTimer = setTimeout( self.electMaster.bind(self), multi.master_timeout_sec * 1000 );
				}
			}
		); // async.each
	}
	
	becomeMaster() {
		// we are now king
		var self = this;
		
		// ensure this only ever happens once
		if (this.master) {
			this.logError('multi', "FATAL: Attempting to become primary twice.  Emergency shutdown.  Please file an issue report on GitHub and include as much detail as you can.");
			this.server.shutdown();
			return;
		}
		
		this.logMulti(1, "We are becoming primary", {
			id: this.hostID
		});
		
		if (this.masterSocket) {
			this.masterSocket.close();
			delete this.masterSocket;
		}
		
		if (this.electionTimer) {
			clearTimeout( this.electionTimer );
			this.electionTimer = null;
		}
		
		this.peers = [];
		this.masterData.masters.forEach( function(host) {
			// only add peers other than ourself
			if (host != self.hostID) self.peers.push({
				id: host,
				socket: null,
				auth: false,
				date: 0,
				jobStates: {}
			});
		});
		
		this.peers.forEach( function(peer) {
			self.setupPeer( peer );
		});
		
		// hash of active servers with an active connection
		this.servers = {};
		this.serverCache = {};
		
		// encrypted secret data (only decrypts on use)
		this.secretCache = {};
		
		// init maintenance (stats) system
		this.setupMaint();
		
		// init ticket system
		this.ticketSetup();
		
		// archive logs daily at midnight
		this.server.on('day', function() {
			self.archiveLogs();
		} );
		
		// enable storage maintenance
		this.server.on( this.config.get('maintenance'), function() {
			self.runMaintenance();
		});
		
		// setup network transaction hooks, if enabled
		this.setupNetworkTransactions();
		
		// see if the previous shutdown left us any goodies
		this.importRecoveryFile();
		
		async.series(
			[
				function(callback) {
					// setup storage and create initial records if needed
					self.setupStorage(callback);
				},
				function(callback) {
					// for network transactions, enable storage transactions only when becoming master
					if (!self.storage.config.get('transactions') && self.storage.config.get('network_transactions')) {
						self.storage.config.set('transactions', true);
						self.storage.config.set('trans_auto_recover', true);
						
						self.storage.initTransactions(callback);
					}
					else callback();
				},
				function(callback) {
					async.eachSeries( self.config.getPath('ui.globalMemoryLists'),
						function(key, callback) {
							self.storage.listGet( 'global/' + key, 0, 0, function(err, items) {
								if (err) return callback(err);
								self[key] = items;
								callback();
							});
						},
						callback
					); // eachSeries
				},
				function(callback) {
					// load all encrypted secrets (do not decrypt until use)
					self.reloadSecretCache(callback);
				},
				function(callback) {
					self.storage.get( 'global/state', function(err, data) {
						if (err) return callback(err);
						self.state = data;
						callback();
					});
				},
				function(callback) {
					// make sure job log dir is created
					mkdirp( Path.join( self.config.get('log_dir'), 'jobs'), callback );
				},
				function(callback) {
					// make sure temp dir is created
					mkdirp( Path.join( self.config.get('temp_dir'), 'plugins'), callback );
				},
				function(callback) {
					// preload all sound filenames
					Tools.glob( 'htdocs/sounds/*.mp3', function(err, files) {
						self.sounds = (files || []).map( function(file) { return Path.basename(file); } ).sort();
						callback();
					} );
				},
				function(callback) {
					// setup monitoring which performs a db search
					self.setupMonitoring(callback);
				}
			],
			function(err) {
				if (err) {
					self.logError('startup', "Startup failed: " + err);
					self.server.shutdown();
					return;
				}
				
				// we are now fully master
				self.master = true;
				
				// if we suffered a crash and pixl-server-storage had to run recovery, log a loud warning here
				if (self.storage.recovery_log) {
					var count = self.storage.recovery_count;
					var key = (count == 1) ? 'conductor.db_recovery_one' : 'conductor.db_recovery_many';
					self.logTransaction('warning', self.getActivityMessage(key, { count: String(count), path: Path.resolve(self.storage.recovery_log) }));
				}
				
				// prep all plugins that run on master (action + scheduler types)
				self.prepPlugins();
				
				// startup complete, start scheduler
				self.setupScheduler();
				
				// prep active jobs that we may have inherited
				self.prepActiveJobs();
				
				// resume db jobs if needed
				if (self.getState('db/updateServerJob')) self.updateServerGroups();
				
				// emit global event
				self.server.emit('master');
				
				// log transaction (if not in debug mode)
				if (!self.server.debug) {
					var template = self.config.getPath('ui.activity_descriptions.master_primary');
					self.logTransaction('master_primary', Tools.sub(template, { host: self.hostID }), { host: self.hostID });
				}
				
				// start local satellite if configured
				if (self.config.get('xysat_local')) self.startLocalSatellite();
				
				// check for specific single-use log files (background / crash)
				self.checkStartupLogFiles();
				
				// check for emergency admin env var
				if (self.config.get('recover_admin')) self.recoverAdminAccount();
				
				// schedule routine peer rank checks
				self.server.on('*:30', self.checkPeerRelinquish.bind(self));
				
				// load all extensions
				self.loadAllExtensions();
			}
		); // async.series
	}
	
	recoverAdminAccount() {
		// create recovery admin account
		var self = this;
		var [ username, password ] = String(self.config.get('recover_admin')).split(':');
		if (!username || !password) {
			this.logError('multi', "Failed to create recovery admin account: username and/or password missing");
			return;
		}
		if (!username.match(this.usermgr.usernameMatch)) {
			this.logError('multi', "Failed to create recovery admin account: Username contains invalid characters");
			return;
		}
		
		var new_user = {
			username: username,
			password: password,
			email: username + `@localhost`,
			full_name: username
		};
		
		new_user.active = 1;
		new_user.created = new_user.modified = Tools.timeNow(true);
		new_user.salt = Tools.generateUniqueID(64);
		new_user.password = this.usermgr.generatePasswordHash( new_user.password, new_user.salt );
		new_user.privileges = { 'admin': true };
		
		Tools.mergeHashInto( new_user, this.getDefaultUserPreferences() );
		
		var path = 'users/' + this.usermgr.normalizeUsername(new_user.username);
		
		this.storage.put( path, new_user, function(err, data) {
			if (err) {
				self.logError('multi', "Failed to create recovery admin account: " + err);
				return;
			}
			
			var details = '';
			self.logTransaction('critical', self.getActivityMessage('conductor.emergency_admin_created', { username }), { details, server: self.hostID, hostname: self.hostID });
		}); // storage.put
	}	
	
	checkStartupLogFiles() {
		// check for background and crash logs, and log activity as needed
		var bkgnd_log_file = Path.join( this.config.get('log_dir'), 'background.log' );
		if (fs.existsSync(bkgnd_log_file)) {
			var contents = fs.readFileSync(bkgnd_log_file, 'utf8').trim();
			var details = Tools.sub(this.config.getPath('ui.server.misc.conductor_report.log_contents'), { contents });
			this.logTransaction('notice', this.getActivityMessage('conductor.background_complete'), { details, server: this.hostID, hostname: this.hostID });
			this.processedBackgroundLog = true;
			fs.unlinkSync(bkgnd_log_file);
		}
		
		var crash_log_file = Path.join( this.config.get('log_dir'), 'crash.log' );
		if (fs.existsSync(crash_log_file)) {
			var contents = fs.readFileSync(crash_log_file, 'utf8').trim();
			var details = Tools.sub(this.config.getPath('ui.server.misc.conductor_report.log_contents'), { contents });
			this.logTransaction('critical', this.getActivityMessage('conductor.crash_log_found'), { details, server: this.hostID, hostname: this.hostID });
			fs.unlinkSync(crash_log_file);
		}
	}
	
	startLocalSatellite() {
		// configure and start local xysat if installed
		var sat_config_file = 'satellite/config.json';
		var sat_main_file = 'satellite/main.js';
		
		if (!fs.existsSync(sat_main_file)) {
			this.logError('multi', "Cannot launch local xySat: Missing main entrypoint: " + sat_main_file);
			return;
		}
		
		this.logMulti(2, "Starting local xySat process in background");
		
		// configure it to connect to current master with fixed ID and auth token
		var sat_config = Object.assign( {}, this.config.getPath('satellite.config') );
		sat_config.host = this.hostID; // this must be hostID and not localhost, so runner mode works
		sat_config.port = this.config.getPath('WebServer.port');
		sat_config.secure = false;
		sat_config.server_id = 'local';
		sat_config.auth_token = Tools.digestHex( sat_config.server_id + this.config.get('secret_key'), 'sha256' );
		sat_config.airgap = this.config.get('airgap');
		sat_config.managed_keys = ['auth_token', 'airgap'];
		fs.writeFileSync( sat_config_file, JSON.stringify(sat_config, null, "\t") + "\n" );
		
		// launch detached in background
		var child = null;
		try {
			child = cp.spawn( process.execPath, [sat_main_file], { 
				cwd: process.cwd(),
				detached: true,
				stdio: ['ignore', 'ignore', 'ignore']
			} );
			child.on('error', function(err) {
				self.logError('multi', "Failed to run local xysat: " + err);
			});
			child.unref();
		}
		catch (err) {
			this.logError('multi', "Failed to run local xysat: " + err);
		}
	}
	
	importRecoveryFile() {
		// import recovery data if present (activeJobs, etc.)
		// this is only called on startup, so it's okay to use "sync" I/O
		var self = this;
		var recovery_file = Path.join( this.config.get('log_dir'), "_recovery.json" );
		
		if (fs.existsSync(recovery_file)) try {
			var recovery_data = Tools.sjson.parse( fs.readFileSync(recovery_file, 'utf8') );
			Tools.mergeHashInto(this, recovery_data);
			fs.unlinkSync(recovery_file);
		} 
		catch(err) {
			this.logError('multi', "Failed to load recovery file: " + recovery_file + ": " + err);
		}
	}
	
	prepActiveJobs() {
		// if we inherited running jobs from recovery file, or a previous master, prep them now
		var self = this;
		var jobs = Object.values(this.activeJobs);
		if (!jobs.length) return;
		
		this.logMulti(3, `Preparing to resume management of ${jobs.length} active jobs`);
		
		jobs.forEach( function(job) {
			self.logMulti(4, `Resuming management of job: ${job.id} (${job.state})`);
			self.appendMetaLog(job, self.getJobMetaMessage('management_resuming', { host: self.hostID }));
			
			if (!self.jobDetails[job.id]) self.jobDetails[job.id] = {}; // sanity
			
			// cancel any actions that got cut off in the middle
			(job.actions || []).forEach( function(action) {
				if (action.active) delete action.active;
			} );
			
			// set starting jobs to 'ready', so they get re-started on the next tick
			if (job.state == 'starting') {
				self.logJob(6, `Changing job state from starting to ready: ${job.id}`);
				job.state = 'ready';
				
				// undo rate increment, if applicable
				var queue_id = self.getJobQueueID(job);
				if (self.jobRateLimits[queue_id] && self.jobRateLimits[queue_id].count) self.jobRateLimits[queue_id].count--;
				
				return;
			}
			
			// jobs in complete (e.g. running actions) need to be re-completed
			if (job.state == 'complete') {
				self.logJob(6, `Re-finishing job: ${job.id}`);
				self.finishJob(job);
				return;
			}
			
			// give recovered remote jobs a fresh timeout window to reconnect and report status
			// (finishing jobs may still be uploading logs / files before their final update)
			if ((job.state == 'active') || (job.state == 'finishing')) {
				job.updated = Tools.timeNow();
			}
			
			// disable remote flag, in case job is dead
			// (next job update from xysat will re-enable this)
			job.remote = false;
		} );
	}
	
	prepPlugins() {
		// create temp script files for all action and scheduler plugins
		// this is only called on startup and when plugins are updated, so it's okay to use "sync" I/O
		var self = this;
		var plugin_dir = Path.join( this.config.get('temp_dir'), 'plugins' );
		var filenames = {};
		
		// pre-scan dir, so we can compare (if any plugins were deleted)
		Tools.glob.sync( Path.join( plugin_dir, '*.bin' ) ).forEach( function(file) {
			filenames[ Path.basename(file) ] = true;
		} );
		
		this.plugins.forEach( function(plugin) {
			if (!plugin.type.match(/^(action|scheduler)$/)) return;
			if (plugin.script) {
				var script_file = Path.join( plugin_dir, plugin.id + '.bin' );
				fs.writeFileSync( script_file, plugin.script + "\n" );
				delete filenames[ Path.basename(script_file) ];
			}
		} );
		
		// delete any leftover files (deleted plugins)
		for (var filename in filenames) {
			var file = Path.join( plugin_dir, filename );
			try { fs.unlinkSync(file); } catch (e) {;}
		}
	}
	
	setupNetworkTransactions() {
		// persist transactions across peers in case of master failure
		var self = this;
		if (!this.storage.config.get('network_transactions')) return;
		
		this.storage.on('commitStart', function(trans) {
			// load transaction rollback log and broadcast to all peers
			fs.readFile( trans.log, 'utf8', function(err, contents) {
				if (err) {
					// this should never happen
					self.logError('storage', "Failed to load transaction log: " + trans.log + ": " + err);
					return;
				}
				
				// send rollback log to all existing peers
				self.peers.forEach( function(peer) {
					peer.socket.send('masterCommitStart', { log: trans.log, contents: contents });
				});
			} ); // fs.readFile
		}); // commitStart
		
		this.storage.on('commitEnd', function(trans) {
			// instruct all peers to delete the transaction log
			self.peers.forEach( function(peer) {
				peer.socket.send('masterCommitEnd', { log: trans.log });
			});
		});
	}
	
	doMasterCommitStart(socket, data) {
		// as peer, received commit start from master (network transactions)
		// save rollback log locally
		var self = this;
		var file = Path.join( this.transDir, "logs", Path.basename(data.log) );
		
		fs.writeFile( file, data.contents, function(err) {
			if (err) self.logError('fs', "Failed to write local commit rollback log: " + file + ": " + err);
			else self.logMulti(9, "(Network Commit Start) Wrote local commit rollback log: " + file);
		});
	}
	
	doMasterCommitEnd(socket, data) {
		// as peer, received commit end from master (network transactions)
		// delete rollback log
		var self = this;
		var file = Path.join( this.transDir, "logs", Path.basename(data.log) );
		
		fs.unlink(file, function(err) {
			if (err) self.logError('fs', "Failed to delete local commit rollback log: " + file + ": " + err);
			else self.logMulti(9, "(Network Commit End) Deleted local commit rollback log: " + file);
		});
	}
	
	addNewPeer(host) {
		// add new server as peer
		var self = this;
		this.logMulti(3, "Adding new peer server: " + host);
		
		this.masterData.masters.push( host );
		this.saveMasterData();
		
		// send updated masterData to all existing peers (new one will get it on connect)
		this.peers.forEach( function(peer) {
			peer.socket.send('masterData', self.masterData);
		});
		
		// send it to all regular servers too (i.e. xyops-satellite)
		this.doServerBroadcastAll('masterData', this.masterData);
		
		// users too
		this.broadcastPeerUpdate();
		
		var peer = {
			id: host,
			socket: null,
			auth: false,
			jobStates: {}
		};
		
		this.peers.push( peer );
		this.setupPeer( peer );
	}
	
	removePeer(host) {
		// remove peer from network
		var self = this;
		var peer = Tools.findObject( this.peers, { id: host } );
		
		this.logMulti(3, "Removing peer server: " + host);
		
		this.masterData.masters.splice( this.masterData.masters.indexOf(host), 1 );
		this.saveMasterData();
		
		// delay socket disconnect while shutdown command is in transit
		// FUTURE: Figure out a cleaner way to do this without an ugly timer
		if (peer.socket) setTimeout( function() {
			peer.socket.disconnect(true);
		}, 1000 );
		
		Tools.deleteObject( this.peers, { id: host } );
		
		// send updated masterData to all existing peers (new one will get it on connect)
		this.peers.forEach( function(peer) {
			peer.socket.send('masterData', self.masterData);
		});
		
		// send it to all regular servers too (i.e. xyops-satellite)
		this.doServerBroadcastAll('masterData', this.masterData);
		
		// users too
		this.broadcastPeerUpdate();
	}
	
	setupPeer(peer) {
		// connect peer socket
		var self = this;
		
		peer.socket = new PeerSocket( Tools.mergeHashes( this.config.get('multi'), {
			ping_timeout_sec: this.config.get('ping_timeout_sec'),
			logger: self.logger,
			host: peer.id,
			port: this.web.config.get( this.multiSecure ? 'https_port' : 'port' )
		}));
		
		peer.socket.on('connected', function() {
			// send hello, peers
			var token = self.getPeerAuthToken( self.hostID );
			
			peer.socket.send('master', {
				host: self.hostID,
				auth: token,
				masterData: self.masterData,
				configOverrides: self.server.configOverrides || null,
				extMeta: self.extMeta
			});
		});
		
		peer.socket.on('disconnected', function() {
			// log disconnection, but not if shutting down
			if (self.shut) return;
			self.logTransaction('peer_disconnect', self.getActivityMessage('conductor.peer_disconnected', { host: peer.id }), { host: peer.id });
			self.broadcastPeerUpdate();
			peer.auth = false;
			peer.jobStates = {}; // free up mem
		});
		
		peer.socket.on('message', function(cmd, data) {
			// received message from peer
			switch (cmd) {
				case 'standby':
					peer.auth = true;
					for (var key in data) { peer[key] = data[key]; }
					
					// setup job delta sync system
					peer.jobStates = {};
					
					self.logTransaction('peer_add', self.getActivityMessage('conductor.peer_added', { host: peer.id }), { host: peer.id });
					self.broadcastPeerUpdate();
				break;
				
				case 'update':
					if (peer.auth) {
						for (var key in data) { peer[key] = data[key]; }
					}
				break;
				
				case 'notice':
				case 'error':
				case 'warning':
				case 'critical':
					// allow peer to log to main activity log
					if (peer.auth && (typeof(data) == 'object')) {
						data.server = peer.id;
						data.hostname = peer.id;
						self.logActivity(cmd, data);
					}
				break;
			} // switch cmd
		});
	}
	
	getMasterPeerData() {
		// get JSON-friendly snapshot of all master/peer servers, for UI
		var data = {};
		
		// add ourselves as master
		data[ this.hostID ] = {
			id: this.hostID,
			online: true,
			master: true,
			date: this.server.started,
			version: this.server.__version,
			ping: 0,
			stats: this.getBasicServerStats()
		};
		
		// add all peers
		this.peers.forEach( function(peer) {
			data[ peer.id ] = {
				id: peer.id,
				date: peer.date,
				online: peer.socket ? peer.socket.connected : false,
				ping: peer.socket ? peer.socket.lastPingMs : 0,
				version: peer.version,
				stats: peer.socket ? peer.stats : {} // mem, load
			};
		});
		
		return data;
	}
	
	broadcastPeerUpdate() {
		// notify all users via ws
		this.doUserBroadcastAll('update', { masters: this.getMasterPeerData() });
	}
	
	receiveNewMaster(socket, data) {
		// a server wants to be our new master
		// data: { host, auth, masterData }
		// An old stream token could otherwise authenticate a chosen V1 host.
		if ((this.config.getPath('multi.auth_version') != 2) && String(data.host).startsWith('stream')) {
			this.logTransaction('warning', this.getActivityMessage('conductor.host_id_reserved', { host: String(data.host) }));
			return;
		}
		
		var token = this.getPeerAuthToken( data.host );
		if (data.auth != token) {
			var same_length = (String(data.auth).length == String(token).length);
			var mismatch = same_length ? 'secret keys' : 'auth versions';
			this.logError('multi', "Conductor authentication failure (mismatched " + mismatch + "): " + data.host);
			var key = same_length ? 'conductor.auth_keys_mismatch' : 'conductor.auth_versions_mismatch';
			this.logTransaction('warning', this.getActivityMessage(key, { host: String(data.host) }));
			return;
		}
		
		// check for duplicate masters here
		if (this.master) {
			var err_msg = "FATAL: Duplicate master servers in same cluster (" + data.host + " and " + this.hostID + "), shutting down immediately!";
			this.logMulti(1, err_msg);
			this.logError('multi', err_msg);
			this.logTransaction('critical', this.getActivityMessage('conductor.duplicate_primary', { peer: String(data.host), host: String(this.hostID) }));
			this.server.shutdown();
			return;
		}
		
		this.logMulti(1, "We are now a backup server under master: " + data.host);
		this.masterHost = data.host;
		
		// save masterData
		this.masterData = data.masterData;
		this.saveMasterData();
		
		// updateConfigOverrides if given
		if (data.configOverrides) this.updateConfigOverrides(data.configOverrides);
		
		// tag socket as master
		socket.auth = true;
		socket.master = true;
		socket.type = 'master';
		this.masterSocket = socket;
		
		// update extensions if given
		if (data.extMeta) this.updateExtensions(data.extMeta);
		
		// clear out jobs (we'll get a full set of new ones on the next tick)
		this.activeJobs = {};
		this.jobDetails = {};
		
		// cancel election, if one was pending
		if (this.electionTimer) {
			clearTimeout( this.electionTimer );
			this.electionTimer = null;
		}
		
		// send back standby command
		socket.send('standby', {
			version: this.server.__version,
			debug: this.server.debug,
			foreground: this.server.foreground,
			date: this.server.started,
			stats: this.getBasicServerStats()
		});
		
		// create storage transactions directories
		if (this.storage.config.get('network_transactions')) {
			// create temp trans dirs
			this.transDir = 'transactions';
			if (this.storage.config.get('trans_dir')) this.transDir = this.storage.config.get('trans_dir');
			else if (this.storage.engine.baseDir) this.transDir = Path.join( this.storage.engine.baseDir, "_transactions" );
			
			try {
				mkdirp.sync( Path.join(this.transDir, "logs") );
				mkdirp.sync( Path.join(this.transDir, "data") );
			}
			catch (err) {
				var msg = "Transaction directory could not be created: " + this.transDir + "/*: " + err;
				this.logError('storage', msg);
			}
			
			// delete all local storage rollback logs
			rimraf.sync( Path.join(this.transDir, "logs", "*") );
		}
		
		// delete recovery file (will be out of date if it exists here)
		// okay to use sync fs calls as this is a one-time deal
		var recovery_file = Path.join( this.config.get('log_dir'), "_recovery.json" );
		if (fs.existsSync(recovery_file)) {
			try { fs.unlinkSync(recovery_file); } 
			catch(err) { this.logError('multi', "Failed to delete recovery file: " + recovery_file + ": " + err); }
		}
		
		// check special log files, and notify master if found
		var bkgnd_log_file = Path.join( this.config.get('log_dir'), 'background.log' );
		if (fs.existsSync(bkgnd_log_file)) {
			var contents = fs.readFileSync(bkgnd_log_file, 'utf8').trim();
			var details = Tools.sub(this.config.getPath('ui.server.misc.conductor_report.log_contents'), { contents });
			socket.send('notice', { description: this.getActivityMessage('conductor.background_complete_on_backup', { host: this.hostID }), details });
			fs.unlinkSync(bkgnd_log_file);
		}
		
		var crash_log_file = Path.join( this.config.get('log_dir'), 'crash.log' );
		if (fs.existsSync(crash_log_file)) {
			var contents = fs.readFileSync(crash_log_file, 'utf8').trim();
			var details = Tools.sub(this.config.getPath('ui.server.misc.conductor_report.log_contents'), { contents });
			socket.send('critical', { description: this.getActivityMessage('conductor.crash_log_found_on_backup', { host: this.hostID }), details });
			fs.unlinkSync(crash_log_file);
		}
	}
	
	getBasicServerStats() {
		// return basic mem/cpu info for standby servers
		return {
			started: this.server.started,
			mem: process.memoryUsage.rss(),
			load: (os.loadavg())[0],
			xyops: this.server.__version,
			node: process.versions.node,
			foreground: this.server.foreground,
			os: {
				uptime: os.uptime(),
				arch: os.arch(),
				type: os.type(),
				platform: os.platform(),
				release: os.release(),
				kernel: os.version(),
				hostname: os.hostname(),
				freemem: os.freemem(),
				totalmem: os.totalmem(),
				loadavg: os.loadavg(),
				cpus: os.cpus().length
			}
		};
	}
	
	multiBackupStatsUpdate() {
		// called every minute
		if (this.master || !this.masterHost || !this.masterSocket) return;
		
		// update our stats over in master land
		this.masterSocket.send('update', {
			stats: this.getBasicServerStats()
		});
	}
	
	saveMasterData(callback) {
		// save masterData to local disk
		var self = this;
		this.logMulti(5, "Saving master data to disk: " + this.masterListFile, this.masterData);
		
		fs.writeFile( this.masterListFile, JSON.stringify(this.masterData, null, "\t") + "\n", function(err) {
			if (err) self.logError('multi', "Failed to write master data: " + self.masterListFile + ": " + err);
			if (callback) callback();
		} );
	}
	
	receiveMasterData(socket, data) {
		// receive update to masterData from our master
		this.logMulti(9, "Received update to masterData", data);
		this.masterData = data;
		this.saveMasterData();
	}
	
	receiveMasterUpdate(socket, data) {
		// receive generic data update, hold in memory (i.e. activeJobs)
		if (data.activeJobs) {
			// merge sparse job updates
			for (var job_id in data.activeJobs) {
				var job = data.activeJobs[job_id];
				if (job) {
					var is_job_update = (job_id in this.activeJobs);
					this.activeJobs[job_id] = job;
					this.jobDetails[job_id] = data.jobDetails[job_id] || {};
					if (this.debugLevel(9)) {
						if (is_job_update) this.logMulti(9, "Received job update: " + job.id + ": " + job.state);
						else this.logMulti(9, "Received new job: " + job.id + ": " + job.state, { count: Tools.numKeys(this.activeJobs) });
					}
				}
				else {
					// job was removed (completed or queue flushed)
					delete this.activeJobs[job_id];
					delete this.jobDetails[job_id];
					if (this.debugLevel(9)) {
						this.logMulti(9, "Received job removal: " + job_id, { count: Tools.numKeys(this.activeJobs) });
					}
				}
			}
			delete data.activeJobs;
			delete data.jobDetails;
		} // activeJobs
		
		// merge in rest of data
		for (var key in data) {
			this[key] = data[key];
		}
	}
	
	lostMaster(socket) {
		// we lost connection to the master, schedule an election
		var multi = this.config.get('multi');
		
		this.logMulti(2, "Lost connection to master server: " + this.masterHost);
		
		socket.auth = false;
		socket.master = false;
		this.masterSocket = null;
		this.masterHost = '';
		
		if (this.shut) return;
		
		this.logMulti(3, "An election will be held in " + multi.master_timeout_sec + " seconds");
		this.electionTimer = setTimeout( this.electMaster.bind(this), multi.master_timeout_sec * 1000 );
	}
	
	masterSync() {
		// sync all active data with peers
		var self = this;
		if (!this.master) return;
		
		this.peers.forEach( function(peer) {
			if (!peer.socket || !peer.auth) return;
			
			// only send jobs we need to, to reduce bandwidth
			var jobUpdates = {};
			var detailUpdates = {};
			
			for (var job_id in self.activeJobs) {
				var job = self.activeJobs[job_id];
				if ((job.state !== peer.jobStates[job_id]) || (job.state == 'active')) {
					// state change or active
					jobUpdates[job_id] = job;
					detailUpdates[job_id] = self.jobDetails[job_id] || {};
					peer.jobStates[job_id] = job.state;
				}
			}
			for (var job_id in peer.jobStates) {
				if (!(job_id in self.activeJobs)) {
					// job was completed or queue flushed
					jobUpdates[job_id] = false;
					detailUpdates[job_id] = false;
					delete peer.jobStates[job_id];
				}
			}
			
			peer.socket.send('masterUpdate', { 
				activeJobs: jobUpdates, // sparse, merged on receiving end
				jobDetails: detailUpdates, // sparse, merged on receiving end
				activeAlerts: self.activeAlerts,
				warmAlerts: self.warmAlerts,
				jobRateLimits: self.jobRateLimits,
				terminals: self.terminals
			});
		});
	}
	
	masterTick() {
		// called every second, maintain master peers
		var self = this;
		if (!this.master) return;
		
		this.masterSync();
		
		this.peers.forEach( function(peer) {
			if (peer.socket) peer.socket.tick();
		});
	}
	
	checkPeerRelinquish() {
		// called every minute on the :30
		// routinely check if any connected, aged peers outrank us
		var self = this;
		var orig_list = this.config.getPath('multi.preferred_conductors');
		var min_age = this.config.getPath('multi.relinquish_min_age') || 60;
		
		if (!orig_list || !orig_list.length) return; // feature not configured
		if (Tools.firstKey(this.internalJobs)) return; // do not interrupt internal jobs
		if (this.shut) return; // sanity
		
		// if we are on the preferred list, reduce to only those above us in rank
		// otherwise, assume the full list outranks us
		var superiors = [...orig_list];
		var self_idx = superiors.indexOf( this.hostID );
		if (self_idx > -1) superiors.splice(self_idx);
		if (!superiors.length) return; // we are the top rank
		
		var outranked_by = [];
		var now = Tools.timeNow();
		
		this.peers.forEach( function(peer) {
			// see if peer outranks us, and is eligible for relinquish (connected and of age)
			if (superiors.includes(peer.id) && peer.socket && peer.socket.connected && peer.socket.lastConnect && ((now - peer.socket.lastConnect) >= min_age)) {
				outranked_by.push( peer.id );
			}
		});
		
		if (outranked_by.length) {
			// optionally skip if jobs are running
			if (this.config.getPath('multi.relinquish_wait_jobs') && Tools.firstKey(this.activeJobs)) {
				this.logMulti(1, "We are outranked by preferred aged peers: " + outranked_by.join(', ') + " -- however there are active jobs running, so will recheck later.", {
					outranked_by: outranked_by,
					jobs: Object.keys(this.activeJobs)
				});
				return;
			}
			
			this.logTransaction('notice', this.getActivityMessage('conductor.relinquished', { peers: outranked_by.join(', ') }), {
				hostname: this.hostID
			});
			this.masterSync();
			
			// add a short delay to ensure masterSync fires off
			setTimeout( function() { 
				if (self.shut) return; // sanity
				self.doMasterCommand(null, { commands: [ self.server.foreground ? 'stop' : 'restart' ] });
			}, 500 );
		}
	}
	
	getPeerAuthToken(host) {
		// compute token for given peer host
		return (this.config.getPath('multi.auth_version') == 2) ? 
			Tools.digestBase64( host + this.config.get('secret_key') + 'master', 'sha512' ) :
			Tools.digestHex( host + this.config.get('secret_key'), 'sha256' );
	}
	
	multiShutdown() {
		// shut down peer connections
		var self = this;
		
		if (this.electionTimer) {
			clearTimeout( this.electionTimer );
			delete this.electionTimer;
		}
		
		if (this.peers) {
			this.peers.forEach( function(peer) {
				if (peer.socket) peer.socket.disconnect(true);
			});
		}
		
		// save running jobs and other essentials for smooth recovery
		if (this.master) {
			var recovery_file = Path.join( this.config.get('log_dir'), "_recovery.json" );
			var recovery_data = {};
			['activeJobs', 'jobDetails', 'activeAlerts', 'warmAlerts', 'transferTokens', 'serverCache', 'jobRateLimits', 'terminals'].forEach( function(key) { recovery_data[key] = self[key]; } );
			fs.writeFileSync( recovery_file, JSON.stringify(recovery_data) + "\n" );
		}
	}
	
}; // class Multi

module.exports = Multi;

// Wrapper around WebSocket client for master peers

class PeerSocket extends EventEmitter {
	
	protocol = 'ws:';
	host = '';
	port = 0;
	ping_timeout_sec = 5;
	connect_timeout_sec = 3;
	
	logger = null;
	ws = null;
	connected = false;
	auth = false;
	lastPing = 0;
	lastPingMs = 0;
	reconnectDelay = 1000;
	
	constructor(args) {
		// class constructor
		// args: { protocol, host, logger }
		super();
		for (var key in args) { this[key] = args[key]; }
		if (this.host && this.port) this.connect();
	}
	
	connect() {
		// here we go...
		var self = this;
		var url = this.protocol + '//' + this.host + ':' + this.port + '/';
		
		if (this.forceDisconnect) {
			// final disconnect was forced, stop here
			return;
		}
		
		// make sure old socket is disconnected
		this.disconnect();
		
		this.logDebug(5, "Connecting to: " + url, { host: this.host, port: this.port });
		
		// custom socket abstraction layer
		this.connected = false;
		this.disconnected = true; // disconnected until we successfully connect
		
		this.connectTimer = setTimeout( function() {
			self.logError('comm', "Socket connect timeout (" + self.connect_timeout_sec + " sec)");
			self.disconnect();
		}, this.connect_timeout_sec * 1000 );
		
		this.ws = new WebSocket( url, this.socket_opts || {} );
		
		this.ws.on('error', function(err) {
			// socket error
			self.logError('comm', "Socket Error: " + (err.message || err));
		});
		
		this.ws.on('open', function(event) {
			// socket connected
			if (self.connectTimer) {
				clearTimeout( self.connectTimer );
				delete self.connectTimer;
			}
			
			self.connected = true;
			self.disconnected = false;
			self.lastConnect = Tools.timeNow();
			self.lastPing = Tools.timeNow();
			self.lastPingMs = 0;
			
			self.logDebug(3, "Peer socket connected successfully");
			self.emit('connected');
			
			// reset reconnectDelay
			self.reconnectDelay = 1000;
		});
		
		this.ws.on('message', function(data) {
			// got message from server, parse JSON and handle
			self.logDebug(10, "Got message from peer: " + data);
			var json = null;
			try { json = Tools.sjson.parse( data ); }
			catch (err) {
				self.logError('comm', "Failed to parse JSON: " + err);
				return;
			}
			
			// Validate the envelope before reading echo data or notifying listeners.
			if (!json || (typeof(json) != 'object') || Array.isArray(json) ||
				(typeof(json.cmd) != 'string') || !json.cmd ||
				!json.data || (typeof(json.data) != 'object') || Array.isArray(json.data)) {
				self.logError('comm', "Invalid peer socket message format");
				return;
			}
			
			try {
				if (json.cmd == 'echo') {
					self.lastPing = Tools.timeNow();
					self.lastPingMs = json.data.last_ping_ms || 0;
					self.send('echoback', json.data);
				}
				else {
					self.emit('message', json.cmd, json.data);
				}
			}
			catch (err) {
				// EventEmitter listeners run synchronously, so contain their errors too.
				// Keep the payload out of this error log, as it may contain secrets.
				self.logError('comm', "Failed to handle peer socket message: " + err);
			}
		});
		
		this.ws.on('close', function(event) {
			// socket has closed
			self.ws = null;
			self.lastPingMs = 0;
			self.lastConnect = 0;
			
			if (self.connected) {
				// socket was actually connected (as opposed to a connect retry attempt)
				self.logDebug(3, "Socket closed");
				self.connected = false;
				self.disconnected = true;
				self.emit('disconnected');
			}
			
			if (self.connectTimer) {
				clearTimeout( self.connectTimer );
				delete self.connectTimer;
			}
			if (self.forceDisconnect) {
				// deliberate disconnect, stop here
				return;
			}
			
			self.reconnectTimer = setTimeout( function() { 
				delete self.reconnectTimer;
				self.connect(); 
			}, self.reconnectDelay );
			
			// exponential backoff
			if (self.reconnectDelay < 32000) self.reconnectDelay *= 2;
		});
	}
	
	send(cmd, data) {
		// send command and data
		var self = this;
		this.logDebug(10, "Sending socket message: " + cmd);
		
		if (!this.connected || (this.ws.readyState !== WebSocket.OPEN)) {
			this.logError('socket', "Peer socket not connected, message not sent", { cmd });
			return false;
		}
		
		try {
			this.ws.send(
				JSON.stringify({ cmd: cmd, data: data }),
				function(err) {
					// Handle asynchronous write failures and closing-state errors.
					if (err) {
						self.logError('socket', "Failed to send peer socket message: " + cmd + ": " + err);
					}
				}
			);
		}
		catch (err) {
			// Handle synchronous errors from JSON serialization or ws.send().
			this.logError('socket', "Failed to send peer socket message: " + cmd + ": " + err);
			return false;
		}
		
		return true;
	}
	
	tick() {
		// check lastPing
		if (this.connected && (Tools.timeNow() - this.lastPing >= this.ping_timeout_sec)) {
			// forcibly terminate connection as per:
			// https://github.com/websockets/ws#how-to-detect-and-close-broken-connections
			this.logError('comm', "Socket Ping Timeout (" + this.ping_timeout_sec + " sec)", { host: this.host, port: this.port });
			this.ws.terminate();
			delete this.ws;
		}
	}
	
	disconnect(force) {
		// close socket, maybe forever
		if (force) this.forceDisconnect = true;
		
		if (force && this.reconnectTimer) {
			clearTimeout( this.reconnectTimer );
			delete this.reconnectTimer;
		}
		
		if (this.ws) {
			this.logDebug(5, "Closing socket", { host: this.host, port: this.port });
			this.ws.close();
			delete this.ws;
		}
	}
	
	logError(code, msg, data) {
		// proxy to system logger with correct component
		if (this.logger) {
			this.logger.set( 'component', 'PeerSocket' );
			this.logger.error( code, msg, data );
		}
	}
	
	logDebug(level, msg, data) {
		// proxy to system logger with correct component
		if (this.logger) {
			this.logger.set( 'component', 'PeerSocket' );
			this.logger.debug( level, msg, data );
		}
	}
	
}; // class PeerSocket
