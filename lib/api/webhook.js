// xyOps API Layer - Web Hooks
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const assert = require("assert");
const async = require('async');
const Tools = require("pixl-tools");
const jexl = require('jexl');

class WebHooks {
	
	api_get_web_hooks(args, callback) {
		// get list of all web hooks
		var self = this;
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			// return items and list header
			callback({
				code: 0,
				rows: self.web_hooks,
				list: { length: self.web_hooks.length }
			});
			
		} ); // loaded session
	}
	
	api_get_web_hook(args, callback) {
		// get single web hook for editing
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var web_hook = Tools.findObject( self.web_hooks, { id: params.id } );
			if (!web_hook) return self.doError('notfound', "Failed to locate web hook: " + params.id, callback);
			
			// success, return item
			callback({ code: 0, web_hook: web_hook });
			
		} ); // loaded session
	}
	
	api_create_web_hook(args, callback) {
		// add new web hook
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// auto-generate unique ID if not specified
		if (!params.id) params.id = Tools.generateShortID('w');
		
		if (!this.requireValidWebHookParams(params, true, callback)) return;
		
		if (!('enabled' in params)) params.enabled = true;
		if (!params.body) params.body = '';
		if (!('timeout' in params)) params.timeout = 30;
		if (!params.retries) params.retries = 0;
		if (!params.follow) params.follow = false;
		if (!params.ssl_cert_bypass) params.ssl_cert_bypass = false;
		if (!params.max_per_day) params.max_per_day = 0;
		if (!params.notes) params.notes = '';
		if (!params.icon) params.icon = '';
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'create_web_hooks', callback)) return;
			
			args.user = user;
			args.session = session;
			
			params.username = user.username || user.id;
			params.created = params.modified = Tools.timeNow(true);
			params.revision = 1;
			
			// web hook id must be unique
			if (Tools.findObject(self.web_hooks, { id: params.id })) {
				return self.doError('web_hook', "That Web Hook ID already exists: " + params.id, callback);
			}
			
			// check syntax of macros in the body, if applicable
			if (params.body) {
				try {
					params.body.replace( /\{\{(.+?)\}\}/g, function(m_all, m_g1) { jexl.compile( m_g1 ); return m_all; } );
				}
				catch (err) {
					return self.doError('web_hook', "Failed to compile macro in body: " + params.id + ": " + err, callback);
				}
			}
			
			self.logAPI(6, "Creating new web hook: " + params.title, params);
			
			self.storage.listPush( 'global/web_hooks', params, function(err) {
				if (err) {
					return self.doError('web_hook', "Failed to create web hook: " + err, callback);
				}
				
				self.logAPI(6, "Successfully created web hook: " + params.title, params);
				self.logTransaction('web_hook_create', params.title, self.getClientInfo(args, { web_hook: params, keywords: [ params.id ] }));
				
				// add to in-memory cache
				self.web_hooks.push( Tools.copyHash(params, true) );
				
				// send api response
				callback({ code: 0, web_hook: params });
				
				// update all users
				self.doUserBroadcastAll('update', { web_hooks: self.web_hooks });
				
			} ); // listPush
		} ); // loadSession
	}
	
	api_update_web_hook(args, callback) {
		// update existing web hook
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireValidWebHookParams(params, false, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_web_hooks', callback)) return;
			
			args.user = user;
			args.session = session;
			
			// check syntax of macros in the body, if applicable
			if (params.body) {
				try {
					params.body.replace( /\{\{(.+?)\}\}/g, function(m_all, m_g1) { jexl.compile( m_g1 ); return m_all; } );
				}
				catch (err) {
					return self.doError('web_hook', "Failed to compile macro in body: " + params.id + ": " + err, callback);
				}
			}
			
			params.modified = Tools.timeNow(true);
			params.revision = "+1";
			
			self.logAPI(6, "Updating web hook: " + params.id, params);
			
			self.storage.listFindUpdate( 'global/web_hooks', { id: params.id }, params, function(err, web_hook) {
				if (err) {
					return self.doError('web_hook', "Failed to update web hook: " + err, callback);
				}
				
				self.logAPI(6, "Successfully updated web hook: " + web_hook.title, params);
				self.logTransaction('web_hook_update', web_hook.title, self.getClientInfo(args, { web_hook: web_hook, keywords: [ params.id ] }));
				
				// update in-memory cache
				Tools.mergeHashInto( Tools.findObject( self.web_hooks, { id: params.id } ) || {}, web_hook );
				
				// send api response
				callback({ code: 0 });
				
				// update all users
				self.doUserBroadcastAll('update', { web_hooks: self.web_hooks });
				
			} ); // listFindUpdate
		} ); // loadSession
	}
	
	api_delete_web_hook(args, callback) {
		// delete existing web hook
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
			if (!self.requirePrivilege(user, 'delete_web_hooks', callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(6, "Deleting web hook: " + params.id, params);
			
			self.storage.listFindDelete( 'global/web_hooks', { id: params.id }, function(err, web_hook) {
				if (err) {
					return self.doError('web_hook', "Failed to delete web hook: " + err, callback);
				}
				
				self.logAPI(6, "Successfully deleted web hook: " + web_hook.title, web_hook);
				self.logTransaction('web_hook_delete', web_hook.title, self.getClientInfo(args, { web_hook: web_hook, keywords: [ params.id ] }));
				
				// remove from in-memory cache
				Tools.deleteObject( self.web_hooks, { id: params.id } );
				
				// send api response
				callback({ code: 0 });
				
				// update all users
				self.doUserBroadcastAll('update', { web_hooks: self.web_hooks });
				
			} ); // listFindDelete
		} ); // loadSession
	}
	
	api_test_web_hook(args, callback) {
		// test web hook
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireValidWebHookParams(params, true, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_web_hooks', callback)) return;
			
			args.user = user;
			args.session = session;
			
			// Apply the usual defaults for an ad-hoc test, then overlay saved and supplied values.
			var web_hook = Tools.findObject(self.web_hooks, { id: params.id });
			var combo_hook = Tools.mergeHashes({ body: '', timeout: 30, retries: 0 }, web_hook);
			Tools.mergeHashInto(combo_hook, params);
			if (combo_hook.body == null) combo_hook.body = ''; // older hooks could store a blank body as null
			
			self.logAPI(6, "Testing web hook: " + params.id, combo_hook);
			
			// construct some sample data
			var hook_data = {
				_fallback: "Web Hook Test: " + combo_hook.title // macro substitution fallback value
			};
			
			// The _fallback trick doesn't work inside of JEXL functions, e.g. `&message={{ encode(text) }}`
			// so we have to add some common props here (sigh)
			hook_data.text = hook_data._fallback;
			hook_data.content = hook_data._fallback;
			hook_data.message = hook_data._fallback;
			
			self.fireWebHook(combo_hook, hook_data, function(err, result) {
				if (err) {
					return callback({ code: 'webhook', description: '' + err });
				}
				
				var { resp, data, perf, url, opts, code, description, details } = result;
				
				callback({
					code: 0,
					result: { code, description, details }
				});
			})
		} ); // loadSession
	}
	
	api_fire_job_web_hook(args, callback) {
		// fire web hook in context of a running job
		// auth is combination of job id (must be active), server id (must be active), and hook id (must be valid)
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			job: ['string', /^[a-z0-9_]+$/],
			server: ['string', /^[a-z0-9_]+$/],
			web_hook: ['string', /^[a-z0-9_]+$/],
			auth: ['string', /^[a-f0-9_]+$/],
		}, callback)) return;
		
		if (!this.validateOptionalParams(params, { text: 'string' }, callback)) return;
		
		// Validate the per-server token, or the scoped token passed to a runner,
		// which is derived from the job ID and the per-server token.
		var correct_token_a = Tools.digestHex( params.server + this.config.get('secret_key'), 'sha256' );
		var correct_token_b = Tools.digestHex( params.job + correct_token_a, 'sha256' );
		if (params.auth != correct_token_b) {
			return self.doError('api', "Invalid.", callback); // deliberately vague
		}
		
		// The hook plugin sends the server assigned to the active job.
		var job = Object.hasOwn(this.activeJobs, params.job) && this.activeJobs[ params.job ];
		if (!job || (job.server !== params.server) || !Object.hasOwn(this.servers, params.server)) {
			return this.doError('api', "Invalid.", callback); // deliberately vague
		}
		
		var web_hook = Tools.findObject( this.web_hooks, { id: params.web_hook } );
		if (!web_hook) return this.doError('api', "Invalid.", callback); // deliberately vague
		
		// {"enabled":true,"type":"web_hook","condition":"success","web_hook":"example_hook","text":"Custom: {{ event(job.event) }}"}
		var action = {
			enabled: true,
			type: 'web_hook',
			condition: 'continue',
			web_hook: params.web_hook,
			text: params.text || ''
		};
		
		this.runJobAction(job, action, function() {
			callback(action);
		}); // runJobAction
	}
	
	requireValidWebHookParams(params, full_definition, callback) {
		// Create and test need a full definition. Updates can supply only the changed fields.
		var definition = {
			title: ['string', /\S/],
			method: ['string', /^[a-z]+$/i],
			url: ['string', /^(?:https?:\/\/|\{\{)/i]
		};
		
		if (!this.validateOptionalParams(params, {
			...(full_definition ? {} : definition),
			enabled: 'boolean',
			icon: 'string',
			headers: 'array',
			body: 'string',
			timeout: ['number', '0-86400/any'],
			retries: ['number', '0-999/1'],
			follow: 'boolean',
			ssl_cert_bypass: 'boolean',
			max_per_day: ['number', '0-9999999/1'],
			notes: 'string'
		}, callback)) return false;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/,
			...(full_definition ? definition : {})
		}, callback)) return false;
		
		// Validate literal URLs here. A template URL is resolved when the hook runs.
		if (params.url && !/\{\{.+?\}\}/.test(params.url) && !URL.canParse(params.url)) {
			return this.doError('api', "Malformed parameter value: url", callback);
		}
		
		for (var header of (params.headers || [])) {
			if (!Tools.isaHash(header)) return this.doError('api', "headers must contain only objects.", callback);
			if (!this.requireParams({ name: header.name, value: header.value }, {
				name: ['string', /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/],
				value: ['string', /^[\t\x20-\x7E\x80-\xFF]*$/]
			}, callback)) return false;
		}
		return true;
	}
	
}; // class WebHooks

module.exports = WebHooks;
