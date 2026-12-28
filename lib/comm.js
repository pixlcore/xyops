// xyOps Server Communication Layer
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const cp = require('child_process');
const assert = require("assert");
const async = require("async");
const WebSocket = require('ws');
const Tools = require("pixl-tools");

class Communication {
	
	sockets = null;
	
	logComm(level, msg, data) {
		// log debug msg with pseudo-component
		if (this.debugLevel(level)) {
			this.logger.set( 'component', 'Comm' );
			this.logger.print({ category: 'debug', code: level, msg: msg, data: data });
		}
	}
	
	startSocketListener() {
		// start listening for websocket connections
		var self = this;
		this.numSocketClients = 0;
		this.sockets = {};
		
		// start ws server for each pixl-server-web listener
		this.wsses = this.web.listeners.map( function(listener) {
			var wss = new WebSocket.Server({ server: listener });
			wss.on('connection', self.handleNewSocket.bind(self));
			wss.on('error', function(err) {
				self.logError('ws', "WebSocket Server Error: " + err);
			});
			return wss;
		} );
		
		// update socket stats every minute
		this.server.on('minute', function() {
			self.updateSocketStats();
		} );
	}
	
	handleNewSocket(web_socket, req) {
		// handle new incoming socket connection from ws
		var self = this;
		var ip = req.socket.remoteAddress || 'Unknown';
		
		// custom socket abstraction layer
		var socket = {
			ws: web_socket,
			request: req,
			auth: false,
			disconnected: false,
			id: Tools.generateShortID( 'ws' ),
			ip: ip,
			timeStart: Tools.timeNow(),
			metadata: {
				echo_time: Tools.timeNow(),
				last_ping: Tools.timeNow()
			},
			
			send: function(cmd, data) {
				self.logComm(10, "Sending socket message: " + cmd);
				
				if (this.ws.readyState !== WebSocket.OPEN) {
					self.logError('socket', "Socket not connected, message not sent", { cmd });
					return false;
				}
				
				try {
					this.ws.send(
						JSON.stringify({ cmd: cmd, data: data }),
						function(err) {
							// Handle asynchronous write failures and closing-state errors.
							if (err) {
								self.logError('socket', "Failed to send socket message: " + cmd + ": " + err);
							}
						}
					);
				}
				catch (err) {
					// Handle synchronous errors from JSON serialization or ws.send().
					self.logError('socket', "Failed to send socket message: " + cmd + ": " + err);
					return false;
				}
				
				return true;
			},
			
			close: function() {
				this.ws.close( 1000, "Force" );
			}
		};
		
		this.numSocketClients++;
		this.sockets[ socket.id ] = socket;
		this.logComm(5, "New WebSocket client connected: " + socket.id + " (IP: " + ip + ")", { current: this.numSocketClients });
		
		web_socket.on('message', function(message) {
			// receive message from socket
			var json = null;
			try { json = Tools.sjson.parse(message); }
			catch(err) {
				self.logComm(3, "Socket error: Failed to parse JSON: " + err, message);
				return;
			}
			try { self.handleSocketMessage(socket, json); }
			catch (err) {
				// Contain synchronous handler errors from malformed command fields.
				// Do not log the payload, as it may contain authentication tokens.
				self.logError('socket', "Failed to handle socket message: " + socket.id + ": " + err);
			}
		});
		
		web_socket.on('error', function(err) {
			// web socket error
			self.logError('socket', "Client socket error: " + socket.id + ": " + err);
		} );
		
		web_socket.on('close', function() {
			// client disconnected
			if (!self.shut) {
				// if server socket, remove server from active list (will remain in DB)
				if (socket.auth && socket.server) self.removeServer(socket.server);
				
				// handle masterSocket disconnect here too
				if (socket.auth && socket.master) self.lostMaster(socket);
				
				// inform terminal if applicable
				var term = Tools.findObject( Object.values(self.terminals), { client: socket.id } );
				if (term) self.termClientClose(term.id);
			}
			
			socket.disconnected = true;
			self.numSocketClients--;
			delete self.sockets[ socket.id ];
			
			self.logComm(5, "WebSocket client disconnected: " + socket.id + " (IP: " + ip + ")", { 
				type: socket.type || 'n/a', 
				auth: socket.auth || false, 
				current: self.numSocketClients 
			});
			
			// if user disconnected, refresh nav data in all clients on next tick
			if (socket.auth && (socket.type == 'user')) self.navChanged = true;
		} );
	}
	
