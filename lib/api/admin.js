// xyOps API Layer - Admin
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const readline = require('readline');
const Path = require('path');
const os = require('os');
const zlib = require('zlib');
const async = require('async');
const Tools = require("pixl-tools");

class Admin {
	
	formatAdminReportSummary(key, report, ui) {
		// Choose the plural forms before formatting the counts for the report.
		var errors = report.errors.length;
		var warnings = report.warnings.length;
		
		return Tools.sub(ui[key], {
			errors: Tools.sub(errors == 1 ? ui.error_count_one : ui.error_count_many, { count: Tools.commify(errors) }, true),
			warnings: Tools.sub(warnings == 1 ? ui.warning_count_one : ui.warning_count_many, { count: Tools.commify(warnings) }, true)
		}, true);
	}
	
	formatOptimizationReport(report) {
		// Build a human-friendly Markdown report, then include the raw JSON.
		var self = this;
		var ui = this.config.getPath('ui.server.misc.database_optimization');
		
		function formatInline(value) {
			// Keep arbitrary engine values safe and readable in Markdown bullets.
			if ((value === null) || (typeof(value) == 'undefined')) return '';
			if (typeof(value) == 'number') return Tools.commify(value);
			if (typeof(value) == 'boolean') return value ? ui.yes : ui.no;
			return '`' + ('' + value).replace(/`/g, "'") + '`';
		}
		
		function getReportItems(report) {
			// Hybrid storage returns nested engine reports.  Most display sections
			// should use the leaf engine reports so operations are not duplicated.
			if (report && Array.isArray(report.engines)) {
				return report.engines.reduce( function(list, item) {
					return list.concat( getReportItems(item) );
				}, [] );
			}
			return report ? [ report ] : [];
		}
		
		function getOperations(report, name) {
			// Pull matching operations from leaf reports and carry parent context.
			var operations = [];
			getReportItems(report).forEach( function(item) {
				(item.operations || []).forEach( function(operation) {
					if (!name || (operation.name == name)) {
						operations.push({
							report: item,
							operation: operation
						});
					}
				} );
			} );
			return operations;
		}
		
		function appendEngineContext(lines, item) {
			// Add only the context fields that apply to the current engine.
			if (item.role) lines.push(Tools.sub(ui.role, { value: formatInline(item.role) }, true));
			if (item.engine) lines.push(Tools.sub(ui.engine, { value: formatInline(item.engine) }, true));
			if (item.file) lines.push(Tools.sub(ui.database_file, { value: formatInline(item.file) }, true));
			if (item.table) lines.push(Tools.sub(ui.database_table, { value: formatInline(item.table) }, true));
		}
		
		function appendPerf(lines, title, report, level) {
			// The pixl-perf report stores timings under perf.perf.
			var perf = report && report.perf && report.perf.perf;
			var keys = perf ? Object.keys(perf) : [];
			if (!keys.length) return;
			
			lines.push("\n" + (level || "####") + " " + title + "\n");
			keys.forEach( function(key) {
				lines.push(Tools.sub(ui.metric, { metric: key.replace(/_/g, ' '), duration: self.formatDuration(perf[key], { abbrev: true }) }, true));
			} );
		}
		
		var lines = [];
		var items = getReportItems(report);
		var vacuum_ops = getOperations(report, 'vacuum');
		var checkpoint_ops = getOperations(report, 'wal_checkpoint');
		var integrity_ops = getOperations(report, 'integrity_check');
		
		lines.push(ui.heading);
		if (report && report.optimized) lines.push(ui.completed_message);
		else lines.push(ui.completed_without_work_message);
		
		lines.push(ui.summary_heading);
		appendEngineContext(lines, report || {});
		lines.push(Tools.sub(ui.optimization_performed, { value: (report && report.optimized ? ui.yes : ui.no) }, true));
		
		if (items.length > 1) {
			lines.push(ui.engines_heading);
			items.forEach( function(item) {
				var label = [];
				if (item.role) label.push(item.role);
				if (item.engine) label.push(item.engine);
				lines.push(Tools.sub(ui.engine_status, { engine: label.join(' / ') || ui.engine_label, status: item.optimized ? ui.optimized : ui.optimization_unneeded }, true));
			} );
		}
		
		if (vacuum_ops.length) {
			lines.push(ui.vacuum_heading);
			lines.push(ui.vacuum_message);
			
			vacuum_ops.forEach( function(entry) {
				var item = entry.report;
				var operation = entry.operation;
				
				if (vacuum_ops.length > 1) {
					lines.push("\n**" + [ item.role, item.engine ].filter(Boolean).join(' / ') + "**");
				}
				
				appendEngineContext(lines, item);
				if (typeof(operation.ok) != 'undefined') lines.push(Tools.sub(ui.status, { value: operation.ok ? ui.completed : ui.failed }, true));
				if (operation.command) lines.push(Tools.sub(ui.command, { value: formatInline(operation.command) }, true));
				if (typeof(operation.rowCount) != 'undefined') lines.push(Tools.sub(ui.rows_reported, { value: Tools.commify(operation.rowCount) }, true));
				if (typeof(operation.size_before) != 'undefined') lines.push(Tools.sub(ui.size_before, { size: self.formatBytes(operation.size_before), bytes: Tools.commify(operation.size_before) }, true));
				if (typeof(operation.size_after) != 'undefined') lines.push(Tools.sub(ui.size_after, { size: self.formatBytes(operation.size_after), bytes: Tools.commify(operation.size_after) }, true));
				if (typeof(operation.bytes_reclaimed) != 'undefined') lines.push(Tools.sub(ui.bytes_reclaimed, { size: self.formatBytes(operation.bytes_reclaimed), bytes: Tools.commify(operation.bytes_reclaimed) }, true));
				if (operation.reclaimed && (typeof(operation.bytes_reclaimed) == 'undefined')) lines.push(Tools.sub(ui.space_reclaimed, { value: formatInline(operation.reclaimed) }, true));
			} );
		}
		
		if (checkpoint_ops.length) {
			lines.push(ui.checkpoint_heading);
			lines.push(ui.checkpoint_message);
			
			checkpoint_ops.forEach( function(entry) {
				var operation = entry.operation;
				appendEngineContext(lines, entry.report);
				if (typeof(operation.ok) != 'undefined') lines.push(Tools.sub(ui.status, { value: operation.ok ? ui.completed : ui.needs_attention }, true));
				if (operation.mode) lines.push(Tools.sub(ui.mode, { value: formatInline(operation.mode) }, true));
				if (operation.journal_mode) lines.push(Tools.sub(ui.journal_mode, { value: formatInline(operation.journal_mode) }, true));
				if (typeof(operation.busy) != 'undefined') lines.push(Tools.sub(ui.busy_frames, { value: Tools.commify(operation.busy) }, true));
				if (typeof(operation.log) != 'undefined') lines.push(Tools.sub(ui.log_frames, { value: Tools.commify(operation.log) }, true));
				if (typeof(operation.checkpointed) != 'undefined') lines.push(Tools.sub(ui.checkpointed_frames, { value: Tools.commify(operation.checkpointed) }, true));
			} );
		}
		
		if (integrity_ops.length) {
			lines.push(ui.integrity_check_heading);
			
			integrity_ops.forEach( function(entry) {
				var result = entry.operation.result || entry.report.integrity_check || '';
				appendEngineContext(lines, entry.report);
				lines.push(Tools.sub(ui.status, { value: entry.operation.ok ? ui.passed : ui.failed }, true));
				if (result) {
					if (result.match(/\n/)) lines.push(Tools.sub(ui.result_block, { result }, true));
					else lines.push(Tools.sub(ui.result, { value: formatInline(result) }, true));
				}
			} );
		}
		
		var noop_ops = getOperations(report, 'noop');
		if (noop_ops.length && !vacuum_ops.length) {
			lines.push(ui.notes_heading);
			noop_ops.forEach( function(entry) {
				var message = entry.operation.message || ui.no_optimization_message;
				lines.push("- " + message);
			} );
		}
		
		var perf_lines = [];
		appendPerf(perf_lines, ui.overall_metrics_heading, report || {}, "#####");
		items.forEach( function(item) {
			if (item === report) return;
			appendPerf(perf_lines, [ item.role, item.engine ].filter(Boolean).join(' / ') || ui.engine_label, item, "#####");
		} );
		if (perf_lines.length) {
			lines.push(ui.metrics_heading);
			lines = lines.concat(perf_lines);
		}
		
		lines.push(ui.raw_json_heading);
		lines.push("```json\n" + JSON.stringify(report, null, "\t") + "\n```");
		
		return "\n" + lines.join("\n") + "\n";
	}
	
	api_get_servers(args, callback) {
		// get all servers
		var self = this;
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			callback({
				code: 0,
				servers: self.getUserLimitedActiveServers( self.getComputedUser(user) ),
				masters: self.getMasterPeerData()
			});
		} ); // loaded session
	}
	
	api_get_global_state(args, callback) {
		// get state data
		var self = this;
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			callback({ code: 0, state: self.state });
		} ); // loaded session
	}
	
	api_update_global_state(args, callback) {
		// update master state, params can be dot.props
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		var MATCH_BAD_KEY_WORD = /\b(constructor|__defineGetter__|__defineSetter__|hasOwnProperty|__lookupGetter__|__lookupSetter__|isPrototypeOf|propertyIsEnumerable|toString|valueOf|__proto__|toLocaleString|0)\b/;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'update_state', callback)) return;
			
			args.user = user;
			args.session = session;
			
			// disallow naughty state keys
			for (var key in params) {
				if (key.match(MATCH_BAD_KEY_WORD)) {
					return self.doError('api', 'unsafe_state_key', {}, callback);
				}
			}
			
			// update using dot.props
			// putState also marks it as dirty
			for (var key in params) {
				self.putState(key, params[key]);
				self.logTransaction('state_update', key, self.getClientInfo(args, { key, value: params[key] }));
			}
			
			callback({ code: 0 });
		} ); // loaded session
	}
	
	api_get_internal_jobs(args, callback) {
		// return all internal jobs that are currently running
		var self = this;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			var jobs = Object.values(self.internalJobs);
			
			callback({ code: 0, rows: jobs, list: { length: jobs.length } });
		} ); // loaded session
	}
	
	api_test_internal_job(args, callback) {
		// start background job to do nothing for a bit
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		var duration = ('duration' in params) ? params.duration : 60;
		if (!Number.isFinite(duration) || (duration <= 0)) {
			return this.doError('api', 'duration_positive_seconds', {}, callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			callback({ code: 0 });
			
			var job = self.startInternalJob({ title: self.config.getPath('ui.server.misc.job_titles.test_noop'), username: user.username || user.id, type: 'maint' });
			var counter = 0;
			var timer = setInterval( function() {
				counter++;
				job.update({ progress: counter / duration });
				
				if (counter >= duration) {
					job.finish();
					clearTimeout(timer);
				}
			}, 1000 );
		} ); // loaded session
	}
	
	api_bulk_search_delete_jobs(args, callback) {
		// start background job to delete jobs in bulk
		// params: { query }
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// The search page sends an empty query when there are no filters.
		if (!this.validateOptionalParams(params, { query: 'string' }, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'delete_jobs', callback)) return;
			
			var cuser = self.getComputedUser(user);
			if (cuser.categories.length || cuser.groups.length) return self.doError('access', 'category_or_group_limited', {}, callback);
			
			args.user = user;
			args.session = session;
			
			self.dbSearchDelete({
				index: 'jobs',
				query: params.query || '*',
				title: self.config.getPath('ui.server.misc.job_titles.bulk_delete_jobs'),
				username: user.username,
				callback: function() {
					// if any users are sitting on search pages, refresh them
					self.doPageBroadcast('Search', 'bulk_delete_completed', {});
				}
			});
			
			callback({ code: 0 });
		} ); // loaded session
	}
	
	api_bulk_search_delete_tickets(args, callback) {
		// start background job to delete tickets in bulk
		// params: { query }
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// The tickets page sends an empty query when there are no filters.
		if (!this.validateOptionalParams(params, { query: 'string' }, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'delete_tickets', callback)) return;
			
			var cuser = self.getComputedUser(user);
			if (cuser.categories.length || cuser.groups.length) return self.doError('access', 'category_or_group_limited', {}, callback);
			
			args.user = user;
			args.session = session;
			
			self.dbSearchDelete({
				index: 'tickets',
				query: params.query || '*',
				title: self.config.getPath('ui.server.misc.job_titles.bulk_delete_tickets'),
				username: user.username,
				callback: function() {
					// if any users are sitting on ticket (search) pages, refresh them
					self.doPageBroadcast('Tickets', 'bulk_delete_completed', {});
				}
			});
			
			callback({ code: 0 });
		} ); // loaded session
	}
	
	api_bulk_search_delete(args, callback) {
		// start background job to delete anything in bulk
		// params: { index, query }
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, { index: ['string', /^\w+$/], query: ['string', /\S/] }, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			var job = self.dbSearchDelete({
				index: params.index,
				query: params.query || '*',
				title: Tools.sub(self.config.getPath('ui.server.misc.job_titles.bulk_search_delete'), { index: params.index }, true),
				username: user.username,
				callback: function() {
					// if any users are sitting on applicable pages, trigger a refresh
					switch (params.index) {
						case 'jobs': self.doPageBroadcast('Search', 'bulk_delete_completed', {}); break;
						case 'tickets': self.doPageBroadcast('Tickets', 'bulk_delete_completed', {}); break;
						case 'alerts': self.doPageBroadcast('Alerts', 'bulk_delete_completed', {}); break;
						case 'snapshots': self.doPageBroadcast('Snapshots', 'bulk_delete_completed', {}); break;
					}
				}
			});
			
			callback({ code: 0, id: job.id });
		} ); // loaded session
	}
	
	api_admin_run_maintenance(args, callback) {
		// start daily maintenance jobs manually
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			var job = self.startInternalJob({ title: self.config.getPath('ui.server.misc.job_titles.daily_maintenance_manual'), type: 'maint', username: user.username || user.id });
			
			callback({ code: 0, id: job.id });
			
			self.runMaintenance( function() {
				job.finish();
			} );
		} ); // loaded session
	}
	
	api_admin_run_optimization(args, callback) {
		// run db optimization (vacuum) manually
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			var job = self.startInternalJob({ 
				title: self.config.getPath('ui.server.misc.job_titles.database_optimization'),
				username: user.username || user.id, 
				email: user.email || '', // for report
				type: 'maint' 
			});
			
			callback({ code: 0, id: job.id });
			
			job.details = '';
			
			self.storage.optimize( function(err, report) {
				if (err) {
					self.logError('db', "DB Optimization Error: " + err);
					job.details += Tools.sub(self.config.getPath('ui.server.misc.database_optimization.error'), { error: String(err) }, true);
					job.finish();
					return;
				}
				
				job.details += self.formatOptimizationReport(report);
				
				job.finish();
			} ); // storage.optimize
		} ); // loaded session
	}
	
	api_admin_reset_daily_stats(args, callback) {
		// reset daily stats
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateOptionalParams(params, { recount: 'boolean' }, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (self.findInternalJobs({ type: 'db' }).length) {
				return self.doError('admin', 'database_job_already_running', {}, callback);
			}
			if (self.findActiveJobs({}).length) {
				return self.doError('admin', 'stat_reset_jobs_running', {}, callback);
			}
			
			self.logAPI(5, "Manually resetting daily stats", params );
			var midnight = Tools.normalizeTime( Tools.timeNow(true), { hour: 0, min: 0, sec: 0 } );
			
			self.stats.currentDay = {
				timeStart: midnight,
				transactions: {},
				servers: {},
				groups: {}
			};
			
			if (params.recount) {
				// disable scheduler if enabled
				var state_key = 'scheduler.enabled';
				var disabled_scheduler = false;
				if (self.getState(state_key) == true) {
					self.putState(state_key, false);
					self.logTransaction('state_update', state_key, self.getClientInfo(args, { key: state_key, value: false }));
					disabled_scheduler = true;
				}
				
				self.dbSearchUpdate({
					index: 'jobs',
					query: `date:>=${midnight} tags:_last`, // skip retries
					offset: 0,
					sort_by: '_id',
					sort_dir: 1,
					title: self.config.getPath('ui.server.misc.job_titles.recount_user_job_stats'),
					username: user.username,
					threads: 1,
					
					iterator: function(job, callback) {
						var conditions = ['start'].concat( self.getCompletedJobConditions(job) );
						self.incrementDailyJobStats(job, conditions);
						
						self.updateDailyStat( 'job_log_file_size', job.log_file_size || 0 );
						self.updateDailyStat( 'job_elapsed', job.elapsed || 0 );
						self.updateDailyStat( 'job_files', job.files ? job.files.length : 0 );
						
						callback(null, false); // do not update job
					}, // iterator
					
					callback: function(err) {
						// all done
						self.logAPI(5, "Bulk recount is complete");
						self.doUserBroadcastAll( 'update', { stats: self.stats } );
						
						if (disabled_scheduler) {
							// re-enable scheduler if we disabled it
							self.putState(state_key, true);
							self.logTransaction('state_update', state_key, self.getClientInfo(args, { key: state_key, value: true }));
						}
					} // callback
				}); // dbSearchUpdate
			}
			else {
				self.doUserBroadcastAll( 'update', { stats: self.stats } );
			}
			
			callback({ code: 0 });
		} ); // loaded session
	}
	
	api_admin_reset_job_rate_limits(args, callback) {
		// reset job rate limit windows
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.validateOptionalParams(params, { id: ['string', /\S/] }, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (params.id) {
				self.logAPI(4, "Resetting single rate limit window: " + params.id);
				delete self.jobRateLimits[ params.id ];
			}
			else {
				self.logAPI(4, "Resetting all rate limit windows");
				self.jobRateLimits = {};
			}
			
			callback({ code: 0 });
		} ); // loaded session
	}
	
	api_get_transfer_token(args, callback) {
		// generate time-based upload/download token (good for ~1 minute, single use)
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			if (!self.prepareAdminExportItems(params, callback)) return;
			
			var token = Tools.generateUniqueID();
			
			self.transferTokens[token] = {
				id: token,
				session_id: session.id,
				params: params,
				expires: Tools.timeNow(true) + 60
			};
			
			callback({ code: 0, token: token });	
		} ); // loaded session
	}
	
	api_admin_stats(args, callback) {
		// generate more expensive admin stats for UI status page
		var self = this;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function (err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			var stats = {
				version: self.server.__version,
				node: {
					version: process.version
				},
				db: {
					sqlite: 0,
					records: {}
				},
				unbase: self.unbase.getStats(),
				cache: self.storage.engine.cache ? self.storage.engine.cache.getStats() : null,
				sockets: [],
				
				storage_engine: self.config.getPath('Storage.engine'),
				hybrid_config: self.config.getPath('Storage.Hybrid') || {}
			};
			
			// support hybrid cache
			if (!stats.cache && self.storage.engine.docEngine && self.storage.engine.docEngine.cache) {
				stats.cache = self.storage.engine.docEngine.cache.getStats();
			}
			
			// add websocket info
			for (var id in self.sockets) {
				var socket = self.sockets[id];
				stats.sockets.push({
					id: id,
					ip: socket.ip,
					type: socket.type,
					auth: !!socket.auth,
					username: socket.username || '',
					loc: socket.loc || '',
					server: socket.server ? socket.server.id : '',
					timeStart: socket.timeStart,
					ping: socket.metadata.ping_ms || 0
				});
			}
			
			// add terminals
			stats.terminals = self.terminals;
			
			// sqlite db file stats
			var sqlite = self.storage.config.get('SQLite');
			if (sqlite) {
				var db_file = Path.join( sqlite.base_dir, sqlite.filename );
				stats.db.sqlite += fs.existsSync(db_file) ? Math.floor(fs.statSync(db_file).size) : 0;
				
				var wal_file = db_file + '-wal';
				stats.db.sqlite += fs.existsSync(wal_file) ? Math.floor(fs.statSync(wal_file).size) : 0;
			}
			
			async.eachSeries( Object.keys(self.unbase.indexes),
				function(index_id, callback) {
					self.storage.hashGetInfo( 'unbase/index/' + index_id + '/_id', function(err, hash) {
						stats.db.records[index_id] = hash ? hash.length : 0;
						callback();
					});
				},
				function() {
					// all done!
					self.forceNoCacheResponse(args);
					callback({ code: 0, stats: stats });
				}
			); // async.eachSeries
			
		}); // loadSession
	}
	
	api_admin_rotate_secret_key(args, callback) {
		// rotate secret key
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, { password: ['string', /.+/] }, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			// user is required to re-verify their password for this
			var result = self.usermgr.comparePasswords(params.password, user.password, user.salt);
			if (!result) return self.doError('admin', 'incorrect_password', {}, callback);
			
			// only one maint job allowed at a time
			if (self.findInternalJobs({ type: 'maint' }).length) {
				return self.doError('admin', 'maintenance_job_already_running', {}, callback);
			}
			
			// sanity check
			if (process.env['XYOPS_secret_key']) {
				return self.doError('admin', 'secret.key_rotation_environment', {}, callback);
			}
			
			var job = self.startInternalJob({ 
				title: self.config.getPath('ui.server.misc.job_titles.rotate_secret_key'),
				username: user.username || user.id, 
				email: user.email || '', // for report
				type: 'maint' 
			});
			
			var report_ui = self.config.getPath('ui.server.misc.admin_reports');
			var report = {
				stats: {
					servers: 0,
					masters: 0,
					secrets: 0
				},
				warnings: [],
				errors: [],
				
				logError(code, msg, data) {
					if (this.errors.length < 100) this.errors.push(msg);
					else if (this.errors.length == 100) this.errors.push(report_ui.error_limit);
					self.logError(code, msg, data);
				}
			};
			var stats = report.stats;
			
			// send API response to user now, so we can continue processing in background
			callback({ code: 0, id: job.id });
			callback = null; // sanity
			
			// generate new secret key server-side
			var old_secret_key = self.config.get('secret_key');
			var new_secret_key = Tools.generateUniqueBase64();
			// FUTURE: Once we decommission Node v16, use: Buffer.from( crypto.getRandomValues(new Uint32Array(32)) ).toString('base64')
			
			async.series([
				function(callback) {
					// disable scheduler if enabled
					var state_key = 'scheduler.enabled';
					if (self.getState(state_key) == true) {
						self.putState(state_key, false);
						self.logTransaction('state_update', state_key, self.getClientInfo(args, { key: state_key, value: false }));
						report.warnings.push(report_ui.key_rotation_scheduler_disabled);
					}
					
					// flush all queued jobs
					var num_flushed = 0;
					self.findActiveJobs({ state: 'queued' }).forEach( function(job) {
						self.logAPI(6, "Silently deleting queued job for key rotation: " + job.id);
						delete self.activeJobs[ job.id ];
						num_flushed++;
					});
					if (num_flushed) report.warnings.push( Tools.sub(num_flushed == 1 ? report_ui.key_rotation_flushed_one : report_ui.key_rotation_flushed_many, { count: num_flushed }, true) );
					
					// abort all running jobs
					var num_aborted = 0;
					Object.values(self.activeJobs).forEach( function(job) {
						self.logAPI(6, "Aborting job for key rotation: " + job.id);
						self.abortJob(job, self.config.getPath('ui.server.misc.job_abort_reasons.secret_key_rotation'));
						num_aborted++;
					} );
					if (num_aborted) report.warnings.push( Tools.sub(num_aborted == 1 ? report_ui.key_rotation_aborted_one : report_ui.key_rotation_aborted_many, { count: num_aborted }, true) );
					
					// wait for all jobs to complete
					async.whilst(
						function () {
							return (Tools.numKeys(self.activeJobs) > 0);
						},
						function (callback) {
							setTimeout( function() { callback(); }, 250 );
						},
						function() {
							// all jobs gone
							self.logAPI(9, "All jobs completed.");
							callback();
						}
					); // whilst
				},
				function(callback) {
					// re-encrypt secrets with new key
					async.eachSeries( self.secrets,
						function(secret, callback) {
							self.logAPI(6, "Re-encrypting secret for key rotation: " + secret.id + ": " + secret.title);
							
							// get secret data from cache
							var record = self.secretCache[secret.id];
							if (!record) return callback( new Error(self.getErrorMessage('secret.cache_not_found', { id: secret.id })) );
							
							// decrypt using old key
							var fields = null;
							try {
								fields = self.decryptSecret( record, old_secret_key, secret.id );
							}
							catch (err) {
								return callback( new Error(self.getErrorMessage('secret.decrypt_failed', { error: String(err) })) );
							}
							
							// encrypt using new key
							record = self.encryptSecret( fields, new_secret_key, secret.id );
							
							// write back to storage
							stats.secrets++;
							self.secretCache[secret.id] = record;
							self.storage.put( 'secrets/' + secret.id, record, callback );
						},
						callback
					); // eachSeries
				},
				function(callback) {
					// re-auth servers (dist out new tokens)
					Object.values(self.servers).forEach( function(server) {
						self.logAPI(6, "Re-authenticating server for key rotation: " + server.id + ": " + server.hostname);
						var auth_token = Tools.digestHex( server.id + new_secret_key, 'sha256' );
						self.doServerBroadcast(server.id, 'updateConfig', { auth_token });
						stats.servers++;
					} );
					
					process.nextTick( callback );
				},
				function(callback) {
					// update config (includes all master peers)
					stats.masters += self.peers.length;
					self.updateConfigOverrides( { secret_key: new_secret_key }, callback );
				}
			],
			function(err) {
				// all done, or errored out
				if (err) report.logError('import', self.getErrorMessage('secret.key_rotation_failed', { error: String(err) }));
				
				// compose job report (details) for email
				job.details = '';
				job.details += (err ? report_ui.key_rotation_failed : report_ui.key_rotation_completed);
				
				job.details += self.formatAdminReportSummary('key_rotation_summary', report, report_ui);
				
				// errors
				job.details += report_ui.errors_heading;
				if (report.errors.length) {
					job.details += report.errors.map( function(msg) { return '- ' + msg; } ).join("\n") + "\n";
				}
				else job.details += report_ui.no_entries;
				
				// warnings
				job.details += report_ui.warnings_heading;
				if (report.warnings.length) {
					job.details += report.warnings.map( function(msg) { return '- ' + msg; } ).join("\n") + "\n";
				}
				else job.details += report_ui.no_entries;
				
				// summary
				job.details += Tools.sub(report_ui.key_rotation_details, {
					secrets: Tools.commify(stats.secrets),
					servers: Tools.commify(stats.servers),
					conductors: Tools.commify(stats.masters)
				}, true);
				
				job.finish();
			}); // async.series
		}); // loadSession
	}
	
	api_admin_import_data(args, callback) {
		// import arbitrary data from a NDJSON file into storage or unbase
		// line format: { key: KEY, value: {...} } OR { index: INDEX, id: ID, record: {...} } OR { cmd: CMD, args: [...] }
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		if (!this.requireMaster(args, callback)) return;
		var params = Tools.mergeHashes( args.params, args.query );
		
		// Multipart form fields and query parameters arrive as strings.
		if (params.danger === 'true') params.danger = true;
		if (params.danger === 'false') params.danger = false;
		if (!this.validateOptionalParams(params, {
			format: ['string', /^(xyops|cronicle)$/],
			danger: 'boolean'
		}, callback)) return;
		
		var file_ids = Object.keys(args.files || {});
		if (!file_ids.length) return this.doError('admin', 'import.no_file', {}, callback);
		if (file_ids.length > 1) return this.doError('api', 'import.one_file', {}, callback);
		if (!this.validateFiles(args, callback)) return;
		
		var file = args.files[file_ids[0]];
		var userCallback = callback;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			// only one import job allowed at a time
			if (self.findInternalJobs({ type: 'maint' }).length) {
				return self.doError('admin', 'maintenance_job_already_running', {}, callback);
			}
			
			var job = self.startInternalJob({ 
				title: self.config.getPath('ui.server.misc.job_titles.bulk_import_data'),
				username: user.username || user.id, 
				email: user.email || '', // for report
				type: 'maint' 
			});
			
			var temp_file = Path.join( os.tmpdir(), 'xyops-import-temp-' + Tools.generateShortID() + '.txt' );
			var num_lines = 0;
			var line_idx = 0;
			
			var report_ui = self.config.getPath('ui.server.misc.admin_reports');
			var report = {
				stats: {
					lines: 0,
					records: 0,
					keys: 0,
					commands: 0
				},
				warnings: [],
				errors: [],
				
				logError(code, msg, data) {
					if (this.errors.length < 100) this.errors.push(msg);
					else if (this.errors.length == 100) this.errors.push(report_ui.error_limit);
					self.logError(code, msg, data);
				}
			};
			var stats = report.stats;
			
			async.series([
				function(callback) {
					// first gunzip/move uploaded file so it doesn't get deleted during processing
					if ((file.name && file.name.match(/\.gz$/i)) || (file.type && file.type.match(/gzip/i))) {
						// decompress uploaded file to temp file
						const input = fs.createReadStream(file.path);
						const output = fs.createWriteStream(temp_file);
						const gunzip = zlib.createGunzip();
						
						input.on('error', function(err) { callback(err); } );
						gunzip.on('error', function(err) { callback(err); } );
						output.on('error', function(err) { callback(err); } );
						
						input.pipe(gunzip).pipe(output).on('finish', function() { callback(); } );
					}
					else {
						// no gzip, just move file
						fs.rename( file.path, temp_file, callback );
					}
				},
				function(callback) {
					// convert cronicle data here
					if (params.format == 'cronicle') self.convertCronicleDataFile({ temp_file, report, job, user }, callback);
					else process.nextTick(callback);
				},
				function(callback) {
					// pre-count the file lines so we can report progress
					var stream = fs.createReadStream(temp_file);
					var rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
					
					rl.on('line', function(line) { if (line.match(/^\s*\{/)) num_lines++; } );
					rl.on('close', function() { callback(); } );
					rl.on('error', function(err) { callback(err); } );
				},
				function(callback) {
					// sanity check
					if (!num_lines) return callback(self.getErrorMessage('import.no_valid_rows', {}));
					
					// send API response to user now, so we can continue processing in background
					userCallback({ code: 0, id: job.id });
					userCallback = null; // prevent dupe calls
					
					// optional danger mode: do not disable scheduler or abort jobs
					// mainly for sync with external systems, i.e. incremental updates
					if (params.danger) return process.nextTick(callback);
					
					// disable scheduler if enabled
					var state_key = 'scheduler.enabled';
					if (self.getState(state_key) == true) {
						self.putState(state_key, false);
						self.logTransaction('state_update', state_key, self.getClientInfo(args, { key: state_key, value: false }));
						report.warnings.push(report_ui.import_scheduler_disabled);
					}
					
					// flush all queued jobs
					var num_flushed = 0;
					self.findActiveJobs({ state: 'queued' }).forEach( function(job) {
						self.logAPI(6, "Silently deleting queued job for data import: " + job.id);
						delete self.activeJobs[ job.id ];
						num_flushed++;
					});
					if (num_flushed) report.warnings.push( Tools.sub(num_flushed == 1 ? report_ui.import_flushed_one : report_ui.import_flushed_many, { count: num_flushed }, true) );
					
					// abort all running jobs
					var num_aborted = 0;
					Object.values(self.activeJobs).forEach( function(job) {
						self.logAPI(6, "Aborting job for data import: " + job.id);
						self.abortJob(job, self.config.getPath('ui.server.misc.job_abort_reasons.system_data_import'));
						num_aborted++;
					} );
					if (num_aborted) report.warnings.push( Tools.sub(num_aborted == 1 ? report_ui.import_aborted_one : report_ui.import_aborted_many, { count: num_aborted }, true) );
					
					// wait for all jobs to complete
					async.whilst(
						function () {
							return (Tools.numKeys(self.activeJobs) > 0);
						},
						function (callback) {
							setTimeout( function() { callback(); }, 250 );
						},
						function() {
							// all jobs gone
							self.logAPI(9, "All jobs completed.");
							callback();
						}
					); // whilst
				},
				function(callback) {
					// process file
					Tools.fileEachLine( temp_file, { buffer_size: 32768 },
						function(line, callback) {
							if (!line.match(/^\s*\{/)) return callback();
							
							// track progress
							job.update({ progress: line_idx / num_lines });
							line_idx++;
							stats.lines++;
							
							// parse line
							var row = null;
							try { row = Tools.sjson.parse( line.trim() ); }
							catch (err) { report.logError('import', self.getErrorMessage('import_line.json_invalid', { error: String(err), line: line_idx })); }
							if (!row) return callback();
							
							if (row.index && row.id && row.record) {
								// unbase insert
								self.unbase.insert( row.index, row.id, row.record, function(err) {
									if (err) report.logError('import', self.getErrorMessage('import_line.insert_failed', { line: line_idx, error: String(err) }));
									else stats.records++;
									callback();
								} ); // unbase.insert
							}
							else if (row.key && row.value) {
								// storage put, standard json or binary (base64)
								if (self.storage.isBinaryKey(row.key)) row.value = Buffer.from(row.value, 'base64');
								
								self.storage.put( row.key, row.value, function(err) {
									if (err) report.logError('import', self.getErrorMessage('import_line.put_failed', { line: line_idx, error: String(err) }));
									else stats.keys++;
									callback();
								} ); // storage.put
							}
							else if (row.cmd && self.storage[row.cmd] && row.args) {
								// arbitrary storage command, e.g. listDelete
								if (!String(row.cmd).match(/^(put|copy|rename|delete|listCreate|listPush|listUnshift|listCopy|listRename|listDelete|hashCreate|hashPut|hashUpdate|hashCopy|hashRename|hashDelete|hashDeleteAll)$/)) {
									report.logError('import', self.getErrorMessage('import_line.storage_api_unsupported', { line: line_idx, command: row.cmd }));
									return callback();
								}
								
								self.storage[row.cmd].apply( self.storage, row.args.concat( function(err) {
									if (err) report.logError('import', self.getErrorMessage('import_line.storage_command_failed', { line: line_idx, command: row.cmd, error: String(err) }));
									else stats.commands++;
									callback();
								} ) );
							}
							else {
								report.logError('import', self.getErrorMessage('import_line.format_unknown', { line: line_idx }));
								callback();
							}
						}, 
						callback
					); // fileEachLine
				},
				function(callback) {
					// reload all global lists into memory, as they've probably changed
					async.eachSeries( self.config.getPath('ui.globalMemoryLists'),
						function(key, callback) {
							self.storage.listGet( 'global/' + key, 0, 0, function(err, items) {
								self[key] = items || [];
								callback();
							});
						},
						callback
					); // eachSeries
				},
				function(callback) {
					// secret metadata was reloaded above, so rebuild the encrypted data cache to match
					self.reloadSecretCache(callback);
				}
			], 
			function(err) {
				// all done, or errored out
				if (err) report.logError('import', self.getErrorMessage('import.file_failed', { error: String(err) }));
				
				// re-compile all monitor and alert expressions
				self.precompileMonitors();
				
				// compose job report (details) for email
				job.details = '';
				job.details += (err ? report_ui.import_failed : report_ui.import_completed);
				
				job.details += self.formatAdminReportSummary('import_summary', report, report_ui);
				
				// errors
				job.details += report_ui.errors_heading;
				if (report.errors.length) {
					job.details += report.errors.map( function(msg) { return '- ' + msg; } ).join("\n") + "\n";
				}
				else job.details += report_ui.no_entries;
				
				// warnings
				job.details += report_ui.warnings_heading;
				if (report.warnings.length) {
					job.details += report.warnings.map( function(msg) { return '- ' + msg; } ).join("\n") + "\n";
				}
				else job.details += report_ui.no_entries;
				
				// file.name, file.size, file.type
				job.details += Tools.sub(report_ui.import_file_details, {
					filename: String(file.name),
					size: self.formatBytes(file.size),
					type: String(file.type),
					format: (params.format || 'xyops')
				}, true);
				
				// summary
				job.details += Tools.sub(report_ui.import_details, {
					lines: Tools.commify(stats.lines),
					records: Tools.commify(stats.records),
					keys: Tools.commify(stats.keys),
					commands: Tools.commify(stats.commands)
				}, true);
				
				job.finish();
				
				// cleanup temp file
				fs.unlink( temp_file, function() {} );
				
				if (err) {
					// send error back to user if we are still inside the API call
					if (userCallback) self.doError('admin', 'import.file_failed', { error: String(err) }, userCallback);
					userCallback = null;
					return;
				}
				else {
					self.logAPI(5, "Bulk data import finished", { num_lines });
					
					// re-prep plugins (they may have changed)
					self.prepPlugins();
					
					// monitor workers cache secret-backed command data, so refresh it after import
					self.doServerBroadcastAll('update', {
						plugins: Tools.findObjects( self.plugins, { type: 'event' } ),
						commands: self.getCommandsWithSecrets()
					});
					
					// force all users to reconnect so they get updated data
					Object.values(self.sockets).forEach( socket => {
						if (socket.auth && socket.user) socket.close();
					} );
				}
			}); // series
		} ); // loaded session
	}
	
	prepareAdminExportItems(params, callback) {
		// The token request and the export itself accept the same selections.
		if (!this.validateOptionalParams(params, { items: 'array' }, callback)) return false;
		var items = params.items ? params.items.slice() : [];
		
		// Normalize the shortcut selectors.  Single values also arrive via GET.
		var config_paths = { lists: 'ui.list_list', indexes: 'ui.database_list', extras: 'ui.extra_list' };
		var selectors = {};
		for (var key in config_paths) {
			var value = params[key];
			if (typeof(value) == 'undefined') value = [];
			else if (value === 'all') value = this.config.getPath(config_paths[key]).map( function(item) { return item.id; } );
			else if (typeof(value) == 'string') value = [ value ];
			if (!Array.isArray(value) || value.some( function(id) { return (typeof(id) != 'string') || !/\S/.test(id); } )) {
				return this.doError('api', 'export.selector_invalid', { field: key }, callback);
			}
			selectors[key] = value;
		}
		
		var lists = selectors.lists;
		var extras = selectors.extras;
		lists.forEach( function(list) {
			items.push({ type: 'list', key: 'global/' + list });
		} );
		
		selectors.indexes.forEach( function(db) {
			items.push({ type: 'index', index: db });
		} );
		
		if (lists.includes('users')) {
			items.push({ type: 'users', avatars: extras.includes('user_avatars') });
		}
		if (extras.includes('job_files') || extras.includes('job_logs')) {
			items.push({ type: 'jobFiles', logs: extras.includes('job_logs'), files: extras.includes('job_files') });
		}
		if (extras.includes('monitor_data')) {
			items.push({ type: 'monitorData' });
		}
		if (extras.includes('stat_data')) {
			items.push({ type: 'list', key: 'global/stats' });
		}
		if (lists.includes('buckets')) {
			// assume user always wants bucket data
			items.push({ type: 'bucketData' });
		}
		if (lists.includes('secrets')) {
			items.push({ type: 'secretData' });
		}
		if (extras.includes('bucket_files')) {
			items.push({ type: 'bucketFiles' });
		}
		if (extras.includes('ticket_files')) {
			items.push({ type: 'ticketFiles' });
		}
		
		if (!items.length) return this.doError('api', 'export.no_data', {}, callback);
		
		// Check the whole selection before issuing a token or opening the stream.
		var types = ['list', 'index', 'users', 'jobFiles', 'ticketFiles', 'monitorData', 'bucketData', 'bucketFiles', 'secretData'];
		for (var idx = 0; idx < items.length; idx++) {
			var item = items[idx];
			var label = 'items[' + idx + ']';
			if (!Tools.isaHash(item) || !types.includes(item.type)) {
				return this.doError('api', 'export.item_invalid', { item: label }, callback);
			}
			if ((item.type == 'list') && ((typeof(item.key) != 'string') || !/\S/.test(item.key))) {
				return this.doError('api', 'parameter.non_empty_string', { field: label + '.key' }, callback);
			}
			if ((item.type == 'index') && ((typeof(item.index) != 'string') || !/\S/.test(item.index))) {
				return this.doError('api', 'parameter.non_empty_string', { field: label + '.index' }, callback);
			}
			if (['index', 'jobFiles', 'ticketFiles', 'monitorData'].includes(item.type) && ('query' in item) && (typeof(item.query) != 'string')) {
				return this.doError('api', 'parameter.string', { field: label + '.query' }, callback);
			}
			if (['index', 'jobFiles', 'ticketFiles'].includes(item.type) && ('max_rows' in item) && (!Number.isSafeInteger(item.max_rows) || (item.max_rows < 0))) {
				return this.doError('api', 'parameter.non_negative_integer', { field: label + '.max_rows' }, callback);
			}
			if (['jobFiles', 'ticketFiles', 'bucketFiles'].includes(item.type) && ('max_size' in item) && (!Number.isSafeInteger(item.max_size) || (item.max_size < 0))) {
				return this.doError('api', 'parameter.non_negative_integer', { field: label + '.max_size' }, callback);
			}
			if ((item.type == 'users') && ('avatars' in item) && (typeof(item.avatars) != 'boolean')) {
				return this.doError('api', 'parameter.boolean', { field: label + '.avatars' }, callback);
			}
			if ((item.type == 'jobFiles') && ((('logs' in item) && (typeof(item.logs) != 'boolean')) || (('files' in item) && (typeof(item.files) != 'boolean')))) {
				return this.doError('api', 'export.item_log_file_flags', { item: label }, callback);
			}
		}
		return items;
	}
	
	api_admin_export_data(args, callback) {
		// export custom set of data to streamed NDJSON gzip file
		// Keep GET available for browser downloads.  Token consumption and progress
		// tracking support the transfer; the exported records are only read.
		var self = this;
		if (!this.requireMaster(args, callback)) return;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if ('token' in params) {
			// single-use transfer token
			if ((typeof(params.token) != 'string') || !Object.hasOwn(this.transferTokens, params.token)) {
				return this.doError('admin', 'access.denied', {}, callback); // deliberately vague
			}
			var token = this.transferTokens[params.token];
			delete this.transferTokens[params.token];
			
			this.logAPI(7, "Applying single-use transfer token: " + token.id);
			args.request.headers['x-session-id'] = token.session_id;
			Tools.mergeHashInto( params, token.params );
			delete params.token;
		}
		
		// Check search syntax after applying any token, before validating the
		// rest of the selection.  Shortcut selectors cannot supply queries.
		if (Array.isArray(params.items)) {
			for (var item of params.items) {
				if (item && !this.requireSimpleSearchQuery(item.query, callback)) return;
			}
		}
		
		var items = this.prepareAdminExportItems(params, callback);
		if (!items) return;
		params.items = items;
		delete params.lists;
		delete params.indexes;
		delete params.extras;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'bulk_export', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var job = self.startInternalJob({ title: self.config.getPath('ui.server.misc.job_titles.bulk_export_data'), username: user.username || user.id, params, type: 'maint' });
			var filename = 'xyops-data-export-' + Tools.formatDate(Tools.timeNow(), '[yyyy]-[mm]-[dd]') + '-' + Tools.generateShortID() + '.txt.gz';
			var export_aborted = false;
			var stream = null;
			
			// Stop the background iterators before finishing their internal job.  Storage
			// callbacks may still arrive after the HTTP client has disconnected, and a
			// finished internal job no longer has its update() convenience method.
			function abortExport(message, err) {
				if (!callback) return;
				
				var request_callback = callback;
				callback = null;
				export_aborted = true;
				
				// Release the gzip stream and wake any pending write callbacks.  The outer
				// iterator checks export_aborted before attempting another export item.
				if (stream && !stream.destroyed) stream.destroy();
				
				job.finish();
				if (err) self.logError('export', message + err, params);
				else self.logError('export', message, params);
				request_callback(true);
			}
			
			// start streaming response
			args.response.setHeader( 'Content-Type', 'application/gzip' );
			args.response.setHeader( 'Content-Disposition', 'attachment; filename="' + filename + '"' );
			args.response.writeHead( "200", "OK" );
			
			args.response.on('error', function(err) {
				abortExport("Data export response error: ", err);
			});
			args.response.on('close', function() {
				abortExport("Data export connection terminated");
			});
			args.response.on('finish', function() {
				if (callback) { 
					var request_callback = callback;
					callback = null;
					export_aborted = true;
					job.finish();
					self.logAPI(6, "Data export finished", params);
					request_callback(true);
				}
			});
			
			// stream a gzip file into the http response object stream
			stream = zlib.createGzip();
			stream.pipe(args.response);
			
			// write file header
			stream.write(
				"# xyOps Data Export v1.0\n" + 
				"# Hostname: " + os.hostname() + "\n" + 
				"# Date/Time: " + (new Date()).toString() + "\n" + 
				"# Format: NDJSON\n"
			);
			
			var exportTypes = {};
			
			exportTypes.list = function(item, callback) {
				// export list
				// item: { key }
				self.logAPI(7, "Exporting list: " + item.key, item );
				stream.write( "\n# List: " + item.key + "\n" );
				
				self.storage.get( item.key, function(err, list) {
					if (err) {
						if (err.code == 'NoSuchKey') self.logAPI(7, "List does not exist, skipping: " + item.key);
						else self.logError('export', "Failed to fetch list header: " + item.key + ": " + err);
						return callback();
					}
					
					// make sure export contains instructions to pre-delete list data (not header), for re-import
					stream.write(
						JSON.stringify({ cmd: 'listDelete', args: [item.key, false] }) + "\n" + 
						JSON.stringify({ key: item.key, value: list }) + "\n" 
					);
					
					// now iterate over all the list pages
					var page_idx = list.first_page;
					
					async.whilst(
						function() { return page_idx <= list.last_page; },
						function(callback) {
							// load each page
							var page_key = item.key + '/' + page_idx;
							page_idx++;
							
							self.logAPI(8, "Exporting list page: " + page_key);
							
							self.storage.get(page_key, function(err, page) {
								if (err) {
									self.logError('export', "Failed to fetch list page: " + page_key + ": " + err);
									return callback();
								}
								
								// write page data
								stream.write( JSON.stringify({ key: page_key, value: page }) + "\n", 'utf8', callback );
							} ); // page get
						}, // iterator
						function() {
							self.logAPI(6, "List export complete: " + item.key, item);
							callback();
						}
					); // whilst
				} ); // get
			}; // export list
			
			exportTypes.index = function(item, callback) {
				// export db index, possibly with custom query
				// item: { index, query?, max_rows? }
				if (!item.query) item.query = '*';
				
				var index_config = self.unbase.indexes[item.index];
				if (!index_config) {
					self.logError('export', "Unknown index: " + item.index);
					return callback();
				}
				
				self.logAPI(7, "Exporting DB index: " + item.index + ": " + item.query, item);
				stream.write( "\n# Database Index: " + item.index + " (" + item.query + ")\n" );
				
				// use the low-level indexer API because we want more control
				self.storage.searchRecords( item.query, index_config, function(err, results) {
					if (err) {
						self.logError('export', "Failed to search records: " + item.index + ": " + item.query + ": " + err);
						return callback();
					}
					if (!results) results = {};
					
					// convert hash to array for async iteration
					// sort by newest to oldest (by ID)
					var records = Object.keys(results).sort( function(a, b) { 
						return b.toString().localeCompare(a); 
					} );
					
					if (!records.length) {
						self.logAPI(7, "No records found for export: " + item.index + ": " + item.query);
						return callback();
					}
					
					if (item.max_rows && (records.length > item.max_rows)) {
						records.splice( item.max_rows );
					}
					
					self.logAPI(7, "Exporting " + records.length + " records", item);
					
					async.eachSeries( records,
						function(record_id, callback) {
							// load one record and format as a NDJSON line
							self.unbase.get( item.index, record_id, function(err, record) {
								if (err) {
									self.logError('export', "Failed to load record for export: " + item.index + '/' + record_id);
									return callback();
								}
								
								var chunk = JSON.stringify({ index: item.index, id: record_id, record });
								stream.write( chunk + "\n", 'utf8', callback );
							}); // unbase.get
						},
						function(err) {
							if (err) self.logError('export', "DB index export failed: " + item.index + ": " + err);
							else self.logAPI(6, "DB index export completed: " + item.index);
							callback();
						}
					); // eachSeries
				} ); // searchRecords
			}; // export index
			
			exportTypes.users = function(item, callback) {
				// export all user records
				// item: { avatars? }
				self.logAPI(7, "Exporting all user records");
				stream.write( "\n# User Data:\n" );
				
				self.storage.listEach( 'global/users',
					function(user, idx, callback) {
						var username = user.username;
						var user_path = 'users/' + username.toString().toLowerCase().replace(/\W+/g, '');
						
						self.logAPI(8, "Exporting user: " + username );
						
						self.storage.get( user_path, function(err, user) {
							if (err) {
								// user deleted?
								self.logError('export', "Failed to fetch user: " + user_path + ": " + err );
								return callback();
							}
							
							// grab user avatars first (we store two different sizes)
							async.eachSeries( item.avatars ? [64, 256] : [],
								function(size, callback) {
									var avatar_path = user_path + '/avatar/' + size + '.png';
									
									self.storage.get(avatar_path, function(err, buf) {
										if (err) return callback(); // no avatar, no problem
										
										stream.write( JSON.stringify({ key: avatar_path, value: buf.toString('base64') }) + "\n", 'utf8', callback );
									} ); // storage.get
								},
								function() {
									// finally, write user data record itself
									stream.write( JSON.stringify({ key: user_path, value: user }) + "\n", 'utf8', callback );
								}
							); // eachSeries
						} ); // get
					},
					function() {
						self.logAPI(6, "User export complete");
						callback();
					}
				); // listEach
			}; // export users
			
			exportTypes.bucketData = function(item, callback) {
				// export all bucket data
				self.logAPI(7, "Exporting bucket data");
				stream.write( "\n# Bucket Data\n");
				
				self.storage.listEach( 'global/buckets',
					function(bucket, idx, callback) {
						var storage_path = 'buckets/' + bucket.id + '/data';
						
						self.logAPI(8, "Exporting bucket data: " + storage_path );
						
						self.storage.get( storage_path, function(err, data) {
							if (err) {
								// bucket data deleted?
								self.logError('export', "Failed to fetch bucket data: " + storage_path + ": " + err );
								return callback();
							}
							
							stream.write( JSON.stringify({ key: storage_path, value: data }) + "\n", 'utf8', callback );
						} ); // get
					},
					function() {
						self.logAPI(6, "Bucket data export complete");
						callback();
					}
				); // listEach
			}; // export bucket data
			
			exportTypes.bucketFiles = function(item, callback) {
				// export all bucket files (base64)
				// item: { max_size? }
				if (!item.max_size) item.max_size = 1024 * 1024;
				
				self.logAPI(7, "Exporting bucket files");
				stream.write( "\n# Bucket Files\n");
				
				self.storage.listEach( 'global/buckets',
					function(bucket, idx, callback) {
						var storage_path = 'buckets/' + bucket.id + '/files';
						
						self.logAPI(8, "Exporting bucket files: " + storage_path );
						
						self.storage.get( storage_path, function(err, data) {
							if (err) {
								// bucket file data deleted?
								self.logError('export', "Failed to fetch bucket file data: " + storage_path + ": " + err );
								return callback();
							}
							
							// now export each file itself (base64)
							async.eachSeries( data,
								function(file, callback) {
									// verify size is under the limit
									if (file.size > item.max_size) {
										self.logAPI(8, "File too large for export, skipping: " + file.path, file);
										return process.nextTick(callback);
									}
									
									// load as buffer into memory
									self.storage.get(file.path, function(err, buf) {
										if (err) {
											self.logError('export', "Failed to load file for export: " + file.path + ": " + err);
											return callback();
										}
										
										// write base64 encoded buffer
										stream.write( JSON.stringify({ key: file.path, value: buf.toString('base64') }) + "\n", 'utf8', callback );
									} ); // storage.get
								},
								function() {
									// finally write file data (manifest)
									stream.write( JSON.stringify({ key: storage_path, value: data }) + "\n", 'utf8', callback );
								}
							); // eachSeries
						} ); // get
					},
					function() {
						self.logAPI(6, "Bucket data export complete");
						callback();
					}
				); // listEach
			}; // export bucket files
			
			exportTypes.secretData = function(item, callback) {
				// export all secret data (encrypted)
				self.logAPI(7, "Exporting secret data");
				stream.write( "\n# Encrypted Secret Data\n");
				
				self.storage.listEach( 'global/secrets',
					function(secret, idx, callback) {
						var storage_path = 'secrets/' + secret.id;
						
						self.logAPI(8, "Exporting secret data: " + storage_path );
						
						self.storage.get( storage_path, function(err, data) {
							if (err) {
								// secret data deleted?
								self.logError('export', "Failed to fetch secret data: " + storage_path + ": " + err );
								return callback();
							}
							
							stream.write( JSON.stringify({ key: storage_path, value: data }) + "\n", 'utf8', callback );
						} ); // get
					},
					function() {
						self.logAPI(6, "Secret data export complete");
						callback();
					}
				); // listEach
			}; // export secret data
			
			exportTypes.jobFiles = function(item, callback) {
				// export all job files (base64)
				// item: { query?, max_rows?, max_size?, logs, files }
				if (!item.query) item.query = 'tags:_files';
				if (!item.max_size) item.max_size = 1024 * 1024;
				
				self.logAPI(7, "Exporting job files: " + item.query);
				stream.write( "\n# Job Files (" + item.query + ")\n");
				
				// use the low-level indexer API because we want more control
				self.storage.searchRecords( item.query, self.unbase.indexes.jobs, function(err, results) {
					if (err) {
						self.logError('export', "Failed to search jobs: " + item.query + ": " + err);
						return callback();
					}
					if (!results) results = {};
					
					// convert hash to array for async iteration
					// sort by newest to oldest (by ID)
					var records = Object.keys(results).sort( function(a, b) { 
						return b.toString().localeCompare(a); 
					} );
					
					if (!records.length) {
						self.logAPI(7, "No jobs found for file export: " + item.query);
						return callback();
					}
					
					if (item.max_rows && (records.length > item.max_rows)) {
						records.splice( item.max_rows );
					}
					
					self.logAPI(7, "Scanning " + records.length + " jobs for files", item);
					
					async.eachSeries( records,
						function(job_id, callback) {
							// load one record and format as a NDJSON line
							self.unbase.get( "jobs", job_id, function(err, job) {
								if (err) {
									self.logError('export', "Failed to load job for export: " + job_id);
									return callback();
								}
								
								var to_export = [];
								
								if (item.files) {
									to_export = (job.files || [])
										.filter( function(file) { return file.size < item.max_size; } )
										.map( function(file) { return file.path; } );
								}
								
								if (item.logs && job.log_file_size && !job.output && (job.log_file_size < item.max_size)) {
									to_export.push( 'logs/jobs/' + job.id + '/log.txt.gz' );
								}
								
								if (!to_export.length) return callback();
								
								async.eachSeries( to_export,
									function(key, callback) {
										self.storage.get(key, function(err, buf) {
											if (err) {
												self.logError('export', "Failed to load file for export: " + key + ": " + err);
												return callback();
											}
											
											stream.write( JSON.stringify({ key: key, value: buf.toString('base64') }) + "\n", 'utf8', callback );
										} ); // storage.get
									},
									callback
								); // eachSeries
							}); // unbase.get
						},
						function(err) {
							if (err) self.logError('export', "Job file export failed: " + err);
							else self.logAPI(6, "Job file export completed");
							callback();
						}
					); // eachSeries
				} ); // searchRecords
			}; // export jobFiles
			
			exportTypes.ticketFiles = function(item, callback) {
				// export all ticket files (base64)
				// item: { query?, max_rows?, max_size? }
				if (!item.query) item.query = '*';
				if (!item.max_size) item.max_size = 1024 * 1024;
				
				self.logAPI(7, "Exporting ticket files: " + item.query);
				stream.write( "\n# Ticket Files (" + item.query + ")\n");
				
				// use the low-level indexer API because we want more control
				self.storage.searchRecords( item.query, self.unbase.indexes.tickets, function(err, results) {
					if (err) {
						self.logError('export', "Failed to search tickets: " + item.query + ": " + err);
						return callback();
					}
					if (!results) results = {};
					
					// convert hash to array for async iteration
					// sort by newest to oldest (by ID)
					var records = Object.keys(results).sort( function(a, b) { 
						return b.toString().localeCompare(a); 
					} );
					
					if (!records.length) {
						self.logAPI(7, "No tickets found for file export: " + item.query);
						return callback();
					}
					
					if (item.max_rows && (records.length > item.max_rows)) {
						records.splice( item.max_rows );
					}
					
					self.logAPI(7, "Scanning " + records.length + " tickets for files", item);
					
					async.eachSeries( records,
						function(ticket_id, callback) {
							// load one record and format as a NDJSON line
							self.unbase.get( "tickets", ticket_id, function(err, ticket) {
								if (err) {
									self.logError('export', "Failed to load ticket for file export: " + ticket_id);
									return callback();
								}
								
								var to_export = [];
								
								to_export = (ticket.files || [])
									.filter( function(file) { return file.size < item.max_size; } )
									.map( function(file) { return file.path; } );
								
								if (!to_export.length) return callback();
								
								async.eachSeries( to_export,
									function(key, callback) {
										self.storage.get(key, function(err, buf) {
											if (err) {
												self.logError('export', "Failed to load ticket file for export: " + key + ": " + err);
												return callback();
											}
											
											stream.write( JSON.stringify({ key: key, value: buf.toString('base64') }) + "\n", 'utf8', callback );
										} ); // storage.get
									},
									callback
								); // eachSeries
							}); // unbase.get
						},
						function(err) {
							if (err) self.logError('export', "Ticket file export failed: " + err);
							else self.logAPI(6, "Ticket file export completed");
							callback();
						}
					); // eachSeries
				} ); // searchRecords
			}; // export ticketFiles
			
			exportTypes.monitorData = function(item, callback) {
				// export all server monitor timelines
				// item: { query? }
				if (!item.query) item.query = '*';
				
				self.logAPI(7, "Exporting server monitor data: " + item.query);
				stream.write( "\n# Monitor Timeline Data (" + item.query + ")\n" );
				
				// use the low-level indexer API because we want more control
				self.storage.searchRecords( item.query, self.unbase.indexes.servers, function(err, results) {
					if (err) {
						self.logError('export', "Failed to search servers: " + item.query + ": " + err);
						return callback();
					}
					if (!results) results = {};
					
					// convert hash to array for async iteration
					// sort by oldest to newest (by ID)
					var records = Object.keys(results).sort( function(a, b) { 
						return a.toString().localeCompare(b); 
					} );
					
					if (!records.length) {
						self.logAPI(7, "No servers found for monitor data export: " + item.query);
						return callback();
					}
					
					self.logAPI(7, "Scanning " + records.length + " servers for monitoring data", item);
					
					async.eachSeries( records,
						function(server_id, callback) {
							// construct list paths for each monitor zoom level
							async.eachSeries( self.systems,
								function(sys, callback) {
									// invoke exportTypes.list for each timeline list
									var timeline_key = 'timeline/' + server_id + '/' + sys.id;
									exportTypes.list( { key: timeline_key }, callback );
								},
								callback
							);
						},
						function(err) {
							if (err) self.logError('export', "Server monitor export failed: " + err);
							else self.logAPI(6, "Server monitor export completed");
							callback();
						}
					); // eachSeries
				} ); // searchRecords
			}; // export monitorData
			
			var item_idx = 0;
			
			async.eachSeries( params.items,
				function(item, callback) {
					// A response error or disconnect finishes the internal job immediately.
					// Stop here when the current export type eventually yields control.
					if (export_aborted) return callback(true);
					
					// very rough progress estimate (better than nothing)
					job.update({ progress: item_idx / params.items.length });
					item_idx++;
					
					if (!exportTypes[item.type]) {
						self.logError('export', "Unknown item type: " + item.type);
						return callback();
					}
					
					self.logAPI(7, "Exporting " + item.type, item);
					
					exportTypes[item.type]( item, function() {
						self.logAPI(7, "Item export complete", item);
						callback();
					} );
				},
				function() {
					// The response handlers already cleaned everything up on an abort.
					if (export_aborted) return;
					
					self.logAPI(6, "Data export finished: " + filename, params);
					
					stream.end("\n# End of file\n");
					
					if (callback) { 
						var request_callback = callback;
						callback = null;
						job.finish();
						request_callback(true);
					}
				} 
			); // eachSeries
		} ); // loaded session
	}
	
	api_admin_delete_data(args, callback) {
		// delete custom set of data
		// params: { items: [ { type, key|index, query? } ] }
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		if (!this.requireMaster(args, callback)) return;
		var params = Tools.mergeHashes( args.params, args.query );
		
		if (!Array.isArray(params.items) || !params.items.length) {
			return this.doError('api', 'delete.actions_required', {}, callback);
		}
		
		// Check every item before pausing the scheduler or deleting anything.
		var types = ['list', 'index', 'users', 'bucketData', 'bucketFiles', 'secretData'];
		for (var idx = 0; idx < params.items.length; idx++) {
			var item = params.items[idx];
			var label = 'items[' + idx + ']';
			if (!Tools.isaHash(item) || !types.includes(item.type)) {
				return this.doError('api', 'delete.item_invalid', { item: label }, callback);
			}
			if ((item.type == 'list') && ((typeof(item.key) != 'string') || !/\S/.test(item.key))) {
				return this.doError('api', 'parameter.non_empty_string', { field: label + '.key' }, callback);
			}
			if (item.type == 'index') {
				if ((typeof(item.index) != 'string') || !/\S/.test(item.index)) {
					return this.doError('api', 'parameter.non_empty_string', { field: label + '.index' }, callback);
				}
				if (('query' in item) && ((typeof(item.query) != 'string') || !/\S/.test(item.query))) {
					return this.doError('api', 'parameter.non_empty_string', { field: label + '.query' }, callback);
				}
			}
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			var job = self.startInternalJob({ 
				title: self.config.getPath('ui.server.misc.job_titles.bulk_delete_data'),
				username: user.username || user.id, 
				email: user.email || '', // for report
				params: params,
				type: 'maint'
			});
			
			var report_ui = self.config.getPath('ui.server.misc.admin_reports');
			var report = {
				stats: {
					lists: 0,
					records: 0,
					keys: 0
				},
				warnings: [],
				errors: [],
				
				logError(code, msg, data) {
					if (this.errors.length < 100) this.errors.push(msg);
					else if (this.errors.length == 100) this.errors.push(report_ui.error_limit);
					self.logError(code, msg, data);
				}
			};
			
			var deleteTypes = {};
			
			// send user callback now, so we can proceed in the background
			callback({ code: 0, id: job.id });
			
			// disable scheduler if enabled
			var state_key = 'scheduler.enabled';
			if (self.getState(state_key) == true) {
				self.putState(state_key, false);
				self.logTransaction('state_update', state_key, self.getClientInfo(args, { key: state_key, value: false }));
				report.warnings.push(report_ui.delete_scheduler_disabled);
			}
			
			deleteTypes.list = function(item, callback) {
				// delete list
				// item: { key }
				self.logAPI(7, "Deleting list: " + item.key, item );
				
				self.storage.listDelete( item.key, false, function(err) {
					if (err) {
						if (err.code == 'NoSuchKey') self.logAPI(7, "List does not exist, skipping: " + item.key);
						else report.logError('delete', self.getErrorMessage('list_header_load_failed', { key: item.key, error: String(err) }));
					}
					else report.stats.lists++;
					callback();
				} ); // listDelete
			}; // delete list
			
			deleteTypes.index = function(item, callback) {
				// delete db index, possibly with custom query
				// note: this spawns a sub-job
				// item: { index, query? }
				self.dbSearchDelete({
					index: item.index,
					query: item.query || '*',
					title: Tools.sub(self.config.getPath('ui.server.misc.job_titles.bulk_search_delete_task'), { index: item.index }, true),
					username: user.username,
					callback: function(err, stats) {
						if (err) report.logError('delete', self.getErrorMessage('index_delete_failed', { index: item.index, error: String(err) }));
						else {
							report.stats.records += stats.count || 0;
							report.stats.keys += stats.keys || 0;
							report.stats.lists += stats.lists || 0;
						}
						callback();
					}
				});
			}; // delete index
			
			deleteTypes.users = function(item, callback) {
				// delete all user records, plus avatars and security logs
				// NOTE: this should be FIRST in the item array (before global/users is deleted)
				self.logAPI(7, "Deleting all user records");
				
				self.storage.listEach( 'global/users',
					function(user, idx, callback) {
						var username = user.username;
						var user_path = 'users/' + username.toString().toLowerCase().replace(/\W+/g, '');
						
						// skip current user
						if (username == job.username) {
							self.logAPI(8, "Skipping current user: " + username );
							return callback();
						}
						
						self.logAPI(8, "Deleting user: " + username );
						
						self.storage.delete( user_path, function(err, user) {
							if (err) {
								// user deleted?
								report.logError('delete', self.getErrorMessage('user.delete_failed', { path: user_path, error: String(err) }) );
								return callback();
							}
							else report.stats.keys++;
							
							// delete user avatars too (we store two different sizes)
							async.eachSeries( [64, 256],
								function(size, callback) {
									var avatar_path = user_path + '/avatar/' + size + '.png';
									
									self.storage.delete(avatar_path, function(err, buf) {
										if (!err) report.stats.keys++;
										callback(); // no avatar, no problem
									} ); // storage.get
								},
								function() {
									// finally, delete user security log
									self.storage.listDelete( 'security/' + username, true, function(err) {
										if (!err) report.stats.lists++;
										callback();
									} );
								}
							); // eachSeries
						} ); // get
					},
					function() {
						self.logAPI(6, "User deletion complete");
						callback();
					}
				); // listEach
			}; // delete users
			
			deleteTypes.bucketData = function(item, callback) {
				// delete all bucket data
				// NOTE: this should be FIRST in the item array (before global/buckets is deleted)
				self.logAPI(7, "Deleting bucket data");
				
				self.storage.listEach( 'global/buckets',
					function(bucket, idx, callback) {
						var storage_path = 'buckets/' + bucket.id + '/data';
						
						self.logAPI(8, "Deleting bucket data: " + storage_path );
						
						self.storage.delete( storage_path, function(err, data) {
							if (err) {
								// data already deleted?
								self.logError('delete', "Failed to delete bucket data: " + storage_path + ": " + err );
								return callback();
							}
							callback();
						} ); // storage.delete
					},
					function() {
						self.logAPI(6, "Bucket data deletion complete");
						callback();
					}
				); // listEach
			}; // delete bucket data
			
			deleteTypes.bucketFiles = function(item, callback) {
				// delete all bucket files
				// NOTE: this should be FIRST in the item array (before global/buckets is deleted)
				self.logAPI(7, "Deleting bucket files");
				
				self.storage.listEach( 'global/buckets',
					function(bucket, idx, callback) {
						var storage_path = 'buckets/' + bucket.id + '/files';
						
						self.logAPI(8, "Deleting bucket files: " + storage_path );
						
						self.storage.get( storage_path, function(err, data) {
							if (err) {
								// bucket file data deleted?
								self.logError('delete', "Failed to fetch bucket file data: " + storage_path + ": " + err );
								return callback();
							}
							
							// now delete each file itself
							async.eachSeries( data,
								function(file, callback) {
									self.storage.delete(file.path, function(err) {
										if (err) {
											self.logError('delete', "Failed to delete file: " + file.path + ": " + err);
											return callback();
										}
										callback();
									} ); // storage.delete
								},
								callback
							); // eachSeries
						} ); // get
					},
					function() {
						self.logAPI(6, "Bucket data deletion complete");
						callback();
					}
				); // listEach
			}; // delete bucket files
			
			deleteTypes.secretData = function(item, callback) {
				// delete all secret data
				// NOTE: this should be FIRST in the item array (before global/secrets is deleted)
				self.logAPI(7, "Deleting secret data");
				
				self.storage.listEach( 'global/secrets',
					function(secret, idx, callback) {
						var storage_path = 'secrets/' + secret.id;
						
						self.logAPI(8, "Deleting secret data: " + storage_path );
						
						self.storage.delete( storage_path, function(err, data) {
							if (err) {
								// data already deleted?
								self.logError('delete', "Failed to delete secret data: " + storage_path + ": " + err );
								return callback();
							}
							callback();
						} ); // storage.delete
					},
					function() {
						self.logAPI(6, "Secret data deletion complete");
						callback();
					}
				); // listEach
			}; // delete secret data
			
			var item_idx = 0;
			
			async.eachSeries( params.items,
				function(item, callback) {
					// very rough progress estimate (better than nothing)
					job.update({ progress: item_idx / params.items.length });
					item_idx++;
					
					if (!deleteTypes[item.type]) {
						report.logError('delete', self.getErrorMessage('delete.item_type_unknown', { type: item.type }));
						return callback();
					}
					
					self.logAPI(7, "Deleting " + item.type, item);
					
					deleteTypes[item.type]( item, function() {
						self.logAPI(7, "Item deletion complete", item);
						callback();
					} );
				},
				function() {
					// reload all global lists into memory, as they've probably changed
					async.eachSeries( self.config.getPath('ui.globalMemoryLists'),
						function(key, callback) {
							self.storage.listGet( 'global/' + key, 0, 0, function(err, items) {
								self[key] = items || [];
								callback();
							});
						},
						function() {
							// re-compile all monitor and alert expressions
							self.precompileMonitors();
							
							// compile report
							job.details = '';
							job.details += report_ui.delete_heading;
							
							job.details += self.formatAdminReportSummary('delete_summary', report, report_ui);
							
							// summary
							job.details += Tools.sub(report_ui.delete_details, {
								records: Tools.commify(report.stats.records),
								lists: Tools.commify(report.stats.lists),
								keys: Tools.commify(report.stats.keys)
							}, true);
							
							// errors
							job.details += report_ui.errors_heading;
							if (report.errors.length) {
								job.details += report.errors.map( function(msg) { return '- ' + msg; } ).join("\n") + "\n";
							}
							else job.details += report_ui.no_entries;
							
							// warnings
							job.details += report_ui.warnings_heading;
							if (report.warnings.length) {
								job.details += report.warnings.map( function(msg) { return '- ' + msg; } ).join("\n") + "\n";
							}
							else job.details += report_ui.no_entries;
							
							job.finish();
							self.logAPI(6, "Bulk data deletion finished", params);
							
							// re-prep plugins (they may have changed)
							self.prepPlugins();
							
							// force all users to reconnect so they get updated data
							Object.values(self.sockets).forEach( socket => {
								if (socket.auth && socket.user) socket.close();
							} );
						}
					); // eachSeries
				} 
			); // eachSeries
		} ); // loaded session
	}
	
	api_admin_upgrade_workers(args, callback) {
		// start internal job to send upgrade commands to selected workers
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			release: ['string', /^[\w\-\.]+$/],
			stagger: 'number',
			targets: 'array'
		}, callback)) return;
		if (!Number.isSafeInteger(params.stagger) || (params.stagger < 0)) {
			return this.doError('api', 'parameter.non_negative_integer', { field: 'stagger' }, callback);
		}
		
		if (!params.targets.length || params.targets.some( function(id) { return (typeof(id) != 'string') || !/\S/.test(id); } )) {
			return this.doError('api', 'worker_upgrade_targets', {}, callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (self.findInternalJobs({ type: 'maint' }).length) {
				return self.doError('admin', 'upgrade.maintenance_job_running', {}, callback);
			}
			
			// gather all live server ids from targets
			var server_ids = [];
			
			params.targets.forEach( function(target) {
				if (Object.hasOwn(self.servers, target)) {
					server_ids.push(target);
					return;
				}
				
				var group = Tools.findObject( self.groups, { id: target } );
				if (!group) return;
				
				Object.values(self.servers).forEach( function(server) {
					if (server.groups.includes(group.id)) server_ids.push( server.id );
				} );
			} );
			
			// de-dupe
			server_ids = [ ...new Set(server_ids) ];
			
			// filter by actual online servers at the present moment
			server_ids = server_ids.filter( function(server_id) {
				return Object.hasOwn(self.servers, server_id);
			} );
			
			if (!server_ids.length) {
				return self.doError('admin', 'worker_upgrade_no_targets', {}, callback);
			}
			
			self.logAPI(3, "Starting background worker server upgrade", { server_ids, params } );
			
			callback({ code: 0 });
			
			// start job in background
			var stats = { servers: 0, skipped: 0 };
			var report_ui = self.config.getPath('ui.server.misc.admin_reports');
			var job = self.startInternalJob({ 
				title: self.config.getPath('ui.server.misc.job_titles.upgrade_workers'),
				type: 'maint', 
				username: user.username || user.id, 
				params, 
				stats, 
				details: '',
				hush: true
			});
			
			// save release version selection in config overrides, but only if changed
			if (self.config.getPath('satellite.version') != params.release) {
				self.updateConfigOverrides( { 'satellite.version': params.release } );
			}
			
			// iterate over servers
			async.eachSeries( server_ids,
				function(server_id, callback) {
					// sanity check
					if (self.server.shut) {
						var err_msg = self.getErrorMessage('upgrade.server_shutdown', {});
						job.details += Tools.sub(report_ui.upgrade_error, { error: err_msg }, true);
						self.logError('admin', err_msg);
						return callback("SHUTDOWN");
					}
					
					// send upgrade command
					var server = self.servers[server_id];
					if (!server) {
						var err_msg = self.getErrorMessage('upgrade.worker_offline', { id: server_id });
						job.details += Tools.sub(report_ui.upgrade_error, { error: err_msg }, true);
						self.logError('upgrade', err_msg);
						stats.skipped++;
						return process.nextTick(callback);
					}
					
					self.logAPI(4, "Sending upgrade command to: " + server_id, { title: server.title || '', hostname: server.hostname });
					self.doServerBroadcast( server_id, 'upgrade', {} );
					
					// mark server as disabled during upgrade, so no new jobs get dispatched to it
					server.enabled = false;
					self.doUserBroadcastAllServers();
					
					// update job progress
					stats.servers++;
					job.update({ progress: stats.servers / server_ids.length });
					
					// stagger
					if (params.stagger && (stats.servers < server_ids.length)) {
						self.logAPI(9, `Sleeping for ${params.stagger} seconds before next install`);
						setTimeout( function() { callback(); }, params.stagger * 1000 );
					}
					else callback();
				},
				function(err) {
					// all done
					if (!err) self.logAPI(3, "All server upgrade commands sent");
					job.finish();
				}
			); // async.eachSeries
			
		} ); // loaded session
	}
	
	api_admin_upgrade_masters(args, callback) {
		// start internal job to send upgrade commands to selected masters
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			release: ['string', /^[\w\-\.]+$/],
			stagger: 'number',
			targets: 'array'
		}, callback)) return;
		if (!Number.isSafeInteger(params.stagger) || (params.stagger < 0)) {
			return this.doError('api', 'parameter.non_negative_integer', { field: 'stagger' }, callback);
		}
		
		if (!params.targets.length || params.targets.some( function(id) { return (typeof(id) != 'string') || !/\S/.test(id); } )) {
			return this.doError('api', 'conductor.upgrade_targets', {}, callback);
		}
		if (this.config.getPath('airgap.enabled')) {
			return this.doError('admin', 'conductor.upgrade_air_gapped', {}, callback);
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			if (self.findInternalJobs({ type: 'maint' }).length) {
				return self.doError('admin', 'upgrade.maintenance_job_running', {}, callback);
			}
			
			// separate out current master from the rest of the pack, if applicable
			var upgrade_self = false;
			var host_ids = params.targets.filter( function(host_id) {
				if (host_id == self.hostID) { upgrade_self = true; return false; }
				
				var peer = Tools.findObject( self.peers, { id: host_id } );
				return peer && peer.socket && peer.socket.connected;
			} );
			
			if (!host_ids.length && !upgrade_self) {
				return self.doError('admin', 'conductor.upgrade_no_targets', {}, callback);
			}
			
			self.logAPI(3, "Starting background master server upgrade", { host_ids, upgrade_self, params } );
			callback({ code: 0 });
			
			// start job in background
			var stats = { servers: 0, skipped: 0, upgrade_self };
			var report_ui = self.config.getPath('ui.server.misc.admin_reports');
			var job = self.startInternalJob({ 
				title: self.config.getPath('ui.server.misc.job_titles.upgrade_conductors'),
				type: 'maint', 
				username: user.username || user.id, 
				params, 
				stats, 
				details: "### Details\n\n",
				hush: true
			});
			
			// prep master command
			var cmd_data = { commands: ["upgrade"] };
			if (params.release != 'latest') cmd_data.commands.push( params.release );
			
			// iterate over remote masters
			async.eachSeries( host_ids,
				function(host_id, callback) {
					// sanity check
					if (self.server.shut) {
						var err_msg = self.getErrorMessage('upgrade.server_shutdown', {});
						job.details += Tools.sub(report_ui.upgrade_error, { error: err_msg }, true);
						self.logError('admin', err_msg);
						return callback("SHUTDOWN");
					}
					
					// send upgrade command
					var peer = Tools.findObject( self.peers, { id: host_id } );
					if (!peer || !peer.socket || !peer.socket.connected) {
						var err_msg = self.getErrorMessage('upgrade.conductor_offline', { id: host_id });
						self.logError('upgrade', err_msg);
						job.details += Tools.sub(report_ui.upgrade_error, { error: err_msg }, true);
						stats.skipped++;
						return process.nextTick(callback);
					}
					if (peer.debug) {
						var err_msg = self.getErrorMessage('upgrade.conductor_debug_mode', { id: host_id });
						self.logError('upgrade', err_msg);
						job.details += Tools.sub(report_ui.upgrade_error, { error: err_msg }, true);
						stats.skipped++;
						return process.nextTick(callback);
					}
					
					// send it
					job.details += Tools.sub(report_ui.upgrade_sent_to_backup, { id: peer.id }, true);
					self.logAPI(3, "Sending remote upgrade command to peer: " + peer.id, cmd_data);
					peer.socket.send('masterCommand', cmd_data);
					
					// update job progress
					stats.servers++;
					job.update({ progress: stats.servers / host_ids.length });
					
					// stagger
					if (params.stagger && (stats.servers < host_ids.length)) {
						self.logAPI(5, `Sleeping for ${params.stagger} seconds before next install`);
						setTimeout( function() { callback(); }, params.stagger * 1000 );
					}
					else callback();
				},
				function(err) {
					// all done
					if (!err) {
						self.logAPI(3, "All remote upgrade commands sent (" + host_ids.length + ")");
						if (upgrade_self) {
							job.details += Tools.sub(report_ui.upgrade_primary_in_background, { id: self.hostID }, true);
							stats.servers++;
						}
					}
					job.finish();
					
					// send self upgrade command after job completes (as we need to shut down for this)
					// allow enough time for job to complete and an activity log entry to be written
					var stagger_sec = params.stagger || 1;
					if (!host_ids.length) stagger_sec = 5;
					
					if (!err && upgrade_self) setTimeout( function() {
						// final sanity check
						if (self.server.shut) {
							self.logError('admin', "Server is shutting down, aborting self-upgrade");
							return;
						}
						
						self.logAPI(1, "Initiating local self-upgrade command (will trigger shutdown)", cmd_data);
						self.doMasterCommand( null, cmd_data );
						
					}, stagger_sec * 1000 );
				}
			); // async.eachSeries
		} ); // loaded session
	}
	
	api_admin_logout_all(args, callback) {
		// logout all sessions for user
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, { username: ['string', /^[\w\-\.]+$/] }, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			// Allow identity integrations to revoke sessions without full admin access.
			// The shared privilege check also accepts role grants and administrators.
			if (!self.requirePrivilege(user, 'revoke_user_sessions', callback)) return;
			
			args.user = user;
			args.session = session;
			
			var username = params.username;
			var stats = { sockets: 0, sessions: 0 };
			var job = self.startInternalJob({ title: Tools.sub(self.config.getPath('ui.server.misc.job_titles.logout_user_sessions'), { username }, true), username: user.username || user.id, type: 'user', stats, params });
			
			callback({ code: 0, id: job.id });
			
			self.logAPI(5, "Logging out all user sessions for: " + username);
			
			// force all connected users to logout
			// Note: we're not actually closing the sockets here, but we're sending a logout command, AND we're deauthorizing the sockets
			Tools.findObjects( Object.values(self.sockets), { type: 'user', username: username } ).forEach( function(socket) {
				self.logAPI(7, "Logging out connected user via websocket command: " + socket.id);
				socket.send( 'logout', {} );
				socket.auth = false;
				stats.sockets++;
			} );
			
			self.storage.listEach( 'security/' + username, function(item, idx, callback) {
				// we only care about `user_login` actions
				if ((item.action != 'user_login') || !item.session_id) {
					return process.nextTick(callback);
				}
				
				var session_key = 'sessions/' + item.session_id;
				self.storage.get( session_key, function(err, data) {
					// error is non-fatal, as session may have expired or been previously deleted
					if (err || !data) {
						return process.nextTick(callback);
					}
					
					self.storage.delete( session_key, function(err) {
						// error is non-fatal, as session may have expired or been previously deleted
						if (err) return process.nextTick(callback);
						self.logAPI(6, "Deleted user session by admin request: " + item.session_id, data);
						stats.sessions++;
						callback();
					}); // storage.delete
				}); // storage.get
			}, 
			function() {
				// all done, send report if we actually deleted anything
				self.logAPI(6, "Completed logout sweep across security/" + username);
				job.finish();
			} ); // listEach
		}); // loadSession
	}
	
	api_admin_send_test_email(args, callback) {
		// send test email and report results as markdown
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			to: ['string', /^[^@\s]+@[^@\s]+\.[^@\s]+(,\s*[^@\s]+@[^@\s]+\.[^@\s]+)*$/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			var email_ui = self.config.getPath('ui.server.misc.email');
			var mail_args = {
				config: {
					client: self.config.get('client')
				},
				job: {
					email: params.to,
					title: email_ui.test_title,
					id: "1234567890",
					type: email_ui.test_type,
					username: user.username || user.id,
					details: email_ui.test_details
				},
				hostID: self.hostID,
				display: {
					started: (new Date()).toString(),
					completed: (new Date()).toString(),
					elapsed: email_ui.test_elapsed,
				}
			};
			
			self.sendFancyMail('internal_job', mail_args, function(err, body, log) {
				var action = { code: 0 };
				if (err) {
					action.err = true;
					action.description = self.getErrorMessage('email_send_failed', { to: params.to, error: String(err) });
				}
				else {
					action.err = false;
					action.description = Tools.sub(email_ui.sent, { to: params.to }, true);
				}
				action.details = "";
				
				// include pixl-mail debug capture
				if (log && log.length) {
					action.details += email_ui.debug_log_heading;
					
					log.forEach( function(row) {
						var [ msg, args ] = row;
						if (args.tnx === 'message') return; // skip message body
						else if (args.tnx === 'client') {
							action.details += msg.trim().split(/\r?\n/).map( function(line) { return '> ' + line; } ).join("\n") + "\n";
						}
						else if (args.tnx === 'server') {
							action.details += msg.trim().split(/\r?\n/).map( function(line) { return '< ' + line; } ).join("\n") + "\n";
						}
						else {
							action.details += msg.trim() + "\n";
						}
					} );
					
					action.details += "```\n";
				}
				
				callback(action);
			}); // sendFancyMail
		}); // loadSession
	}
	
	api_send_email(args, callback) {
		// send custom email and report results
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		if (!this.validateFiles(args, callback)) return;
		
		if (!this.unpackInlineJSON(params, callback)) return;
		
		// Validate the envelope and presentation fields from either input format.
		if (!this.validateOptionalParams(params, {
			from: 'string',
			cc: 'string',
			bcc: 'string',
			title: 'string',
			button: 'string',
			headers: 'object'
		}, callback)) return;
		
		if (!this.requireParams(params, {
			to: ['string', /^[^@\s]+@[^@\s]+\.[^@\s]+(,\s*[^@\s]+@[^@\s]+\.[^@\s]+)*$/],
			subject: ['string', /\S/],
			body: ['string', /\S/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'send_emails', callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(5, "Sending custom email to: " + params.to, params);
			
			// fancy mailer needs headers inside body as HTML comment tags
			var header_lines = [
				`<!-- To: {{to}} -->`,
				`<!-- Subject: {{subject}} -->`
			];
			
			if (params.from) header_lines.push(`<!-- From: {{from}} -->`);
			if (params.cc) header_lines.push(`<!-- Cc: {{cc}} -->`);
			if (params.bcc) header_lines.push(`<!-- Bcc: {{bcc}} -->`);
			if (params.title) header_lines.push(`<!-- Title: {{title}} -->`);
			if (params.button) header_lines.push(`<!-- Button: {{button}} -->`);
			
			params.body = header_lines.join("\n") + "\n" + params.body;
			
			// file uploads become attachments
			params.attachments = Object.values(args.files || {}).map( function(file) {
				var attachment = { ...file, filename: file.name };
				delete attachment.name;
				if (!attachment.filename) attachment.filename = "unknown-" + Tools.generateShortID();
				if (params.body.includes( '"cid:' + attachment.filename + '"' )) attachment.cid = attachment.filename;
				return attachment;
			} );
			
			var email_ui = self.config.getPath('ui.server.misc.email');
			self.sendFancyMail('internal_job', params, function(err, body, log) {
				var action = {};
				if (err) {
					action.code = 'email';
					action.description = self.getErrorMessage('email_send_failed', { to: params.to, error: String(err) });
				}
				else {
					action.code = 0;
					action.description = Tools.sub(email_ui.sent, { to: params.to }, true);
				}
				
				// include pixl-mail debug capture
				action.details = "";
				if (log && log.length) {
					log.forEach( function(row) {
						var [ msg, args ] = row;
						if (args.tnx === 'message') return; // skip message body
						else if (args.tnx === 'client') {
							action.details += msg.trim().split(/\r?\n/).map( function(line) { return '> ' + line; } ).join("\n") + "\n";
						}
						else if (args.tnx === 'server') {
							action.details += msg.trim().split(/\r?\n/).map( function(line) { return '< ' + line; } ).join("\n") + "\n";
						}
						else {
							action.details += msg.trim() + "\n";
						}
					} );
				}
				
				callback(action);
			}); // sendFancyMail
		}); // loadSession
	}
	
	api_admin_broadcast_message(args, callback) {
		// send custom message to all users
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, { type: ['string', /^(info|warning|error|critical)$/], message: 'string' }, callback)) return;
		
		// Check for visible text after requireParams strips HTML tags.
		if (!/\S/.test(params.message)) return this.doError('api', 'parameter.malformed', { field: 'message' }, callback);
		
		if (!this.validateOptionalParams(params, { sound: 'string' }, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(5, "Broadcasting message to all users", params);
			self.doUserBroadcastAll('notify', params);
			
			callback({ code: 0 });
		}); // loadSession
	}
	
	api_admin_multi_update_all(args, callback) {
		// update all items in any global list (admin only)
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if ((typeof(params.list) != 'string') || !Tools.findObject( this.config.getPath('ui.list_list'), { id: params.list } )) {
			return this.doError('api', 'admin_bulk_update.list_invalid', {}, callback);
		}
		if (params.list == 'users') {
			return this.doError('api', 'admin_bulk_update.users', {}, callback);
		}
		if (params.list == 'secrets') {
			return this.doError('api', 'admin_bulk_update.secrets', {}, callback);
		}
		if (!('update' in params) && !('delete' in params)) {
			return this.doError('api', 'admin_bulk_update.action_required', {}, callback);
		}
		if (!this.validateOptionalParams(params, { update: 'object', delete: 'object' }, callback)) return;
		
		var list_name = params.list;
		var list_path = 'global/' + list_name;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireAdmin(session, user, callback)) return;
			
			args.user = user;
			args.session = session;
			
			self.logAPI(5, "Performing multi-update on: " + list_path, params);
			
			self.storage.listEachPageUpdate( list_path,
				function(items, callback) {
					// update page
					for (var idx = 0, len = items.length; idx < len; idx++) {
						var item = items[idx];
						if (params.update) {
							for (var key in params.update) { 
								Tools.setPath( item, key, params.update[key] ); 
							}
						}
						if (params.delete) {
							for (var key in params.delete) { 
								Tools.deletePath( item, key ); 
							}
						}
					}
					
					callback( null, true );
				},
				function(err) {
					if (err) return callback(err);
					
					self.logAPI(5, "Successfully updated all " + list_name);
					self.logTransaction( list_name + '_multi_update', self.getActivityMessage('admin_bulk_update', { list: list_name }), self.getClientInfo(args, params));
					
					callback({ code: 0 });
					
					// update cache in background
					self.storage.listGet( list_path, 0, 0, function(err, items) {
						if (err) {
							// this should never fail, as it should already be cached
							self.logError('storage', "Failed to cache list: " + list_path + ": " + err);
							return;
						}
						self[ list_name ] = items;
						
						// re-prep plugins (they may have changed)
						if (list_name == 'plugins') {
							self.prepPlugins();
							
							// monitor workers cache secret-backed command data, so refresh it after import
							self.doServerBroadcastAll('update', {
								plugins: Tools.findObjects( self.plugins, { type: 'event' } ),
								commands: self.getCommandsWithSecrets()
							});
						}
						else if ((list_name == 'alerts') || (list_name == 'monitors')) {
							self.precompileMonitors();
						}
						
						// force all users to reconnect so they get updated data
						Object.values(self.sockets).forEach( socket => {
							if (socket.auth && socket.user) socket.close();
						} );
					});
				}
			); // listEachPageUpdate
		}); // loadSession
	}
	
	api_term(args, callback) {
		// HTML presentation for terminal page
		var self = this;
		if (!this.requireMaster(args, callback)) return;
		
		if ((typeof(args.query.server) != 'string') || !/\S/.test(args.query.server)) {
			return this.doError('api', 'server.id_required', {}, callback);
		}
		
		fs.readFile( 'htdocs/index.html', 'utf8', function(err, html) {
			if (err) return self.doError('internal', 'index_html_load_failed', { error: String(err) }, callback);
			
			var payload = 
				`<link rel="stylesheet" href="/css/xterm.css">\n` + 
				`<script src="/js/external/xterm.js"></script>\n` + 
				`<script src="/js/external/addon-fit.js"></script>\n` + 
				`<script src="/js/pages/admin/Terminal.class.js"></script>\n` + 
				`<script src="/api/app/term_config${Tools.composeQueryString(args.query)}"></script>\n`;
			
			// replace config loader with our own, plus libs
			html = html.replace( /\<script\s+src\=\"\/api\/app\/config\"\s*\>\<\/script\>/i, payload );
			
			self.setCacheResponse(args, self.config.get('ttl'));
			callback( "200 OK", { 'Content-Type': "text/html" }, html );
		} ); // fs.readFile
	}
	
}; // class Admin

module.exports = Admin;
