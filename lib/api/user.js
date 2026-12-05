// xyOps API Layer - User
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const assert = require("assert");
const async = require('async');
const UserAgent = require('useragent-ng');
const Tools = require("pixl-tools");

class Users {
	
	api_get_user_activity(args, callback) {
		// get rows from user activity log (with pagination)
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		// GET and the Security Log page may send pagination values as strings.
		if (!this.validateOptionalParams(params, {
			offset: [/^(number|string)$/, /^\d+$/],
			limit: [/^(number|string)$/, /^\d+$/]
		}, callback)) return;
		
		var offset = Number(params.offset) || 0;
		var limit = Number(params.limit) || 50;
		if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(limit)) {
			return this.doError('api', "offset and limit must be safe integers.", callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			self.storage.listGet( 'security/' + self.usermgr.normalizeUsername(user.username), offset, limit, function(err, items, list) {
				if (err) {
					// no rows found, not an error for this API
					return callback({ code: 0, rows: [], list: { length: 0 } });
				}
				
				// parse user agents
				items.forEach( function(item) {
					if (!item.headers || !item.headers['user-agent']) return;
					var agent = UserAgent.parse( item.headers['user-agent'] );
					item.useragent = agent.toString(); // 'Chrome 15.0.874 / Mac OS X 10.8.1'
					item.useragent = item.useragent.replace(/Mac OS X [\d\.]+/, 'macOS');
					if (item.useragent.match(/\b(Other)\b/)) item.useragent = item.headers['user-agent'];
				});
				
				// success, return rows and list header
				callback({ code: 0, rows: items, list: list });
			} ); // got data
		} ); // loaded session
	}
	
	api_user_settings(args, callback) {
		// update user settings (non-critical only)
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// do not allow ANY params with bad keys
		for (var key in params) {
			if (key.match(Tools.MATCH_BAD_KEY)) return this.doError('api', "Invalid parameter: " + key + " (illegal key)", callback);
		}
		
		// The profile form includes a username, but settings always apply to the session user.
		delete params.username;
		delete params.password;
		delete params.new_password;
		delete params.old_password;
		delete params.salt;
		delete params.active;
		delete params.created;
		delete params.privileges;
		delete params.roles;
		delete params.remote;
		
		// category and group restrictions are administrator-controlled, just like
		// privileges and roles, and must never be changed through user settings
		delete params.categories;
		delete params.groups;
		
		delete params.force_password_reset;
		delete params.force_password_change;
		delete params.fl_date_code;
		delete params.fl_count;
		delete params.fp_date_code;
		delete params.fp_count;
		
		// Check the settings sent by the profile, preferences and preset editors.
		if (!this.validateOptionalParams(params, {
			full_name: 'string',
			email: 'string',
			icon: 'string',
			sync: 'boolean',
			language: 'string',
			region: ['string', /^(?:[a-z]{2}|\d{3})?$/i],
			timezone: 'string',
			num_format: 'string',
			hour_cycle: ['string', /^h(?:11|12|23|24)$/],
			contrast: ['string', /^(?:auto|low|normal|high)$/],
			motion: ['string', /^(?:auto|full|reduced)$/],
			color_acc: 'boolean',
			flat_acc: 'boolean',
			wide_tables: 'boolean',
			privacy_mode: 'boolean',
			effects: 'boolean',
			page_info: 'boolean',
			milliseconds: 'boolean',
			notifications: 'boolean',
			admin_hide_notify_sys: 'boolean',
			admin_hide_notify_user: 'boolean',
			admin_show_invisibles: 'boolean',
			volume: ['number', '0-10/any'],
			toast_loc: ['string', /^(?:top|bottom)_(?:left|inset|right)$/],
			toast_max_stacked: ['number', '1-50/1'],
			toast_max_unstacked: ['number', '1-50/1'],
			filters: 'object',
			sidebar: 'array',
			favorites: 'object',
			hot_keys: 'object',
			searches: 'array'
		}, callback)) return;
		
		// Check the values that Intl will consume in the browser. Empty strings use browser defaults.
		if (params.language || params.timezone || params.num_format) {
			try {
				new Intl.DateTimeFormat(params.language || undefined, {
					timeZone: params.timezone || undefined,
					numberingSystem: params.num_format || undefined
				});
			}
			catch (err) { return this.doError('api', "Invalid date format setting: " + err.message, callback); }
		}
		
		if (params.filters) {
			if (!this.validateOptionalParams(params.filters, {
				brightness: 'number',
				contrast: 'number',
				hue: 'number',
				saturation: 'number',
				sepia: 'number',
				grayscale: 'number'
			}, callback)) return;
			
			for (var key of ['brightness', 'contrast', 'hue', 'saturation', 'sepia', 'grayscale']) {
				if ((key in params.filters) && !Number.isFinite(params.filters[key])) {
					return this.doError('api', "Invalid numeric filter: " + key, callback);
				}
			}
		}
		if (params.favorites && !this.validateOptionalParams(params.favorites, { events: 'array' }, callback)) return;
		
		// These lists are used directly by the sidebar, favorites and shortcut editors.
		var string_lists = [params.sidebar || [], params.favorites?.events || [], ...Object.values(params.hot_keys || {})];
		if (string_lists.some( list => !Array.isArray(list) || list.some( item => (typeof(item) != 'string') || !/\S/.test(item) ) )) {
			return this.doError('api', "Sidebar sections, favorite event IDs and shortcut keys must be lists of strings.", callback);
		}
		for (var search of (params.searches || [])) {
			if (!Tools.isaHash(search)) return this.doError('api', "searches must contain only objects.", callback);
			
			if (!this.requireParams({ name: search.name, uri: search.uri }, {
				name: ['string', /\S/],
				uri: ['string', /\S/]
			}, callback)) return;
			
			if (!this.validateOptionalParams(search, {
				icon: ['string', /^[\w-]*$/],
				color: ['string', /^[\w-]*$/],
				count: 'boolean'
			}, callback)) return;
		}
		
		// sanitize user fields
		this.usermgr.sanitizeUser(params);
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (session.type == 'api') return self.doError('access', "A user session is required to update user settings.", callback);
			
			var path = 'users/' + self.usermgr.normalizeUsername(user.username);
			for (var key in params) {
				user[key] = params[key];
			}
			
			user.modified = Tools.timeNow(true);
			
			self.logAPI(6, "Updating user: " + user.username, params);
			
			self.storage.put( path, user, function(err) {
				if (err) return self.doError('user', "Failed to save settings for: " + user.username + ": " + err, callback);
				
				// JH 2024-10-05: Not calling logActivity for this because it's used for non-critical user updates like simple prefs
				// self.logActivity('user_update', self.getClientInfo(args, { 
				// 	user: Tools.copyHashRemoveKeys( user, { password: 1, salt: 1 } )
				// }));
				
				callback({ 
					code: 0, 
					user: Tools.copyHashRemoveKeys( user, { password: 1, salt: 1 } )
				});
				
				// send stub user update to all connected users
				var stub_user = { username: user.username, full_name: user.full_name, icon: user.icon, roles: user.roles };
				self.doUserBroadcastCompat( user, 'single', { list: 'users', item: stub_user } );
				
				// and send redeacted user update to user's own sockets
				var redacted_user = Tools.copyHashRemoveKeys( user, { password: 1, salt: 1 } );
				self.doUserBroadcast( user.username, 'self_update', { user: redacted_user }) ;
				
			}); // storage.put
		} ); // loaded session
	}
	
	api_logout_all(args, callback) {
		// logout all sessions associated with user (except current session)
		// do this in the background
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams({ password: params.password }, {
			password: ['string', /\S/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (session.type == 'api') return self.doError('access', "A user session is required to log out sessions.", callback);
			
			if (!self.usermgr.comparePasswords(params.password, user.password, user.salt)) {
				return self.doError('login', "Your password is incorrect.", callback);
			}
			
			callback({ code: 0 });
			
			// begin background processing
			self.storage.enqueue( function(task, callback) {
				self.logoutAllUserSessions(session, user, callback);
			});
			
			// log user activity
			var activity_args = self.getClientInfo(args, { 
				user: Tools.copyHashRemoveKeys( user, { password: 1, salt: 1 } ),
				description: "Logged out all user sessions by request"
			});
			self.logActivity('notice', activity_args);
			self.logUserActivity(user.username, 'warning', activity_args);
			
		}); // loadSession
	}
	
	logoutAllUserSessions(session, user, callback) {
		// logout all sessions associated with user (except current session)
		var self = this;
		var username = user.username;
		var current_session_id = session.id;
		var report = '';
		
		this.logAPI(5, "Logging out all user sessions for: " + username, { exclude: current_session_id });
		var stats = { sockets: 0, sessions: 0 };
		var job = this.startInternalJob({ title: "Logging out user sessions", username: user.username, type: 'user', stats });
		
		this.storage.listEach( 'security/' + this.usermgr.normalizeUsername(username), function(item, idx, callback) {
			// we only care about `user_login` actions
			if ((item.action != 'user_login') || !item.session_id) {
				return process.nextTick(callback);
			}
			if (item.session_id == current_session_id) {
				self.logAPI(9, "Skipping session delete, as it is the current one: " + item.session_id, { username } );
				return process.nextTick(callback);
			}
			
			// logout associated websockets if found
			// Note: we're not actually closing the sockets here, but we're sending a logout command, AND we're deauthorizing the sockets
			Tools.findObjects( Object.values(self.sockets), { type: 'user', session_id: item.session_id } ).forEach( function(socket) {
				self.logAPI(7, "Logging out connected user via websoket command: " + socket.id);
				socket.send( 'logout', {} );
				socket.auth = false;
				stats.sockets++;
			} );
			
			var session_key = 'sessions/' + item.session_id;
			self.storage.get( session_key, function(err, data) {
				// error is non-fatal, as session may have expired or been previously deleted
				if (err || !data) {
					return process.nextTick(callback);
				}
				
				self.storage.delete( session_key, function(err) {
					// error is non-fatal, as session may have expired or been previously deleted
					if (err) return process.nextTick(callback);
					
					if (report) report += "\n\n";
					report += [
						"Session ID: " + item.session_id,
						"IP Address: " + data.ip,
						"User Agent: " + UserAgent.parse( data.useragent ).toString(),
						"Created: " + (new Date(data.created * 1000)).toString(),
						"Last Used: " + (new Date(data.modified * 1000)).toString()
					].join("\n");
					
					self.logAPI(6, "Deleted user session by request: " + item.session_id, data);
					stats.sessions++;
					callback();
				}); // storage.delete
			}); // storage.get
		}, 
		function() {
			// all done, send report if we actually deleted anything
			self.logAPI(6, "Completed logout sweep across security/" + self.usermgr.normalizeUsername(username));
			
			if (report.length) {
				var args = {
					session: session, 
					user: user, 
					report: report,
					useragent: UserAgent.parse( session.useragent ).toString()
				};
				self.sendFancyMail( 'logout_all_sessions', args, function(err) {
					if (err) self.logError('email', "Failed to send session report e-mail: " + err, session);
				} ); // sendFancyMail
			}
			else {
				self.logAPI(6, "No sessions deleted for " + username + ", so skipping report e-mail");
			}
			
			job.finish();
			callback(); // queue
		} ); // listEach
	}
	
}; // class Users

module.exports = Users;
