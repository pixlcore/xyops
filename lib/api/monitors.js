// xyOps API Layer - Monitors
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const assert = require("assert");
const async = require('async');
const Tools = require("pixl-tools");
const jexl = require('jexl');

const MONITOR_DATA_TYPE = /^(integer|float|bytes|seconds|milliseconds)$/;

class Monitors {
	
	loadMonitorServer(server_id, callback) {
		// load a server record from memory or the database so monitor data
		// can be authorized before any host or timeline records are loaded
		var server = this.servers[server_id] || this.serverCache[server_id];
		if (server) return callback(null, server);
		this.unbase.get( 'servers', server_id, callback );
	}
	
	api_get_monitors(args, callback) {
		// get list of all monitors
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			// return items and list header
			callback({
				code: 0,
				rows: self.monitors,
				list: { length: self.monitors.length }
			});
			
		} ); // loaded session
	}
	
	api_get_monitor(args, callback) {
		// get single monitor for editing
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var monitor = Tools.findObject( self.monitors, { id: params.id } );
			if (!monitor) return self.doError('notfound', "Failed to locate monitor: " + params.id, callback);
			
			// success, return item
			callback({ code: 0, monitor: monitor });
			
		} ); // loaded session
	}
	
	api_create_monitor(args, callback) {
		// add new monitor
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// auto-generate unique ID if not specified
		if (!params.id) params.id = Tools.generateShortID('m');
		
		if (!this.requireValidMonitorData(params, true, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'create_monitors', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var grps = self.getComputedGroups(user);
			if (grps.length) return self.doError('alert', "Group-limited users may not manage monitors.", callback);
			
			params.username = user.username || user.id;
			params.created = params.modified = Tools.timeNow(true);
			params.revision = 1;
			
			// ids must be unique
			if (Tools.findObject(self.monitors, { id: params.id })) {
				return self.doError('monitor', "That Monitor ID already exists: " + params.id, callback);
			}
			
			// Compile the expression before saving the definition.
			try {
				var exp = jexl.compile( params.source );
			}
			catch (err) {
				return self.doError('monitor', "Failed to compile expression: " + params.id + ": " + err, callback);
			}
			
			// make sure regexp compiles for data_match (optional)
			if (params.data_match) {
				try { new RegExp(params.data_match); }
				catch(err) {
					return self.doError('monitor', "Failed to compile data match regular expression: " + params.id + ": " + err, callback);
				}
			}
			
			// deleting will produce a "hole" in the sort orders, so we have to find the max + 1
			params.sort_order = -1;
			self.monitors.forEach( function(mon_def) {
				if (mon_def.sort_order > params.sort_order) params.sort_order = mon_def.sort_order;
			});
			params.sort_order++;
			
			self.logAPI(6, "Creating new monitor: " + params.title, params);
			
			self.storage.listPush( 'global/monitors', params, function(err) {
				if (err) {
					return self.doError('monitor', "Failed to create monitor: " + err, callback);
				}
				
				self.logAPI(6, "Successfully created monitor: " + params.title, params);
				self.logTransaction('monitor_create', params.title, self.getClientInfo(args, { monitor: params, keywords: [ params.id ] }));
				
				// add to in-memory cache
				self.monitors.push( Tools.copyHash(params, true) );
				self.expressionCache[params.id] = exp;
				
				// send api response
				callback({ code: 0, monitor: params });
				
				// notify all users
				self.doUserBroadcastAll('update', { monitors: self.monitors });
				
			} ); // listPush
		} ); // loadSession
	}
	
	api_update_monitor(args, callback) {
		// update existing monitor
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireValidMonitorData(params, false, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_monitors', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var grps = self.getComputedGroups(user);
			if (grps.length) return self.doError('alert', "Group-limited users may not manage monitors.", callback);
			
			// Keep the active expression until the update succeeds.
			var exp = null;
			if (params.source) {
				try {
					exp = jexl.compile( params.source );
				}
				catch (err) {
					return self.doError('monitor', "Failed to compile expression: " + params.id + ": " + err, callback);
				}
			}
			
			// make sure regexp compiles for data_match (optional)
			if (params.data_match) {
				try { new RegExp(params.data_match); }
				catch(err) {
					return self.doError('monitor', "Failed to compile data match regular expression: " + params.id + ": " + err, callback);
				}
			}
			
			params.modified = Tools.timeNow(true);
			params.revision = "+1";
			
			self.logAPI(6, "Updating monitor: " + params.id, params);
			
			self.storage.listFindUpdate( 'global/monitors', { id: params.id }, params, function(err, monitor) {
				if (err) {
					return self.doError('monitor', "Failed to update monitor: " + err, callback);
				}
				
				self.logAPI(6, "Successfully updated monitor: " + monitor.title, params);
				self.logTransaction('monitor_update', monitor.title, self.getClientInfo(args, { monitor: monitor, keywords: [ params.id ] }));
				
				// update in-memory cache
				Tools.mergeHashInto( Tools.findObject( self.monitors, { id: params.id } ) || {}, monitor );
				if (exp) self.expressionCache[params.id] = exp;
				
				// send api response
				callback({ code: 0 });
				
				// notify all users
				self.doUserBroadcastAll('update', { monitors: self.monitors });
				
			} ); // listFindUpdate
		} ); // loadSession
	}
	
	api_test_monitor(args, callback) {
		// test monitor (before creating, or while editing)
		var self = this;
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// The test dialog can send a whole monitor. Validate the fields used in the test.
		var { server, source, data_type } = params;
		if (!this.requireParams({ server, source, data_type }, {
			server: ['string', /^\w+$/],
			source: ['string', /\S/],
			data_type: ['string', MONITOR_DATA_TYPE]
		}, callback)) return;
		
		if (!this.validateOptionalParams(params, { data_match: 'string' }, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_monitors', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var grps = self.getComputedGroups(user);
			if (grps.length) return self.doError('alert', "Group-limited users may not manage monitors.", callback);
			
			// Compile the preview expression for this request.
			var exp = null;
			try { exp = jexl.compile( params.source ); }
			catch (err) { return self.doError('monitor', "Failed to compile expression: " + err, callback); }
			
			// make sure regexp compiles for data_match (optional)
			if (params.data_match) {
				try { new RegExp(params.data_match); }
				catch(err) { return self.doError('monitor', "Failed to compile data match regular expression: " + err, callback); }
			}
			
			// load server host data
			var host_key = 'hosts/' + params.server + '/data';
			
			self.storage.get( host_key, function(err, data) {
				if (err) return self.doError('monitor', "Failed to load server data: " + err, callback);
				
				self.logAPI(7, "Testing monitor expression: " + params.source + " on server: " + params.server);
				
				var value = 0;
				try { value = exp.evalSync( data.data ); }
				catch (err) { value = undefined; }
				
				if (value === undefined) {
					return callback({ code: 0, fail: true });
				}
				
				// support custom data_match regexp to extract value out of string
				if (params.data_match) {
					var matches = ('' + value).match( params.data_match );
					if (matches && (matches.length >= 2)) {
						// data_match has a group capture, use first group
						value = matches[1];
					}
					else if (matches) {
						// just grab entire match (no group)
						value = matches[0];
					}
					else {
						return self.doError('monitor', "Custom data regular expression did not match: " + params.data_match, callback);
					}
				} // data_match
				
				switch (params.data_type) {
					case 'integer': 
					case 'bytes':
					case 'seconds':
					case 'milliseconds':
						value = parseInt(value) || 0; 
					break;
					
					default: 
						value = Tools.shortFloat( parseFloat(value) || 0, 5 ); 
					break;
				} // data_type
				
				self.logAPI(7, "Monitor test result: " + value);
				callback({ code: 0, value: value });
			}); // storage.get
		} ); // loadSession
	}
	
	api_delete_monitor(args, callback) {
		// delete existing monitor
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'delete_monitors', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var grps = self.getComputedGroups(user);
			if (grps.length) return self.doError('alert', "Group-limited users may not manage monitors.", callback);
			
			self.logAPI(6, "Deleting monitor: " + params.id, params);
			
			self.storage.listFindDelete( 'global/monitors', { id: params.id }, function(err, monitor) {
				if (err) {
					return self.doError('monitor', "Failed to delete monitor: " + err, callback);
				}
				
				// also cleanup exp cache
				delete self.expressionCache[params.id];
				
				self.logAPI(6, "Successfully deleted monitor: " + monitor.title, monitor);
				self.logTransaction('monitor_delete', monitor.title, self.getClientInfo(args, { monitor: monitor, keywords: [ params.id ] }));
				
				// remove from in-memory cache
				Tools.deleteObject( self.monitors, { id: params.id } );
				
				// send api response
				callback({ code: 0 });
				
				// notify all users
				self.doUserBroadcastAll('update', { monitors: self.monitors });
				
			} ); // listFindDelete
		} ); // loadSession
	}
	
	api_multi_update_monitor(args, callback) {
		// reorder multiple monitors in one call
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams({ items: params.items }, { items: 'array' }, callback)) return;
		if (!params.items.length) return this.doError('api', "items must contain at least one monitor update.", callback);
		
		// Validate the full batch before writing any sort positions.
		var update_map = Object.create(null);
		for (var idx = 0; idx < params.items.length; idx++) {
			var item = params.items[idx];
			if (!Tools.isaHash(item)) return this.doError('api', 'items[' + idx + '] must be an object.', callback);
			if (Object.keys(item).some( key => (key != 'id') && (key != 'sort_order') )) {
				return this.doError('api', 'items[' + idx + '] may contain only id and sort_order.', callback);
			}
			if (!this.requireParams(item, {
				id: ['string', /^[a-z0-9_]+$/],
				sort_order: 'number'
			}, callback)) return;
			if (!Number.isSafeInteger(item.sort_order) || (item.sort_order < 0)) {
				return this.doError('api', 'items[' + idx + '].sort_order must be a non-negative integer.', callback);
			}
			update_map[item.id] = item.sort_order;
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_monitors', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var grps = self.getComputedGroups(user);
			if (grps.length) return self.doError('alert', "Group-limited users may not manage monitors.", callback);
			
			self.logAPI(9, "Performing multi-monitor update", params);
			
			self.storage.listEachPageUpdate( 'global/monitors',
				function(items, callback) {
					// update page
					var num_updates = 0;
					
					for (var idx = 0, len = items.length; idx < len; idx++) {
						var item = items[idx];
						if (item.id && (item.id in update_map)) {
							item.sort_order = update_map[item.id];
							num_updates++;
						}
					}
					
					callback( null, !!num_updates );
				},
				function(err) {
					if (err) return callback(err);
					
					self.logAPI(6, "Successfully updated multiple monitors");
					self.logTransaction('monitor_multi_update', '', self.getClientInfo(args, { 
						updated: ['sort_order']
					}));
					
					callback({ code: 0 });
					
					// update cache in background
					self.storage.listGet( 'global/monitors', 0, 0, function(err, items) {
						if (err) {
							// this should never fail, as it should already be cached
							self.logError('storage', "Failed to cache monitors: " + err);
							return;
						}
						self.monitors = items;
						self.doUserBroadcastAll('update', { monitors: items });
					});
				}
			); // listEachPageUpdate
		}); // loadSession
	}
	
	api_get_quickmon_data(args, callback) {
		// get quickmon data for a server, group, or all
		// { server, group }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.validateOptionalParams(params, {
			server: ['string', /^\w*$/],
			group: ['string', /^\w*$/]
		}, callback)) return;
		
		if (params.server && Tools.MATCH_BAD_KEY.test(params.server)) {
			return this.doError('api', "Invalid parameter: server (reserved ID)", callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			var cuser = self.getComputedUser(user);
			
			args.user = user;
			args.session = session;
			
			self.logAPI(9, "Getting QuickMon data", params);
			
			var resp = { code: 0, servers: {} };
			var servers = self.getUserLimitedActiveServers(cuser);
			
			if (params.server) {
				// include single server
				if (self.servers[params.server] && !servers[params.server]) {
					return self.doError('access', "You do not have the required account privileges to access server ID " + params.server + ".", callback);
				}
				if (servers[params.server] || !cuser.groups.length) {
					resp.servers[ params.server ] = self.quickMonCache[ params.server ] || [];
				}
			}
			else if (params.group) {
				// include all online servers in specified group
				if (!self.requireGroupPrivilege(user, params.group, callback)) return;
				for (var server_id in servers) {
					var server = servers[server_id];
					if (server.groups.includes(params.group)) {
						resp.servers[ server_id ] = self.quickMonCache[ server_id ] || [];
					}
				}
			}
			else {
				// include all servers visible to this user
				for (var server_id in servers) {
					resp.servers[ server_id ] = self.quickMonCache[ server_id ] || [];
				}
			}
			
			callback(resp);
		}); // loadSession
	}
	
	api_get_latest_monitor_data(args, callback) {
		// get latest (real-time) monitoring data for a given server
		// { server, sys, limit }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			server: ['string', /^\w+$/],
			sys: ['string', /^\w+$/],
			limit: [/^(number|string)$/, /^\d+$/]
		}, callback)) return;
		
		var limit = Number(params.limit);
		if (!Number.isSafeInteger(limit)) return this.doError('api', "Malformed parameter value: limit", callback);
		
		var sys = Tools.findObject( this.systems, { id: params.sys } );
		if (!sys) return this.doError('monitor', "Unknown system: " + params.sys, callback);
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			var cuser = self.getComputedUser(user);
			
			args.user = user;
			args.session = session;
			
			self.loadMonitorServer(params.server, function(err, server) {
				if (err || !server) return self.doError('notfound', "Failed to locate server: " + params.server, callback);
				if (!self.getUserLimitedServers(cuser, [server]).length) {
					return self.doError('access', "You do not have the required account privileges to access server ID " + params.server + ".", callback);
				}
				
				self.logAPI(9, "Fetching latest monitoring data", params);
				
				var timeline_key = 'timeline/' + params.server + '/' + params.sys;
				var host_key = 'hosts/' + params.server + '/data';
				
				self.storage.get( host_key, function(err, data) {
					if (err) return self.doError('monitor', "Failed to load server data: " + err, callback);
					
					self.storage.listGet( timeline_key, -limit, limit, function(err, items, list) {
						if (err) self.logError('monitor', err.message || err.toString());
						callback({ code: 0, rows: items || [], data: data });
					} ); // listGet
				} ); // storage.get
			} ); // loadMonitorServer
		}); // loadSession
	}
	
	api_get_historical_monitor_data(args, callback) {
		// get historical monitoring data for a given server
		// { server, sys, date, limit }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			server: ['string', /^\w+$/],
			sys: ['string', /^\w+$/],
			date: [/^(number|string)$/, /^\d+$/],
			limit: [/^(number|string)$/, /^\d+$/]
		}, callback)) return;
		
		// GET query values are strings. Convert them before adjusting the range.
		var date = Number(params.date);
		var limit = Number(params.limit);
		if (!Number.isSafeInteger(date)) return this.doError('api', "Malformed parameter value: date", callback);
		if (!Number.isSafeInteger(limit)) return this.doError('api', "Malformed parameter value: limit", callback);
		
		var sys = Tools.findObject( this.systems, { id: params.sys } );
		if (!sys) return this.doError('monitor', "Unknown system: " + params.sys, callback);
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			var cuser = self.getComputedUser(user);
			
			args.user = user;
			args.session = session;
			
			self.loadMonitorServer(params.server, function(err, server) {
				if (err || !server) return self.doError('notfound', "Failed to locate server: " + params.server, callback);
				if (!self.getUserLimitedServers(cuser, [server]).length) {
					return self.doError('access', "You do not have the required account privileges to access server ID " + params.server + ".", callback);
				}
				
				self.logAPI(9, "Fetching historical monitoring data", params);
				
				var timeline_key = 'timeline/' + params.server + '/' + params.sys;
				var epoch_div = Math.floor( date / sys.epoch_div );
				
				// load first item in list which has our epoch_div basis
				self.storage.listGet( timeline_key, 0, 1, function(err, first_items) {
					if (err) {
						// log error but return empty result to user
						self.logError('monitor', err.message || err.toString());
						return callback({ code: 0, rows: [] });
					}
					if (!first_items || !first_items[0] || !first_items[0].epoch_div) {
						return callback({ code: 0, rows: [] });
					}
					
					// calc offset based on divided epoch
					var offset = epoch_div - first_items[0].epoch_div;
					
					if (offset < 0) {
						// adjust for date ranges before server's birth (may still match partial)
						limit += offset; // offset is negative, so this decreases the limit
						offset = 0;
						if (limit <= 0) {
							// totally out of range, return nothing without complaint
							return callback({ code: 0, rows: [] });
						}
					}
					
					self.storage.listGet( timeline_key, offset, limit, function(err, items, list) {
						if (err) self.logError('monitor', err.message || err.toString());
						callback({ code: 0, rows: items || [] });
					} ); // listGet
				} ); // listGetInfo
			} ); // loadMonitorServer
		}); // loadSession
	}
	
	requireValidMonitorData(params, creating, callback) {
		// Creation requires a full definition. Updates may supply just the fields to change.
		// Older clients serialized a blank chart scale as null. It means automatic scale.
		if (params.min_vert_scale === null) params.min_vert_scale = 0;
		
		var flag_rule = [/^(boolean|number)$/, /^(true|false|0|1)$/];
		var required = { id: ['string', /^[a-z0-9_]+$/] };
		var optional = {
			icon: 'string',
			notes: 'string',
			suffix: 'string',
			data_match: 'string',
			groups: 'array',
			display: flag_rule,
			delta: flag_rule,
			divide_by_delta: flag_rule,
			min_vert_scale: 'number'
		};
		var definition = {
			title: ['string', /\S/],
			source: ['string', /\S/],
			data_type: ['string', MONITOR_DATA_TYPE]
		};
		Object.assign(creating ? required : optional, definition);
		
		// Check optional text types before requireParams inspects or cleans them.
		if (!this.validateOptionalParams(params, optional, callback)) return false;
		if (!this.requireParams(params, required, callback)) return false;
		if (params.groups?.some( group => (typeof(group) != 'string') || !/^[a-z0-9_]+$/.test(group) )) {
			return this.doError('api', "groups must contain only valid group IDs.", callback);
		}
		if (('min_vert_scale' in params) && (!Number.isFinite(params.min_vert_scale) || (params.min_vert_scale < 0))) {
			return this.doError('api', "min_vert_scale must be a finite non-negative number.", callback);
		}
		if (('delta_min_value' in params) && (params.delta_min_value !== false) && !Number.isFinite(params.delta_min_value)) {
			return this.doError('api', "delta_min_value must be a finite number or false.", callback);
		}
		// Creation assigns the sort order on the server.
		if (!creating && ('sort_order' in params) && !Number.isSafeInteger(params.sort_order)) {
			return this.doError('api', "sort_order must be an integer.", callback);
		}
		return true;
	}
	
}; // class Monitors

module.exports = Monitors;
