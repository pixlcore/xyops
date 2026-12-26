// xyOps API Layer - Search
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const Path = require('path');
const assert = require("assert");
const zlib = require('zlib');
const readline = require('readline');
const async = require('async');
const UserAgent = require('useragent-ng');
const Tools = require("pixl-tools");

class Search {
	
	validateSearchPagination(params, callback) {
		// HTTP query values may arrive as strings. Check the whole value before parsing.
		if (!this.validateOptionalParams(params, {
			offset: [/^(number|string)$/, /^\d+$/],
			limit: [/^(number|string)$/, /^\d+$/],
			sort_by: 'string',
			sort_dir: [/^(number|string)$/, /^(?:-1|1)$/]
		}, callback)) return false;
		
		for (var key of ['offset', 'limit']) {
			if ((key in params) && !Number.isSafeInteger(Number(params[key]))) {
				return this.doError('api', 'parameter.malformed', { field: key }, callback);
			}
		}
		return true;
	}

	api_search_jobs(args, callback) {
		// search unbase for completed jobs
		// { query, offset, limit, sort_by, sort_dir, verbose, select }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.requireSimpleSearchQuery(params.query, callback)) return;
		if (!this.validateSearchPagination(params, callback)) return;
		
		if (params.select === '') delete params.select;
		else if (typeof(params.select) == 'string') params.select = params.select.split(/,\s*/);
		
		if (!this.validateOptionalParams(params, { verbose: 'boolean-like', select: 'array' }, callback)) return;
		
		if (params.select?.some( key => (typeof(key) != 'string') || !/\S/.test(key) || Tools.MATCH_BAD_KEY.test(key) )) {
			return this.doError('api', 'search.select_invalid', {}, callback);
		}
		var verbose = /^(?:true|1)$/.test(params.verbose);
		
		params.offset = parseInt( params.offset || 0 );
		params.limit = parseInt( params.limit || 1 );
		
		if (!params.sort_by) params.sort_by = '_id';
		if (!params.sort_dir) params.sort_dir = -1;
		if (!params.query) params.query = '';
		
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
				
				// if user has limited group access, augment search query accordingly
				var cgrps = self.getComputedGroups(user);
				if (cgrps.length) {
					params.query = self.sanitizeSearchQuery(params.query) + ' groups:' + cgrps.join('|');
				}
				
				// if user is limited, prevent `#id:` unbase shortcut
				if (cats.length || cgrps.length) params.query = String(params.query).replace(/^\s*\#id\:\S+/i, '');
			} // non-admin
			
			if (!params.query) params.query = '*';
			params.username = user.username || user.id;
			
			self.unbaseSearch( 'jobs', params.query, params, function(err, results) {
				if (err) return self.doError('db', 'db_search_failed', { error: String(err) }, callback);
				if (!results.records) results.records = [];
				
				self.setCacheResponse(args, self.config.get('ttl'));
				
				// prune verbose props unless requested
				if (!verbose && !params.select) results.records.forEach( function(job) {
					delete job.actions;
					delete job.activity;
					delete job.html;
					delete job.limits;
					delete job.procs;
					delete job.conns;
					delete job.table;
					delete job.timelines;
					delete job.input;
					delete job.data;
					delete job.files;
				} );
				
				// optionally select individual properties to include
				if (params.select) {
					results.records = results.records.map( function(job) {
						var out = {};
						params.select.forEach( function(key) {
							if (Object.hasOwn(job, key)) out[key] = job[key];
						});
						return out;
					} );
				}
				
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
	
	api_search_servers(args, callback) {
		// search unbase for historical servers
		// { query, offset, limit, sort_by, sort_dir }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.requireSimpleSearchQuery(params.query, callback)) return;
		if (!this.validateSearchPagination(params, callback)) return;
		
		params.offset = parseInt( params.offset || 0 );
		params.limit = parseInt( params.limit || 1 );
		
		if (!params.sort_by) params.sort_by = '_id';
		if (!params.sort_dir) params.sort_dir = -1;
		if (!params.query) params.query = '';
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var privs = self.getComputedPrivileges(user);
			if (!privs.admin) {
				// if user has limited group access, augment search query accordingly
				var cgrps = self.getComputedGroups(user);
				if (cgrps.length) {
					params.query = self.sanitizeSearchQuery(params.query) + ' groups:' + cgrps.join('|');
				}
				
				// if user is limited, prevent `#id:` unbase shortcut
				if (cgrps.length) params.query = String(params.query).replace(/^\s*\#id\:\S+/i, '');
			} // non-admin
			
			if (!params.query) params.query = '*';
			params.username = user.username || user.id;
			
			self.unbaseSearch( 'servers', params.query, params, function(err, results) {
				if (err) return self.doError('db', 'db_search_failed', { error: String(err) }, callback);
				if (!results.records) results.records = [];
				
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
	
	api_get_server_summaries(args, callback) {
		// get all server field summaries and labels (OSes, CPUs, etc.)
		var self = this;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var index = self.unbase.getIndex('servers');
			var fields = ['os_platform', 'os_distro', 'os_release', 'os_arch', 'cpu_virt', 'cpu_brand', 'cpu_cores'];
			var keys = fields.map( function(field_id) { return index.base_path + '/' + field_id + '/summary'; } );
			
			self.storage.getMulti( keys, function(err, records) {
				if (err) {
					self.logError('db', "Failed to get server summaries: " + err + " (no servers added yet?)", { keys });
					records = [];
				}
				
				// convert array to hash
				var summaries = {};
				fields.forEach( function(field_id, idx) {
					summaries[field_id] = records[idx] || {};
				} );
				
				callback({ code: 0, summaries });
			} ); // getMulti
		}); // loadSession
	}
	
	api_search_alerts(args, callback) {
		// search unbase for historical or active alerts
		// { query, offset, limit, sort_by, sort_dir }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.requireSimpleSearchQuery(params.query, callback)) return;
		if (!this.validateSearchPagination(params, callback)) return;
		
		params.offset = parseInt( params.offset || 0 );
		params.limit = parseInt( params.limit || 1 );
		
		if (!params.sort_by) params.sort_by = '_id';
		if (!params.sort_dir) params.sort_dir = -1;
		if (!params.query) params.query = '';
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var privs = self.getComputedPrivileges(user);
			if (!privs.admin) {
				// if user has limited group access, augment search query accordingly
				var cgrps = self.getComputedGroups(user);
				if (cgrps.length) {
					params.query = self.sanitizeSearchQuery(params.query) + ' groups:' + cgrps.join('|');
				}
				
				// if user is limited, prevent `#id:` unbase shortcut
				if (cgrps.length) params.query = String(params.query).replace(/^\s*\#id\:\S+/i, '');
			} // non-admin
			
			if (!params.query) params.query = '*';
			params.username = user.username || user.id;
			
			self.unbaseSearch( 'alerts', params.query, params, function(err, results) {
				if (err) return self.doError('db', 'db_search_failed', { error: String(err) }, callback);
				if (!results.records) results.records = [];
				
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
	
	api_search_snapshots(args, callback) {
		// search unbase for snapshots
		// { query, offset, limit, sort_by, sort_dir, verbose }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.requireSimpleSearchQuery(params.query, callback)) return;
		if (!this.validateSearchPagination(params, callback)) return;
		if (!this.validateOptionalParams(params, { verbose: 'boolean-like' }, callback)) return;
		
		var verbose = /^(?:true|1)$/.test(params.verbose);
		params.offset = parseInt( params.offset || 0 );
		params.limit = parseInt( params.limit || 1 );
		
		if (!params.sort_by) params.sort_by = '_id';
		if (!params.sort_dir) params.sort_dir = -1;
		if (!params.query) params.query = '';
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var privs = self.getComputedPrivileges(user);
			if (!privs.admin) {
				// if user has limited group access, augment search query accordingly
				var cgrps = self.getComputedGroups(user);
				if (cgrps.length) {
					params.query = self.sanitizeSearchQuery(params.query) + ' groups:' + cgrps.join('|');
				}
				
				// if user is limited, prevent `#id:` unbase shortcut
				if (cgrps.length) params.query = String(params.query).replace(/^\s*\#id\:\S+/i, '');
			} // non-admin
			
			if (!params.query) params.query = '*';
			params.username = user.username || user.id;
			
			self.unbaseSearch( 'snapshots', params.query, params, function(err, results) {
				if (err) return self.doError('db', 'db_search_failed', { error: String(err) }, callback);
				if (!results.records) results.records = [];
				
				self.setCacheResponse(args, self.config.get('ttl'));
				
				// prune verbose props unless requested
				if (!verbose) results.records.forEach( function(snapshot) {
					if (!snapshot.data) snapshot.data = {};
					delete snapshot.data.conns;
					delete snapshot.data.processes;
					delete snapshot.data.mounts;
					delete snapshot.data.commands;
					
					// snapshot may be a group type, so prune those keys too
					delete snapshot.servers;
					delete snapshot.snapshots;
					delete snapshot.group_def;
					delete snapshot.quickmons;
				} );
				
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
	
	api_search_activity(args, callback) {
		// search unbase for activity (audit log) -- admin only
		// { query, offset, limit, sort_by, sort_dir }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateSearchPagination(params, callback)) return;
		if (!this.validateOptionalParams(params, { query: 'string' }, callback)) return;
		
		if (!params.query) params.query = '*';
		params.offset = parseInt( params.offset || 0 );
		params.limit = parseInt( params.limit || 1 );
		
		if (!params.sort_by) params.sort_by = '_id';
		if (!params.sort_dir) params.sort_dir = -1;
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			params.username = user.username || user.id;
			
			self.unbaseSearch( 'activity', params.query, params, function(err, results) {
				if (err) return self.doError('db', 'db_search_failed', { error: String(err) }, callback);
				if (!results.records) results.records = [];
				
				// parse user agents
				results.records.forEach( function(item) {
					if (!item.headers || !item.headers['user-agent']) return;
					var agent = UserAgent.parse( item.headers['user-agent'] );
					item.useragent = agent.toString(); // 'Chrome 15.0.874 / Mac OS X 10.8.1'
					item.useragent = item.useragent.replace(/Mac OS X [\d\.]+/, 'macOS');
					if (item.useragent.match(/\b(Other)\b/)) item.useragent = item.headers['user-agent'];
				});
				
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
	
	api_search_revision_history(args, callback) {
		// search unbase for revision history -- all users
		// { type, query, offset, limit, sort_by, sort_dir }
		var self = this;
		var activity_search_map = this.config.getPath('ui.activity_search_map');
		var activity_descriptions = this.config.getPath('ui.activity_descriptions');
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateSearchPagination(params, callback)) return;
		if (!this.requireParams({ type: params.type }, { type: ['string', /^\w+$/] }, callback)) return;
		if (!this.validateOptionalParams(params, { query: 'string' }, callback)) return;
		
		params.offset = parseInt( params.offset || 0 );
		params.limit = parseInt( params.limit || 1 );
		
		if (!params.sort_by) params.sort_by = '_id';
		if (!params.sort_dir) params.sort_dir = -1;
		
		// sanity checks
		params.query = params.query || '';
		if (params.query.match(/\baction\s*\:/i)) return this.doError('search', 'search.query_invalid', {}, callback);
		if (params.query.match(/^\s*\(/)) return this.doError('search', 'search.query_invalid', {}, callback);
		
		if (!Object.hasOwn(activity_search_map, params.type)) return this.doError('search', 'search.type_invalid', {}, callback);
		if (params.type.match(/^(api_keys|jobs|users|servers|terminals|peers|system)$/)) return this.doError('search', 'search.type_invalid', {}, callback);
		
		var action_re = new RegExp( activity_search_map[params.type] );
		var action_types = [];
		
		for (var key in activity_descriptions) {
			if (key.match(action_re)) action_types.push( key );
		}
		
		params.query = ('action:' + action_types.join('|') + ' ' + params.query).trim();
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			// if user is category or group limited, return empty array (non-error, as to not break the UI)
			var cuser = self.getComputedUser(user);
			if (cuser.categories.length || cuser.groups.length) return callback({ code: 0, rows: [], list: { length: 0 } });
			
			params.username = user.username || user.id;
			
			self.unbaseSearch( 'activity', params.query, params, function(err, results) {
				if (err) return self.doError('db', 'db_search_failed', { error: String(err) }, callback);
				if (!results.records) results.records = [];
				
				// prune results for security
				results.records.forEach( function(record) {
					delete record.ip;
					delete record.ips;
					delete record.headers;
				} );
				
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
	
	api_search_stat_history(args, callback) {
		// grab select stats from global/stats history
		// { offset, limit, path?, key_prefix?, current_day? }
		var self = this;
		
		if (!this.requireMaster(args, callback)) return;
		var params = Tools.mergeHashes( args.params, args.query );
		
		// The day graph uses a negative offset to read the most recent history.
		if (!this.validateOptionalParams(params, {
			offset: [/^(number|string)$/, /^-?\d+$/],
			limit: [/^(number|string)$/, /^\d+$/],
			path: 'string',
			key_prefix: 'string',
			current_day: 'boolean-like'
		}, callback)) return;
		
		params.offset = Number( params.offset || 0 );
		params.limit = Number( params.limit || 1 );
		if (!Number.isSafeInteger(params.offset)) return this.doError('api', 'parameter.malformed', { field: 'offset' }, callback);
		if (!Number.isSafeInteger(params.limit)) return this.doError('api', 'parameter.malformed', { field: 'limit' }, callback);
		var current_day = /^(?:true|1)$/.test(params.current_day);
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			self.storage.listGet( 'global/stats', params.offset, params.limit, function(err, items, list) {
				if (err) return callback({ code: 0, items: [], list: list || { length: 0 } });
				
				if (current_day) {
					// optionally add current day's stats in progress
					items.push( self.stats );
				}
				
				var days = [];
				items.forEach( function(item) {
					var day = { epoch: item.currentDay.timeStart, data: {} };
					var dargs = Tools.getDateArgs( day.epoch );
					day.date = dargs.yyyy_mm_dd;
					
					if (params.path) item = Tools.getPath( item, params.path );
					if (!item) return;
					
					if (params.key_prefix && Tools.isaHash(item)) {
						item = Tools.copyHash(item, true);
						for (var key in item) {
							if (!key.startsWith(params.key_prefix)) delete item[key];
						}
					}
					
					day.data = item;
					days.push(day);
				} ); // foreach item
				
				callback({ code: 0, items: days, list });
			} ); // listGet
		}); // loadSession
	}
	
	api_marketplace(args, callback) {
		// make search or fetch request to the xyops marketplace system
		// search: { query?, type?, license?, tags?, requires?, sort_by?, sort_dir?, offset?, limit? }
		// fetch: { id, version?, readme?, data?, logo?, releases? }
		// fields: { fields }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		var marketplace = this.getMarketplaceConfig();
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateSearchPagination(params, callback)) return;
		
		// The marketplace UI sends filter lists as comma-separated query values.
		for (var key of ['tags', 'requires']) {
			if (typeof(params[key]) == 'string') params[key] = params[key] ? params[key].split(/,\s*/) : [];
		}
		if (!this.validateOptionalParams(params, {
			query: 'string', 
			type: 'string', 
			plugin_type: 'string', 
			license: 'string', 
			author: 'string',
			status: ['string', /^(?:installed|not)?$/], 
			tags: 'array', 
			requires: 'array',
			id: ['string', /^(?:[\w.-]+\/[\w.-]+)?$/], 
			version: ['string', /^[\w.+-]*$/],
			fields: 'boolean-like', 
			readme: 'boolean-like', 
			data: 'boolean-like', 
			logo: 'boolean-like', 
			releases: 'boolean-like'
		}, callback)) return;
		
		for (var key of ['tags', 'requires']) {
			if (params[key]?.some( value => (typeof(value) != 'string') || !/\S/.test(value) )) {
				return this.doError('api', 'parameter.non_empty_strings_only', { field: key }, callback);
			}
		}
		
		for (var key of ['fields', 'readme', 'data', 'logo', 'releases']) {
			params[key] = /^(?:true|1)$/.test(params[key]);
		}
		
		var offset = Number(params.offset || 0);
		var limit = Number(params.limit || 1000);
		
		var crammify = function(text) {
			// lower-case alphanumeric, strip everything else off
			return String(text).replace(/\W+/g, '').toLowerCase();
		};
		
		var includesAllCrammified = function(haystack, needles) {
			// crammified string version of Tools.includesAll
			const normalizedHaystack = haystack.map(s => crammify(s));
			return needles.every(n =>
				normalizedHaystack.includes(crammify(n))
			);
		};
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			if (!marketplace.enabled) {
				return self.doError('marketplace', 'marketplace.disabled', {}, callback);
			}
			
			self.setCacheResponse(args, self.config.get('ttl'));
			
			var finish = function(metadata) {
				if (params.id) {
					// fetch file from specific plugin
					var item = Tools.findObject( metadata.rows, { id: params.id } );
					if (!item) return self.doError('marketplace', 'marketplace.item_not_found', {}, callback);
					
					if (params.readme) {
						// fetch readme
						var ver = params.version || item.versions[0];
						var url = Tools.sub( marketplace.repo_url_template, {
							id: params.id,
							version: ver,
							filename: 'README.md'
						} );
						
						self.request.get( url, { retries: 8, retryDelay: 50 }, function(err, resp, data, perf) {
							if (err) return self.doError('marketplace', 'marketplace.readme_fetch_failed', { error: String(err) }, callback);
							
							// try to fix image src urls if relative
							var text = data.toString().replace(/(<img.*?src\s*\=\s*\")([^\"]*)(\"[^>]*>)/ig, function(m_all, m_g1, m_g2, m_g3) {
								if (!m_g2.match(/^\w+\:\/\//)) {
									return m_g1 + Tools.sub( marketplace.repo_url_template, { id: params.id, version: ver, filename: m_g2 } ) + m_g3;
								}
								else return m_all;
							});
							
							callback({ code: 0, item, version: ver, text });
						});
						return;
					}
					else if (params.data) {
						// fetch data (xypdf)
						var ver = params.version || item.versions[0];
						var url = Tools.sub( marketplace.repo_url_template, {
							id: params.id,
							version: ver,
							filename: 'xyops.json'
						} );
						
						self.request.json( url, false, { retries: 8, retryDelay: 50 }, function(err, resp, data, perf) {
							if (err) return self.doError('marketplace', 'marketplace.data_fetch_failed', { error: String(err) }, callback);
							callback({ code: 0, item, version: ver, data: data });
						});
						return;
					}
					else if (params.logo) {
						// fetch logo
						var url = Tools.sub( marketplace.repo_url_template, {
							id: params.id,
							version: params.version || item.versions[0],
							filename: 'logo.png'
						} );
						
						self.request.get( url, { retries: 8, retryDelay: 50 }, function(err, resp, data, perf) {
							if (err) return self.doError('marketplace', 'marketplace.logo_fetch_failed', { error: String(err) }, callback);
							// cache for a long time because url includes the version
							callback( "200 OK", { 'Content-Type': 'image/png', 'Cache-Control': "public, max-age=31536000" }, data );
						});
						return;
					}
					else if (params.releases) {
						// fetch product releases
						var url = Tools.sub( marketplace.product_releases_url, {
							id: params.id
						} );
						
						self.request.json( url, false, { retries: 8, retryDelay: 50 }, function(err, resp, data, perf) {
							if (err) return self.doError('marketplace', 'marketplace.releases_fetch_failed', { error: String(err) }, callback);
							callback({ code: 0, data: data });
						});
						return;
					}
					else return self.doError('api', 'api_request_invalid', {}, callback);
				} // id
				else if (params.fields) {
					// return all unique field values (tags, licenses, etc.)
					var fields = { types: {}, plugin_types: {}, requires: {}, tags: {}, licenses: {}, authors: {} };
					
					metadata.rows.forEach( function(row) {
						if (row.type) fields.types[ row.type ] = 1;
						if (row.plugin_type) fields.plugin_types[ row.plugin_type ] = 1;
						if (row.license) fields.licenses[ row.license ] = 1;
						if (row.author) fields.authors[ row.author ] = 1;
						(row.requires || []).forEach( function(req) { fields.requires[req] = 1; } );
						(row.tags || []).forEach( function(tag) { fields.tags[tag] = 1; } );
					} );
					
					fields.types = Tools.hashKeysToArray(fields.types).sort();
					fields.plugin_types = Tools.hashKeysToArray(fields.plugin_types).sort();
					fields.requires = Tools.hashKeysToArray(fields.requires).sort();
					fields.tags = Tools.hashKeysToArray(fields.tags).sort();
					fields.licenses = Tools.hashKeysToArray(fields.licenses).sort();
					fields.authors = Tools.hashKeysToArray(fields.authors).sort();
					
					return callback({ code: 0, fields });
				} // fields
				
				// pre-cache all installed market plugins, for quick lookups in filtering below
				var installed = {};
				self.plugins.forEach( function(plugin) {
					if (plugin.marketplace) installed[ plugin.marketplace.id ] = plugin.marketplace.version;
				} );
				self.extensions.forEach( function(ext) {
					if (ext.marketplace) installed[ ext.marketplace.id ] = ext.marketplace.version;
				} );
				
				// apply user search filters
				var rows = metadata.rows.filter( function(row) {
					if (params.query) {
						var text = [row.title, row.description, row.id, row.license, row.type, ...row.tags, ...row.requires].join(' ').toLowerCase();
						if (!text.includes(params.query.toLowerCase())) return false;
					}
					if (params.type && (row.type != params.type)) return false;
					if (params.plugin_type && (row.plugin_type != params.plugin_type)) return false;
					if (params.license && (row.license.toLowerCase() != params.license.toLowerCase())) return false;
					if (params.author && (crammify(row.author) != crammify(params.author))) return false;
					if (params.tags?.length && !includesAllCrammified(row.tags, params.tags)) return false;
					if (params.requires?.length && !includesAllCrammified(row.requires, params.requires)) return false;
					
					if (params.status) {
						if ((params.status === 'installed') && !installed[row.id]) return false;
						if ((params.status === 'not') && installed[row.id]) return false;
					}
					
					return true;
				} );
				
				// apply user sort
				Tools.sortBy( rows, params.sort_by || 'title', { dir: params.sort_dir || 1 } );
				
				// apply user offset/limit
				var len = rows.length;
				rows = rows.slice( offset, offset + limit );
				
				callback({ code: 0, rows: rows, list: { length: len } });
			}; // finish
			
			// use cached marketplace metadata, or fetch from origin if stale
			self.getMarketplaceMetadata( function(err, metadata) {
				if (err) return self.doError('marketplace', String(err.message || err), callback);
				finish(metadata);
			} ); // getMarketplaceMetadata
			
		}); // loadSession
	}
	
	api_bulk_search_export(args, callback) {
		// export antyhing in any format
		// { index, query, columns, sort_by, sort_dir, format, compress }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateSearchPagination(params, callback)) return;
		if (!this.validateOptionalParams(params, { query: 'string', compress: 'boolean-like' }, callback)) return;
		
		var compress = /^(?:true|1)$/.test(params.compress);
		if (typeof(params.columns) == 'string') params.columns = params.columns.split(/\,/);
		
		if (!this.requireParams(params, {
			index: ['string', /^\w+$/],
			format: ['string', /^(csv|tsv|ndjson)$/],
			columns: 'array'
		}, callback)) return;
		
		if (!params.columns.length || params.columns.some( key => {
			return (typeof(key) != 'string') || !/\S/.test(key) || /[\x00-\x1f\x7f]/.test(key) || Tools.MATCH_BAD_KEY.test(key);
		} )) {
			return this.doError('api', 'export.columns_invalid', {}, callback);
		}
		
		var formatters = {
			csv: {
				file_ext: '.csv',
				content_type: 'text/csv; charset=utf-8',
				
				format_header: function(header) {
					return params.columns.map( function(key) {
						var item = Tools.findObject( header, { id: key } );
						return '"' + String(item ? item.title : key).replace(/"/g, '""') + '"';
					} ).join(',') + "\n";
				},
				
				format_row: function(item) {
					return params.columns.map( function(key) {
						var value = item[key];
						if ((value === null) || (value === undefined) || (value === false)) value = '';
						return '"' + String(value).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""').replace(/\n/g, ' ') + '"';
					}).join(',') + "\n";
				}
			}, // csv
			
			tsv: {
				file_ext: '.tsv',
				content_type: 'text/tab-separated-values; charset=utf-8',
				
				format_header: function(header) {
					return params.columns.map( function(key) {
						var item = Tools.findObject( header, { id: key } );
						return item ? item.title : key;
					} ).join("\t") + "\n";
				},
				
				format_row: function(item) {
					return params.columns.map( function(key) {
						var value = item[key];
						if ((value === null) || (value === undefined) || (value === false)) value = '';
						return '' + String(value).replace(/^([=+\-@])/, "'$1").replace(/\t/g, ' ').replace(/\n/g, ' ') + '';
					}).join("\t") + "\n";
				}
			}, // tsv
			
			ndjson: {
				file_ext: '.ndjson',
				content_type: 'Content-Type: application/x-ndjson; charset=utf-8',
				
				format_row: function(item) {
					var json = {};
					params.columns.forEach( function(key) { json[key] = item[key]; } );
					return JSON.stringify(json) + "\n";
				}
			} // ndjson
		}; // formatters
		
		var formatter = formatters[params.format];
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requireUnrestrictedUser(user, callback)) return;
			
			// Locate the DB definition, excluding the private activity index from bulk exports.
			if ((params.index == 'activity') || !Object.hasOwn(self.unbase.indexes, params.index)) return self.doError('api', 'unbase_index_not_found', { index: params.index }, callback);
			var index = self.unbase.indexes[ params.index ];
			
			// locate db export column config
			var db_export_cols = self.config.getPath('ui.db_export_columns.' + params.index);
			if (!db_export_cols) {
				// unusual, but just use whatever the client requested as columns then
				db_export_cols = params.columns.map( function(col) {
					return { id: col, title: col };
				} );
			}
			
			var privs = self.getComputedPrivileges(user);
			if (!privs.admin) {
				// if user has limited category access, augment search query accordingly
				if (Tools.findObject( index.fields, { id: 'category' })) {
					var cats = self.getComputedCategories(user);
					if (cats.length) {
						params.query = self.sanitizeSearchQuery(params.query) + ' category:' + cats.join('|');
					}
				}
				
				// if user has limited group access, augment search query accordingly
				if (Tools.findObject( index.fields, { id: 'groups' })) {
					var cgrps = self.getComputedGroups(user);
					if (cgrps.length) {
						params.query = self.sanitizeSearchQuery(params.query) + ' groups:' + cgrps.join('|');
					}
				}
			} // non-admin
			
			if (!params.query) params.query = '*';
			
			// start streaming response
			var filename = 'xyops-' + params.index + '-export-' + Tools.formatDate(Tools.timeNow(), '[yyyy]-[mm]-[dd]') + '-' + Tools.generateShortID() + formatter.file_ext;
			var job = null;
			var stream = null;
			var res = args.response;
			
			if (compress) {
				res.setHeader( 'Content-Type', 'application/gzip' );
				filename += '.gz';
			}
			else res.setHeader( 'Content-Type', formatter.content_type );
			
			res.setHeader( 'Content-Disposition', 'attachment; filename="' + filename + '"' );
			self.forceNoCacheResponse(args);
			
			res.writeHead( "200", "OK" );
			
			if (compress) {
				stream = zlib.createGzip();
				stream.pipe(res);
			}
			else {
				stream = res;
			}
			
			stream.write("\uFEFF"); // utf8 bom
			
			if (formatter.format_header) {
				stream.write(formatter.format_header(db_export_cols) );
			}
			
			res.on('error', function(err) {
				if (callback) { 
					if (job) job.done = true;
					self.logError('export', "Data export response error: " + err, params);
					callback(true); 
					callback = null; 
				}
			});
			res.on('close', function() {
				if (callback) { 
					if (job) job.done = true;
					self.logError('export', "Data export connection terminated", params);
					callback(true); 
					callback = null; 
				}
			});
			res.on('finish', function() {
				if (callback) { 
					if (job) job.done = true;
					self.logAPI(6, "Data export finished", params);
					callback(true); 
					callback = null; 
				}
			});
			
			job = self.dbSearchUpdate({
				index: params.index,
				query: params.query || '*',
				offset: Number(params.offset || 0),
				sort_by: params.sort_by || '_id',
				sort_dir: params.sort_dir || '-1',
				title: Tools.sub(self.config.getPath('ui.server.misc.job_titles.bulk_export_user_index'), { index: params.index }, true),
				username: user.username,
				threads: 1,
				quiet: true, // no notification or counter widget
				
				iterator: function(item, callback) {
					stream.write( formatter.format_row(item), 'utf8', function() { callback(null, false); } );
				}, // iterator
				
				callback: function(err) {
					// all done
					self.logAPI(5, "Bulk export is complete", params);
					if (callback) { 
						stream.end();
						callback(true); 
						callback = null; 
					}
				} // callback
			}); // dbSearchUpdate
		}); // loadSession
	}
	
	api_admin_search_logs(args, callback) {
		// search log file contents for viewing in the UI
		// params: { log, match, regex?, case?, rows, cols, date? }
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		var log_cols = this.config.get('log_columns');
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			log: ['string', /^\w+$/],
			rows: 'number'
		}, callback)) return;
		
		var max_rows = 1000;
		if (!Number.isInteger(params.rows) || (params.rows < 1) || (params.rows > max_rows)) {
			return this.doError('api', 'log_search.row_count_out_of_range', { min: 1, max: max_rows }, callback);
		}
		
		// default to all cols, and support csv string
		if ((params.cols === undefined) || (params.cols === '')) params.cols = [ ...log_cols ];
		else if (typeof(params.cols) == 'string') params.cols = params.cols.split(/\,\s*/);
		
		if (!this.validateOptionalParams(params, {
			cols: 'array', 
			match: 'string', 
			regex: 'boolean-like', 
			case: 'boolean-like', 
			date: ['string', /^(?:\d{4}-\d{2}-\d{2})?$/]
		}, callback)) return;
		
		if (params.date) {
			var date = new Date(params.date + 'T00:00:00Z');
			if (!Number.isFinite(date.getTime()) || (date.toISOString().slice(0, 10) != params.date)) {
				return this.doError('api', 'log.date_invalid', { date: params.date }, callback);
			}
		}
		
		// cache col index numbers for performance
		var col_indexes = params.cols.map( function(col) {
			return log_cols.indexOf(col);
		} );
		if (col_indexes.includes(-1)) {
			return this.doError('api', 'log_search.columns_invalid', {}, callback);
		}
		
		// make sure user's regexp compiles
		var line_re = /.+/;
		if (params.match) {
			var regex = /^(?:true|1)$/.test(params.regex);
			var match_case = /^(?:true|1)$/.test(params.case);
			try {
				line_re = new RegExp( regex ? params.match : Tools.escapeRegExp(params.match), (match_case ? '' : 'i') + 'g' );
			}
			catch (err) {
				return this.doError('api', 'regex_invalid', { error: String(err.message) }, callback);
			}
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			var gotStream = function(stream) {
				// handle stream
				var rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
				var rows = [];
				var total_rows = 0;
				
				rl.on('error', function(err) { 
					if (callback) self.doError('search', 'log_search.line_read_failed', { log: params.log, error: String(err) }, callback);
					callback = null;
				} );
				
				rl.on('line', function(line) { 
					total_rows++;
					if (line.match(line_re)) {
						// parse into object
						var cols = line.trim().slice(1, -1).split(/\]\[/);
						var obj = {};
						
						col_indexes.forEach( function(idx) {
							var value = cols[idx];
							if ((log_cols[idx] == 'hires_epoch') || (log_cols[idx] == 'pid')) value = parseFloat(value);
							obj[ log_cols[idx] ] = value;
						});
						
						rows.push(obj);
						if (rows.length > params.rows) rows.shift();
					}
				} );
				
				rl.on('close', function() { 
					// done with file
					if (callback) callback({ code: 0, rows, list: { length: total_rows } });
				});
			}; // gotStream
			
			if (!params.date) {
				// current live log
				var log_file = Path.join( self.config.get('log_dir'), params.log + '.log' );
				
				fs.stat( log_file, function(err, stats) {
					if (err) return callback({ code: 0, rows: [] });
					
					var stream = fs.createReadStream( log_file );
					stream.on('error', function(err) {
						if (callback) self.doError('fs', 'log.file_read_failed', { file: log_file, error: String(err) }, callback);
						callback = null;
					});
					gotStream(stream);
				}); // fs.stat
			}
			else if (self.config.get('log_archive_path')) {
				// historical log archive stored on disk
				// "logs/archives/[yyyy]/[mm]/[dd]/[filename]-[yyyy]-[mm]-[dd].log.gz"
				var dargs = Tools.getDateArgs( params.date + ' 00:00:00' );
				if (!dargs.epoch) return self.doError('api', 'date_parse_failed', { date: params.date }, callback);
				
				dargs.filename = params.log;
				var log_file = Tools.sub( self.config.get('log_archive_path'), dargs );
				
				fs.stat( log_file, function(err, stats) {
					if (err) return callback({ code: 0, rows: [] });
					
					var stream = fs.createReadStream( log_file );
					stream.on('error', function(err) {
						if (callback) self.doError('fs', 'log.file_read_failed', { file: log_file, error: String(err) }, callback);
						callback = null;
					});
					
					var gunzip = zlib.createGunzip();
					gunzip.on('error', function(err) {
						if (callback) self.doError('gs', 'log_search.decompress_failed', { file: log_file, error: String(err) }, callback);
						callback = null;
					});
					
					stream.pipe(gunzip);
					gotStream(gunzip);
				}); // fs.stat
			}
			else if (self.config.get('log_archive_storage')) {
				// historical log archive stored in storage
				// "log_archive_storage": { "key_template": "logs/archives/[yyyy]/[mm]/[dd]/[filename]-[yyyy]-[mm]-[dd].log.gz" }
				var dargs = Tools.getDateArgs( params.date + ' 00:00:00' );
				if (!dargs.epoch) return self.doError('api', 'date_parse_failed', { date: params.date }, callback);
				
				dargs.filename = params.log;
				var storage_key = Tools.sub( self.config.getPath('log_archive_storage.key_template'), dargs );
				
				self.storage.getStream( storage_key, function(err, stream) {
					if (err) return callback({ code: 0, rows: [] });
					
					stream.on('error', function(err) {
						if (callback) self.doError('storage', 'log.stream_read_failed', { key: storage_key, error: String(err) }, callback);
						callback = null;
					});
					
					var gunzip = zlib.createGunzip();
					gunzip.on('error', function(err) {
						if (callback) self.doError('gs', 'log_search.decompress_failed', { file: storage_key, error: String(err) }, callback);
						callback = null;
					});
					
					stream.pipe(gunzip);
					gotStream(gunzip);
				}); // storage.getStream
			}
			else return callback({ code: 0, rows: [] });
		}); // loadSession
	}
	
	ws_search_job_files(args) {
		// websocket API endpoint, search inside job files
		// args: { socket, params }
		// params: { query, match, regex?, case?, offset?, max?, sort_by?, sort_dir?, loc }
		var self = this;
		var { socket, params } = args;
		var orig_loc = (typeof(params?.loc) == 'string') ? params.loc : socket.loc?.loc;
		var line_re = null;
		var num_results = 0;
		
		var respondError = function(resp) {
			// Use existing client messages to show the error and stop the spinner.
			socket.send('notify', { type: 'error', message: resp.description });
			socket.send('page_update', {
				page_cmd: 'search_complete',
				page_data: { offset: Number.isSafeInteger(params?.offset) ? params.offset : 0, hit_max: false },
				loc: orig_loc
			});
		};
		
		if (!Tools.isaHash(params)) return this.doError('api', 'search.params_not_object', {}, respondError);
		if (!this.requireSimpleSearchQuery(params.query, respondError)) return;
		if (!this.validateSearchPagination(params, respondError)) return;
		
		if (!this.requireParams({ match: params.match, loc: params.loc }, {
			match: ['string', /\S/], 
			loc: ['string', /\S/]
		}, respondError)) return;
		
		if (!this.validateOptionalParams(params, {
			regex: 'boolean-like', 
			case: 'boolean-like', 
			max: [/^(number|string)$/, /^\d+$/]
		}, respondError)) return;
		
		var max = Number(params.max || 0);
		if (!Number.isSafeInteger(max)) {
			return this.doError('api', 'parameter.malformed', { field: 'max' }, respondError);
		}
		
		// make sure user's regexp compiles
		var regex = /^(?:true|1)$/.test(params.regex);
		var match_case = /^(?:true|1)$/.test(params.case);
		try {
			line_re = new RegExp( regex ? params.match : Tools.escapeRegExp(params.match), (match_case ? '' : 'i') + 'g' );
		}
		catch (err) {
			return this.doError('api', 'regex_invalid', { error: String(err.message) }, respondError);
		}
		
		// Sync the location only after the request is ready to run.
		socket.loc.loc = orig_loc;
		
		// augment params with bits for logging
		params.socket_id = socket.id;
		params.username = socket.username;
		
		var privs = socket.computed.privileges;
		if (!privs.admin) {
			// if user has limited category access, augment search query accordingly
			var cats = socket.computed.categories;
			if (cats.length) {
				params.query = this.sanitizeSearchQuery(params.query) + ' category:' + cats.join('|');
			}
			
			// if user has limited group access, augment search query accordingly
			var cgrps = socket.computed.groups;
			if (cgrps.length) {
				params.query = this.sanitizeSearchQuery(params.query) + ' groups:' + cgrps.join('|');
			}
		} // non-admin
		
		if (!params.query) params.query = '*';
		
		var sendUpdate = function(cmd, data) {
			// send page_update to our connected search page via ws
			socket.send( 'page_update', { page_cmd: cmd, page_data: data, loc: orig_loc } );
		};
		
		var processFile = function(job, file, opts, callback) {
			// search single job file
			var filename = Path.basename(file);
			
			self.storage.getStream( file, function(err, stream) {
				if (err) {
					self.logError('search', "Failed to open stream for job file search: " + file + ": " + err, params);
					return callback();
				}
				stream.on('error', function(err) {
					self.logError('search', "Storage stream error for job file search: " + file + ": " + err, params);
					if (callback) { callback(); callback = null; }
				});
				
				var rl = null;
				var preview = '';
				var count = 0;
				
				if (file.match(/\.gz$/i)) {
					// decompress in flight
					var gunzip = zlib.createGunzip();
					
					gunzip.on('error', function(err) {
						self.logError('search', "Decompression error for job file search: " + file + ": " + err, params);
						if (callback) { callback(); callback = null; }
					});
					
					stream.pipe(gunzip);
					rl = readline.createInterface({ input: gunzip, crlfDelay: Infinity });
				}
				else {
					// no decomp necessary
					rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
				}
				
				rl.on('error', function(err) { 
					self.logError('search', "Line reader error for job file search: " + file + ": " + err, params);
					if (callback) { callback(); callback = null; }
				} );
				
				rl.on('line', function(line) { 
					if (line.match(line_re)) {
						if (!preview) {
							preview = { before: RegExp.leftContext, matched: RegExp.lastMatch, after: RegExp.rightContext };
							if (preview.before.length > 25) preview.before = preview.before.substring(preview.before.length - 25);
							if (preview.after.length > 25) preview.after = preview.after.substring(0, 25);
						}
						count += [...line.matchAll(line_re)].length; // account for all matches in line
					}
				} );
				
				rl.on('close', function() { 
					// done with file
					if (count && !opts.done) {
						var token = Tools.digestBase64( 'download' + job.id + self.config.get('secret_key'), 'sha256', 16 );
						
						sendUpdate( 'search_result', { 
							id: opts.id, 
							job: job.id, 
							type: job.type || '',
							plugin: job.plugin || '',
							label: job.label || '',
							icon: job.icon || '',
							event: job.event, 
							completed: job.completed, 
							file, filename, preview, count, token 
						} );
						
						num_results++;
						if (max && (num_results >= max)) {
							opts.hit_max = true;
							opts.done = true;
						}
					}
					if (callback) { callback(); callback = null; }
				} );
			} ); // getStream
		}; // processFile
		
		var processCustom = function(job, path, opts) {
			// process inline job data
			var content = Tools.getPath( job, path ) || '';
			if (typeof(content) == 'object') content = JSON.stringify(content);
			var lines = String(content).trim().split(/\r?\n/);
			var file = 'custom/' + path; // placeholder file
			var filename = Path.basename(file);
			var preview = '';
			var count = 0;
			
			self.logAPI(10, "Searching custom job property: " + job.id + ": " + path);
			
			lines.forEach( function(line) {
				if (line.match(line_re)) {
					if (!preview) {
						preview = { before: RegExp.leftContext, matched: RegExp.lastMatch, after: RegExp.rightContext };
						if (preview.before.length > 25) preview.before = preview.before.substring(preview.before.length - 25);
						if (preview.after.length > 25) preview.after = preview.after.substring(0, 25);
					}
					count += [...line.matchAll(line_re)].length; // account for all matches in line
				}
			} ); // foreach line
			
			if (count && !opts.done) {
				var token = Tools.digestBase64( 'download' + job.id + self.config.get('secret_key'), 'sha256', 16 );
				
				sendUpdate( 'search_result', { 
					id: opts.id, 
					job: job.id, 
					type: job.type || '',
					plugin: job.plugin || '',
					label: job.label || '',
					icon: job.icon || '',
					event: job.event, 
					completed: job.completed, 
					file, filename, preview, count, token 
				} );
				
				num_results++;
				if (max && (num_results >= max)) {
					opts.hit_max = true;
					opts.done = true;
				}
			}
		}; // processCustom
		
		// start search job
		var opts = this.dbSearchUpdate({
			index: 'jobs',
			query: params.query || '*',
			offset: Number(params.offset || 0),
			sort_by: params.sort_by || '_id',
			sort_dir: params.sort_dir || '-1',
			title: this.config.getPath('ui.server.misc.job_titles.search_job_files'),
			username: socket.username,
			threads: this.config.get('search_file_threads') || 1,
			quiet: true, // no notification or counter widget
			
			iterator: function(job, callback) {
				if (socket.disconnected) {
					self.logAPI(6, "Socket disconnected, aborting job file search", { socket: socket.id, user: socket.username, job: opts.id });
					opts.done = true;
					return process.nextTick(callback);
				} // socket dead
				
				if (socket.loc.loc != orig_loc) {
					self.logAPI(6, "User navigated away, aborting job file search", { socket: socket.id, user: socket.username, job: opts.id, loc: socket.loc.loc, orig_loc });
					opts.done = true;
					return process.nextTick(callback);
				} // socket dead
				
				// if job has inline user content, process that immediately
				if (job.description) {
					processCustom( job, 'description', opts );
					if (opts.done) return process.nextTick(callback);
				}
				if (job.input && job.input.data) {
					processCustom( job, 'input.data', opts );
					if (opts.done) return process.nextTick(callback);
				}
				if (job.data) {
					processCustom( job, 'data', opts );
					if (opts.done) return process.nextTick(callback);
				}
				
				// All supported section formats are rendered into HTML content by the conductor.
				// Search each visible section once, excluding metadata and retained table rows.
				if (Array.isArray(job.sections)) {
					for (var idx = 0; idx < job.sections.length; idx++) {
						var section = job.sections[idx];
						if (!section || !Tools.isaHash(section) || section.delete || (section.type != 'html') || (typeof(section.content) != 'string')) continue;
						
						processCustom( job, 'sections.' + idx + '.content', opts );
						if (opts.done) return process.nextTick(callback);
					}
				}
				
				if (job.html && job.html.content) {
					processCustom( job, 'html.content', opts );
					if (opts.done) return process.nextTick(callback);
				}
				if (job.table && job.table.header && job.table.rows && Array.isArray(job.table.rows)) {
					processCustom( job, 'table', opts );
					if (opts.done) return process.nextTick(callback);
				}
				
				// if job log is inline, process right away
				if (job.output) {
					processCustom( job, 'output', opts );
					if (opts.done) return process.nextTick(callback);
				}
				
				// prep for processing files
				var files = [];
				var file_re = new RegExp( self.config.get('search_file_regex') || "\\.(txt|log|csv|tsv|xml|json)(\\.gz)?$", "i" );
				
				(job.files || []).forEach( function(file) {
					if (file.path.match(file_re)) files.push( file.path );
				} );
				
				if (job.log_file_size && !job.output) {
					files.push( 'logs/jobs/' + job.id + '/log.txt.gz' );
				}
				
				if (!files.length) return callback(null, false);
				self.logAPI(9, "Searching job files: " + job.id, files);
				
				// process files in series as we're already parallelized in this iterator
				async.eachSeries( files, 
					function(file, callback) {
						if (opts.done) return process.nextTick(callback);
						processFile( job, file, opts, callback );
					},
					function() {
						callback(null, false);
					}
				); // eachSeries
			}, // iterator
			
			callback: function(err) {
				// all done
				self.logAPI(9, "Job file search is complete", params);
				sendUpdate('search_complete', { id: opts.id, offset: opts.offset + opts.icount, hit_max: !!opts.hit_max });
			} // callback
		}); // dbSearchUpdate
		
		params.job_id = opts.id;
		this.logAPI(9, "Started job file search", params);
		
		// send opts.id to client
		sendUpdate('search_started', { id: opts.id });
	}
	
}; // class Search

module.exports = Search;
