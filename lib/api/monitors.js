// xyOps API Layer - Monitors
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const assert = require("assert");
const async = require('async');
const Tools = require("pixl-tools");
const jexl = require('jexl');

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
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/,
			title: /\S/,
			source: /\S/,
			data_type: /^(integer|float|bytes|seconds|milliseconds)$/
		}, callback)) return;
		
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
			
			// pre-compile exp to check syntax and cache compiled exp in memory
			try {
				var exp = jexl.compile( params.source );
				self.expressionCache[params.id] = exp;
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
			
			self.logDebug(6, "Creating new monitor: " + params.title, params);
			
			self.storage.listPush( 'global/monitors', params, function(err) {
				if (err) {
					return self.doError('monitor', "Failed to create monitor: " + err, callback);
				}
				
				self.logDebug(6, "Successfully created monitor: " + params.title, params);
				self.logTransaction('monitor_create', params.title, self.getClientInfo(args, { monitor: params, keywords: [ params.id ] }));
				
				// add to in-memory cache
				self.monitors.push( Tools.copyHash(params, true) );
				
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
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/
		}, callback)) return;
		
		if (params.data_type && !String(params.data_type).match(/^(integer|float|bytes|seconds|milliseconds)$/)) {
			return this.doError('monitor', "Invalid data type: " + params.data_type, callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_monitors', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var grps = self.getComputedGroups(user);
			if (grps.length) return self.doError('alert', "Group-limited users may not manage monitors.", callback);
			
			// pre-compile exp to check syntax and cache compiled exp in memory
			if (params.source) {
				try {
					var exp = jexl.compile( params.source );
					self.expressionCache[params.id] = exp;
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
			
			self.logDebug(6, "Updating monitor: " + params.id, params);
			
			self.storage.listFindUpdate( 'global/monitors', { id: params.id }, params, function(err, monitor) {
				if (err) {
					return self.doError('monitor', "Failed to update monitor: " + err, callback);
				}
				
				self.logDebug(6, "Successfully updated monitor: " + monitor.title, params);
				self.logTransaction('monitor_update', monitor.title, self.getClientInfo(args, { monitor: monitor, keywords: [ params.id ] }));
				
				// update in-memory cache
				Tools.mergeHashInto( Tools.findObject( self.monitors, { id: params.id } ) || {}, monitor );
				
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
		
		if (!this.requireParams(params, {
			server: /^\w+$/,
			source: /\S/,
			data_type: /^\w+$/
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_monitors', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var grps = self.getComputedGroups(user);
			if (grps.length) return self.doError('alert', "Group-limited users may not manage monitors.", callback);
			
			// pre-compile exp to check syntax and cache compiled exp in memory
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
				
				self.logDebug(7, "Testing monitor expression: " + params.source + " on server: " + params.server);
				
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
				
				self.logDebug(7, "Monitor test result: " + value);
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
			
			self.logDebug(6, "Deleting monitor: " + params.id, params);
			
			self.storage.listFindDelete( 'global/monitors', { id: params.id }, function(err, monitor) {
				if (err) {
					return self.doError('monitor', "Failed to delete monitor: " + err, callback);
				}
				
				// also cleanup exp cache
				delete self.expressionCache[params.id];
				
				self.logDebug(6, "Successfully deleted monitor: " + monitor.title, monitor);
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
		// update multiple monitors in one call, i.e. sort_order
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!params.items || !params.items.length) {
			return this.doError('session', "Request missing 'items' parameter, or has zero length.", callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_monitors', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var grps = self.getComputedGroups(user);
			if (grps.length) return self.doError('alert', "Group-limited users may not manage monitors.", callback);
			
			self.logDebug(9, "Performing multi-monitor update", params);
			
			// convert item array to hash for quick matches in loop
			var update_map = {};
			for (var idx = 0, len = params.items.length; idx < len; idx++) {
				var item = params.items[idx];
				if (item.id) update_map[ item.id ] = item;
			}
			
			self.storage.listEachPageUpdate( 'global/monitors',
				function(items, callback) {
					// update page
					var num_updates = 0;
					
					for (var idx = 0, len = items.length; idx < len; idx++) {
						var item = items[idx];
						if (item.id && (item.id in update_map)) {
							Tools.mergeHashInto( item, update_map[item.id] );
							num_updates++;
						}
					}
					
					callback( null, !!num_updates );
				},
				function(err) {
					if (err) return callback(err);
					
					self.logDebug(6, "Successfully updated multiple monitors");
					self.logTransaction('monitor_multi_update', '', self.getClientInfo(args, { 
						updated: Tools.hashKeysToArray( Tools.copyHashRemoveKeys(params.items[0], { id:1 }) ) 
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
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			var cuser = self.getComputedUser(user);
			
			args.user = user;
			args.session = session;
			
			self.logDebug(9, "Getting QuickMon data", params);
			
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
			server: /^\w+$/,
			sys: /^\w+$/,
			limit: /^\d+$/
		}, callback)) return;
		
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
				
				self.logDebug(9, "Fetching latest monitoring data", params);
				
				var timeline_key = 'timeline/' + params.server + '/' + params.sys;
				var host_key = 'hosts/' + params.server + '/data';
				
				self.storage.get( host_key, function(err, data) {
					if (err) return self.doError('monitor', "Failed to load server data: " + err, callback);
					
					self.storage.listGet( timeline_key, 0 - params.limit, params.limit, function(err, items, list) {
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
			server: /^\w+$/,
			sys: /^\w+$/,
			date: /^\d+$/,
			limit: /^\d+$/
		}, callback)) return;
		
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
				
				self.logDebug(9, "Fetching historical monitoring data", params);
				
				var timeline_key = 'timeline/' + params.server + '/' + params.sys;
				var epoch_div = Math.floor( params.date / sys.epoch_div );
				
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
						params.limit += offset; // note: offset is negative, so this decreases the limit
						offset = 0;
						if (params.limit <= 0) {
							// totally out of range, return nothing without complaint
							return callback({ code: 0, rows: [] });
						}
					}
					
					self.storage.listGet( timeline_key, offset, params.limit, function(err, items, list) {
						if (err) self.logError('monitor', err.message || err.toString());
						callback({ code: 0, rows: items || [] });
					} ); // listGet
				} ); // listGetInfo
			} ); // loadMonitorServer
		}); // loadSession
	}
	
}; // class Monitors

module.exports = Monitors;
