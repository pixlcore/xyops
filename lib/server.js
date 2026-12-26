// xyOps Server Management Layer
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const cp = require('child_process');
const assert = require("assert");
const async = require("async");
const Tools = require("pixl-tools");

class ServerManager {
	
	servers = null;
	
	validateServer(server) {
		// check server hostname and groups
		var self = this;
		var group_defs = this.groups;
		
		// normalize hostname for storage (and sanity)
		server.hostname = this.storage.normalizeKey( server.hostname ).replace(/\//g, '');
		
		// Reserve the stream token namespace for jobs.  Older stream tokens used
		// the same hash as a satellite with ID "stream" + job ID, so reject the
		// entire prefix even after the stream token formula changes.
		// Also reject object prototype keys before using the ID in server hashes.
		if (server.id && ((typeof(server.id) != 'string') || Tools.MATCH_BAD_KEY.test(server.id) || server.id.startsWith('stream'))) {
			server.err = this.getErrorMessage('server.id_invalid_or_reserved', { id: String(server.id) });
			return false;
		}
		
		// make sure server ID is unique
		if (server.id && this.servers[server.id] && (this.servers[server.id].hostname != server.hostname)) {
			var msg = this.getErrorMessage('server.duplicate_connection_id', { id: server.id, hostname: server.hostname });
			// This hello has not been authenticated.  Keep only the identifiers we
			// need for troubleshooting, not arbitrary fields from the socket payload.
			this.logTransaction('warning', msg, { server: server.id, hostname: server.hostname });
			server.err = msg;
			return false; // failure
		}
		
		return true;
	}
	
	addServer(server, callback) {
		// add server to network, or update for reconnect
		var self = this;
		
		this.unbase.get( "servers", server.id, function(err, data) {
			if (err && (err.code != 'NoSuchKey')) {
				// Note: This should never happen, but if it does, the server will be recreated
				self.logError('indexer', "Failed to get server: " + server.id + ": " + err);
			}
			if (data) {
				// check for IP / hostname change here, log transaction if diff
				if (data.hostname && server.hostname && (data.hostname != server.hostname)) {
					self.logTransaction('warning', self.getActivityMessage('server.hostname_changed', {
						previous: data.hostname, current: server.hostname
					}), server);
				}
				if (data.ip && server.ip && (data.ip != server.ip)) {
					self.logTransaction('warning', self.getActivityMessage('server.ip_changed', {
						previous: data.ip, current: server.ip
					}), server);
				}
				
				// merge in existing data, preserve some keys
				Tools.mergeHashInto(server, Tools.copyHashRemoveKeys(data, { info:1, hostname:1, ip:1, socket_id:1 }));
			}
			else {
				// first time for this server
				server.created = Tools.timeNow(true);
				server.enabled = true;
				
				// initial data may have prepopulated groups (prefab sat)
				if (server.groups && server.groups.length) {
					server.autoGroup = false;
				}
				else {
					server.autoGroup = true;
					server.groups = [];
				}
			}
			
			server.modified = Tools.timeNow(true);
			// server.state = 'active';
			
			// auto-assign groups if not manually set
			if (server.autoGroup) {
				self.autoAssignServerGroups(server);
			}
			else {
				if (self.manualAssignServerGroups(server)) {
					// manual groups changed (i.e. group deletion since last connect)
					if (!server.groups.length) {
						self.logDebug(9, "Switching server to autoGroup: " + server.id);
						server.autoGroup = true;
						self.autoAssignServerGroups(server);
					}
				}
			}
			
			// add server to hash
			self.servers[ server.id ] = server;
			
			// sanity
			if (!server.groups) server.groups = [];
			if (!server.info) server.info = {};
			if (!server.info.os) server.info.os = {};
			if (!server.info.memory) server.info.memory = {};
			if (!server.info.cpu) server.info.cpu = {};
			if (!server.info.virt) server.info.virt = {};
			if (!server.info.features) server.info.features = {};
			if (!server.info.monitors) server.info.monitors = {};
			if (!server.info.deltas) server.info.deltas = {};
			
			// construct "combo" cpu brand / manufacturer / vendor
			server.info.cpu.combo = self.getServerCPUCombo( server.info.cpu );
			
			// remove server from cache if reconnect
			delete self.serverCache[ server.id ];
			
			// notify all users via ws
			self.doUserBroadcastAllServers(true);
			
			// log activity
			var template = self.config.getPath('ui.activity_descriptions.server_add');
			var description = Tools.sub(template, { nice_server: `${server.hostname} (${server.ip})` });
			self.logTransaction('server_add', description, {
				server_id: server.id,
				hostname: server.hostname,
				ip: server.ip,
				nice_server: self.getNiceServerText(server),
				groups: server.groups,
				keywords: [ server.id ]
			});
			
			// construct keywords for DB index
			server.keywords = [
				server.hostname,
				server.ip,
				server.groups.join(','),
				server.info.os.platform || 'unknown',
				server.info.os.distro || 'unknown',
				server.info.os.release || 'unknown',
				server.info.os.arch || 'unknown',
				server.info.cpu.manufacturer || 'unknown',
				server.info.cpu.brand || 'unknown',
				server.info.virt.vendor || 'unknown',
				server.info.virt.type || 'unknown',
				server.info.virt.location || 'unknown',
				server.title || 'unknown'
			].join(',');
			
			// add/update in unbase
			self.unbase.insert( "servers", server.id, server, function(err) {
				if (err) {
					self.logError('indexer', "Failed to index server: " + server.id + ": " + err);
					return;
				}
				self.emit('serverAdded', server);
			}); // unbase.insert
			
			callback();
		}); // unbase.get
	}
	
	updateServer(server_id, updates, callback) {
		// update server details (from user or API)
		var self = this;
		this.logDebug(6, "Updating server: " + server_id, updates);
		
		updates.modified = Tools.timeNow(true);
		
		if (this.servers[server_id]) {
			// active server, update copy in memory
			var server = this.servers[server_id];
			var old_groups = server.groups;
			Tools.mergeHashInto(server, updates);
			
			if (updates.autoGroup) {
				server.groups = old_groups; // revert this just so we can track the change, if it changes
				this.autoAssignServerGroups(server);
				
				// make sure updates has the auto-assigned groups too, for the db update below
				updates.groups = server.groups;
			}
			
			// notify all users about the server change
			this.doUserBroadcastAllServers();
			
			// notify server itself in case groups changed
			this.doServerBroadcast( server_id, 'update', { groups: server.groups } );
		}
		
		// update DB too
		this.unbase.update( "servers", server_id, updates, function(err) {
			if (err) {
				self.logError('indexer', "Failed to index server: " + server_id + ": " + err);
				if (callback) callback(err);
				return;
			}
			if (callback) callback();
			self.emit('serverUpdated', server);
		} );
	}
	
	removeServer(server) {
		// remove server from active list
		var self = this;
		server.modified = Tools.timeNow(true);
		
		// remove server from RAM
		delete this.servers[ server.id ];
		delete this.quickMonCache[ server.id ];
		
		// log activity
		var template = this.config.getPath('ui.activity_descriptions.server_remove');
		var description = Tools.sub(template, { nice_server: `${server.hostname} (${server.ip})` });
		this.logTransaction('server_remove', description, {
			hostname: server.hostname,
			ip: server.ip,
			nice_server: this.getNiceServerText(server),
			groups: server.groups,
			server_id: server.id,
			keywords: [ server.id ]
		});
		
		// if server has pending delete action, do that now
		if (server.delete) return this.deleteServer(server);
		
		// update DB so we have the date of the disconnect
		this.unbase.update( "servers", server.id, { modified: server.modified }, function(err) {
			if (err) {
				self.logError('indexer', "Failed to index server: " + server.id + ": " + err);
				return;
			}
			self.emit('serverRemoved', server);
		} );
		
		// keep a copy of recent N removed servers in RAM, for client UX
		this.serverCache[ server.id ] = server;
		
		var server_cache_max_count = this.config.get('server_cache_max_count') || 100;
		while (Tools.numKeys(this.serverCache) > Math.max(0, server_cache_max_count)) {
			// expunge oldest server
			var oldest = server;
			for (var key in this.serverCache) {
				if (this.serverCache[key].modified < oldest.modified) oldest = this.serverCache[key];
			}
			delete this.serverCache[ oldest.id ];
		}
		
		// notify all users via ws
		this.doUserBroadcastAllServers(true);
		
		// update jobs so they will fail if they go stale
		this.markServerJobsDisconnected(server);
	}
	
	markServerJobsDisconnected(server) {
		// Let dead_job_timeout finish any jobs that fail to report back after reconnect.
		var self = this;
		this.findActiveJobs({ remote: true, server: server.id }).forEach( function(job) {
			self.appendMetaLog(job, self.getJobMetaMessage('remote_connection_lost', server));
			
			// The next update from xySat will restore remote ownership if the job survived.
			job.remote = false;
		} );
	}
	
	deleteServer(server) {
		// delete server from database, and also monitoring data as background internal job
		// make sure server is gone from recent cache too
		delete this.serverCache[ server.id ];
		
		// notify all users via ws
		this.doUserBroadcastAllServers(true);
		
		// update jobs so they will fail if they go stale
		this.markServerJobsDisconnected(server);
		
		// spawn background job for server and monitoring data
		this.dbSearchDelete({
			index: 'servers',
			query: '#id:' + server.id,
			title: this.config.getPath('ui.server.misc.job_titles.delete_server'),
			username: server.delete.username
		});
		
		// and another job for server snapshots
		this.dbSearchDelete({
			index: 'snapshots',
			query: 'server:' + server.id,
			title: this.config.getPath('ui.server.misc.job_titles.delete_server_snapshots'),
			username: server.delete.username
		});
	}
	
	autoAssignServerGroups(server) {
		// automatically assign groups based on hostname match
		var group_defs = this.groups;
		var old_groups = server.groups || [];
		server.groups = [];
		
		for (var idx = 0, len = group_defs.length; idx < len; idx++) {
			var group_def = group_defs[idx];
			if (server.hostname.match(group_def.hostname_match)) {
				server.groups.push( group_def.id );
			}
		}
		
		var result = (server.groups.join(',') != old_groups.join(','));
		if (result) {
			this.logDebug(9, "Auto-assigned groups for server have changed: " + server.id, { 
				id: server.id, 
				hostname: server.hostname, 
				'old': old_groups,
				'new': server.groups 
			} );
		}
		
		return result;
	}
	
	manualAssignServerGroups(server) {
		// update manually-assigned server groups (groups may have been deleted)
		var self = this;
		var groups_changed = false;
		var old_groups = server.groups;
		
		server.groups = server.groups.filter( function(group_id) {
			if (!Tools.findObject(self.groups, { id: group_id } )) {
				groups_changed = true;
				return false;
			}
			return true;
		} );
		
		if (groups_changed) {
			this.logDebug(9, "Manually-assigned groups for server have changed: " + server.id, { 
				id: server.id, 
				hostname: server.hostname, 
				'old': old_groups,
				'new': server.groups 
			} );
		} // groups_changed
		
		return groups_changed;
	}
	
	updateServerGroups(opts) {
		// update all server groups assignments, called after groups change
		var self = this;
		if (!opts) opts = {};
		
		for (var server_id in this.servers) {
			var server = this.servers[server_id];
			if (server.autoGroup) {
				if (this.autoAssignServerGroups(server)) {
					// server groups have changed -- notify server about this
					this.doServerBroadcast( server_id, 'update', { groups: server.groups } );
				} // changed
			} // autoGroup
			else {
				// see if any manual servers need group-pruning
				if (this.manualAssignServerGroups(server)) {
					// server groups have changed, probably due to group getting deleted
					if (server.groups.length) {
						// server still has groups left
						this.doServerBroadcast( server_id, 'update', { groups: server.groups } );
					}
					else {
						// last remaining group was deleted, so we need to switch server to autoGroup
						this.logDebug(9, "Switching server to autoGroup: " + server.id);
						server.autoGroup = true;
						
						if (this.autoAssignServerGroups(server)) {
							// server groups have changed -- notify server about this
							this.doServerBroadcast( server_id, 'update', { groups: server.groups } );
						} // changed
					}
				} // groups changed
			} // manual group
		} // foreach server
		
		// background update affected servers in db
		if (this.updateServerJob && !this.updateServerJob.done) {
			// request a restart of job in progress
			this.updateServerJob.restart = true;
		}
		else {
			// set flag in state, so we can resume the job on server crash
			this.putState( 'db/updateServerJob', true );
			
			// start new background job
			this.updateServerJob = this.dbSearchUpdate({
				index: 'servers',
				query: 'autoGroup:true',
				title: this.config.getPath('ui.server.misc.job_titles.update_server_groups'),
				quiet: true,
				
				iterator: function(server, callback) {
					callback( null, self.autoAssignServerGroups(server) );
				},
				
				callback: function(err) {
					// all done, clean up
					if (!err) {
						delete self.updateServerJob;
						self.deleteState( 'db/updateServerJob' );
					}
				},
				...opts
			});
		}
	}
	
	findActiveServers(criteria) {
		// find active servers matching criteria -- return array
		return Tools.findObjects( Object.values(this.servers), criteria );
	}
	
	getServerCPUCombo(cpu) {
		// construct "combo" cpu brand / manufacturer / vendor
		var manu = cpu.manufacturer;
		if (manu == '-') manu = cpu.vendor;
		if (manu == 'unknown') manu = cpu.vendor;
		return ((manu || cpu.vendor || this.config.getPath('ui.labels.unknown')) + ' ' + (cpu.brand || '')).trim();
	}
	
	getNiceServerText(server) {
		// get nice server string for notifications
		var nice_server = server.hostname;
		if (this.config.get('hostname_display_strip')) {
			nice_server = nice_server.replace( new RegExp(this.config.get('hostname_display_strip')), '' );
		}
		if (server.title) nice_server = server.title + ' (' + nice_server + ')';
		return nice_server;
	}
	
}; // class ServerManager

module.exports = ServerManager;