	handleSocketMessage(socket, json) {
		// receive JSON message from socket
		var self = this;
		
		// Every command uses an object envelope and object data.  Reject malformed
		// frames before logging the command or entering any authentication handler.
		if (!json || (typeof(json) != 'object') || Array.isArray(json) ||
			(typeof(json.cmd) != 'string') || !json.cmd ||
			!json.data || (typeof(json.data) != 'object') || Array.isArray(json.data)) {
			this.logComm(3, "Socket error: Invalid message format: " + socket.id);
			return;
		}
		
		this.logComm(10, "Got message from socket: " + socket.id + ": " + json.cmd);
		
		var cmd = json.cmd;
		var data = json.data;
		
		switch(cmd) {
			case 'hello':
				// Authenticated sockets and browser clients cannot become satellites.
				if (socket.auth || socket.user) return;
				
				// Server is saying hello before authenticating with its per-server token.
				// (possibly assign server a permanent ID here too)
				if (!this.master && this.masterHost) {
					// tell server to reconnect to new master
					socket.send( 'redirect', { host: this.masterHost } );
					return;
				}
				if (!this.master && !this.masterHost) {
					// tell server to retry later (not ready)
					socket.send( 'retry', {} );
					return;
				}
				
				if (!this.validateServer(data)) {
					socket.send( 'auth_failure', { description: data.err || this.getErrorMessage('server.validation_failure_unknown') } );
					return;
				}
				
				socket.server = data;
				socket.server.ip = socket.ip;
				socket.server.socket_id = socket.id;
				socket.server.pending = true;
				
				if (!data.id) {
					// brand new server, assign it a unique ID
					socket.server.id = Tools.generateShortID('s');
					this.logComm(9, "Assigning new server a unique ID: " + socket.server.hostname + " (" + socket.ip + "): " + socket.server.id);
				}
				socket.send('hello', {
					id: socket.server.id
				});
			break;
			
			case 'join':
				// server trying to join the network
				// Require a preceding hello, and consume it after successful authentication.
				if (!socket.server || !socket.server.pending) {
					// should never happen
					this.logComm(9, "Server trying to join without saying hello first: " + socket.id);
					return;
				}
				
				// Only accept the per-server auth token issued in the satellite config.
				var correct_token = Tools.digestHex( socket.server.id + this.config.get('secret_key'), 'sha256' );
				
				if (data.token != correct_token) {
					// nope -- log masked troubleshooting data at debug level 9 only
					this.logComm(9, "Server sent us an invalid auth token: " + socket.server.id, {
						id: socket.server.id,
						hostname: socket.server.hostname,
						ip: socket.ip,
						id_token: correct_token.substring(0, 4) + '****',
						received_token: (''+data.token).substring(0, 4) + '****'
					});
					this.logTransaction('warning', this.getActivityMessage('server_auth_failure_token', {
						hostname: String(socket.server.hostname),
						ip: String(socket.ip)
					}));
					socket.send( 'auth_failure', { description: this.getErrorMessage('server.auth_token_invalid') } );
					return;
				}
				
				delete socket.server.pending; // hello can only be used for one successful join
				
				// de-auth and close any stale sockets for server (reconnect race condition)
				Object.values(this.sockets).forEach( function(sock) {
					if (sock.id == socket.id) return; // skip current socket
					if (sock.auth && sock.server && (sock.server.id == socket.server.id)) {
						self.logComm(5, "Closing existing socket for server: " + sock.id, { server: sock.server.id, hostname: sock.server.hostname });
						// The de-authorized socket will skip server cleanup when it closes.
						self.markServerJobsDisconnected(sock.server);
						delete sock.server;
						delete sock.auth;
						sock.close();
					}
				} );
				
				// join the network
				this.addServer(socket.server, function() {
					// make sure server has vital data
					socket.send('joined', {
						config: Tools.mergeHashes( { airgap: self.config.get('airgap') }, self.config.getPath('satellite.config') ),
						masterData: self.masterData,
						groups: socket.server.groups, // in case it was auto-assigned by hostname
						plugins: Tools.findObjects( self.plugins, { type: 'event' } ),
						commands: self.getCommandsWithSecrets(),
						numServers: Tools.numKeys(self.servers),
						features: {
							// tell server which features we support (xyops v1.0.15+)
							api_finish_job: true,
							disable_self: true
						}
					});
					
					socket.auth = true;
					socket.type = 'server';
				}); // addServer
				
				// socket is auth'ed
				this.logComm(6, "Server socket has authenticated successfully: " + socket.id);
			break;
			
			case 'authenticate':
				// A socket that started a satellite handshake cannot become a browser.
				if (socket.server) return;
				
				// Reserve the browser role before the asynchronous session lookup.
				// This flag alone grants no access; socket.auth still requires login.
				socket.user = true;
				
				// user (human) is trying to authenticate
				this.logComm(9, "Incoming socket auth request from client");
				
				// handle case when we are not master, send back retry command
				if (!this.master) {
					// tell server to retry later (not ready or not master)
					socket.send( 'retry', { masterHost: this.masterHost || '' } );
					return;
				}
				
				// create fake args object for loadSession
				var args = { cookies: {}, request: { method: 'GET', headers: {} }, params: {} };
				
				// pull session_id out of original ws request cookies
				if (socket.request.headers.cookie && socket.request.headers.cookie.match(/\bsession_id\=([0-9a-f]{64})\b/)) {
					args.cookies.session_id = RegExp.$1;
				}
				else {
					socket.send( 'auth_failure', { description: this.getErrorMessage('session.cookie_missing') } );
					return;
				}
				
				this.loadSession( args, function(err, session, user) {
					if (err) {
						// login error
						socket.send( 'auth_failure', { description: '' + err } );
						return;
					}
					
					// make sure csrf token matches session
					if (self.usermgr.config.get('use_csrf') && session.csrf_token && !data.csrf_token) {
						// auth message does not contain a csrf_token, so this is a legacy upgrade
						// send false login message here, so old client JS code forces a refresh
						socket.send( 'login', { 
							forceRefresh: true,
							version: self.server.__version,
							extChecksum: self.getExtensionChecksum()
						} );
						return;
					}
					if (self.usermgr.config.get('use_csrf') && session.csrf_token && (session.csrf_token != data.csrf_token)) {
						// send deliberately vague error message here
						socket.send( 'auth_failure', { description: self.getErrorMessage('session.expired_or_invalid') } );
						return;
					}
					
					// login successful!
					socket.auth = true;
					socket.type = 'user';
					socket.user = true;
					socket.username = user.username;
					socket.session_id = session.id;
					
					// we need to know which sockets are for admins
					var computed = self.getComputedUser(user);
					socket.admin = !!(computed.privileges.admin);
					socket.computed = computed;
					
					self.logComm(6, "User socket has authenticated successfully: " + socket.id, { username: user.username });
					socket.send( 'login', { 
						version: self.server.__version,
						extChecksum: self.getExtensionChecksum()
					} );
					
					// update essential client data if this is a reconnect
					if (data.attempt && (data.attempt > 1)) {
						self.logComm(6, `Socket reconnected (${data.attempt}), sending full client data update`);
						socket.send( 'update', {
							activeJobs: self.getUserLimitedActiveJobs(computed),
							internalJobs: self.getInternalJobs(),
							numQueuedJobs: self.countQueuedJobs(),
							socketNav: self.getSocketNavData(),
							activeAlerts: self.getUserLimitedActiveAlerts(computed),
							serverCache: self.getUserLimitedCachedServers(computed),
							servers: self.getUserLimitedActiveServers(computed),
							groups: self.getUserLimitedGroups(computed),
							monitors: self.monitors,
							alerts: self.alerts,
							categories: self.getUserLimitedCategories(computed),
							channels: self.channels,
							web_hooks: self.web_hooks,
							buckets: self.buckets,
							secrets: self.secrets, // just metadata, no actual secrets in here
							events: self.getUserLimitedEvents(computed),
							plugins: self.plugins,
							tags: self.tags,
							roles: self.roles,
							
							state: self.state,
							stats: self.stats,
							masters: self.getMasterPeerData()
						} );
					}
				} ); // loadSession
			break;
			
			case 'echoback':
				// response from echo
				if (data.id == socket.metadata.echo_id) {
					var now = Tools.timeNow();
					var ping_ms = Math.floor( (now - socket.metadata.echo_time) * 1000 );
					socket.metadata.ping_ms = ping_ms;
					socket.metadata.last_ping = now;
					this.logComm(10, "Socket Ping: " + ping_ms + " ms", {
						id: socket.id, ip: socket.ip, type: socket.type
					});
				}
				else socket.metadata.ping_ms = 0;
			break;
			
			case 'master':
				// a server wants to be our master -- do we let it?
				this.receiveNewMaster(socket, data);
			break;
			
			case 'masterData':
				// received updated masterData, save to disk
				if (socket.master) this.receiveMasterData(socket, data);
			break;
			
			case 'masterUpdate':
				// received generic data update, hold in memory (e.g. activeJobs)
				if (socket.master) this.receiveMasterUpdate(socket, data);
			break;
			
			case 'masterCommand':
				// received command from master
				if (socket.master) this.doMasterCommand(socket, data);
			break;
			
			case 'masterCommitStart':
				// received commit start from master (network transactions)
				if (socket.master) this.doMasterCommitStart(socket, data);
			break;
			
			case 'masterCommitEnd':
				// received commit end from master (network transactions)
				if (socket.master) this.doMasterCommitEnd(socket, data);
			break;
			
			case 'configOverrides':
				// received updated configOverrides from master (encrypted)
				if (socket.master) {
					var overrides = null;
					try {
						overrides = this.decryptSecret( data, this.config.get('secret_key') );
					}
					catch (err) {
						return self.logError('secret', "Failed to decrypt configOverrides: " + err);
					}
					
					// update config using decrypted version
					this.updateConfigOverrides(overrides);
				}
			break;
			
			case 'extUpdate':
				// received updated extension package.json from master
				if (socket.master) this.updateExtensions(data);
			break;
			
			case 'jobs':
				// receive job updates from satellite
				if (socket.auth && (socket.type == 'server') && socket.server?.id) {
					this.updateJobData(data, { server: socket.server.id });
				}
			break;
			
			case 'job_log':
				// append user-generated content to job log
				if (socket.auth && (socket.type == 'server') && socket.server?.id) {
					var job = this.activeJobs[ data.id ];
					if (job && (job.server === socket.server.id) && (job.state != 'complete')) this.appendJobLog(job, data.text);
				}
			break;
			
			case 'job_meta':
				// append to job meta log
				if (socket.auth && (socket.type == 'server') && socket.server?.id) {
					var job = this.activeJobs[ data.id ];
					if (job && (job.server === socket.server.id)) this.appendMetaLog(job, data.text, { server: socket.server.id });
				}
			break;
			
			case 'user_nav':
				// user (human) is navigating to different UI page
				if (socket.auth && (socket.type == 'user')) {
					if (!socket.loc || (socket.loc.loc != data.loc)) {
						this.logComm(9, "User " + socket.username + " is now on page: " + data.loc, { id: socket.id });
						socket.loc = { loc: data.loc, id: data.loc.replace(/\?.*$/, ''), query: Tools.parseQueryString(data.loc) };
						this.navChanged = true;
					}
				}
			break;
			
			case 'search_job_files':
				// initiate job search inside files
				if (socket.auth && (socket.type == 'user')) {
					this.ws_search_job_files({ socket, params: data });
				}
			break;
			
			case 'ext_msg':
				// send custom message to extension
				if (socket.auth && (socket.type == 'user')) {
					this.sendExtMessage(socket, data);
				}
			break;
			
			case 'monitor':
				// monitoring data from worker server
				if (socket.auth && (socket.type == 'server')) this.handleMonitoringData(socket, data);
			break;
			
			case 'quickmon':
				// quick monitors from satellite
				if (socket.auth && (socket.type == 'server')) this.handleQuickMonData(socket, data);
			break;
			
			case 'monitorPluginTestResult':
				// remote monitor plugin test has completed
				if (socket.auth && (socket.type == 'server')) this.handleMonitorPluginTestResult(socket, data);
			break;
			
			case 'disable':
				// allow server to disable itself, for graceful shutdown
				if (socket.auth && (socket.type == 'server') && this.servers[socket.server.id]) {
					this.logComm(5, "Server is disabling itself: " + socket.server.id );
					var server = this.servers[socket.server.id];
					server.enabled = false;
					this.doUserBroadcastAllServers();
				}
			break;
			
			case 'notice':
			case 'error':
			case 'warning':
			case 'critical':
				// allow satellite to log to main activity log
				if (socket.auth && (socket.type == 'server') && (typeof(data) == 'object')) {
					data.server = socket.server.id;
					data.hostname = socket.server.hostname;
					data.ip = socket.server.ip;
					this.logActivity(cmd, data);
				}
			break;
			
			case 'termClientStart':
				if (socket.auth && (socket.type == 'user')) {
					this.termClientStart(socket, data);
				}
			break;
			
			case 'termClientResize':
				if (socket.auth && (socket.type == 'user') && socket.admin) {
					this.termClientResize(socket, data);
				}
			break;
			
			case 'termClientWrite':
				if (socket.auth && (socket.type == 'user') && socket.admin) {
					this.termClientWrite(socket, data);
				}
			break;
			
			case 'termClientFiles':
				if (socket.auth && (socket.type == 'user') && socket.admin) {
					this.termClientFiles(socket, data);
				}
			break;
			
			case 'termOpen':
				// xysat telling us a terminal has opened
				if (socket.auth && (socket.type == 'server')) {
					this.termServerOpen(socket, data);
				}
			break;
			
			case 'termData':
				// xysat telling us a terminal has new data
				if (socket.auth && (socket.type == 'server')) {
					this.termServerWrite(socket, data);
				}
			break;
			
			case 'termStats':
				// xysat telling us a terminal's updated stats
				if (socket.auth && (socket.type == 'server')) {
					this.termServerStats(socket, data);
				}
			break;
			
			case 'termNotify':
				// xysat wants to show a notification on a terminal window
				if (socket.auth && (socket.type == 'server')) {
					this.termServerNotify(socket, data);
				}
			break;
			
			case 'termClose':
				// xysat telling us a terminal has closed
				if (socket.auth && (socket.type == 'server')) {
					this.termServerClose(socket, data);
				}
			break;
			
			// other commands here
			
		} // switch cmd
	}
	
