// xyOps Alert Subsystem
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const Path = require('path');
const cp = require('child_process');
const os = require('os');
const async = require("async");
const Tools = require("pixl-tools");
const noop = function() {};

class AlertSystem {
	
	logAlert(level, msg, data) {
		// log debug msg with pseudo-component
		if (this.debugLevel(level)) {
			this.logger.set( 'component', 'Alert' );
			this.logger.print({ category: 'debug', code: level, msg: msg, data: data });
		}
	}
	
	getAlertHookArgs(args) {
		// get hook args suitable for alert action (email, web hook, ticket, etc.)
		var self = this;
		var not_available = this.config.getPath('ui.server.misc.not_available_short');
		var ui = this.config.getPath('ui.server.misc.hook_display');
		var now = Tools.timeNow(true);
		var { params, server, alert_def, global_alert } = args;
		
		// shorten alert_def for convenience in mail/hook templates
		args.def = alert_def;
		
		// add config to args
		args.config = {
			email_from: this.config.get('email_from'),
			client: this.config.get('client')
		};
		
		// add nice date/time
		switch (args.template) {
			case 'alert_new': args.date_time = (new Date( (global_alert.date || now) * 1000 )).toString(); break;
			case 'alert_cleared': args.date_time = (new Date( (global_alert.modified || now) * 1000 )).toString(); break;
		}
		
		// nice group title
		args.nice_groups = (params.groups || []).map( function(group_id) {
			var group_def = Tools.findObject( self.groups, { id: group_id } );
			return group_def ? group_def.title : `(${group_id})`;
		} ).join(', ') || ui.none_parens;
		
		// nice elapsed time, if present
		if (args.elapsed) {
			args.nice_elapsed = this.formatDuration(args.elapsed, { noSecondary: true });
		}
		
		// nice server info
		args.nice_load_avg = Tools.shortFloat( params.data.load[0] );
		args.nice_mem_total = this.formatBytes( params.data.memory.total );
		args.nice_mem_avail = this.formatBytes( params.data.memory.available );
		args.nice_uptime = this.formatDuration(params.data.uptime_sec, { noSecondary: true });
		args.nice_cpu = server.info.cpu.combo + " (" + server.info.os.arch + ")";
		args.nice_os = params.data.os.distro + " " + params.data.os.release; //  + " (" + params.data.os.arch + ")";
		args.nice_notes = alert_def.notes || ui.none_parens;
		
		args.nice_hostname = params.hostname;
		if (this.config.get('hostname_display_strip')) {
			args.nice_hostname = args.nice_hostname.replace( new RegExp(this.config.get('hostname_display_strip')), '' );
		}
		args.nice_ip = params.ip;
		if (this.config.get('ip_display_strip')) {
			args.nice_ip = args.nice_ip.replace( new RegExp(this.config.get('ip_display_strip')), '' );
		}
		args.nice_server = args.nice_hostname;
		if (server.title) args.nice_server = server.title + ' (' + args.nice_hostname + ')';
		
		// add virtualization info -- include extra info for AWS instances, like the type and region
		args.nice_virt = ui.none_parens;
		if (server.info && server.info.virt) {
			var virt = server.info.virt;
			args.nice_virt = virt.vendor;
			if (virt.type || virt.location) {
				args.nice_virt += '(';
				var items = [];
				if (virt.type) items.push( virt.type );
				if (virt.location) items.push( virt.location );
				args.nice_virt += items.join(', ') + ')';
			}
		}
		
		// add active job info, if available
		args.nice_active_jobs = '';
		if (args.active_jobs && args.active_jobs.length) {
			args.active_jobs.forEach( function(stub) {
				var event_def = Tools.findObject( self.events, { id: stub.event || '_NOPE_' } ) || { title: not_available };
				var job_url = self.config.get('base_app_url') + '/#Job?id=' + stub.id;
				var link_text = Tools.sub(ui.job_link_text, { id: stub.id });
				args.nice_active_jobs += `- [${link_text}](${job_url}) (${event_def.title})\n`;
			} );
		}
		else if (global_alert.jobs && global_alert.jobs.length) {
			global_alert.jobs.forEach( function(job_id) {
				var job_url = self.config.get('base_app_url') + '/#Job?id=' + job_id;
				var link_text = Tools.sub(ui.job_link_text, { id: job_id });
				args.nice_active_jobs += `- [${link_text}](${job_url})\n`;
			} );
		}
		else args.nice_active_jobs = ui.none_parens;
		
		// construct URLs to views of server
		args.links = {
			server_url: this.config.get('base_app_url') + '/#Server?id=' + server.id,
			alert_url: this.config.get('base_app_url') + '/#Alerts?id=' + global_alert.id
		};
		
		// construct text message using hook_text_templates
		var text_templates = Tools.mergeHashes( this.config.getPath('ui.server.hook_text_templates'), this.config.get('hook_text_templates') );
		var text_template = text_templates[ args.template ];
		args.text = args.content = args.message = this.config.getPath('client.name') + ' ' + this.messageSub( text_template, args, not_available );
		
		return args;
	}
	
