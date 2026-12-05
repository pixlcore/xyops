// xyOps API Layer - Server Groups
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const assert = require("assert");
const async = require('async');
const Tools = require("pixl-tools");

class Groups {
	
	api_get_groups(args, callback) {
		// get list of all groups
		var self = this;
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			// return items and list header
			var grps = self.getUserLimitedGroups( self.getComputedUser(user) );
			
			callback({
				code: 0,
				rows: grps,
				list: { length: grps.length }
			});
			
		} ); // loaded session
	}
	
	api_get_group(args, callback) {
		// get single group for editing
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: ['string', /^[a-z0-9_]+$/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var group = Tools.findObject( self.groups, { id: params.id } );
			if (!group) return self.doError('notfound', "Failed to locate group: " + params.id, callback);
			
			if (!self.requireGroupPrivilege(user, group.id, callback)) return;
			
			// success, return item
			callback({ code: 0, group: group });
			
		} ); // loaded session
	}
	
	api_create_group(args, callback) {
		// add new group
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// auto-generate unique ID if not specified
		if (!params.id) params.id = Tools.generateShortID('g');
		
		if (!this.requireValidGroupData(params, true, callback)) return;
		if (!params.alert_actions) params.alert_actions = [];
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'create_groups', callback)) return;
			if (!self.requireGroupPrivilege(user, params.id, callback)) return;
			
			args.user = user;
			args.session = session;
			
			params.username = user.username || user.id;
			params.created = params.modified = Tools.timeNow(true);
			params.revision = 1;
			
			// group id must be unique
			if (Tools.findObject(self.groups, { id: params.id })) {
				return self.doError('group', "That Group ID already exists: " + params.id, callback);
			}
			
			// deleting will produce a "hole" in the sort orders, so we have to find the max + 1
			params.sort_order = -1;
			self.groups.forEach( function(group_def) {
				if (group_def.sort_order > params.sort_order) params.sort_order = group_def.sort_order;
			});
			params.sort_order++;
			
			self.logAPI(6, "Creating new group: " + params.title, params);
			
			self.storage.listPush( 'global/groups', params, function(err) {
				if (err) {
					return self.doError('group', "Failed to create group: " + err, callback);
				}
				
				self.logAPI(6, "Successfully created group: " + params.title, params);
				self.logTransaction('group_create', params.title, self.getClientInfo(args, { group: params, keywords: [ params.id ] }));
				
				// add to in-memory cache
				self.groups.push( Tools.copyHash(params, true) );
				
				callback({ code: 0, group: params });
				
				self.updateServerGroups({ username: user.username || user.id });
				self.doUserBroadcastAllGroups(true);
				
			} ); // listPush
		} ); // loadSession
	}
	
	api_update_group(args, callback) {
		// update existing group
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireValidGroupData(params, false, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_groups', callback)) return;
			if (!self.requireGroupPrivilege(user, params.id, callback)) return;
			
			args.user = user;
			args.session = session;
			
			params.modified = Tools.timeNow(true);
			params.revision = "+1";
			
			self.logAPI(6, "Updating group: " + params.id, params);
			
			self.storage.listFindUpdate( 'global/groups', { id: params.id }, params, function(err, group) {
				if (err) {
					return self.doError('group', "Failed to update group: " + err, callback);
				}
				
				self.logAPI(6, "Successfully updated group: " + group.title, params);
				self.logTransaction('group_update', group.title, self.getClientInfo(args, { group: group, keywords: [ params.id ] }));
				
				// update in-memory cache
				Tools.mergeHashInto( Tools.findObject( self.groups, { id: params.id } ) || {}, group );
				
				callback({ code: 0 });
				
				self.updateServerGroups({ username: user.username || user.id });
				self.doUserBroadcastAllGroups(true);
				
			} ); // listFindUpdate
		} ); // loadSession
	}
	
	api_delete_group(args, callback) {
		// delete existing group
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: ['string', /^[a-z0-9_]+$/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'delete_groups', callback)) return;
			if (!self.requireGroupPrivilege(user, params.id, callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(6, "Deleting group: " + params.id, params);
			
			self.storage.listFindDelete( 'global/groups', { id: params.id }, function(err, group) {
				if (err) {
					return self.doError('group', "Failed to delete group: " + err, callback);
				}
				
				self.logAPI(6, "Successfully deleted group: " + group.title, group);
				self.logTransaction('group_delete', group.title, self.getClientInfo(args, { group: group, keywords: [ params.id ] }));
				
				// remove from in-memory cache
				Tools.deleteObject( self.groups, { id: params.id } );
				
				callback({ code: 0 });
				
				self.updateServerGroups({ username: user.username || user.id });
				self.doUserBroadcastAllGroups(true);
				
			} ); // listFindDelete
		} ); // loadSession
	}
	
	api_multi_update_group(args, callback) {
		// update multiple groups in one call, i.e. sort_order
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams({ items: params.items }, { items: 'array' }, callback)) return;
		if (!params.items.length) return this.doError('api', "items must contain at least one group update.", callback);
		
		// Validate every sparse update before writing any list pages.
		var update_map = Object.create(null);
		for (var idx = 0; idx < params.items.length; idx++) {
			var item = params.items[idx];
			if (!Tools.isaHash(item)) return this.doError('api', 'items[' + idx + '] must be an object.', callback);
			if (!this.requireValidGroupData(item, false, callback)) return;
			update_map[item.id] = item;
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_groups', callback)) return;
			if (!self.requireGroupPrivilege(user, '*', callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(9, "Performing multi-group update", params);
			
			self.storage.listEachPageUpdate( 'global/groups',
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
					
					self.logAPI(6, "Successfully updated multiple groups");
					self.logTransaction('group_multi_update', '', self.getClientInfo(args, { 
						updated: Tools.hashKeysToArray( Tools.copyHashRemoveKeys(params.items[0], { id:1 }) ) 
					}));
					
					callback({ code: 0 });
					
					// update cache in background
					self.storage.listGet( 'global/groups', 0, 0, function(err, items) {
						if (err) {
							// this should never fail, as it should already be cached
							self.logError('storage', "Failed to cache groups: " + err);
							return;
						}
						self.groups = items;
						self.doUserBroadcastAllGroups();
					});
				}
			); // listEachPageUpdate
		}); // loadSession
	}
	
	api_watch_group(args, callback) {
		// set a watch on a group (takes snaps every minute on the :30 for specified duration)
		// to cancel a watch, set duration to 0
		// params: { id, duration }
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: ['string', /^[a-z0-9_]+$/],
			duration: [/^(string|number)$/, /^\d+$/]
		}, callback)) return;
		
		// Query parameters arrive as strings.  Store an exact numeric expiration.
		params.duration = Number(params.duration);
		var expires = Tools.timeNow(true) + params.duration;
		if (!Number.isSafeInteger(expires)) return this.doError('api', "Watch duration is too large.", callback);
		
		var nice_duration = Tools.getTextFromSeconds(params.duration, false, true);
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'create_snapshots', callback)) return;
			
			var group = Tools.findObject( self.groups, { id: params.id } );
			if (!group) return self.doError( 'watch', "Unknown group: " + params.id, callback );
			
			if (!self.requireGroupPrivilege(user, group.id, callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (params.duration) {
				self.logAPI(6, "Setting watch on group: " + params.id + ": " + nice_duration, params);
				self.putState( `watches.groups.${params.id}`, expires );
			}
			else {
				self.logAPI(6, "Removing watch on group: " + params.id, params);
				self.deleteState( `watches.groups.${params.id}` );
			}
			
			callback({ code: 0 });
			
			// send updated state for current user (all others will get it on the next tick)
			self.doUserBroadcast( session.username, 'update', { state: self.state } );
			
			// log transaction
			self.logTransaction('group_watch', '', self.getClientInfo(args, { 
				group: group,
				duration: params.duration ? nice_duration : '0 seconds (disabled)',
				seconds: params.duration,
				keywords: [ params.id ]
			}));
			
		} ); // loaded session
	}
	
	api_create_group_snapshot(args, callback) {
		// add new snapshot for group
		// use host data already saved in last minute
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			group: ['string', /^[a-z0-9_]+$/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'create_snapshots', callback)) return;
			
			var group = Tools.findObject( self.groups, { id: params.group } );
			if (!group) return self.doError( 'snapshot', "Unknown group: " + params.group, callback );
			
			if (!self.requireGroupPrivilege(user, group.id, callback)) return;
			
			self.createGroupSnapshot( params.group, { source: 'user', username: user.username }, function(err, id) {
				if (err) return self.doError('snapshot', "Failed to create group snapshot: " + err, callback);
				callback({ code: 0, id: id });
			}); // createGroupSnapshot
			
		} ); // loadSession
	}
	
	requireValidGroupData(params, creating, callback) {
		// Check optional text types before requireParams inspects or cleans them.
		var title_rule = ['string', /\S/];
		var required = { id: ['string', /^[a-z0-9_]+$/] };
		var optional = { icon: 'string', notes: 'string', alert_actions: 'array' };
		if (creating) {
			required.title = title_rule;
			required.hostname_match = ['string', /\S/];
		}
		else {
			optional.title = title_rule;
			optional.hostname_match = 'string';
		}
		if (!this.validateOptionalParams(params, optional, callback)) return false;
		if (!this.requireParams(params, required, callback)) return false;
		
		if (params.hostname_match) {
			try { new RegExp(params.hostname_match); }
			catch (err) { return this.doError('group', "Invalid hostname match: " + err, callback); }
		}
		if (('max_jobs_per_server' in params) && (!Number.isSafeInteger(params.max_jobs_per_server) || (params.max_jobs_per_server < 0))) {
			return this.doError('api', "max_jobs_per_server must be a non-negative integer.", callback);
		}
		// Creation assigns sort order on the server.  Updates may supply it.
		if (!creating && ('sort_order' in params) && !Number.isSafeInteger(params.sort_order)) {
			return this.doError('api', "sort_order must be an integer.", callback);
		}
		return this.requireValidActions({ actions: params.alert_actions }, callback);
	}
	
}; // class Groups

module.exports = Groups;