	handleMonitorPluginTestResult(socket, data) {
		// try to regain request context
		this.logComm(9, "Received monitor plugin test result", data);
		
		var args = this.web.requests[ data.request_id ];
		if (!args) {
			this.logError('comm', "Failed to locate request context for request ID: " + data.request.id);
			return;
		}
		if (!args._xy_finish) {
			this.logError('comm', "Request context has no _xy_finish property: " + data.request.id);
			return;
		}
		
		args._xy_finish(data);
	}
	
	compLoc(sock_loc, crit_loc) {
		// compare location and query string using criteria object
		if (sock_loc.id != crit_loc.id) return false;
		
		var num_crit = Tools.numKeys(crit_loc.query);
		var num_matched = 0;
		
		for (var key in crit_loc.query) {
			if (sock_loc.query[key] == crit_loc.query[key]) num_matched++;
		}
		
		return (num_matched == num_crit);
	}
	
	doPageBroadcast(loc, cmd, data) {
		// send command only to auth'ed users currently nav'ed to specific page
		if (this.shut) return;
		if (typeof(loc) == 'string') loc = { loc: loc, id: loc.replace(/\?.*$/, ''), query: Tools.parseQueryString(loc) };
		
		var payload = {
			page_cmd: cmd,
			page_data: data
		};
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user && socket.loc && this.compLoc(socket.loc, loc)) {
				payload.loc = socket.loc.loc;
				socket.send( 'page_update', payload );
			}
		}
	}
	
	doPageRestrictedBroadcast(loc, cmd, data, criteria) {
		// only broadcast to user sockets with appropriate limits
		// criteria can be any object with category and/or targets and/or groups (e.g. event, job, server, alert, etc.)
		if (this.shut) return;
		if (typeof(loc) == 'string') loc = { loc: loc, id: loc.replace(/\?.*$/, ''), query: Tools.parseQueryString(loc) };
		
		var payload = {
			page_cmd: cmd,
			page_data: data
		};
		
		Object.values(this.sockets).forEach( socket => {
			if (!socket.auth || !socket.user || !socket.loc || !this.compLoc(socket.loc, loc)) return;
			
			var cuser = socket.computed;
			
			if ('category' in criteria) {
				if (cuser.categories.length && (!criteria.category || !cuser.categories.includes(criteria.category))) return;
			}
			
			// Group limits are a legacy event feature, so workflows are only
			// restricted by their top-level category for read broadcasts.
			if ((criteria.type != 'workflow') && (('targets' in criteria) || ('groups' in criteria))) {
				var groups = criteria.targets || criteria.groups || [];
				if (cuser.groups.length && (!groups.length || !Tools.includesAny(cuser.groups, groups))) return;
			}
			
			if (criteria.privilege && !cuser.privileges[criteria.privilege] && !cuser.privileges.admin) return;
			
			payload.loc = socket.loc.loc;
			socket.send( 'page_update', payload );
		} );
	}
	
	doUserBroadcastAll(cmd, data) {
		// send command to all authenticated users
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user) socket.send( cmd, data );
		}
	}
	
	doAdminBroadcastAll(cmd, data) {
		// send command to all admin user
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user && socket.admin) socket.send( cmd, data );
		}
	}
	
	doUserBroadcastCompat(user, cmd, data) {
		// send command to all authenticated and compatible users
		if (this.shut) return;
		
		// The target is the user described by this broadcast.
		// Each receiving socket belongs to a viewer who may or may not see that target.
		var target = this.getComputedUser(user);
		
		var sockets = Object.values(this.sockets).filter( socket => {
			if (!socket.auth || !socket.user || !socket.computed) return false;
			var viewer = socket.computed;
			
			// Admin viewers can see everyone, and admin targets are visible to everyone.
			if (viewer.privileges.admin || target.privileges.admin) return true;
			
			// special viewer privilege for unrestricted full user view
			if (viewer.privileges.see_all_users) return true;
			
			// Empty lists mean the viewer is unrestricted and can see everyone.
			if (!viewer.categories.length && !viewer.groups.length) return true;
			
			// If the viewer has category restrictions, the target must include ALL
			// of those categories.  The target may also include additional categories.
			if (viewer.categories.length && !Tools.includesAll(target.categories, viewer.categories)) return false;
			
			// Apply the same rule to groups.  When the viewer has both kinds of
			// restrictions, both checks must pass for the target to be visible.
			if (viewer.groups.length && !Tools.includesAll(target.groups, viewer.groups)) return false;
			
			return true;
		} );
		
		sockets.forEach( socket => {
			socket.send( cmd, data );
		} );
	}
	
	doUserBroadcast(username, cmd, data) {
		// send command to ONE authenticated user (maybe multiple sessions tho)
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user && (socket.username == username)) socket.send( cmd, data );
		}
	}
	
	doServerBroadcastAll(cmd, data) {
		// send command to all authenticated servers
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.server) socket.send( cmd, data );
		}
	}
	
	doServerBroadcast(server_id, cmd, data) {
		// send command to specific server by id
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.server && (socket.server.id == server_id)) {
				socket.send( cmd, data );
				break;
			}
		}
	}
	
	doUserBroadcastAllEvents() {
		// broadcast all events to all users, with user limits applied
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user && socket.computed) {
				socket.send( 'update', {
					events: this.getUserLimitedEvents(socket.computed)
				} );
			}
		}
	}
	
	doUserBroadcastAllCategories() {
		// broadcast all categories to all users, with user limits applied
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user && socket.computed) {
				socket.send( 'update', {
					categories: this.getUserLimitedCategories(socket.computed)
				} );
			}
		}
	}
	
	doUserBroadcastAllGroups(inc_servers) {
		// broadcast all groups to all users, with user limits applied
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user && socket.computed) {
				var data = {
					groups: this.getUserLimitedGroups(socket.computed)
				};
				if (inc_servers) {
					data.servers = this.getUserLimitedActiveServers(socket.computed)
				}
				socket.send( 'update', data );
			}
		}
	}
	
	doUserBroadcastAllServers(inc_cached) {
		// broadcast all servers to all users, with user limits applied
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user && socket.computed) {
				var data = {
					servers: this.getUserLimitedActiveServers(socket.computed)
				};
				if (inc_cached) {
					data['serverCache'] = this.getUserLimitedCachedServers(socket.computed);
				}
				socket.send( 'update', data );
			}
		}
	}
	
	doUserBroadcastAllActiveAlerts() {
		// broadcast all servers to all users, with user limits applied
		if (this.shut) return;
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && socket.user && socket.computed) {
				socket.send( 'update', {
					activeAlerts: this.getUserLimitedActiveAlerts(socket.computed)
				} );
			}
		}
	}
	
	sendSocketPings() {
		// send a ping to every open socket every N seconds
		// also check for socket death
		if (this.shut) return;
		var now = Tools.timeNow();
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			
			// check for ping death
			// (socket may die without telling us)
			if (!socket.disconnected && socket.metadata.echo_id && (now - socket.metadata.last_ping >= this.config.get('ping_timeout_sec'))) {
				this.logComm(5, "Socket ping death: " + socket.id + " (" + socket.ip + ")", {
					type: socket.type || 'n/a', 
					auth: socket.auth || false,
				});
				socket.ws.terminate();
			}
			else if (!socket.disconnected && !socket.auth && (now - socket.timeStart >= 30)) {
				// close old sockets that haven't auth'ed in first 30s
				this.logComm(5, "Closing no-auth stale socket: " + socket.id, { ip: socket.ip });
				socket.ws.terminate();
			}
			else if (now - socket.metadata.echo_time >= this.config.get('ping_freq_sec')) {
				// ping and measure round-trip time (RTT)
				socket.metadata.echo_time = Tools.timeNow();
				socket.metadata.echo_id = Tools.generateShortID('e');
				socket.send('echo', { 
					id: socket.metadata.echo_id,
					last_ping_ms: socket.metadata.ping_ms || 0
				} );
			}
		} // foreach socket
	}
	
	updateSocketStats() {
		// update bytes in/out for all sockets
		// called every minute
		if (this.shut) return;
		var now = Tools.timeNow();
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth) {
				var cur_bytes_in = socket.request.connection.bytesRead || 0;
				var cur_bytes_out = socket.request.connection.bytesWritten || 0;
				
				var delta_bytes_in = cur_bytes_in - socket.metadata.last_bytes_in;
				var delta_bytes_out = cur_bytes_out - socket.metadata.last_bytes_out;
				
				// update global stats
				/*if (!this.stats.bytes_in) this.stats.bytes_in = 0;
				this.stats.bytes_in += delta_bytes_in;
				
				if (!this.stats.bytes_out) this.stats.bytes_out = 0;
				this.stats.bytes_out += delta_bytes_out;*/
				
				// update for next minute
				socket.metadata.last_bytes_in = cur_bytes_in;
				socket.metadata.last_bytes_out = cur_bytes_out;
			}
		}
	}
	
	getSocketNavData() {
		// get serializable structure containing all socket nav data
		var data = {};
		
		for (var id in this.sockets) {
			var socket = this.sockets[id];
			if (socket.auth && (socket.type == 'user') && socket.username && socket.loc) {
				data[ socket.id ] = { username: socket.username, loc: socket.loc };
			}
		}
		
		return data;
	}
	
	stopSocketListener(callback) {
		// shut down websocket servers
		var self = this;
		
		async.each( this.wsses,
			function(wss, callback) {
				wss.close( callback );
			},
			callback
		); // async.each
	}
	
}; // class Communication

module.exports = Communication;