	sendAlertNotification(args) {
		// send email and/or web hooks for alert (new or clear)
		// args: { template, alert_def, params, server, global_alert, elapsed? }
		var self = this;
		var { params, server, alert_def, global_alert, template:condition } = args;
		
		// include alert as alias to global_alert (used by email templates)
		args.alert = global_alert;
		
		// get hook args (merges into args)
		this.getAlertHookArgs(args);
		
		// compile list of actions to perform
		var actions = [];
		(alert_def.actions || []).forEach( function(action) {
			if (!action.enabled || (action.condition != condition)) return;
			actions.push( Tools.copyHash(action, true) );
		} );
		
		if (!alert_def.exclusive_actions) {
			// server groups can add alert actions
			(params.groups || []).forEach( function(group_id) {
				var group_def = Tools.findObject( self.groups, { id: group_id } );
				if (!group_def) return; // skip if deleted
				
				(group_def.alert_actions || []).forEach( function(action) {
					if (!action.enabled || (action.condition != condition)) return;
					actions.push( Tools.mergeHashes( Tools.copyHash(action, true), { source: 'group' } ) );
				} );
			} );
			
			// append universal alert actions
			(this.config.get('alert_universal_actions') || []).forEach( function(action) {
				if (!action.enabled || (action.condition != condition)) return;
				actions.push( Tools.mergeHashes( Tools.copyHash(action, true), { source: 'universal' } ) );
			} );
		}
		
		if (!actions.length) {
			// no enabled actions!
			this.logAlert(8, "No actions for alert condition: " + condition, { alert: global_alert.id });
			return;
		}
		
		// dedupe actions
		var temp_state = {};
		actions = actions.filter( function(action) {
			var key = action.type + '-';
			switch (action.type) {
				case 'email': 
					key += action.email; 
					if (action.users) key += action.users.join(',');
				break;
				case 'web_hook': key += action.web_hook; break;
				case 'run_event': key += action.event_id; break;
				case 'channel': key += action.channel_id; break;
				case 'plugin': key += action.plugin_id; break;
			}
			if (key in temp_state) return false; // dupe
			temp_state[key] = 1;
			return true;
		} );
		
		// run actions in parallel
		this.logAlert(8, `Running ${actions.length} alert actions for condition: ${condition}`, { alert: global_alert.id, actions });
		
		async.each( actions,
			function(action, callback) {
				var func = 'runAlertAction_' + action.type;
				action.date = Tools.timeNow();
				action.elapsed_ms = 0;
				var perf_start = performance.now();
				
				if (self[func]) self[func](action, args, function() {
					// back from actiom handler
					action.elapsed_ms = Math.floor( performance.now() - perf_start ); // this is milliseconds
					if (action.code) self.logError( action.type, action.description, { alert: global_alert.id } );
					else self.logAlert( 8, action.type + ": " + action.description, { alert: global_alert.id } );
					
					callback();
				});
				else callback();
			},
			function() {
				// store all actions (w/results) in alert, append if necessary
				self.unbase.update( 'alerts', global_alert.id, function(alert) {
					if (!alert.actions) alert.actions = [];
					alert.actions = alert.actions.concat( actions );
					return { actions: alert.actions };
				},
				function(err) {
					if (err) self.logError('unbase', "Failed to update alert: " + global_alert.id + ": " + err);
					else self.logAlert(6, "Alert notifications complete", { alert: global_alert.id } );
					// all done!
				}); // unbase.update
			}
		); // async.each
	}
	
