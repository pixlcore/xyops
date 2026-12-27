// xyOps Terminal Management Layer
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const Path = require('path');
const os = require("os");
const cp = require('child_process');
const async = require("async");
const Tools = require("pixl-tools");

class TermSystem {
	
	logTerm(level, msg, data) {
		// log debug msg with pseudo-component
		if (this.debugLevel(level)) {
			this.logger.print({ component: 'Terminal', category: 'debug', code: level, msg: msg, data: data });
		}
	}
	
	termMaint() {
		// close detached stale terminals
		var now = Tools.timeNow(true);
		var max_stale_sec = this.config.get('max_term_stale_sec') || 300;
		
		Object.values(this.terminals).forEach( term => {
			// skip connected and fresh terms
			if (term.connected) return;
			if (now - term.lastActivity < max_stale_sec) return;
			
			var server = this.servers[term.server];
			if (!server) return;
			
			var server_sock = this.sockets[ server.socket_id ];
			if (!server_sock) return;
			
			this.logTerm(5, "Stale detached terminal: Sending termClose request to server", term);
			
			server_sock.send('termClose', { id: term.id });
			term.closed = now;
		} );
	}
	
	// Client Socket API:
	
	getClientTerminalInfo(socket, data) {
		// get existing terminal, handle client error responses
		// user and server must match too
		var self = this;
		var term = this.terminals[data.id];
		
		var termError = function(key, args) {
			var msg = self.getErrorMessage(key, args);
			self.logError('terminal', msg);
			var text = Tools.sub(self.config.getPath('ui.server.misc.terminal_error_line'), { error: msg });
			socket.send( 'ext_msg', { id: 'int-term', data: { cmd: 'termWrite', data: "\r\n\r\n" + text + "\r\n" } } );
			return {};
		};
		
		if (!data.id) return termError('terminal.id_required');
		if (!term) return termError('terminal.id_not_found', { id: String(data.id) });
		if (term.username != socket.username) return termError('terminal.access_denied');
		
		// verify server is online too
		var server = this.servers[term.server];
		if (!server) return termError('terminal.server_not_found', { id: String(term.server) });
		
		var server_sock = this.sockets[ server.socket_id ];
		if (!server_sock) {
			// should never happen, mostly a sanity check
			return termError('terminal.server_socket_missing');
		}
		
		return { term, server, server_sock };
	}
	
	termClientStart(socket, data) {
		// start new terminal, or reconnect existing
		var self = this;
		var now = Tools.timeNow(true);
		
		var termError = function(key, args) {
			var msg = self.getErrorMessage(key, args);
			self.logError('terminal', msg);
			var text = Tools.sub(self.config.getPath('ui.server.misc.terminal_error_line'), { error: msg });
			socket.send( 'ext_msg', { id: 'int-term', data: { cmd: 'termWrite', data: "\r\n\r\n" + text + "\r\n" } } );
			return false;
		};
		
		if (!socket.admin) return termError('terminal.access_denied');
		
		if (data.id) {
			// rejoin existing terminal (replace old socket)
			var { term } = this.getClientTerminalInfo(socket, data);
			if (!term) return;
			if (term.server != data.server) return termError('terminal.server_mismatch');
			
			this.logTerm(5, "Reconnecting client socket to terminal", { id: term.id, old: term.client, new: socket.id });
			term.client = socket.id;
			term.connected = true;
			term.lastActivity = now;
		}
		else {
			// start new terminal
			var server = this.servers[data.server];
			if (!server) return termError('terminal.server_not_found', { id: String(data.server) });
			if (!server.info?.features?.terminal) return termError('terminal.server_unsupported', { server: String(server.title || server.hostname) });
			
			var server_sock = this.sockets[ server.socket_id ];
			if (!server_sock) {
				// should never happen, mostly a sanity check
				return termError('terminal.server_socket_missing');
			}
			
			var term = {
				id: Tools.generateShortID('t'),
				username: socket.username,
				server: data.server,
				client: socket.id,
				started: now,
				lastActivity: now,
				connected: true,
				pid: 0
			};
			this.terminals[term.id] = term;
			this.logTerm(5, "Starting new terminal", term);
			
			this.loadUser( socket.username, function(err, user) {
				if (err) {
					// should never happen
					return termError('terminal.user_load_failed', { username: String(socket.username) });
				}
				
				// tell client the new terminal id and pass server and user objects
				var redacted_user = self.redactUser( user );
				socket.send( 'ext_msg', { id: 'int-term', data: { cmd: 'termStart', id: term.id, server: server, user: redacted_user } } );
			});
			
			// tell server to open terminal on its end
			server_sock.send('termOpen', { id: term.id, opts: data.opts || {} });
			
			// Log new terminals only, using the original WebSocket upgrade request.
			var ips = this.web.getAllClientIPs(socket.request);
			var args = {
				request: socket.request,
				ip: this.web.getPublicIP(ips),
				ips: ips,
				user: { username: socket.username }
			};
			var params = {
				terminal: term,
				server: term.server,
				hostname: server.hostname,
				server_title: server.title || server.hostname,
				server_ip: server.ip,
				server_socket: server.socket_id,
				useragent: socket.request.headers['user-agent'] || '',
				keywords: [ term.id, term.server, socket.id, server.hostname, server.title || '' ]
			};
			this.logActivity('term_start', this.getClientInfo(args, params));
		}
	}
	
