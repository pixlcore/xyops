// xyOps API Layer - Tickets
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

var fs = require('fs');
var assert = require("assert");
var Path = require('path');
var async = require('async');
var Tools = require("pixl-tools");

class Tickets {
	
	api_get_ticket(args, callback) {
		// load single ticket using id or number
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!params.id && !params.num) {
			return this.doError('ticket', 'ticket.lookup_required', {}, callback);
		}
		
		if (('id' in params) && !this.requireParams({ id: params.id }, { id: /^[a-z0-9_]+$/ }, callback)) return;
		
		if (!this.validateOptionalParams(params, { num: [/^(number|string)$/, /^\d+$/] }, callback)) return;
		
		if ('num' in params) {
			params.num = Number(params.num);
			if (!Number.isSafeInteger(params.num) || (params.num < 1)) {
				return this.doError('api', 'parameter.positive_integer', { field: 'num' }, callback);
			}
		}
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			if (params.id) {
				self.unbase.get( 'tickets', params.id, function(err, record) {
					if (err) return self.doError('notfound', 'ticket.load_failed', { id: params.id, error: String(err.message || err) }, callback);
					if (!self.requireCategoryPrivilege(user, record.category, callback)) return;
					callback({ code: 0, ticket: record });
				}); // unbase.get
			}
			else if (params.num) {
				self.unbaseSearch( 'tickets', 'num:' + params.num, { offset:0, limit:1 }, function(err, results) {
					if (err) return self.doError('ticket', 'ticket.load_failed', { id: `#${params.num}`, error: String(err.message || err) }, callback);
					if (!results || !results.records || !results.records[0] || !results.records[0].num) {
						return self.doError('notfound', 'ticket.not_found', { id: params.num }, callback);
					}
					if (!self.requireCategoryPrivilege(user, results.records[0].category, callback)) return;
					callback({ code: 0, ticket:  results.records[0] });
				}); // unbaseSearch
			}
		}); // loadSession
	}
	
	api_get_tickets(args, callback) {
		// get info about multiple tickets
		// results are pruned unless verbose is set!
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		var tickets = {};
		if (!this.requireMaster(args, callback)) return;
		
		// GET callers send a comma-separated list, while JSON callers can send an array.
		if (typeof(params.ids) == 'string') params.ids = params.ids.split(/,\s*/);
		if (!this.requireParams({ ids: params.ids }, { ids: 'array' }, callback)) return;
		
		if (!params.ids.length || params.ids.some( function(id) {
			return (typeof(id) != 'string') || !/^[a-z0-9_]+$/.test(id) || Tools.MATCH_BAD_KEY.test(id);
		} )) {
			return this.doError('api', 'ticket.ids_required', {}, callback);
		}
		
		if (!this.validateOptionalParams(params, { verbose: 'boolean-like' }, callback)) return;
		var verbose = /^(?:true|1)$/.test(params.verbose);
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			async.eachLimit( params.ids, self.storage.concurrency,
				function(id, callback) {
					self.unbase.get( 'tickets', id, function(err, ticket) {
						tickets[id] = ticket || { err };
						callback();
					}); // unbase.get
				},
				function() {
					self.setCacheResponse(args, self.config.get('ttl'));
					
					// Convert tickets to an array while preserving exactly one response
					// position per requested ID.  Missing and inaccessible tickets use
					// the same generic placeholder so resource existence is not disclosed.
					var cats = self.getComputedCategories(user);
					var final_tickets = params.ids.map( function(id) {
						var ticket = tickets[id];
						if (!ticket || ticket.err || (cats.length && !cats.includes(ticket.category))) {
							return { err: self.getErrorMessage('ticket.not_found', { id }) };
						}
						return verbose ? ticket : Tools.copyHashRemoveKeys(ticket, { body: 1, changes: 1 });
					} );
					
					callback({ 
						code: 0, 
						tickets: final_tickets
					});
				}
			); // eachLimit
		}); // loadSession
	}
	
	api_search_tickets(args, callback) {
		// search for tickets
		// { query, offset, limit, sort_by, sort_dir }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!this.requireSimpleSearchQuery(params.query, callback)) return;
		if (!this.validateSearchPagination(params, callback)) return;
		if (!this.validateOptionalParams(params, { compact: 'boolean-like', count: 'boolean-like' }, callback)) return;
		
		params.offset = parseInt( params.offset || 0 );
		params.limit = parseInt( params.limit || 1 );
		
		if (!params.sort_by) params.sort_by = '_id';
		if (!params.sort_dir) params.sort_dir = -1;
		if (!params.query) params.query = '';
		
		var compact = /^(?:true|1)$/.test(params.compact);
		delete params.compact;
		
		// Count-only searches ask Unbase to skip loading the ticket records.
		var count = /^(?:true|1)$/.test(params.count);
		params.ids = count;
		delete params.count;
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var privs = self.getComputedPrivileges(user);
			if (!privs.admin) {
				// if user has limited category access, augment search query accordingly
				var cats = self.getComputedCategories(user);
				if (cats.length) {
					params.query = self.sanitizeSearchQuery(params.query) + ' category:' + cats.join('|');
				}
				
				// if user is limited, prevent `#id:` unbase shortcut
				if (cats.length) params.query = String(params.query).replace(/^\s*\#id\:\S+/i, '');
			} // non-admin
			
			if (!params.query) params.query = '*';
			params.username = user.username || user.id;
			
			if (count && Object.hasOwn(self.ticketQueryCountCache, params.query)) {
				// fresh cache hit, return quickly
				var total = self.ticketQueryCountCache[params.query];
				self.logAPI(9, "Ticket search count cache hit", { query: params.query, total: total });
				return callback({ code: 0, list: { length: total } });
			}
			
			self.unbaseSearch( 'tickets', params.query, params, function(err, results) {
				if (err) return self.doError('ticket', 'db_search_failed', { error: String(err) }, callback);
				
				if (compact && results.total && !count) {
					// scrub verbose params
					results.records = results.records.map( function(record) {
						var compact_record = Tools.copyHashRemoveKeys(record, { body: 1 });
						compact_record.changes = record.changes ? record.changes.length : 0;
						return compact_record;
					});
				}
				
				if (count) {
					// count only, no ticket records
					results.records = null;
					self.ticketQueryCountCache[params.query] = results.total;
					self.logAPI(9, "Ticket search count cache miss", { query: params.query, total: results.total });
				}
				
				self.setCacheResponse(args, self.config.get('ttl'));
				
				// make response compatible with UI pagination tools
				callback({
					code: 0,
					rows: results.records,
					list: { length: results.total || 0 }
				});
				
				self.updateDailyStat( 'search', 1 );
			}); // unbaseSearch
		}); // loadSession
	}
	
	api_create_ticket(args, callback) {
		// add new ticket
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.unpackInlineJSON(params, callback)) return;
		
		// auto-generate unique ID (do not allow user to specify)
		params.id = Tools.generateShortID('t');
		
		// attachment metadata is managed by the upload APIs and multipart handler
		delete params.files;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/,
			subject: /\S/
		}, callback)) return;
		
		if (!this.requireValidTicketParams(params, callback)) return;
		
		if (!this.validateOptionalParams(params, {
			template: ['string', /^(?:job|alert)?$/]
		}, callback)) return;
		
		if (params.template && !this.requireParams(params, {
			[params.template]: ['string', /^[a-z0-9_]+$/]
		}, callback)) return;
		
		if (params.template == 'alert') {
			// Active job metadata is supplied by the internal alert action.
			delete params.active_jobs;
		}
		
		if (!this.validateFiles(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'create_tickets', callback)) return;
			if (!self.requireCategoryPrivilege(user, params.category, callback)) return;
			
			args.user = user;
			args.session = session;
			
			params.num = self.getState('next_ticket_num') || 1;
			params.created = params.modified = Tools.timeNow(true);
			
			// create first change
			params.changes = [{
				type: 'change',
				username: user.username || user.id,
				date: params.created,
				key: 'created'
			}];
			
			// massage params
			if (!params.username) params.username = user.username || user.id;
			params.assignees = params.assignees || [];
			
			if (!params.body) params.body = '';
			if (!params.status) params.status = 'open';
			if (!params.due) params.due = 0;
			if (!params.cc) params.cc = [];
			if (!params.notify) params.notify = [];
			if (!params.tags) params.tags = [];
			
			if (params.body) params.body = self.sanitizeMarkdown( params.body );
			
			self.logAPI(6, "Creating new ticket: " + params.id, params);
			
			async.series([
				function(callback) {
					// optionally generate ticket body from job or alert template
					if (!params.template) return callback();
					var func = 'generateTicketBody_' + params.template;
					delete params.template;
					self[func](params, user, callback);
				},
				function(callback) {
					// upload files and add to ticket if provided
					if (!args.files || !Tools.firstKey(args.files)) return callback();
					
					var exp_epoch = Tools.timeNow(true) + Tools.getSecondsFromText( self.config.get('file_expiration') );
					var storage_key_prefix = 'files/tickets/' + params.id + '/' + (user.username || user.id) + '/' + Tools.generateUniqueBase64(32);
					params.files = [];
					
					async.eachSeries( Object.values(args.files),
						function(file, callback) {
							// process single file upload
							var temp_file = file.path;
							var filename = self.cleanFilename( Path.basename(file.name) );
							var url_filename = self.cleanURLFilename( Path.basename(file.name) );
							var storage_key = storage_key_prefix + '/' + url_filename;
							
							// storage key must have a file extension to be considered binary
							if (!self.storage.isBinaryKey(storage_key)) storage_key += '.bin';
							
							self.storage.putStream( storage_key, fs.createReadStream(temp_file), function(err) {
								if (err) return callback(err);
								
								params.files.push({
									id: Tools.generateShortID('f'),
									date: Tools.timeNow(true),
									filename: filename, 
									path: storage_key, 
									size: file.size,
									username: user.username || user.id,
									ticket: params.id
								});
								
								// set expiration date for file (fires off background task)
								self.storage.expire( storage_key, exp_epoch );
								
								callback();
							} ); // putStream
						},
						callback
					); // async.eachSeries
				}
			],
			function(err) {
				if (err) return self.doError('ticket', 'ticket.create_failed', { error: String(err) }, callback);
				
				// finally insert ticket to db
				self.unbase.insert( { index: 'tickets', id: params.id, data: params, fast: true }, function(err) {
					// record is partially indexed
					if (err) return self.doError('ticket', 'ticket.create_failed', { error: String(err) }, callback);
					
					callback({ code: 0, ticket: params });
					
					self.logAPI(6, "Successfully created ticket: " + params.id, params);
					self.logTransaction('ticket_create', params.id, self.getClientInfo(args, { 
						ticket: Tools.copyHashRemoveKeys(params, { changes: 1 }), 
						keywords: [ params.id ] 
					}));
					
					// advance ticket number counter
					self.putState('next_ticket_num', params.num + 1);
					
					// send notification immediately for new tickets
					if ((params.status != 'draft') && self.config.getPath('tickets.email_enabled')) {
						self.processDelayedTicketChange({ id: params.id, changes: params.changes });
					}
					
					// notify all users that tickets have changed, and clear count cache
					self.doUserBroadcastAll('tickets_changed', {});
					self.ticketQueryCountCache = {};
					
				} ); // unbase.insert
			}); // async.series
		} ); // loadSession
	}
	
	api_update_ticket(args, callback) {
		// update existing ticket
		// allow for sparse updates
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		
		// Preserve the assigned number, creation time, attachments and history.
		delete params.num;
		delete params.created;
		delete params.files;
		delete params.changes;
		
		if (!this.requireValidTicketParams(params, callback)) return;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_tickets', callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(6, "Updating ticket: " + params.id, params);
			
			var ticket = null;
			var lock_key = 'cpt_' + params.id;
			
			async.series([
				function(callback) {
					// acquire ex lock for ticket
					self.storage.lock( lock_key, true, callback );
				},
				function(callback) {
					// load ticket
					self.unbase.get( 'tickets', params.id, function(err, record) {
						if (err) return callback(err);
						ticket = record;
						callback();
					}); // unbase.get
				}
			], 
			function(err) {
				if (err) {
					self.storage.unlock( lock_key );
					return self.doError('ticket', 'ticket.load_failed', { id: params.id, error: String(err) }, callback);
				}
				
				if (!self.requireCategoryPrivilege(user, ticket.category, callback)) { self.storage.unlock( lock_key ); return; }
				if (('category' in params) && !self.requireCategoryPrivilege(user, params.category, callback)) { self.storage.unlock( lock_key ); return; }
				
				var now = Tools.timeNow(true);
				params.modified = now;
				
				if (params.body) {
					params.body = self.sanitizeMarkdown( params.body );
				}
				
				// detect changes here, create list, pass down to trigger system
				var changes = self.detectTicketChanges(args, ticket, params);
				if (changes.length) {
					params.changes = self.pruneRedundantChanges( (ticket.changes || []).concat( changes ) );
				}
				
				// perform database update
				self.unbase.update( { index: 'tickets', id: params.id, data: params, fast: true }, function(err, ticket) {
					self.storage.unlock( lock_key );
					if (err) {
						return self.doError('ticket', 'ticket.update_failed', { id: params.id, error: String(err) }, callback);
					}
					
					callback({ code: 0, ticket });
					
					self.logAPI(6, "Successfully updated ticket: " + params.id, params);
					self.logTransaction('ticket_update', params.id, self.getClientInfo(args, { 
						ticket: Tools.copyHashRemoveKeys( ticket, { changes: 1 } ), 
						keywords: [ params.id ] 
					}));
					
					// buffer changes for delayed notification
					self.processTicketChange(params.id, changes);
					
					// send update to users on the ticket page(s)
					self.doPageRestrictedBroadcast( 'Tickets?id=' + ticket.id, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
					self.doPageRestrictedBroadcast( 'Tickets?num=' + ticket.num, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
					
					// notify all users that tickets have changed, and clear count cache
					self.doUserBroadcastAll('tickets_changed', {});
					self.ticketQueryCountCache = {};
				}); // unbase.update
			}); // async.series
		} ); // loadSession
	}
	
	api_add_ticket_change(args, callback) {
		// add change to ticket (e.g. comment)
		// change: { type, body? }
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/,
			change: 'object'
		}, callback)) return;
		
		var change = params.change;
		if (!this.requireValidTicketChange(change, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_tickets', callback)) return;
			
			args.user = user;
			args.session = session;
			
			change.id = Tools.generateShortID('c');
			change.username = user.username || user.id;
			change.date = Tools.timeNow(true);
			delete change.edited;
			
			if (change.body) {
				change.body = self.sanitizeMarkdown( change.body );
			}
			
			self.logAPI(6, "Updating ticket: " + params.id, params);
			
			var ticket = null;
			var lock_key = 'cpt_' + params.id;
			
			async.series([
				function(callback) {
					// acquire ex lock for ticket
					self.storage.lock( lock_key, true, callback );
				},
				function(callback) {
					// load ticket
					self.unbase.get( 'tickets', params.id, function(err, record) {
						if (err) return callback(err);
						ticket = record;
						callback();
					}); // unbase.get
				}
			], 
			function(err) {
				if (err) {
					self.storage.unlock( lock_key );
					return self.doError('ticket', 'ticket.load_failed', { id: params.id, error: String(err) }, callback);
				}
				
				if (!self.requireCategoryPrivilege(user, ticket.category, callback)) { self.storage.unlock( lock_key ); return; }
				
				var updates = {
					modified: Tools.timeNow(true),
					changes: (ticket.changes || []).concat(change)
				};
				
				// perform database update
				self.unbase.update( { index: 'tickets', id: params.id, data: updates, fast: true }, function(err, ticket) {
					self.storage.unlock( lock_key );
					if (err) {
						return self.doError('ticket', 'ticket.update_failed', { id: params.id, error: String(err) }, callback);
					}
					
					callback({ code: 0, ticket });
					
					self.logAPI(6, "Successfully updated ticket: " + params.id, params);
					self.logTransaction('ticket_add_change', params.id, self.getClientInfo(args, { 
						ticket: { id: ticket.id, num: ticket.num, subject: ticket.subject },
						change: change, 
						keywords: [ params.id ] 
					}));
					
					// buffer changes for delayed notification
					self.processTicketChange(params.id, [change]);
					
					// send update to users on the ticket page(s)
					self.doPageRestrictedBroadcast( 'Tickets?id=' + ticket.id, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
					self.doPageRestrictedBroadcast( 'Tickets?num=' + ticket.num, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
				}); // unbase.update
			}); // async.series
			
		} ); // loadSession
	}
	
	api_update_ticket_change(args, callback) {
		// update or delete change in ticket (e.g. comment)
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/,
			change_id: ['string', /^\w+$/]
		}, callback)) return;
		
		if (!this.validateOptionalParams(params, { delete: 'boolean-like', change: 'object' }, callback)) return;
		
		var deleting = /^(?:true|1)$/.test(params.delete);
		if (!deleting && !this.requireParams({ change: params.change }, { change: 'object' }, callback)) return;
		
		var change_id = params.change_id;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_tickets', callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(6, "Updating ticket: " + params.id, params);
			
			var ticket = null;
			var lock_key = 'cpt_' + params.id;
			
			async.series([
				function(callback) {
					// acquire ex lock for ticket
					self.storage.lock( lock_key, true, callback );
				},
				function(callback) {
					// load ticket
					self.unbase.get( 'tickets', params.id, function(err, record) {
						if (err) return callback(err);
						ticket = record;
						callback();
					}); // unbase.get
				}
			], 
			function(err) {
				if (err) {
					self.storage.unlock( lock_key );
					return self.doError('ticket', 'ticket.load_failed', { id: params.id, error: String(err) }, callback);
				}
				
				if (!self.requireCategoryPrivilege(user, ticket.category, callback)) { self.storage.unlock( lock_key ); return; }
				
				var old_change = Tools.findObject( ticket.changes, { id: change_id } );
				if (!old_change) {
					self.storage.unlock( lock_key );
					return self.doError('ticket', 'ticket.change_not_found', { change: params.id + '/' + change_id }, callback);
				}
				// check username or ensure admin
				var username = user.username || user.id;
				var privs = self.getComputedPrivileges(user);
				if ((old_change.username != username) && !privs.admin) {
					self.storage.unlock( lock_key );
					return self.doError('ticket', 'ticket.comment_update_denied', {}, callback);
				}
				
				var changes = [];
				var now = Tools.timeNow(true);
				var updates = { modified: now, changes: ticket.changes.slice() };
				var activity_change;
				
				if (deleting) {
					// delete change
					Tools.deleteObject( updates.changes, { id: change_id } );
					
					// add change for deletion (if not a draft)
					if (ticket.status != 'draft') {
						updates.changes.push({
							type: 'change',
							username: username,
							date: now,
							key: 'delete'
							// description: "deleted comment."
						});
						changes = updates.changes.slice(-1);
					}
					
					activity_change = Tools.mergeHashes(old_change, { delete: true });
				}
				else {
					// Validate the merged change so sparse edits can use the stored type and key.
					var change = {
						...old_change,
						...params.change,
						id: old_change.id,
						username: old_change.username,
						date: old_change.date,
						edited: now
					};
					if (!self.requireValidTicketChange(change, callback)) {
						self.storage.unlock( lock_key );
						return;
					}
					if (params.change.body) {
						change.body = self.sanitizeMarkdown( change.body );
					}
					updates.changes[ updates.changes.indexOf(old_change) ] = change;
					activity_change = change;
				}
				
				// perform database update
				self.unbase.update( { index: 'tickets', id: params.id, data: updates, fast: true }, function(err, ticket) {
					self.storage.unlock( lock_key );
					if (err) {
						return self.doError('ticket', 'ticket.update_failed', { id: params.id, error: String(err) }, callback);
					}
					
					callback({ code: 0, ticket });
					
					self.logAPI(6, "Successfully updated ticket: " + params.id, params);
					self.logTransaction('ticket_update_change', params.id, self.getClientInfo(args, { 
						ticket: { id: ticket.id, num: ticket.num, subject: ticket.subject },
						change: activity_change, 
						keywords: [ params.id ] 
					}));
					
					// buffer changes for delayed notification
					self.processTicketChange(params.id, changes);
					
					// send update to users on the ticket page(s)
					self.doPageRestrictedBroadcast( 'Tickets?id=' + ticket.id, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
					self.doPageRestrictedBroadcast( 'Tickets?num=' + ticket.num, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
				}); // unbase.update
			}); // async.series
		} ); // loadSession
	}
	
	api_upload_user_ticket_files(args, callback) {
		// upload files for ticket, used inside of codemirror editor
		// add `save` param to add to the ticket
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		var exp_epoch = Tools.timeNow(true) + Tools.getSecondsFromText( this.config.get('file_expiration') );
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateFiles(args, callback)) return;
		
		if (!args.files || !Tools.firstKey(args.files)) {
			return this.doError('file', 'upload.data_missing', {}, callback);
		}
		
		if (!this.unpackInlineJSON(params, callback)) return;
		
		if (!this.requireParams(params, {
			ticket: ['string', /^\w+$/]
		}, callback)) return;
		
		if (!this.validateOptionalParams(params, { save: 'boolean-like' }, callback)) return;
		
		var save = /^(?:true|1)$/.test(params.save);
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_tickets', callback)) return;
			
			var storage_key_prefix = 'files/tickets/' + params.ticket + '/' + (user.username || user.id) + '/' + Tools.generateUniqueBase64(32);
			var files = [];
			
			async.eachSeries( Object.values(args.files),
				function(file, callback) {
					// process single file upload
					var temp_file = file.path;
					var filename = self.cleanFilename( Path.basename(file.name) );
					var url_filename = self.cleanURLFilename( Path.basename(file.name) );
					var storage_key = storage_key_prefix + '/' + url_filename;
					
					// storage key must have a file extension to be considered binary
					if (!self.storage.isBinaryKey(storage_key)) storage_key += '.bin';
					
					self.storage.putStream( storage_key, fs.createReadStream(temp_file), function(err) {
						if (err) return callback(err);
						
						files.push({
							id: Tools.generateShortID('f'),
							date: Tools.timeNow(true),
							filename: filename, 
							path: storage_key, 
							size: file.size,
							username: user.username || user.id,
							ticket: params.ticket
						});
						
						// set expiration date for file (fires off background task)
						self.storage.expire( storage_key, exp_epoch );
						
						callback();
					} ); // putStream
				},
				function(err) {
					if (err) return self.doError('file', 'ticket.upload_process_failed', { error: String(err) }, callback);
					if (!save) return callback({ code: 0, files: files });
					
					// save files to ticket
					self.unbase.update( 'tickets', params.ticket, function(ticket) {
						// perform updates here or bail out (inside unbase lock block)
						if (!self.requireCategoryPrivilege(user, ticket.category, callback)) {
							return false; // false triggers 'ABORT' flow below
						}
						
						self.logAPI(5, "Adding files to ticket: " + params.ticket, files);
						if (!ticket.files) ticket.files = [];
						ticket.files = ticket.files.concat( files );
						
						return { files: ticket.files };
					}, 
					function(err, ticket) {
						// done with update (and unlocked)
						if (err && (err === "ABORT")) return; // update was aborted and callback was handled
						if (err) return self.doError('job', 'ticket.update_failed', { id: params.ticket, error: String(err) }, callback);
						
						callback({ code: 0, files: ticket.files });
						
						// send update to users on the ticket page(s)
						self.doPageRestrictedBroadcast( 'Tickets?id=' + ticket.id, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
						self.doPageRestrictedBroadcast( 'Tickets?num=' + ticket.num, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
					} ); // unbase.update
				}
			); // async.eachSeries
		} ); // loaded session
	}
	
	api_delete_ticket_file(args, callback) {
		// delete file from ticket
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/,
			path: ['string', /^files\/\S+$/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_tickets', callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(6, "Deleting ticket file: " + params.path, params);
			
			self.unbase.update( 'tickets', params.id, function(ticket) {
				// perform updates here or bail out (inside unbase lock block)
				if (!self.requireCategoryPrivilege(user, ticket.category, callback)) {
					return false; // false triggers 'ABORT' flow below
				}
				
				if (!ticket.files) ticket.files = [];
				if (!Tools.deleteObject(ticket.files, { path: params.path })) {
					return self.doError('ticket', 'ticket.file_not_found', { path: params.path }, callback);
				}
				
				return { files: ticket.files };
			}, 
			function(err, ticket) {
				// done with update (and unlocked)
				if (err && (err === "ABORT")) return; // update was aborted and callback was handled
				if (err) return self.doError('job', 'ticket.update_failed', { id: params.id, error: String(err) }, callback);
				
				// now delete actual file
				self.storage.delete( params.path, function(err) {
					if (err) return self.doError('ticket', 'ticket.file_delete_failed', { path: params.path, error: String(err) }, callback);
					callback({ code: 0, files: ticket.files });
					
					// send update to users on the ticket page(s)
					self.doPageRestrictedBroadcast( 'Tickets?id=' + ticket.id, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
					self.doPageRestrictedBroadcast( 'Tickets?num=' + ticket.num, 'ticket_updated', { ticket, username: user.username || user.id }, ticket );
				}); // storage.delete
			} ); // unbase.update
		}); // loadSession
	}
	
	api_delete_ticket(args, callback) {
		// delete existing ticket
		// (this API waits for the full unbase unindex)
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		
		if (!this.requireParams(params, {
			id: /^[a-z0-9_]+$/
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'delete_tickets', callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(6, "Deleting ticket: " + params.id, params);
			
			// first get existing ticket
			self.unbase.get( 'tickets', params.id, function(err, old) {
				if (err) return self.doError('ticket', 'ticket.delete_failed', { id: params.id, error: String(err) }, callback);
				
				if (!self.requireCategoryPrivilege(user, old.category, callback)) return;
				
				self.unbase.delete( 'tickets', params.id, function(err) {
					if (err) return self.doError('ticket', 'ticket.delete_failed', { id: params.id, error: String(err) }, callback);
					callback({ code: 0 });
					
					self.logTransaction('ticket_delete', params.id, self.getClientInfo(args, { 
						params: params, 
						ticket: Tools.copyHashRemoveKeys(old, { changes: 1 }), 
						keywords: [ params.id ]
					}));
					
					// notify all users that tickets have changed, and clear count cache
					self.doUserBroadcastAll('tickets_changed', {});
					self.ticketQueryCountCache = {};
					
					// spawn quiet background job to cleanup jobs that reference the deleted ticket
					self.dbSearchUpdate({
						index: 'jobs',
						query: 'tickets:' + params.id,
						title: self.config.getPath('ui.server.misc.job_titles.ticket_job_bulk_update'),
						username: user.username || user.id,
						quiet: true, // no notification or counter widget
						
						iterator: function(job, callback) {
							// strip our ticket out of job ticket list
							if (job.tickets && job.tickets.includes(params.id)) {
								job.tickets.splice( job.tickets.indexOf(params.id), 1 );
								callback(null, true);
							}
							else callback();
						}
					}); // dbSearchUpdate (jobs)
					
					// and another background job for cleaning up alerts, same reason
					self.dbSearchUpdate({
						index: 'alerts',
						query: 'tickets:' + params.id,
						title: self.config.getPath('ui.server.misc.job_titles.ticket_alert_bulk_update'),
						username: user.username || user.id,
						quiet: true, // no notification or counter widget
						
						iterator: function(alert, callback) {
							// strip our ticket out of alert ticket list
							if (alert.tickets && alert.tickets.includes(params.id)) {
								alert.tickets.splice( alert.tickets.indexOf(params.id), 1 );
								callback(null, true);
							}
							else callback();
						}
					}); // dbSearchUpdate (alerts)
					
				} ); // unbase.delete
			} ); // unbase.get
		} ); // loadSession
	}
	
	generateTicketBody_job(params, user, callback) {
		// generate ticket body from markdown email template, given job id
		var self = this;
		var job = null;
		var template = null;
		var now = Tools.timeNow(true);
		
		var job_id = params.job;
		if (!job_id) return callback( new Error(this.getErrorMessage('parameter.required', { field: 'job' })) );
		delete params.job;
		
		async.series([
			function(callback) {
				// load job or pull from active
				if (self.activeJobs[job_id]) {
					job = Tools.mergeHashes( self.activeJobs[job_id], self.jobDetails[job_id] || {} );
					return callback();
				}
				
				// load job from storage
				self.unbase.get( 'jobs', job_id, function(err, data) {
					if (err) return callback(err);
					job = data;
					callback();
				} );
			},
			function(callback) {
				// Use the local Markdown override or the bundled catalog template.
				self.loadMailTemplate( job.code ? 'job_fail' : 'job_success', function(err, contents) {
					if (err) return callback(err);
					template = contents;
					callback();
				});
			}
		],
		function(err) {
			if (err) return callback(err);
			
			// if a user is provided (i.e. from API) must validate job access
			if (user) {
				if (!self.checkCategoryPrivilege(user, job.category)) {
					return callback( new Error( self.getErrorMessage( 'access.category_denied', { id: String(job.category) } ) ) );
				}
				if (!self.checkTargetPrivilege(user, job.targets || [])) {
					return callback( new Error( self.getErrorMessage( 'access.targets_denied', { targets: (job.targets || []).join(', ') } ) ) );
				}
			}
			
			var ui = self.config.getPath('ui.server.misc.ticket_templates');
			var not_available = self.config.getPath('ui.server.misc.not_available_short');
			
			// get job hook data to fill markdown template macros
			var mail_args = self.getJobHookData(job, { condition: job.code ? 'error' : 'success' });
			mail_args.display.date_time = (new Date( (job.completed || now) * 1000 )).toString();
			
			// add selected config props to args
			mail_args.config = {
				client: self.config.get('client')
			};
			
			// include the job log excerpt
			mail_args.log_excerpt = Tools.stripANSI( job.output || not_available );
			mail_args.log_excerpt = mail_args.log_excerpt.replace(/(^|\n)\`\`\`/g, ''); // disallow breaking out of fenced code block
			mail_args.log_excerpt = mail_args.log_excerpt.trim() + "\n";
			
			// snip center out for display purposes
			var lines = mail_args.log_excerpt.trim().split(/\n/);
			if (lines.length > 20) {
				var start_lines = lines.slice(0, 10);
				var end_lines = lines.slice(-10);
				mail_args.log_excerpt = [ ...start_lines, ui.log_snip, ...end_lines ].join("\n") + "\n";
			}
			
			// strip html comments out of template, and trim
			template = template.replace(/<[^>]*>/g, '').trim() + "\n";
			
			// compose body
			params.body = self.messageSub( template, mail_args, not_available, function(value) {
				if ((typeof(value) == 'string') && (value.length == 0)) return not_available;
				else return value;
			} );
			
			// compose subject if missing (i.e. call from action)
			if (!params.subject) {
				var subject = job.code ? ui.job_failed_subject : ui.job_succeeded_subject;
				params.subject = Tools.sub(subject, {
					id: String(job.id),
					code: job.code,
					event: mail_args.event ? String(mail_args.event.title) : not_available
				}, true);
			}
			
			// all done
			callback();
		}); // async.series
	}
	
	generateTicketBody_alert(params, user, callback) {
		// generate ticket body from markdown email template, given alert invocation id
		var self = this;
		var now = Tools.timeNow(true);
		var alert = null;
		var template = null;
		var host_data = null;
		var server = null;
		
		var alert_id = params.alert;
		if (!alert_id) return callback( new Error(this.getErrorMessage('parameter.required', { field: 'alert' })) );
		delete params.alert;
		
		var active_jobs = params.active_jobs || null;
		delete params.active_jobs;
		
		async.series([
			function(callback) {
				// load alert from storage
				self.unbase.get( 'alerts', alert_id, function(err, data) {
					if (err) return callback(err);
					alert = data;
					
					// API callers must be able to read this alert invocation.
					if (user && !self.getUserLimitedAlerts(self.getComputedUser(user), [alert]).length) {
						return callback( new Error( self.getErrorMessage('alert_invocation.not_found', { id: alert_id }) ) );
					}
					
					callback();
				} );
			},
			function(callback) {
				// load server host data (params)
				var host_key = 'hosts/' + alert.server + '/data';
				self.storage.get( host_key, function(err, data) {
					if (err) return callback(err);
					host_data = data;
					callback();
				} );
			},
			function(callback) {
				// load server record too (might be in memory)
				if (self.servers[alert.server]) {
					server = self.servers[alert.server];
					return callback();
				}
				
				// server is offline, load from unbase instead
				self.unbase.get( 'servers', alert.server, function(err, data) {
					if (err) return callback(err);
					server = data;
					callback();
				} );
			},
			function(callback) {
				// Use the local Markdown override or the bundled catalog template.
				self.loadMailTemplate( 'alert_new', function(err, contents) {
					if (err) return callback(err);
					template = contents;
					callback();
				});
			}
		],
		function(err) {
			if (err) return callback(err);
			
			var ui = self.config.getPath('ui.server.misc.ticket_templates');
			var not_available = self.config.getPath('ui.server.misc.not_available_short');
			
			var alert_def = Tools.findObject( self.alerts, { id: alert.alert } );
			if (!alert_def) alert_def = { id: alert.alert, title: Tools.sub(ui.alert_title_fallback, { id: String(alert.alert) }, true) };
			
			var args = {
				template: "alert_new",
				alert_def: alert_def,
				params: host_data,
				server: server,
				alert: alert,
				global_alert: alert,
				elapsed: Math.floor( Math.max( 0, alert.active ? (now - alert.date) : (alert.modified - alert.date) ) ),
				active_jobs
			};
			self.getAlertHookArgs(args);
			
			// strip html comments out of template, and trim
			template = template.replace(/<[^>]*>/g, '').trim() + "\n";
			
			// compose body
			params.body = self.messageSub( template, args, not_available, function(value) {
				if ((typeof(value) == 'string') && (value.length == 0)) return not_available;
				else return value;
			} );
			
			// compose subject if missing (i.e. call from action)
			if (!params.subject) {
				params.subject = Tools.sub(ui.alert_subject, { alert: String(alert_def.title), server: String(args.nice_server) }, true);
			}
			
			// all done
			callback();
		}); // async.series
	}
	
	requireValidTicketChange(change, callback) {
		// validate ticket change fields
		if (!this.requireParams({ type: change.type }, { type: ['string', /^(?:change|comment)$/] }, callback)) return false;
		if (!this.validateOptionalParams(change, { key: 'string', body: 'string' }, callback)) return false;
		if ((change.type == 'comment') && !this.requireParams({ body: change.body }, { body: 'string' }, callback)) return false;
		
		// Change history renders these values as lists, and notifications use the usernames.
		if (['assignees', 'cc', 'notify', 'tags'].includes(change.key)) {
			if (!Array.isArray(change.value) || change.value.some( item => (typeof(item) != 'string') || !/\S/.test(item) )) {
				return this.doError('api', 'ticket.change_value_not_string_array', { field: change.key }, callback);
			}
		}
		return true;
	}
	
	requireValidTicketParams(params, callback) {
		// Validate known fields on both create and sparse update.
		if (!this.validateOptionalParams(params, {
			subject: 'string',
			body: 'string',
			type: 'string',
			status: 'string',
			category: 'string',
			server: 'string',
			username: 'string',
			due: [/^(number|string)$/],
			assignees: 'array',
			cc: 'array',
			notify: 'array',
			tags: 'array',
			events: 'array'
		}, callback)) return false;
		
		if ('subject' in params) {
			params.subject = params.subject.replace(/<[^>]*>/g, '');
			if (!/\S/.test(params.subject)) return this.doError('api', 'parameter.malformed', { field: 'subject' }, callback);
		}
		
		for (var key of ['assignees', 'cc', 'tags']) {
			if (params[key]?.some( item => (typeof(item) != 'string') || !/\S/.test(item) )) {
				return this.doError('api', 'parameter.non_empty_strings_only', { field: key }, callback);
			}
		}
		if (params.notify?.some( email => (typeof(email) != 'string') || !/^[^\s@,]+@[^\s@,]+$/.test(email) )) {
			return this.doError('api', 'parameter.email_addresses_only', { field: 'notify' }, callback);
		}
		
		if (params.type && !Tools.findObject( this.config.getPath('ui.menus.ticket_types'), { id: params.type } )) {
			return this.doError('ticket', 'ticket.type_unknown', { type: params.type }, callback);
		}
		if (params.status && !Tools.findObject( this.config.getPath('ui.menus.ticket_statuses'), { id: params.status } )) {
			return this.doError('ticket', 'ticket.status_unknown', { status: params.status }, callback);
		}
		
		if ('due' in params) {
			if (typeof(params.due) == 'string') {
				// The UI sends an empty preset for no due date, or a duration such as "7d".
				var due = params.due.trim();
				if (due && !/^(?:\d+|(?:(?:\d+\.?\d*|\.\d+)\s*[smhdwy][a-z]*\s*)+)$/i.test(due)) {
					return this.doError('api', 'parameter.malformed', { field: 'due' }, callback);
				}
				params.due = Tools.getSecondsFromText(due);
			}
			// Timestamps must fit within JavaScript's supported date range.
			if (!Number.isSafeInteger(params.due) || (params.due < 0) || (params.due > 8640000000000)) {
				return this.doError('api', 'parameter.malformed', { field: 'due' }, callback);
			}
			if (params.due && (params.due < 315360000)) {
				// A relative offset is added to the current time, then rounded to midnight.
				params.due = Tools.normalizeTime( Tools.timeNow(true) + params.due, { hour: 0, min: 0, sec: 0 } );
			}
		}
		
		if (params.tags && params.tags.length) {
			for (var idx = 0, len = params.tags.length; idx < len; idx++) {
				var tag = params.tags[idx];
				if (!Tools.findObject(this.tags, { id: tag })) {
					return this.doError('ticket', 'tag.unknown', { tag }, callback);
				}
			} // foreach tag
		} // has tags
		
		if (params.category && !Tools.findObject(this.categories, { id: params.category })) {
			return this.doError('ticket', 'category.not_found', { id: params.category }, callback);
		}
		
		if (params.events && params.events.length) {
			for (var idx = 0, len = params.events.length; idx < len; idx++) {
				var stub = params.events[idx];
				if (!Tools.isaHash(stub)) return this.doError('api', 'parameter.objects_only', { field: 'events' }, callback);
				if (!this.requireParams({ id: stub.id }, { id: /^[a-z0-9_]+$/ }, callback)) return false;
				
				if (!this.validateOptionalParams(stub, {
					targets: 'array',
					algo: 'string',
					tags: 'array',
					params: 'object'
				}, callback)) return false;
				
				for (var key of ['targets', 'tags']) {
					if (stub[key]?.some( item => (typeof(item) != 'string') || !/\S/.test(item) )) {
						return this.doError('api', 'ticket.event_non_empty_strings_only', { field: key }, callback);
					}
				}
				
				var event = Tools.findObject(this.events, { id: stub.id });
				if (!event) return this.doError('ticket', 'event.not_found', { event: stub.id }, callback);
				
				try { this.validateParamValues(stub.params, event.fields); }
				catch (err) { return this.doError('ticket', 'ticket.event_params_invalid', { error: String(err.message) }, callback); }
			} // foreach event
		} // has events
		
		return true;
	}

	
}; // class Tickets

module.exports = Tickets;