	runAlertAction_email(action, args, callback) {
		// send email for alert action
		var self = this;
		var ui = this.config.getPath('ui.server.misc.email');
		var { params, server, alert_def, global_alert, template:condition } = args;
		if (!callback) callback = noop;
		if (!action.users) action.users = [];
		
		// load users for action
		this.loadMultipleUsers( action.users, function(err, users) {
			// prepare recipient list
			var recips = users.map( function(user) { return user.email; } );
			if (action.email) recips.push( action.email );
			
			if (!recips.length) {
				action.code = 0;
				action.description = ui.no_recipients;
				return callback();
			}
			
			var email_to = recips.join(', ');
			self.logAlert(6, "Sending email notification for alert: " + email_to);
			
			var mail_args = { ...args, email_to };
			
			// user may customize email body
			if (action.body) mail_args.body = action.body;
			
			// send it
			self.sendFancyMail( args.template, mail_args, function(err, raw_email, log) {
				if (err) {
					action.code = 'email';
					action.description = self.getErrorMessage('email_send_failed', { to: email_to, error: err });
				}
				else {
					action.code = 0;
					action.description = Tools.sub(ui.sent, { to: email_to });
				}
				action.details = "";
				
				// include pixl-mail debug capture
				if (log && log.length) {
					action.details += ui.debug_log_heading;
					
					log.forEach( function(row) {
						var [ msg, args ] = row;
						if (args.tnx === 'message') return; // skip message body (logged above anyway)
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
				
				callback();
			} ); // sendFancyMail
		} ); // loadMultipleUsers
	}
	
	runAlertAction_web_hook(action, args, callback) {
		// run web hook for alert action
		var self = this;
		var { params, server, alert_def, global_alert, template:condition } = args;
		var alert_web_hook = action.web_hook;
		if (!callback) callback = noop;
		
		this.logAlert(9, "Firing web hook for alert: " + global_alert.id + ": " + alert_web_hook);
		
		// allow action to append to the text param
		if (action.text) {
			args.text += " " + action.text.trim();
			args.content = args.message = args.text;
		}
		
		this.fireWebHook(alert_web_hook, args, function(err, result) {
			if (err) {
				action.code = 'webhook';
				action.description = '' + err;
				action.details = '';
				return callback();
			}
			
			// log response
			var { resp, data, perf, url, opts, code, description, details } = result;
			
			action.code = code;
			action.description = description;
			action.details = details;
			
			callback();
		});
	}
	
	runAlertAction_channel(action, args, callback) {
		// activate notification channel for action
		var self = this;
		var ui = this.config.getPath('ui.server.misc.action_sections');
		if (!callback) callback = noop;
		
		var channel = Tools.findObject( this.channels, { id: action.channel_id } );
		if (!channel) {
			action.code = 'channel';
			action.description = this.getErrorMessage('channel.not_found', { id: String(action.channel_id) });
			return callback();
		}
		if (!channel.enabled) {
			action.code = 'channel';
			action.description = this.getErrorMessage('channel.disabled', { id: action.channel_id });
			return callback();
		}
		
		// antiflood
		if (channel.max_per_day && (this.getDailyCustomStat(`channels.${channel.id}.invocations`) >= channel.max_per_day)) {
			action.code = 'channel';
			action.description = this.getErrorMessage('channel.daily_limit_reached', { id: channel.id, limit: channel.max_per_day });
			return callback();
		}
		
		this.updateDailyCustomStat(`channels.${channel.id}.invocations`, 1);
		this.logAlert(6, "Notifying channel for action: " + action.condition + ": " + channel.title, channel);
		
		action.code = 0;
		action.description = Tools.sub(this.config.getPath('ui.server.misc.action_results.channel_notified'), { id: action.channel_id });
		action.details = "";
		
		async.parallel(
			[
				function(callback) {
					// email
					if ((!channel.users || !channel.users.length) && !channel.email) return callback();
					var sub_action = Tools.mergeHashes(action, { type: 'email', users: channel.users, email: channel.email });
					
					self.runAlertAction_email(sub_action, args, function() {
						if (sub_action.code) {
							action.code = sub_action.code;
							action.description = sub_action.description;
						}
						sub_action.details = Tools.sub(ui.result, { description: String(sub_action.description), details: sub_action.details || '' });
						if (sub_action.details) {
							if (action.details) action.details += "\n";
							action.details += Tools.sub(ui.email, { details: sub_action.details.trim() });
						}
						callback();
					});
				},
				function(callback) {
					// web hook
					if (!channel.web_hook) return callback();
					var sub_action = Tools.mergeHashes(action, { type: 'web_hook', web_hook: channel.web_hook });
					
					self.runAlertAction_web_hook(sub_action, args, function() {
						if (sub_action.code) {
							action.code = sub_action.code;
							action.description = sub_action.description;
						}
						sub_action.details = Tools.sub(ui.result, { description: String(sub_action.description), details: sub_action.details || '' });
						if (sub_action.details) {
							if (action.details) action.details += "\n";
							action.details += Tools.sub(ui.web_hook, { details: sub_action.details.trim() });
						}
						callback();
					});
				},
				function(callback) {
					// run event
					if (!channel.run_event) return callback();
					var sub_action = Tools.mergeHashes(action, { type: 'run_event', event_id: channel.run_event });
					
					self.runAlertAction_run_event(sub_action, args, function() {
						if (sub_action.code) {
							action.code = sub_action.code;
							action.description = sub_action.description;
						}
						sub_action.details = Tools.sub(ui.result, { description: String(sub_action.description), details: sub_action.details || '' });
						if (sub_action.details) {
							if (action.details) action.details += "\n";
							action.details += Tools.sub(ui.event, { details: sub_action.details.trim() });
						}
						callback();
					});
				},
				function(callback) {
					// send notification to specific users
					if (!channel.users || !channel.users.length) return callback();
					
					var name_match = new RegExp( '^' + Tools.escapeRegExp( self.config.getPath('client.name') ) + "\\s+" );
					var text = args.text.replace(/https?\:\/\/\S+/ig, '').replace(/\:\s*$/, '').replace(name_match, '');
					
					self.logAlert(9, "Sending notification to users for " + action.condition, channel.users);
					
					channel.users.forEach( function(username) {
						self.doUserBroadcast(username, 'notify', {
							type: 'channel',
							channel: channel.id,
							message: text,
							sound: channel.sound || null,
							loc: '#Alerts?id=' + args.global_alert.id
						});
					} ); // foreach user
					
					callback();
				}
			],
			callback
		); // async.parallel
	}
	
	runAlertAction_run_event(action, args, callback) {
		// launch event for alert action
		var self = this;
		var { params, server, alert_def, global_alert, template:condition } = args;
		if (!callback) callback = noop;
		
		var event = Tools.findObject( this.events, { id: action.event_id } );
		if (!event) {
			action.code = 'event';
			action.description = this.getErrorMessage('event.not_found', { event: String(action.event_id) });
			return callback();
		}
		
		// make sure event has a manual trigger
		var trigger = Tools.findObject( event.triggers, { type: 'manual', enabled: true } );
		if (!trigger) {
			action.code = 'event';
			action.description = this.getErrorMessage('event.manual_run_disabled', { event: action.event_id });
			return callback();
		}
		
		var new_job = this.copyEventForJob(event);
		new_job.source = 'alert';
		new_job.input = {
			data: {
				condition,
				alert: { ...global_alert, title: alert_def.title }
			},
			files: []
		};
		
		// Only declared Event fields may override the saved job params.  Plugin
		// params (including admin-locked scripts) belong to the saved Event.
		if (action.params && event.fields) {
			if (!new_job.params) new_job.params = {};
			
			event.fields.forEach( function(field) {
				if (field.id in action.params) new_job.params[field.id] = action.params[field.id];
			} );
		}
		
		// override targets for non-workflows, so job runs on the server that fired the alert
		if (!new_job.workflow && action.target_server) {
			new_job.targets = [ server.id ];
		}
		
		// pass along clear_alert flag if set on action
		if (action.clear_alert) {
			new_job.clear_alert = global_alert.id;
		}
		
		// set start node for workflows
		if (new_job.workflow && !new_job.workflow.start) {
			new_job.workflow.start = trigger.id;
		}
		
		// optional start delay
		if (action.start_delay) {
			new_job.state = 'start_delay';
			new_job.until = Tools.timeNow(true) + action.start_delay;
		}
		
		this.logAlert(6, "Running event for alert: " + alert_def.title + ": " + event.title, new_job);
		
		this.enqueueLaunch(new_job, function(err, id) {
			if (err) {
				action.code = 'event';
				action.description = self.getErrorMessage('job.launch_failed', { error: err.message || err });
				return callback();
			}
			
			action.code = 0;
			action.description = Tools.sub(self.config.getPath('ui.server.misc.action_results.job_launched'), { id: String(id) });
			action.loc = '#Job?id=' + id;
			
			callback();
		});
	}
	
	runAlertAction_snapshot(action, args, callback) {
		// take a snapshot of the server for action
		var self = this;
		var { params, server, alert_def, global_alert, template:condition } = args;
		if (!callback) callback = noop;
		
		this.logAlert(6, "Taking snapshot of server: " + server.id);
		
		this.saveSnapshot( server, { ...params, source: 'alert' }, function(err, id) {
			if (err) {
				action.code = 'snapshot';
				action.description = self.getErrorMessage('snapshot.create_failed', { error: err });
			}
			else {
				action.code = 0;
				action.description = Tools.sub(self.config.getPath('ui.server.misc.action_results.snapshot_taken'), { id: args.server.id });
				action.loc = '#Snapshots?id=' + id;
			}
			callback();
		});
	}
	
	runAlertAction_plugin(action, args, callback) {
		// launch plugin for alert action
		var self = this;
		var ui = this.config.getPath('ui.server.misc.action_plugin_report');
		var { params, server, alert_def, global_alert, template:condition } = args;
		var plugin_dir = Path.join( this.config.get('temp_dir'), 'plugins' );
		if (!callback) callback = noop;
		
		var plugin = Tools.findObject( this.plugins, { id: action.plugin_id, type: 'action' } );
		if (!plugin) {
			action.code = 'plugin';
			action.description = this.getErrorMessage('plugin.not_found', { id: String(action.plugin_id) });
			return callback();
		}
		if (!plugin.enabled) {
			action.code = 'plugin';
			action.description = this.getErrorMessage('plugin.disabled', { id: action.plugin_id });
			return callback();
		}
		
		var hook_args = { xy: 1, type: 'action', condition, ...args };
		hook_args.params = action.params;
		delete hook_args.config;
		
		var child_cmd = plugin.command;
		if (plugin.script) child_cmd += ' ' + Path.resolve( Path.join( plugin_dir, plugin.id + '.bin' ) );
		
		// grab secrets needed by plugin
		var sec = this.getSecretsForType('plugins', plugin.id);
		hook_args.secrets = sec;
		
		// include local base url for API calls
		var base_url = this.getLocalBaseURL();
		hook_args.base_url = base_url;
		
		var child_opts = {
			cwd: os.tmpdir(),
			env: Object.assign( {}, this.cleanEnv(), sec ),
			timeout: (plugin.timeout || 60) * 1000
		};
		
		child_opts.env['XYOPS'] = this.server.__version;
		child_opts.env['XYOPS_BASE_URL'] = base_url;
		
		// add plugin params as env vars, expand $INLINE vars
		if (action.params) {
			for (var key in action.params) {
				if (typeof(action.params[key]) != 'object') {
					child_opts.env[ key.replace(/\W+/g, '_') ] = 
						(''+action.params[key]).replace(/\$(\w+)/g, function(m_all, m_g1) {
						return (m_g1 in child_opts.env) ? child_opts.env[m_g1] : '';
					});
				}
			}
		}
		
		var puid = plugin.uid || this.config.getPath('default_plugin_credentials.action.uid') || '';
		var pgid = plugin.gid || this.config.getPath('default_plugin_credentials.action.gid') || '';
		
		if (puid && (puid != 0)) {
			var user_info = Tools.getpwnam( puid, true );
			if (user_info) {
				child_opts.uid = parseInt( user_info.uid );
				child_opts.gid = parseInt( user_info.gid );
				child_opts.env.USER = child_opts.env.USERNAME = user_info.username;
				child_opts.env.HOME = user_info.dir;
				child_opts.env.SHELL = user_info.shell;
			}
			else {
				action.code = 'plugin';
				action.description = this.getErrorMessage('plugin.user_lookup_failed', { user: puid });
				return callback();
			}
		}
		if (pgid && (pgid != 0)) {
			var grp_info = Tools.getgrnam( pgid, true );
			if (grp_info) {
				child_opts.gid = grp_info.gid;
			}
			else {
				action.code = 'plugin';
				action.description = this.getErrorMessage('plugin.group_lookup_failed', { group: pgid });
				return callback();
			}
		}
		
		this.logAction(9, "Firing action Plugin for " + action.condition + ": " + plugin.id + ": " + child_cmd);
		
		var child = cp.exec( child_cmd, child_opts, function(err, stdout, stderr) {
			// parse json if output looks like json
			var json = null;
			if (!err && stdout.trim().match(/^\{.+\}$/)) {
				try { json = Tools.sjson.parse(stdout); }
				catch (e) {
					err = new Error(self.getErrorMessage('action.output_json_invalid', { error: e.message || e }));
					err.code = 'json';
				}
			}
			
			action.details = Tools.sub(ui.summary, {
				id: plugin.id,
				title: String(plugin.title),
				result: err ? ui.error : ui.success
			});
			
			if (err) {
				self.logAction(9, "Action Plugin Error: " + child_cmd + ": " + err);
				action.code = 'plugin';
				action.description = ("" + err).replace(/\r?\n[\s\S]*$/, '');
				var not_available = self.config.getPath('ui.server.misc.not_available_short');
				action.details += Tools.sub(ui.error_details, {
					code: err.code || not_available,
					signal: err.signal || not_available
				});
			}
			else {
				self.logAction(9, "Action Plugin Completed", { child_cmd, stdout, stderr } );
				action.code = 0;
				action.description = self.config.getPath('ui.server.misc.action_results.plugin_completed');
			}
			
			if (json && json.xy) {
				if (json.code) action.code = json.code;
				if (json.description) action.description = '' + json.description;
				if (json.details) action.details += "\n" + json.details.toString().trim() + "\n";
			}
			else if (stdout.match(/\S/)) {
				action.details += Tools.sub(ui.stdout, { output: stdout.trim() });
			}
			
			if (stderr.match(/\S/)) {
				action.details += Tools.sub(ui.stderr, { output: stderr.trim() });
			}
			
			callback();
		} ); // cp.exec
		
		// Write hook data to child's stdin
		child.stdin.on('error', noop);
		child.stdin.write( JSON.stringify(hook_args) + "\n" );
		child.stdin.end();
	}
	
	runAlertAction_ticket(action, args, callback) {
		// create ticket for alert action
		// action: { ticket_type, ticket_assignees, ticket_tags }
		var self = this;
		var { params, server, alert_def, global_alert, template:condition } = args;
		if (!callback) callback = noop;
		
		this.logAlert(6, "Creating ticket for alert action: " + condition, action);
		
		var ticket_template = this.config.getPath('client.new_ticket_template') || {};
		
		var ticket = {
			subject: '', // auto-generated via template
			template: 'alert', // generate ticket body from template
			alert: global_alert.id,
			type: action.ticket_type,
			status: 'open',
			category: '',
			assignees: action.ticket_assignees,
			cc: ticket_template.cc || [],
			notify: ticket_template.notify || [],
			events: [],
			tags: action.ticket_tags,
			due: action.ticket_due || ticket_template.due || '',
			server: global_alert.server || ''
		};
		
		if (ticket.due && (typeof(ticket.due) == 'string')) {
			// convert deltas like "7 days" to seconds
			ticket.due = Tools.getSecondsFromText(ticket.due);
		}
		if (ticket.due && (typeof(ticket.due) == 'number') && (ticket.due < 315360000)) {
			// appears to be an offset, so add current time and normalize
			ticket.due = Tools.normalizeTime( Tools.timeNow(true) + ticket.due, { hour: 0, min: 0, sec: 0 } );
		}
		
		ticket.id = Tools.generateShortID('t');
		ticket.num = this.getState('next_ticket_num') || 1;
		ticket.created = ticket.modified = Tools.timeNow(true);
		ticket.username = 'system';
		
		// create first change
		ticket.changes = [{
			type: 'change',
			username: 'system',
			date: ticket.created,
			key: 'created'
		}];
		
		// pass along active_jobs for macro expansion
		ticket.active_jobs = args.active_jobs;
		
		// generate body (and subject)
		this.generateTicketBody_alert(ticket, null, function(err) {
			delete ticket.active_jobs;
			
			if (err) {
				action.code = 'ticket';
				action.description = self.getErrorMessage('ticket.body_generation_failed', { error: err });
				return callback();
			}
			
			// insert ticket to db
			self.unbase.insert( { index: 'tickets', id: ticket.id, data: ticket, fast: true }, function(err) {
				// record is partially indexed
				if (err) {
					action.code = 'ticket';
					action.description = self.getErrorMessage('ticket.create_failed', { error: err });
					return callback();
				}
				
				action.code = 0;
				action.description = Tools.sub(self.config.getPath('ui.server.misc.action_results.ticket_created'), { number: ticket.num, id: ticket.id });
				action.loc = '#' + ticket.num;
				
				self.logAlert(6, "Successfully created ticket: " + ticket.id, ticket);
				self.logTransaction('ticket_create', ticket.id, { 
					username: 'system',
					ticket: Tools.copyHashRemoveKeys(ticket, { changes: 1 }), 
					keywords: [ ticket.id ] 
				});
				
				// advance ticket number counter
				self.putState('next_ticket_num', ticket.num + 1);
				
				// scan for user triggers (search alerts)
				if (ticket.status != 'draft') self.processTicketChange(ticket.id, ticket.changes);
				
				// update alert db with new ticket id
				self.unbase.update( 'alerts', global_alert.id, function(alert) {
					if (!alert.tickets) alert.tickets = [];
					alert.tickets.push( ticket.id );
					
					self.logDebug(5, "Updating alert tickets: " + alert.id, { tickets: alert.tickets });
					return { tickets: alert.tickets };
				}, 
				function(err, alert) {
					// done with update (and unlocked)
					if (err) {
						// should never happen, just log it
						self.logError('unbase', "Failed to update alert invocation: " + global_alert.id + ": " + err);
					}
					
					callback();
				} ); // unbase.update
			} ); // unbase.insert
		}); // generateTicketBody_alert
	}
	
}; // class AlertSystem

module.exports = AlertSystem;
