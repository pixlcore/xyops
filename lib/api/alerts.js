// xyOps API Layer - Alerts
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const assert = require("assert");
const async = require('async');
const Tools = require("pixl-tools");
const jexl = require('jexl');

class Alerts {
	
	api_get_alerts(args, callback) {
		// get list of all alerts
		var self = this;
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			// return items and list header
			callback({
				code: 0,
				rows: self.alerts,
				list: { length: self.alerts.length }
			});
			
		} ); // loaded session
	}
	
	api_get_alert(args, callback) {
		// get single alert for editing
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: ['string', /^[a-z0-9_]+$/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var alert = Tools.findObject( self.alerts, { id: params.id } );
			if (!alert) return self.doError('notfound', "Failed to locate alert: " + params.id, callback);
			
			// success, return item
			callback({ code: 0, alert: alert });
			
		} ); // loaded session
	}
	
	api_create_alert(args, callback) {
		// add new alert
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// The new-alert form sends an empty ID to request a generated one.
		if (!params.id) params.id = Tools.generateShortID('a');
		if (!this.requireValidAlertData(params, callback)) return;
		
		if (!this.requireParams(params, {
			id: ['string', /^[a-z][a-z0-9_]+$/],
			title: ['string', /\S/],
			expression: ['string', /\S/],
			message: ['string', /\S/]
		}, callback)) return;
		
		// actions
		if (!this.requireValidActions(params, callback)) return false;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'create_alerts', callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (!self.requireUnrestrictedUser(user, callback)) return;
			
			params.username = user.username || user.id;
			params.created = params.modified = Tools.timeNow(true);
			params.revision = 1;
			
			// ids must be unique
			if (Tools.findObject(self.alerts, { id: params.id })) {
				return self.doError('alert', "That Alert ID already exists: " + params.id, callback);
			}
			
			// Pre-compile the expression to check syntax before writing the definition.
			try {
				var exp = jexl.compile( params.expression );
			}
			catch (err) {
				return self.doError('alert', "Failed to compile alert expression: " + params.id + ": " + err, callback);
			}
			
			// also check syntax of our macros in the alert message
			try {
				params.message.replace( /\{\{(.+?)\}\}/g, function(m_all, m_g1) { jexl.compile( m_g1 ); return m_all; } );
			}
			catch (err) {
				return self.doError('alert', "Failed to compile macros in alert message: " + params.id + ": " + err, callback);
			}
			
			self.logAPI(6, "Creating new alert: " + params.title, params);
			
			self.storage.listPush( 'global/alerts', params, function(err) {
				if (err) {
					return self.doError('alert', "Failed to create alert: " + err, callback);
				}
				
				self.logAPI(6, "Successfully created alert: " + params.title, params);
				self.logTransaction('alert_create', params.title, self.getClientInfo(args, { alert: params, keywords: [ params.id ] }));
				
				// add to in-memory cache
				self.alerts.push( Tools.copyHash(params, true) );
				self.expressionCache[params.id] = exp;
				
				// send api response
				callback({ code: 0, alert: params });
				
				// update all users
				self.doUserBroadcastAll('update', { alerts: self.alerts });
				
			} ); // listPush
		} ); // loadSession
	}
	
	api_update_alert(args, callback) {
		// update existing alert
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		if (!this.requireValidAlertData(params, callback)) return;
		
		// Updates are sparse.  A supplied message may be cleared in the editor.
		if (!this.validateOptionalParams(params, {
			title: ['string', /\S/],
			expression: ['string', /\S/],
			message: 'string'
		}, callback)) return;
		
		if (!this.requireParams(params, {
			id: ['string', /^[a-z0-9_]+$/]
		}, callback)) return;
		
		// actions
		if (!this.requireValidActions(params, callback)) return false;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_alerts', callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (!self.requireUnrestrictedUser(user, callback)) return;
			
			// Pre-compile the expression without changing the live cache yet.
			var exp = null;
			if (params.expression) {
				try {
					exp = jexl.compile( params.expression );
				}
				catch (err) {
					return self.doError('alert', "Failed to compile alert expression: " + params.id + ": " + err, callback);
				}
			}
			
			// also check syntax of our macros in the alert message
			if (params.message) {
				try {
					params.message.replace( /\{\{(.+?)\}\}/g, function(m_all, m_g1) { jexl.compile( m_g1 ); return m_all; } );
				}
				catch (err) {
					return self.doError('alert', "Failed to compile macros in alert message: " + params.id + ": " + err, callback);
				}
			}
			
			params.modified = Tools.timeNow(true);
			params.revision = "+1";
			
			self.logAPI(6, "Updating alert: " + params.id, params);
			
			self.storage.listFindUpdate( 'global/alerts', { id: params.id }, params, function(err, alert) {
				if (err) {
					return self.doError('alert', "Failed to update alert: " + err, callback);
				}
				
				self.logAPI(6, "Successfully updated alert: " + alert.title, params);
				self.logTransaction('alert_update', alert.title, self.getClientInfo(args, { alert: alert, keywords: [ params.id ] }));
				
				// update in-memory cache
				Tools.mergeHashInto( Tools.findObject( self.alerts, { id: params.id } ) || {}, alert );
				if (exp) self.expressionCache[params.id] = exp;
				
				// send api response
				callback({ code: 0 });
				
				// update all users
				self.doUserBroadcastAll('update', { alerts: self.alerts });
				
				// if alert was disabled, we need to remove any active alerts
				if (!alert.enabled) self.clearActiveAlerts({ alert: alert.id });
				
			} ); // listFindUpdate
		} ); // loadSession
	}
	
	api_test_alert(args, callback) {
		// test alert while creating or editing
		var self = this;
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			server: ['string', /^\w+$/],
			expression: ['string', /\S/],
			message: ['string', /\S/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_alerts', callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (!self.requireUnrestrictedUser(user, callback)) return;
			
			// pre-compile exp to check syntax and cache compiled exp in memory
			var exp = null;
			try {
				exp = jexl.compile( params.expression );
			}
			catch (err) {
				return self.doError('alert', "Failed to compile alert expression: " + err, callback);
			}
			
			// also check syntax of our macros in the alert message
			try {
				params.message.replace( /\{\{(.+?)\}\}/g, function(m_all, m_g1) { jexl.compile( m_g1 ); return m_all; } );
			}
			catch (err) {
				return self.doError('alert', "Failed to compile macros in alert message: " + err, callback);
			}
			
			// load server host data
			var host_key = 'hosts/' + params.server + '/data';
			
			self.storage.get( host_key, function(err, data) {
				if (err) return self.doError('alert', "Failed to load server data: " + err, callback);
				
				self.logAPI(7, "Testing alert expression: " + params.expression + " on server: " + params.server);
				
				var result = false;
				try { result = exp.evalSync( data.data ); }
				catch (err) { result = false; }
				
				var message = self.messageSub( params.message, data.data );
				callback({ code: 0, result: !!result, message: message });
			}); // storage.get
		} ); // loadSession
	}
	
	api_delete_alert(args, callback) {
		// delete existing alert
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
			if (!self.requirePrivilege(user, 'delete_alerts', callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (!self.requireUnrestrictedUser(user, callback)) return;
			
			self.logAPI(6, "Deleting alert: " + params.id, params);
			
			self.storage.listFindDelete( 'global/alerts', { id: params.id }, function(err, alert) {
				if (err) {
					return self.doError('alert', "Failed to delete alert: " + err, callback);
				}
				
				// also cleanup exp cache
				delete self.expressionCache[params.id];
				
				self.logAPI(6, "Successfully deleted alert: " + alert.title, alert);
				self.logTransaction('alert_delete', alert.title, self.getClientInfo(args, { alert: alert, keywords: [ params.id ] }));
				
				// remove from in-memory cache
				Tools.deleteObject( self.alerts, { id: params.id } );
				
				// send api response
				callback({ code: 0 });
				
				// update all users
				self.doUserBroadcastAll('update', { alerts: self.alerts });
				
				// delete all activeAlerts for this def
				self.findActiveAlerts({ alert: params.id }).forEach( function(alrt) {
					delete self.activeAlerts[alrt.id];
				} );
				self.findWarmAlerts({ alert: params.id }).forEach( function(alrt) {
					delete self.warmAlerts[alrt.id];
				} );
				
				// delete all alert invocations in the background
				self.dbSearchDelete({
					index: 'alerts',
					query: `alert:${params.id}`,
					title: "Bulk alert deletion for: " + alert.title,
					username: user.username || user.id,
					quiet: true
				});
			} ); // listFindDelete
		} ); // loadSession
	}
	
	api_get_alert_invocations(args, callback) {
		// get info about multiple alert invocations
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		var alerts = Object.create(null);
		if (!this.requireMaster(args, callback)) return;
		
		if (typeof(params.ids) == 'string') params.ids = params.ids.trim().split(/\s*,\s*/);
		if (!Array.isArray(params.ids) || !params.ids.length || params.ids.some( function(id) {
			return (typeof(id) != 'string') || !/^[a-z0-9_]+$/.test(id);
		} )) {
			return this.doError('api', "ids must contain one or more alert invocation IDs.", callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			var cuser = self.getComputedUser(user);
			
			async.eachLimit( params.ids, self.storage.concurrency,
				function(id, callback) {
					self.unbase.get( 'alerts', id, function(err, alert) {
						// Preserve one response position per requested ID, but do not
						// distinguish a missing invocation from an inaccessible one.
						if (alert && self.getUserLimitedAlerts(cuser, [alert]).length) alerts[id] = alert;
						else alerts[id] = { err: "Failed to locate alert invocation: " + id };
						callback();
					}); // unbase.get
				},
				function(err) {
					// convert alerts to array but keep original order
					callback({ 
						code: 0, 
						alerts: params.ids.map( function(id) { return alerts[id]; } )
					});
				}
			); // eachLimit
		}); // loadSession
	}
	
	api_manage_alert_invocation_tickets(args, callback) {
		// update alert ticket list
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams({ id: params.id, tickets: params.tickets }, {
			id: ['string', /^[a-z0-9_]+$/],
			tickets: 'array'
		}, callback)) return;
		
		// An empty array removes all associations.
		if (params.tickets.some( function(id) {
			return (typeof(id) != 'string') || !/^[a-z0-9_]+$/.test(id);
		} )) {
			return this.doError('api', "tickets must contain only ticket IDs.", callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_tickets', callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (!self.requireUnrestrictedUser(user, callback)) return;
			
			self.unbase.update( 'alerts', params.id, function(alert) {
				self.logAPI(5, "Updating alert tickets: " + alert.id, params);
				return { tickets: params.tickets };
			}, 
			function(err, alert) {
				// done with update (and unlocked)
				if (err && (err === "ABORT")) return; // update was aborted and callback was handled
				if (err) return self.doError('alert', "Failed to update alert invocation: " + params.id + ": " + err, callback);
				self.logTransaction('alert_update_tickets', alert.id, self.getClientInfo(args, { alert }));
				// self.doPageBroadcast( 'Job?id=' + job.id, 'job_updated', params );
				callback({ code: 0 });
			} ); // unbase.update
			
		}); // loadSession
	}
	
	api_delete_alert_invocation(args, callback) {
		// delete single alert invocation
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
			if (!self.requirePrivilege(user, 'delete_alerts', callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (!self.requireUnrestrictedUser(user, callback)) return;
			
			self.logAPI(6, "Deleting alert invocation: " + params.id, params);
			
			self.unbase.delete( 'alerts', params.id, function(err) {
				if (err) {
					return self.doError('alert', "Failed to delete alert invocation: " + err, callback);
				}
				
				self.logAPI(6, "Successfully deleted alert invocation: " + params.id);
				self.logTransaction('alert_delete_invocation', params.id, self.getClientInfo(args, {}));
				
				callback({ code: 0 });
			} ); // unbase.delete
		} ); // loadSession
	}
	
	requireValidAlertData(params, callback) {
		// Shared settings for new definitions and sparse updates.  Check text
		// types before requireParams inspects the icon and normalizes notes.
		if (!this.validateOptionalParams(params, {
			enabled: 'boolean',
			icon: 'string',
			monitor_id: ['string', /^[a-z0-9_]*$/],
			exclusive_actions: 'boolean',
			limit_jobs: 'boolean',
			abort_jobs: 'boolean',
			notes: 'string',
			groups: 'array',
			actions: 'array'
		}, callback)) return false;
		
		if (('samples' in params) && (!Number.isSafeInteger(params.samples) || (params.samples < 1))) {
			return this.doError('api', "samples must be a positive integer.", callback);
		}
		if ((params.groups || []).some( function(id) {
			return (typeof(id) != 'string') || !/^[a-z0-9_]+$/.test(id);
		} )) {
			return this.doError('api', "groups must contain only server group IDs.", callback);
		}
		return true;
	}
	
}; // class Alerts

module.exports = Alerts;