	termClientResize(socket, data) {
		// client terminal has resized
		var { term, server, server_sock } = this.getClientTerminalInfo(socket, data);
		if (!term) return;
		
		this.logTerm(6, "Terminal has resized", data);
		term.lastActivity = Tools.timeNow(true);
		
		server_sock.send('termResize', { id: term.id, cols: data.cols, rows: data.rows });
	}
	
	termClientWrite(socket, data) {
		// send user data to terminal
		var { term, server, server_sock } = this.getClientTerminalInfo(socket, data);
		if (!term) return;
		
		term.lastActivity = Tools.timeNow(true);
		server_sock.send('termWrite', { id: term.id, data: data.data });
	}
	
	termClientFiles(socket, data) {
		// client has files for server
		var { term, server, server_sock } = this.getClientTerminalInfo(socket, data);
		if (!term) return;
		
		this.logTerm(6, "Terminal files were uploaded", data);
		term.lastActivity = Tools.timeNow(true);
		
		server_sock.send('termFiles', { id: term.id, files: data.files, cwd: data.cwd, uid: data.uid, gid: data.gid });
	}
	
	termClientClose(id) {
		// client websocket has disconnected, mark last activity
		var term = this.terminals[id];
		if (!term) {
			this.logError('terminal', "Terminal not found to close: " + id);
			return;
		}
		
		term.connected = false;
		term.lastActivity = Tools.timeNow(true);
	}
	
	// Server Socket API:
	
	getServerTerminalInfo(socket, data) {
		// get existing terminal and client socket
		var self = this;
		var term = this.terminals[data.id];
		
		var termError = function(msg) {
			self.logError('terminal', msg);
			return {};
		};
		
		if (!data.id) return termError('Terminal ID not specified.');
		if (!term) return termError('Terminal not found: ' + data.id);
		if (term.server !== socket.server.id) return termError('Terminal Server ID mismatch: ' + term.server + ' != ' + socket.server.id);
		
		var client_id = term.client;
		var client_sock = this.sockets[client_id] || null;
		
		return { term, client_sock };
	}
	
	termServerOpen(socket, data) {
		// server terminal pty has opened
		var { term, client_sock } = this.getServerTerminalInfo(socket, data);
		if (!term) return;
		
		term.pid = data.pid;
		
		this.logTerm(5, "Server terminal has opened", data);
	}
	
	termServerWrite(socket, data) {
		// new data from server, send to client
		var { term, client_sock } = this.getServerTerminalInfo(socket, data);
		if (!term || !client_sock) return;
		
		client_sock.send( 'ext_msg', { id: 'int-term', data: { cmd: 'termWrite', data: data.data } } );
	}
	
	termServerStats(socket, data) {
		// new stats from server, send to client
		var { term, client_sock } = this.getServerTerminalInfo(socket, data);
		if (!term || !client_sock) return;
		
		client_sock.send( 'ext_msg', { id: 'int-term', data: { cmd: 'termStats', data: data.data } } );
	}
	
	termServerNotify(socket, data) {
		// display custom notification in terminal window
		var { term, client_sock } = this.getServerTerminalInfo(socket, data);
		if (!term || !client_sock) return;
		
		client_sock.send( 'notify', data );
	}
	
	termServerClose(socket, data) {
		// server has closed remotely, inform client and delete ref
		var { term, client_sock } = this.getServerTerminalInfo(socket, data);
		if (!term) return;
		
		this.logTerm(5, "Server terminal has closed", data);
		
		if (client_sock) {
			client_sock.send( 'ext_msg', { id: 'int-term', data: { cmd: 'termClose', id: term.id } } );
		}
		
		delete this.terminals[term.id];
	}
	
	api_term_file(args, callback) {
		// called from xysat's xysend, send to live connected terminal client for immediate download
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// xysend sends one file or packs multiple paths into a single archive.
		var files = Object.values(args.files || {});
		if (files.length != 1) return this.doError('terminal', 'terminal.upload_file_required', null, callback);
		if (!this.validateFiles(args, callback)) return;
		
		if (!this.requireParams(params, {
			tid: ['string', /^[a-z0-9_]+$/],
			sid: ['string', /^[a-z0-9_]+$/],
			auth: ['string', /^[a-f0-9]{64}$/]
		}, callback)) return;
		
		var server_token = Tools.digestHex( params.sid + this.config.get('secret_key'), 'sha256' );
		var term_token = Tools.digestHex( params.tid + server_token, 'sha256' );
		if (params.auth !== term_token) return this.doError('access', 'authentication_failed', null, callback);
		
		var term = this.terminals[params.tid];
		if (!term) return this.doError('terminal', 'terminal.not_found', null, callback);
		if (!term.connected) return this.doError('terminal', 'terminal.client_disconnected', null, callback);
		if (term.server !== params.sid) return this.doError('terminal', 'terminal.server_id_mismatch', null, callback);
		
		var file = files[0];
		var exp_epoch = Tools.timeNow(true); // expire right away (next nightly maint)
		
		// process single file upload
		var temp_file = file.path;
		var filename = Path.basename(file.name).replace(/[^\w\-\.]+/g, '_');
		var storage_key = 'files/' + term.id + '/' + Tools.generateUniqueBase64(32) + '/' + filename;
		var url = '/' + storage_key + '?download=' + encodeURIComponent(file.name);
		
		this.logTerm(5, "Uploading temp file: " + storage_key, { id: term.id } );
		
		this.storage.putStream( storage_key, fs.createReadStream(temp_file), function(err) {
			if (err) return self.doError('terminal', 'terminal.upload_read_failed', { error: String(err) }, callback);
			
			// set expiration date for file (fires off background task)
			self.storage.expire( storage_key, exp_epoch );
			
			// notify connected client
			if (!term.connected) return self.doError('terminal', 'terminal.client_disconnected', null, callback);
			var client_id = term.client;
			var client_sock = self.sockets[client_id] || null;
			
			if (client_sock) {
				client_sock.send( 'ext_msg', { id: 'int-term', data: { cmd: 'termFile', id: term.id, url, file } } );
			}
			
			// end request
			callback({ code: 0 });
		} ); // putStream
	}
	
}; // class TermSystem

module.exports = TermSystem;
